// Scan d'un plat : photo + vaisselle → aliments et grammes, que le joueur corrige. L'app retient ses corrections (lib/apprentissage).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "../components/Icon";
import { BackButton, BottomAction, Chip, Notice, Sheet, Spinner } from "../components/ui";
import { useApp } from "../state/app";
import { HUILES, avecHuile, chargerTable, chercher, enAliment, estGras, type Aliment, type Huile } from "../lib/aliments";
import { ajuster, apprendre, habitudes, type FoodSuivi, type Memoire } from "../lib/apprentissage";
import { bumpFavorite, foodFavorite, loadFavorites, saveFavorite, type Favorite } from "../lib/favorites";
import { NOM_MOTEUR, analyserPhoto, type Resultat } from "../lib/moteurs";
import { MEAL_LABEL, MEAL_ORDER, fileToDataUrl, mealAt, rescale, sumMeals, type Food, type MealRow, type MealType } from "../lib/nutrition";
import { takenAt } from "../lib/photoMeta";
import { chargerScans, enregistrerScan } from "../lib/scans";
import { chargerVaisselle, type Piece } from "../lib/vaisselle";
import { fmt, saveMeal } from "./Nutrition";

const PORTIONS = [0.5, 1, 1.5, 2];
const MAX_PHOTOS = 3;
const CONFIDENCE: Record<string, string> = { high: "Sûre", medium: "Plutôt sûre", low: "Peu sûre" };

interface Shot { url: string; at: Date | null }
type Place = "maison" | "cantine" | "dehors";
const PLACE_LABEL: Record<Place, string> = { maison: "À la maison", cantine: "Cantine", dehors: "Dehors" };

const dateLabel = (d: Date) => d.toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const KEY_PIECE = "pb-assiette";
const lirePiece = () => { try { return localStorage.getItem(KEY_PIECE); } catch { return null; } };
const unite = (f: Food) => (f.unit === "ml" ? "ml" : f.unit === "piece" ? "pièce" : "g");

export function MealScan() {
  const nav = useNavigate();
  const loc = useLocation();
  const { session } = useApp();
  const preset = (loc.state ?? {}) as { description?: string; mealType?: MealType; source?: MealRow["source"]; name?: string };
  const [shots, setShots] = useState<Shot[]>([]);
  const [description, setDescription] = useState(preset.description ?? "");
  const [mealType, setMealType] = useState<MealType>(preset.mealType ?? mealAt());
  const [eatenAt, setEatenAt] = useState<Date | null>(null); // date de la photo, si le repas date d'avant
  const [place, setPlace] = useState<Place>(preset.source === "cantine" ? "cantine" : "maison");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Resultat | null>(null);
  const [brut, setBrut] = useState<Food[]>([]); // réponse de l'IA telle quelle : c'est elle qu'on compare à tes corrections
  const [foods, setFoods] = useState<FoodSuivi[]>([]);
  const [portion, setPortion] = useState(1);
  const [huile, setHuile] = useState<Huile | null>(null);
  const [pese, setPese] = useState(false);
  const [favFoods, setFavFoods] = useState<Favorite[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [piece, setPiece] = useState<string | null>(lirePiece);
  const [choix, setChoix] = useState<number | "ajout" | null>(null); // aliment en cours de changement
  const memoire = useRef<Memoire>({});
  useEffect(() => { void loadFavorites().then((l) => setFavFoods(l.filter((f) => f.kind === "food"))); }, [note]);
  useEffect(() => { void chargerVaisselle().then(setPieces); }, []);
  const appris = useRef<Promise<void> | null>(null);
  useEffect(() => { appris.current = chargerScans().then((l) => { memoire.current = apprendre(l); }).catch(() => undefined); }, []);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const started = useRef(false);

  // Assiette choisie + couverts : l'échelle de la photo (seulement à la maison, avec sa propre vaisselle)
  const contenants = pieces.filter((p) => p.type !== "couvert");
  const echelle = useCallback((lieu: Place, id: string | null) => (lieu === "maison" && pieces.some((p) => p.id === id) ? pieces.filter((p) => p.id === id || p.type === "couvert") : []), [pieces]);

  // Le contexte (repas, heure, lieu, vaisselle, corrections passées) aide l'IA à estimer les portions.
  const analyze = useCallback(async (imgs: string[], desc: string, ctx: { meal: MealType; at: Date | null; place: Place; piece: string | null }) => {
    setBusy(true); setError(null);
    try {
      await appris.current;
      const r = await analyserPhoto({
        images: imgs, description: desc || undefined, meal: MEAL_LABEL[ctx.meal], place: ctx.place, taken_at: dateLabel(ctx.at ?? new Date()),
        vaisselle: echelle(ctx.place, ctx.piece), habitudes: imgs.length ? habitudes(memoire.current) : [],
      });
      const recus = r.foods ?? [];
      setResult(r); setBrut(recus); setPortion(1); setHuile(null); setPese(false);
      setFoods(imgs.length ? ajuster(recus, memoire.current) : recus.map((f) => ({ ...f, origine: f.name, brut: f.quantity })));
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }, [echelle]);

  // Venu de la carte cantine : l'analyse part toute seule.
  useEffect(() => { if (preset.description && !started.current) { started.current = true; void analyze([], preset.description, { meal: preset.mealType ?? mealAt(), at: null, place: "cantine", piece: null }); } }, [analyze, preset.description]);

  async function add(list: FileList | null, fromGallery: boolean) {
    const files = Array.from(list ?? []).slice(0, MAX_PHOTOS - shots.length);
    if (!files.length) return;
    const added = await Promise.all(files.map(async (f) => ({ url: await fileToDataUrl(f, 1280, 0.85), at: fromGallery ? await takenAt(f) : null })));
    const next = [...shots, ...added];
    setShots(next);
    // Photo prise plus tôt (plus de 30 min) : le repas prend sa date et le repas le plus probable à cette heure
    const old = added.map((s) => s.at).find((d): d is Date => !!d && Date.now() - d.getTime() > 30 * 60_000);
    const at = eatenAt ?? old ?? null;
    const meal = old && !eatenAt && !preset.mealType ? mealAt(old) : mealType;
    if (old && !eatenAt) { setEatenAt(old); setMealType(meal); }
    void analyze(next.map((s) => s.url), description.trim(), { meal, at, place, piece });
  }

  function choisirPiece(id: string | null) {
    setPiece(id);
    try { if (id) localStorage.setItem(KEY_PIECE, id); else localStorage.removeItem(KEY_PIECE); } catch { /* sans gravité */ }
  }
  const change = (i: number, f: Partial<FoodSuivi>) => setFoods((l) => l.map((x, j) => (j === i ? { ...x, ...f } : x)));
  /** Refuse un ajustement automatique : on revient à la réponse de l'IA (et l'app en tient compte la fois suivante). */
  function annulerAuto(i: number) {
    const o = brut.find((b) => b.name === foods[i].origine);
    if (o) setFoods((l) => l.map((x, j) => (j === i ? { ...o, origine: o.name, brut: o.quantity } : x)));
  }
  function choisir(a: Food) {
    if (!result) setResult({ dish: "Mon repas", foods: [], calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
    if (choix === "ajout" || choix == null) setFoods((l) => [...l, { ...a }]);
    else {
      const avant = foods[choix], q = avant.quantity ?? a.quantity ?? 100;
      // Le nouvel aliment prend le poids de l'ancien : la photo n'a pas changé
      change(choix, { ...(a.quantity ? rescale(a, q) : a), hidden: avant.hidden, auto: undefined, retire: false });
    }
    setChoix(null);
  }

  /** Ajoute un aliment favori : sans photo ni IA, le repas se compose à la main. */
  function addFood(f: Favorite) {
    const food = f.foods[0];
    if (!food) return;
    if (!result) setResult({ dish: "Mon repas", foods: [], calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
    setFoods((l) => [...l, { ...food }]);
    void bumpFavorite(f);
  }
  const mangee = (f: FoodSuivi): Food => ({ name: f.name, unit: f.unit, per100: f.per100, hidden: f.hidden, quantity: f.quantity ? Math.round(f.quantity * portion) : f.quantity, calories: f.calories * portion, protein_g: f.protein_g * portion, carbs_g: f.carbs_g * portion, fat_g: f.fat_g * portion });
  async function starFood(food: FoodSuivi) {
    try { await saveFavorite(foodFavorite(mangee(food))); setNote(`${food.name} gardé dans mes aliments`); }
    catch (e) { setError((e as Error).message); }
    setChoix(null);
  }

  const visibles = useMemo(() => foods.filter((f) => !f.retire), [foods]);
  const retires = foods.map((f, i) => ({ f, i })).filter((x) => x.f.retire);
  const total = useMemo(() => {
    const s = sumMeals(visibles);
    return { calories: s.calories * portion, protein_g: s.protein_g * portion, carbs_g: s.carbs_g * portion, fat_g: s.fat_g * portion };
  }, [visibles, portion]);
  const ligne = () => ({ calories: Math.round(total.calories), protein_g: Math.round(total.protein_g * 10) / 10, carbs_g: Math.round(total.carbs_g * 10) / 10, fat_g: Math.round(total.fat_g * 10) / 10 });

  async function starMeal() {
    if (!result) return;
    try {
      await saveFavorite({ kind: "meal", name: preset.name ?? result.dish, meal_type: mealType, foods: visibles.map(mangee), ...ligne() });
      setNote("Repas gardé dans mes repas habituels");
    } catch (e) { setError((e as Error).message); }
  }

  function remove(i: number) {
    const next = shots.filter((_, j) => j !== i);
    setShots(next);
    if (!next.length) { setResult(null); setFoods([]); setBrut([]); setEatenAt(null); }
  }

  async function save() {
    if (!result) return;
    setBusy(true);
    try {
      const mealId = await saveMeal({ meal_type: mealType, name: preset.name ?? result.dish, source: preset.source ?? "scan", ...(eatenAt ? { eaten_at: eatenAt.toISOString() } : {}), foods: visibles.map(mangee), ...ligne() });
      // L'apprentissage part en arrière-plan : il ne bloque jamais l'enregistrement du repas
      if (shots.length && brut.length && session) {
        void enregistrerScan({ photos: shots.map((s) => s.url), moteur: result.moteur, place, vaisselle: echelle(place, piece), plat: result.dish, prediction: brut, corrige: foods, huile, pese, mealId }, session.user.id).catch(() => undefined);
      }
      nav("/nutrition");
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  const cantine = preset.source === "cantine";
  const full = shots.length >= MAX_PHOTOS;
  const relancer = (p = place, id = piece) => { if (shots.length && !busy) void analyze(shots.map((s) => s.url), description.trim(), { meal: mealType, at: eatenAt, place: p, piece: id }); };

  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 170 }}>
      <div className="hdr"><BackButton to="/nutrition" /></div>
      <h1 className="t" style={{ margin: "18px 0 6px" }}>{cantine ? "Repas de la cantine" : "Scanner un plat"}</h1>
      <p className="lead">{cantine ? "L'IA estime ton plateau d'après le menu. Ajuste la portion si besoin." : "Prends ton assiette en photo. L'app estime les aliments et leur poids, tu corriges, elle retient."}</p>

      <div className="pb-chips chips-wrap" style={{ marginTop: 14 }} aria-label="Repas">
        {MEAL_ORDER.map((t) => <Chip key={t} active={mealType === t} onClick={() => setMealType(t)}>{MEAL_LABEL[t]}</Chip>)}
      </div>

      {!cantine ? (
        <div className="col" style={{ gap: 10, marginTop: 14 }}>
          <div className="pb-chips chips-wrap" aria-label="Où as-tu mangé ?">
            {(Object.keys(PLACE_LABEL) as Place[]).map((p) => <Chip key={p} active={place === p} onClick={() => setPlace(p)}>{PLACE_LABEL[p]}</Chip>)}
          </div>
          {place === "maison" ? (
            <div>
              <div className="row between"><span className="lbl">Dans quoi manges-tu ?</span><Link className="link" to="/nutrition/vaisselle">Ma vaisselle</Link></div>
              {contenants.length ? (
                <div className="pb-chips chips-wrap" style={{ marginTop: 6 }}>
                  {contenants.map((p) => <Chip key={p.id} active={piece === p.id} onClick={() => choisirPiece(piece === p.id ? null : p.id)}>{p.nom}</Chip>)}
                </div>
              ) : <p className="pb-muted" style={{ margin: "4px 0 0", fontSize: 15 }}>Mesure tes assiettes une fois : l'app connaîtra la vraie taille de ce qu'elle voit.</p>}
            </div>
          ) : null}
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void add(e.target.files, false); e.target.value = ""; }} />
          <input ref={galleryRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void add(e.target.files, true); e.target.value = ""; }} />
          {shots.length ? (
            <ul className="scan-shots" aria-label="Photos du repas">
              {shots.map((s, i) => (
                <li key={i}>
                  <img src={s.url} alt={`Photo ${i + 1} du repas`} />
                  <button className="pb-icon-btn sm" aria-label={`Retirer la photo ${i + 1}`} onClick={() => remove(i)} disabled={busy}><Icon name="x" /></button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pb-subtle" style={{ fontSize: 14, margin: 0 }}>Tout le bord de l'assiette doit être visible. Une 2ᵉ photo de biais aide à voir l'épaisseur.</p>
          )}
          <div className="grid2">
            <button className="pb-btn lg" onClick={() => cameraRef.current?.click()} disabled={busy || full}><Icon name="camera" size="sm" />{shots.length ? "Autre photo" : "Photo"}</button>
            <button className="pb-btn lg" onClick={() => galleryRef.current?.click()} disabled={busy || full}><Icon name="image" size="sm" />Importer</button>
          </div>
          {full ? <span className="pb-subtle" style={{ fontSize: 13 }}>{MAX_PHOTOS} photos au maximum.</span> : null}
          {eatenAt ? (
            <Notice tone="info">
              Repas daté du {dateLabel(eatenAt)}, d'après la photo.{" "}
              <button className="pb-link" onClick={() => setEatenAt(null)}>Dater de maintenant</button>
            </Notice>
          ) : null}
          <label className="lbl" htmlFor="desc">Recette ou précisions (facultatif avec une photo)</label>
          <textarea id="desc" className="input" rows={3} maxLength={1500} style={{ height: "auto", padding: 12 }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="150 g de farine, 2 œufs, 200 ml de lait… j'ai tout mangé" />
          <span className="pb-subtle" style={{ fontSize: 13 }}>Les quantités que tu écris comptent plus que la photo : c'est le plus précis.</span>
          <button className="pb-btn" onClick={() => (shots.length ? relancer() : void analyze([], description.trim(), { meal: mealType, at: eatenAt, place, piece }))} disabled={busy || (!shots.length && description.trim().length < 3)}>{result ? "Réanalyser" : "Analyser"}</button>
        </div>
      ) : null}

      {!cantine && favFoods.length ? (
        <div style={{ marginTop: 14 }}>
          <span className="lbl">Mes aliments : un appui pour les ajouter</span>
          <div className="pb-chips chips-wrap" style={{ marginTop: 6 }}>
            {favFoods.map((f) => <Chip key={f.id} icon="plus" onClick={() => addFood(f)}>{f.name}{f.foods[0]?.quantity ? ` · ${f.foods[0].quantity} ${f.foods[0].unit === "ml" ? "ml" : "g"}` : ""}</Chip>)}
          </div>
        </div>
      ) : null}

      <div className="col" style={{ gap: 10, marginTop: 14 }}>
        {busy ? <Spinner label="L'IA reconnaît les aliments et estime leur poids…" /> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </div>

      {result ? (
        <section style={{ marginTop: 14, display: "grid", gap: 16, opacity: busy ? 0.5 : 1 }} aria-live="polite" aria-busy={busy}>
          <div className="pb-glass" style={{ padding: 16 }}>
            <h2 className="s">{preset.name ?? result.dish}</h2>
            <div className="row" style={{ alignItems: "baseline", gap: 8, marginTop: 4 }}><b className="pb-num" style={{ fontSize: 48, lineHeight: "50px" }}>{fmt(total.calories)}</b><span className="pb-muted">kcal environ</span></div>
            <p className="pb-muted" style={{ margin: "4px 0 0", fontSize: 15 }}>{fmt(total.protein_g)} g de protéines, {fmt(total.carbs_g)} g de glucides, {fmt(total.fat_g)} g de lipides</p>
            {result.confidence || result.moteur ? <p className="pb-subtle" style={{ margin: "8px 0 0", fontSize: 14 }}>{[result.confidence ? `Estimation ${(CONFIDENCE[result.confidence] ?? result.confidence).toLowerCase()}` : "", result.moteur ? `par ${NOM_MOTEUR[result.moteur] ?? result.moteur}` : "", echelle(place, piece).length && shots.length ? "avec ta vaisselle" : ""].filter(Boolean).join(" ")}</p> : null}
          </div>

          <div>
            <h3 className="s" style={{ marginBottom: 8 }}>Ce qu'il y a dedans</h3>
            <div className="pb-glass">
              {foods.map((f, i) => (f.retire ? null : (
                <div key={`${i}-${f.name}`} className="pb-li scan-food">
                  <button className="t scan-nom" onClick={() => setChoix(i)} aria-label={`Modifier ${f.name}`}>
                    {f.name}<small>{fmt(f.calories * portion)} kcal{f.hidden ? ", probable" : ""}{f.auto ? <span className="scan-auto">{f.auto}</span> : null}</small>
                  </button>
                  {f.auto ? <button className="link" onClick={() => annulerAuto(i)}>Annuler</button> : null}
                  {f.quantity ? (
                    <label className="scan-qty">
                      <input
                        key={f.quantity} className="input pb-num" type="number" inputMode="numeric" min={1} max={2000} step={5}
                        aria-label={`Quantité de ${f.name}`} defaultValue={Math.round(f.quantity)}
                        onBlur={(e) => { const q = Number(e.target.value); if (q > 0 && q !== f.quantity) change(i, { ...rescale(f, q), auto: undefined }); }}
                      />
                      <span className="pb-muted">{unite(f)}</span>
                    </label>
                  ) : null}
                  <button className="pb-icon-btn sm" aria-label={`${f.name} : il n'y en a pas`} onClick={() => (f.origine ? change(i, { retire: true, auto: undefined }) : setFoods((l) => l.filter((_, j) => j !== i)))}><Icon name="x" /></button>
                </div>
              )))}
              <button className="pb-li" onClick={() => setChoix("ajout")}><Icon name="plus" className="pb-muted" /><div className="t">Ajouter un aliment</div></button>
            </div>
            {retires.map(({ f, i }) => (
              <p key={i} className="pb-muted" style={{ margin: "8px 4px 0", fontSize: 15 }}>{f.name} retiré{f.auto ? ` : ${f.auto[0].toLowerCase()}${f.auto.slice(1)}` : ""}. <button className="link" onClick={() => change(i, { retire: false, auto: undefined })}>Remettre</button></p>
            ))}
          </div>

          {foods.length ? (
            <div>
              <h3 className="s" style={{ marginBottom: 8 }}>Cuit avec de l'huile ou du beurre ?</h3>
              <div className="pb-chips chips-wrap">
                {HUILES.map((h) => <Chip key={h.id} active={huile === h.id} onClick={() => {
                  setHuile(h.id);
                  // « Je ne sais pas » : on reprend ce que l'IA avait supposé
                  setFoods((l) => (h.id === "inconnu" ? [...l.filter((f) => !estGras(f)), ...brut.filter(estGras).map((f) => ({ ...f, origine: f.name, brut: f.quantity }))] : avecHuile(l, h.id)));
                }}>{h.label}</Chip>)}
              </div>
              <p className="pb-subtle" style={{ margin: "8px 0 0", fontSize: 14 }}>L'huile ne se voit presque pas en photo, et une cuillère fait environ 90 kcal.</p>
            </div>
          ) : null}

          <div>
            <h3 className="s" style={{ marginBottom: 8 }}>Portion mangée</h3>
            <div className="pb-chips chips-wrap">{PORTIONS.map((p) => <Chip key={p} active={portion === p} onClick={() => setPortion(p)}>× {String(p).replace(".", ",")}</Chip>)}</div>
          </div>
          {shots.length ? <Chip active={pese} onClick={() => setPese((v) => !v)}>J'ai pesé les aliments</Chip> : null}
          <button className="pb-btn" onClick={starMeal} disabled={busy || !visibles.length}><Icon name="heart" size="sm" />Garder dans mes repas habituels</button>
          {note ? <p className="pb-muted" role="status" style={{ fontSize: 14, margin: 0 }}>{note}</p> : null}
          {result.notes ? <p className="pb-subtle" style={{ fontSize: 14, margin: 0 }}>{result.notes}</p> : null}
          <p className="pb-subtle" style={{ fontSize: 14, margin: 0 }}>C'est une estimation : sur une photo, l'erreur est souvent de 20 à 30 %, parfois plus.{shots.length ? " Quand tu ajoutes le repas, la photo et tes corrections sont gardées en privé pour que l'app s'améliore." : ""}</p>
        </section>
      ) : null}

      {choix != null ? <ChoixAliment food={choix === "ajout" ? null : foods[choix]} favoris={favFoods} onChoisir={choisir} onClose={() => setChoix(null)}
        onFavori={choix === "ajout" ? undefined : () => void starFood(foods[choix])} /> : null}
      {result ? <BottomAction><button className="pb-btn primary lg block" disabled={busy || !visibles.length} onClick={save}><Icon name="check" size="sm" />Ajouter à mes repas</button></BottomAction> : null}
    </main>
  );
}

/** « Ce n'est pas cet aliment » : recherche dans la table CIQUAL (3 385 aliments) et dans mes aliments. */
function ChoixAliment({ food, favoris, onChoisir, onFavori, onClose }: { food: FoodSuivi | null; favoris: Favorite[]; onChoisir: (f: Food) => void; onFavori?: () => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [table, setTable] = useState<Aliment[] | null>(null);
  const [rate, setRate] = useState(false);
  useEffect(() => { chargerTable().then(setTable, () => setRate(true)); }, []);
  const trouves = useMemo(() => (table && q.trim().length > 1 ? chercher(table, q) : []), [table, q]);
  return (
    <Sheet title={food ? `Ce n'est pas « ${food.name} » ?` : "Ajouter un aliment"} onClose={onClose}>
      <label className="lbl" htmlFor="alim">{food ? "Qu'est-ce que c'est ?" : "Cherche un aliment"}</label>
      <input id="alim" className="input" style={{ marginTop: 6 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Riz, semoule, steak haché…" autoComplete="off" />
      <div style={{ minHeight: 220, marginTop: 12 }}>
        {rate ? <Notice tone="error">La liste des aliments n'a pas pu être chargée. Vérifie ta connexion.</Notice> : null}
        {trouves.length ? (
          <div className="pb-glass">{trouves.map((a) => <button key={a.nom} className="pb-li" onClick={() => onChoisir(enAliment(a, food?.quantity ?? 100, food?.unit === "ml" ? "ml" : "g"))}><div className="t">{a.nom}<small>{a.kcal} kcal pour 100 g</small></div></button>)}</div>
        ) : q.trim().length > 1 && table ? <p className="pb-muted">Rien trouvé. Essaie un mot plus simple, comme « pâtes » ou « poulet ».</p> : favoris.length ? (
          <><span className="lbl">Mes aliments</span><div className="pb-chips chips-wrap" style={{ marginTop: 6 }}>{favoris.filter((f) => f.foods[0]).map((f) => <Chip key={f.id} onClick={() => onChoisir(f.foods[0])}>{f.name}</Chip>)}</div></>
        ) : null}
      </div>
      {onFavori ? <button className="pb-btn block" style={{ marginTop: 12 }} onClick={onFavori}><Icon name="heart" size="sm" />Garder « {food!.name} » dans mes aliments</button> : null}
    </Sheet>
  );
}
