// Nutrition : objectifs du jour, menu de la cantine (PRONOTE), scan IA d'un plat et idées de repas.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "../components/Icon";
import { BackButton, BottomAction, BottomNav, Chip, Notice, Spinner } from "../components/ui";
import { useApp, latest } from "../state/app";
import { supabase } from "../lib/supabase";
import { DAYS_SHORT, today, weekday } from "../lib/format";
import { updateProfile } from "../lib/data";
import { activeWeight, ageOn, bmrOf } from "../lib/energy";
import { bumpFavorite, deleteFavorite, loadFavorites, mealFromFavorite, type Favorite } from "../lib/favorites";
import {
  MEAL_LABEL, MEAL_ORDER, NutritionError, PROTEIN_G_PER_KG, activitiesOf, baseKcal, dayRange, dayTypeOf, fileToDataUrl, mealAt, menuItems, nutrition, sumMeals, targetsFor,
  type MealRow, type MealType, type MenuDay, type Suggestion, type Targets,
} from "../lib/nutrition";

const PRONOTE_ACCOUNT = "35317032-515a-480e-87a4-6dae2aa6f448"; // connecteur PRONOTE réservé à ce compte
export const fmt = (n: number) => Math.round(n).toLocaleString("fr-FR");
// Part de la journée pour chaque repas (pour viser une portion raisonnable dans les idées).
const SHARE: Record<MealType, number> = { "petit-dej": 0.22, dejeuner: 0.32, gouter: 0.14, collation: 0.1, diner: 0.3 };

// ---------- Données partagées ----------

function useTargets(date: string) {
  const { profile, events, slots, measurements } = useApp();
  const weight = latest(measurements, "weight").value ?? profile?.weight_kg ?? 50;
  const age = ageOn(profile?.birth_date ?? null) ?? 13;
  const height = profile?.height_cm ?? 165;
  const lean = activeWeight(weight, height);
  const bmr = latest(measurements, "bmr").value ?? bmrOf(lean, height, age, true) ?? 1600;
  const activities = activitiesOf(events, slots, date, lean);
  const day = dayTypeOf(events, date, activities);
  return { day, weight, bmr, activities, targets: targetsFor(day, weight, bmr, activities, profile?.growth_phase === "pic") };
}

function useMeals(date: string) {
  const [meals, setMeals] = useState<MealRow[] | null>(null);
  const load = useCallback(async () => {
    const { from, to } = dayRange(date);
    const { data } = await supabase.from("meals").select("*").gte("eaten_at", from).lt("eaten_at", to).order("eaten_at");
    setMeals((data ?? []) as MealRow[]);
  }, [date]);
  useEffect(() => { void load(); }, [load]);
  return { meals, reload: load, setMeals };
}

const menuCache = new Map<string, Promise<{ days: MenuDay[]; title?: string; error?: string }>>();
/** Le joueur mange-t-il à la cantine ce jour-là ? (réglage « Jours de cantine », lundi = 0) */
export const eatsAtCantine = (days: number[] | null | undefined, date: string) => !days?.length || days.includes(weekday(date));

function useSchoolMenu(date: string) {
  const { session, profile } = useApp();
  const allowed = session?.user.id === PRONOTE_ACCOUNT;
  const atCantine = eatsAtCantine(profile?.cantine_days, date);
  const [state, setState] = useState<{ loading: boolean; day?: MenuDay; error?: string; needLink?: boolean; title?: string }>({ loading: allowed && atCantine });
  const load = useCallback((force = false) => {
    if (!allowed) return;
    if (!atCantine) return setState({ loading: false });
    const key = date.slice(0, 10);
    if (force || !menuCache.has(key)) menuCache.set(key, nutrition({ action: "menu", date, force }));
    setState((s) => ({ ...s, loading: true }));
    menuCache.get(key)!
      .then((r) => setState({ loading: false, day: r.days.find((d) => d.date === date), error: r.error, title: r.title }))
      .catch((e: NutritionError) => { menuCache.delete(key); setState({ loading: false, error: e.message, needLink: e.needLink }); });
  }, [allowed, atCantine, date]);
  useEffect(() => { load(); }, [load]);
  return { allowed, atCantine, ...state, reload: () => load(true) };
}

export async function saveMeal(m: Omit<MealRow, "id" | "eaten_at"> & { eaten_at?: string }): Promise<string | undefined> {
  const { data, error } = await supabase.from("meals").insert(m).select("id").single();
  if (error) throw new Error("Le repas n'a pas pu être enregistré. Vérifie ta connexion.");
  return (data as { id: string } | null)?.id;
}

// ---------- Écran principal ----------

function Bar({ label, value, target, unit, color }: { label: string; value: number; target: number; unit: string; color: string }) {
  const pct = Math.min(100, (value / Math.max(1, target)) * 100);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div className="row between" style={{ fontSize: 15 }}><span>{label}</span><span className="pb-num"><b>{fmt(value)}</b> <span className="pb-muted">/ {fmt(target)} {unit}</span></span></div>
      <div className="nu-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.round(value)}><span style={{ width: `${pct}%`, background: color }} /></div>
    </div>
  );
}

/** Repas habituels : un appui pour les ajouter à la journée, sans photo. */
function FavoriteMeals({ onAdded }: { onAdded: () => void }) {
  const [favs, setFavs] = useState<Favorite[] | null>(null);
  const [edit, setEdit] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { void loadFavorites().then(setFavs); }, []);
  const meals = (favs ?? []).filter((f) => f.kind === "meal");
  if (!meals.length) return null;
  async function add(f: Favorite) {
    try {
      await saveMeal(mealFromFavorite(f, mealAt()));
      void bumpFavorite(f);
      setMsg(`${f.name} ajouté`);
      onAdded();
    } catch (e) { setMsg((e as Error).message); }
  }
  async function del(f: Favorite) {
    setFavs((l) => (l ?? []).filter((x) => x.id !== f.id));
    await deleteFavorite(f.id);
  }
  return (
    <section style={{ marginTop: 14 }} aria-label="Mes repas habituels">
      <div className="row between"><div className="lbl section" style={{ margin: 0 }}>Mes repas habituels</div><button className="link" onClick={() => setEdit((v) => !v)}>{edit ? "Terminé" : "Modifier"}</button></div>
      <div className="pb-glass" style={{ padding: "4px 0", marginTop: 8 }}>
        {meals.map((f) => (
          <div key={f.id} className="pb-li">
            <div className="t">{f.name}<small>{fmt(f.calories)} kcal · {fmt(f.protein_g)} g de protéines</small></div>
            {edit ? <button className="pb-icon-btn sm" aria-label={`Supprimer ${f.name} des favoris`} onClick={() => del(f)}><Icon name="trash" /></button>
              : <button className="pb-btn sm primary" aria-label={`Ajouter ${f.name}`} onClick={() => add(f)}><Icon name="plus" size="sm" />Ajouter</button>}
          </div>
        ))}
      </div>
      {msg ? <p className="pb-muted" role="status" style={{ fontSize: 14, margin: "8px 4px 0" }}>{msg}</p> : null}
    </section>
  );
}

export default function Nutrition() {
  const date = today();
  const nav = useNavigate();
  const { day, weight, bmr, activities, targets } = useTargets(date);
  const { meals, reload, setMeals } = useMeals(date);
  const menu = useSchoolMenu(date);
  const eaten = sumMeals(meals ?? []);
  const lunchDone = (meals ?? []).some((m) => m.meal_type === "dejeuner");

  async function remove(id: string) {
    setMeals((l) => (l ?? []).filter((m) => m.id !== id));
    const { error } = await supabase.from("meals").delete().eq("id", id);
    if (error) void reload();
  }

  return (
    <main className="pb-page screen">
      <h1 className="t" style={{ margin: "8px 0 4px" }}>Nutrition</h1>
      <p className="lead">Des repères pour grandir et prendre du muscle : mange à ta faim, sans jamais sauter de repas.</p>


      <section className="pb-glass" style={{ marginTop: 12, padding: 16, display: "grid", gap: 14 }} aria-label="Objectifs du jour">
        <div>
          <span className="pb-muted" style={{ fontSize: 14 }}>Énergie aujourd'hui</span>
          <div className="pb-num" style={{ fontSize: 34, fontWeight: 700, lineHeight: "40px" }}>{fmt(eaten.calories)}<span className="pb-muted" style={{ fontSize: 16, fontWeight: 500 }}> / {fmt(targets.calories)} kcal</span></div>
          <div className="nu-bar" style={{ marginTop: 8 }} aria-hidden="true"><span style={{ width: `${Math.min(100, (eaten.calories / targets.calories) * 100)}%`, background: "var(--primary-bright)" }} /></div>
        </div>
        <Bar label="Protéines" value={eaten.protein_g} target={targets.protein_g} unit="g" color="var(--success)" />
        <Bar label="Glucides" value={eaten.carbs_g} target={targets.carbs_g} unit="g" color="var(--cat-basket)" />
        <Bar label="Lipides" value={eaten.fat_g} target={targets.fat_g} unit="g" color="var(--cat-match)" />
        <details>
          <summary className="pb-muted" style={{ fontSize: 14, cursor: "pointer" }}>D'où viennent les {fmt(targets.calories)} kcal</summary>
          <div style={{ display: "grid", gap: 4, marginTop: 8, fontSize: 14 }}>
            <div className="row between"><span>Journée sans sport (collège, trajets, croissance)</span><b className="pb-num">{fmt(baseKcal(bmr))}</b></div>
            {activities.map((a, i) => <div key={i} className="row between"><span>{a.label} · {a.minutes} min</span><b className="pb-num">+{fmt(a.kcal)}</b></div>)}
            {!activities.length ? <span className="pb-subtle">Pas de sport prévu aujourd'hui dans ton calendrier.</span> : null}
          </div>
        </details>
        <p className="pb-subtle" style={{ fontSize: 13, margin: 0 }}>
          {fmt(weight)} kg · protéines {String(PROTEIN_G_PER_KG[day]).replace(".", ",")} g/kg ({day === "repos" ? "jour sans sport" : "jour de sport"}), glucides {String(targets.carbsPerKg).replace(".", ",")} g/kg. Des repères, pas des ordres : si tu as faim, mange.
        </p>
      </section>

      {menu.allowed ? <CantineCard menu={menu} date={date} lunchDone={lunchDone} /> : null}

      <div className="col" style={{ marginTop: 12, gap: 10 }}>
        <button className="pb-btn primary lg block" onClick={() => nav("/nutrition/scan")}><Icon name="camera" size="sm" />Scanner un plat</button>
        <button className="pb-btn lg block" onClick={() => nav("/nutrition/scan")}><Icon name="plus" size="sm" />Composer avec mes aliments</button>
        <button className="pb-btn lg block" onClick={() => nav("/nutrition/idees")}><Icon name="bolt" size="sm" />Idées de repas</button>
      </div>

      <FavoriteMeals onAdded={() => void reload()} />

      <div className="lbl section">Mes repas du jour</div>
      <div className="pb-glass" style={{ padding: "4px 0" }}>
        {meals == null ? <Spinner /> : meals.length ? MEAL_ORDER.flatMap((t) => meals.filter((m) => m.meal_type === t)).map((m) => (
          <div key={m.id} className="pb-li">
            <div className="t">{m.name}<small>{MEAL_LABEL[m.meal_type]} · {fmt(m.calories)} kcal · {fmt(m.protein_g)} g de protéines</small></div>
            <button className="pb-icon-btn sm" aria-label={`Supprimer ${m.name}`} onClick={() => remove(m.id)}><Icon name="trash" /></button>
          </div>
        )) : <p className="pb-muted" style={{ padding: 16, margin: 0 }}>Rien de noté pour l'instant. Scanne ton prochain repas.</p>}
      </div>
      <BottomNav />
    </main>
  );
}

const CATS: [keyof MenuDay, string][] = [["entree", "Entrée"], ["plat", "Plat"], ["accompagnement", "Accompagnement"], ["laitage", "Laitage"], ["dessert", "Dessert"]];

function CantineCard({ menu, date, lunchDone }: { menu: ReturnType<typeof useSchoolMenu>; date: string; lunchDone: boolean }) {
  const nav = useNavigate();
  const label = new Date(date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const items = menuItems(menu.day);
  return (
    <section className="pb-glass" style={{ marginTop: 12, padding: 16, display: "grid", gap: 10 }} aria-label="Menu de la cantine">
      <div className="row between">
        <h2 className="s" style={{ fontSize: 17, margin: 0 }}>{menu.atCantine ? "Cantine" : "Déjeuner"} · {label}</h2>
        {menu.atCantine && !menu.loading && !menu.needLink ? <button className="pb-icon-btn sm" aria-label="Recharger le menu depuis PRONOTE" onClick={menu.reload}><Icon name="sync" /></button> : null}
      </div>
      {!menu.atCantine ? (
        <>
          <p className="pb-muted" style={{ margin: 0, fontSize: 15 }}>Pas de cantine le {new Date(date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long" })} : tu manges ailleurs. Scanne ton repas de midi pour le compter.</p>
          {lunchDone ? <Notice tone="ok">Déjeuner noté.</Notice> : <button className="pb-btn primary" onClick={() => nav("/nutrition/scan", { state: { mealType: "dejeuner" } })}><Icon name="camera" size="sm" />Scanner mon déjeuner</button>}
        </>
      ) : menu.loading ? <Spinner label="Lecture du menu sur PRONOTE…" /> : menu.needLink ? (
        <>
          <p className="pb-muted" style={{ margin: 0, fontSize: 15 }}>Connecte ton compte PRONOTE pour voir le menu du jour.</p>
          <Link to="/nutrition/pronote" className="pb-btn">Connecter PRONOTE</Link>
        </>
      ) : menu.day ? (
        <>
          <dl style={{ margin: 0, display: "grid", gap: 6 }}>
            {CATS.filter(([k]) => (menu.day![k] as string[] | undefined)?.length).map(([k, l]) => (
              <div key={k} style={{ display: "grid", gridTemplateColumns: "118px 1fr", gap: 8, fontSize: 15 }}>
                <dt className="pb-muted">{l}</dt><dd style={{ margin: 0 }}>{(menu.day![k] as string[]).join(", ")}</dd>
              </div>
            ))}
          </dl>
          {lunchDone ? <Notice tone="ok">Déjeuner noté.</Notice> : (
            <button className="pb-btn primary" onClick={() => nav("/nutrition/scan", { state: { description: `Plateau de cantine de collège : ${items.join(", ")}. Portion standard d'un collégien qui finit son plateau.`, mealType: "dejeuner", source: "cantine", name: `Cantine : ${(menu.day!.plat ?? [items[0]]).join(", ")}` } })}>
              <Icon name="check" size="sm" />J'ai mangé ça à midi
            </button>
          )}
        </>
      ) : <p className="pb-muted" style={{ margin: 0, fontSize: 15 }}>{menu.error ?? "Pas de cantine aujourd'hui."}</p>}
    </section>
  );
}

// ---------- Idées de repas ----------

type Taste = "any" | "sweet" | "savory";

export function MealIdeas() {
  const date = today();
  const { day, targets } = useTargets(date);
  const { meals } = useMeals(date);
  const menu = useSchoolMenu(date);
  const [mealType, setMealType] = useState<MealType>(() => { const m = mealAt(); return m === "dejeuner" ? "diner" : m; });
  const [taste, setTaste] = useState<Taste>("any");
  const [ingredients, setIngredients] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [prefs, setPrefs] = useState("");
  const [busy, setBusy] = useState<"fridge" | "ideas" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const target: Targets = useMemo(() => {
    const eaten = sumMeals(meals ?? []);
    const part = (k: "calories" | "protein_g" | "carbs_g" | "fat_g") => Math.max(targets[k] * SHARE[mealType], Math.min(targets[k] * 0.45, targets[k] - eaten[k]));
    return { calories: part("calories"), protein_g: part("protein_g"), carbs_g: part("carbs_g"), fat_g: part("fat_g"), carbsPerKg: targets.carbsPerKg };
  }, [meals, targets, mealType]);

  function addIngredient(e?: FormEvent) {
    e?.preventDefault();
    const v = draft.trim();
    if (v && !ingredients.includes(v)) setIngredients((l) => [...l, v]);
    setDraft("");
  }

  async function fridge(f: File | undefined) {
    if (!f) return;
    setBusy("fridge"); setError(null);
    try {
      const r = await nutrition<{ ingredients: { name: string }[] }>({ action: "analyze_fridge", image: await fileToDataUrl(f) });
      setIngredients((l) => [...new Set([...l, ...(r.ingredients ?? []).map((i) => i.name)])]);
    } catch (e) { setError((e as Error).message); }
    setBusy(null);
  }

  async function propose() {
    setBusy("ideas"); setError(null); setIdeas([]); setOpen(null); setSaved(null);
    try {
      const r = await nutrition<{ suggestions: Suggestion[] }>({
        action: "suggest", mealType, taste, ingredients, prefs, dayType: day, count: 3, target,
        cantine: mealType !== "dejeuner" ? menuItems(menu.day) : [],
      });
      setIdeas(r.suggestions ?? []);
    } catch (e) { setError((e as Error).message); }
    setBusy(null);
  }

  async function eat(i: number) {
    const s = ideas[i];
    try {
      await saveMeal({ meal_type: mealType, name: s.dish, source: "suggestion", foods: [{ name: s.dish, calories: s.calories, protein_g: s.protein_g, carbs_g: s.carbs_g, fat_g: s.fat_g }], calories: s.calories, protein_g: s.protein_g, carbs_g: s.carbs_g, fat_g: s.fat_g });
      setSaved(i);
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 170 }}>
      <div className="hdr"><BackButton to="/nutrition" /></div>
      <h1 className="t" style={{ margin: "18px 0 6px" }}>Idées de repas</h1>
      <p className="lead">Des plats qui complètent ta journée{menu.day && mealType !== "dejeuner" ? ", en tenant compte de la cantine" : ""}.</p>

      <div className="lbl section">Pour quel repas ?</div>
      <div className="pb-chips chips-wrap">{MEAL_ORDER.map((t) => <Chip key={t} active={mealType === t} onClick={() => setMealType(t)}>{MEAL_LABEL[t]}</Chip>)}</div>
      <div className="pb-chips chips-wrap" style={{ marginTop: 8 }}>
        {([["any", "Peu importe"], ["savory", "Salé"], ["sweet", "Sucré"]] as [Taste, string][]).map(([k, l]) => <Chip key={k} active={taste === k} onClick={() => setTaste(k)}>{l}</Chip>)}
      </div>
      <p className="pb-subtle" style={{ fontSize: 14, margin: "8px 2px 0" }}>Visé pour ce repas : environ {fmt(target.calories)} kcal et {fmt(target.protein_g)} g de protéines.</p>

      <div className="lbl section">Ce que tu as à la maison (facultatif)</div>
      <form className="row" style={{ gap: 8 }} onSubmit={addIngredient}>
        <input className="input" aria-label="Ajouter un ingrédient" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Œufs, riz, poulet…" style={{ flex: 1 }} />
        <button className="pb-btn" disabled={!draft.trim()}>Ajouter</button>
      </form>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => fridge(e.target.files?.[0])} />
      <button className="pb-btn block" style={{ marginTop: 8 }} onClick={() => fileRef.current?.click()} disabled={busy != null}><Icon name="camera" size="sm" />{busy === "fridge" ? "L'IA regarde ton frigo…" : "Photo du frigo"}</button>
      {ingredients.length ? (
        <div className="pb-chips chips-wrap" style={{ marginTop: 8 }}>
          {ingredients.map((i) => <Chip key={i} active onClick={() => setIngredients((l) => l.filter((x) => x !== i))}>{i} ✕</Chip>)}
        </div>
      ) : null}
      <label className="lbl section" htmlFor="prefs">Envies ou contraintes</label>
      <input id="prefs" className="input" value={prefs} onChange={(e) => setPrefs(e.target.value)} placeholder="Rapide, sans poisson, végétarien…" />

      <div className="col" style={{ gap: 10, marginTop: 14 }}>
        {busy === "ideas" ? <Spinner label="L'IA prépare des idées…" /> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </div>

      <div className="col" style={{ gap: 12, marginTop: 6 }}>
        {ideas.map((s, i) => (
          <article key={i} className="pb-glass" style={{ padding: 16, display: "grid", gap: 8 }}>
            <h2 className="s" style={{ fontSize: 17, margin: 0 }}>{s.emoji ? `${s.emoji} ` : ""}{s.dish}</h2>
            <span className="pb-num pb-muted" style={{ fontSize: 14 }}>{fmt(s.calories)} kcal · {fmt(s.protein_g)} g prot. · {fmt(s.carbs_g)} g gluc.{s.prep_min ? ` · ${s.prep_min} min` : ""}</span>
            {s.why ? <p style={{ margin: 0, fontSize: 15 }}>{s.why}</p> : null}
            {open === i ? (
              <div style={{ display: "grid", gap: 8, fontSize: 15 }}>
                <ul style={{ margin: 0, paddingLeft: 18 }}>{s.ingredients.map((g) => <li key={g}>{g}</li>)}</ul>
                {s.missing?.length ? <p className="pb-muted" style={{ margin: 0 }}>À acheter : {s.missing.join(", ")}</p> : null}
                {s.recipe ? <ol style={{ margin: 0, paddingLeft: 18 }}>{s.recipe.split(" · ").map((st) => <li key={st}>{st}</li>)}</ol> : null}
              </div>
            ) : null}
            <div className="row" style={{ gap: 8 }}>
              <button className="pb-btn" onClick={() => setOpen(open === i ? null : i)}>{open === i ? "Masquer" : "Recette"}</button>
              <button className="pb-btn primary" disabled={saved === i} onClick={() => eat(i)}><Icon name="check" size="sm" />{saved === i ? "Ajouté" : "Je mange ça"}</button>
            </div>
          </article>
        ))}
      </div>

      <BottomAction>
        <button className="pb-btn primary lg block" onClick={propose} disabled={busy != null}><Icon name="bolt" size="sm" />{ideas.length ? "Autres idées" : "Proposer des plats"}</button>
      </BottomAction>
    </main>
  );
}

// ---------- Connexion PRONOTE ----------

/** Jours où le joueur mange à la cantine : les autres jours, il scanne son repas de midi. */
function CantineDays() {
  const { profile, setProfile } = useApp();
  if (!profile) return null;
  const days = profile.cantine_days?.length ? profile.cantine_days : [0, 1, 2, 3, 4];
  async function toggle(d: number) {
    const next = (days.includes(d) ? days.filter((x) => x !== d) : [...days, d]).sort();
    setProfile({ ...profile!, cantine_days: next });
    menuCache.clear();
    await updateProfile({ cantine_days: next }).catch(() => undefined);
  }
  return (
    <>
      <div className="lbl section">Je mange à la cantine le</div>
      <div className="pb-chips chips-wrap" aria-label="Jours de cantine">
        {[0, 1, 2, 3, 4].map((d) => <Chip key={d} active={days.includes(d)} onClick={() => toggle(d)}>{DAYS_SHORT[d]}</Chip>)}
      </div>
      <p className="pb-subtle" style={{ fontSize: 14, margin: "6px 2px 16px" }}>Les autres jours, la carte du midi te propose de scanner ton repas.</p>
    </>
  );
}

export function PronoteLink() {
  const nav = useNavigate();
  const [status, setStatus] = useState<{ linked: boolean; username: string | null; via?: "noteflow" } | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [needPin, setNeedPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { nutrition({ action: "pronote_status" }).then(setStatus).catch((e) => setError(e.message)); }, []);

  async function connect(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await nutrition<{ ok?: boolean; needPin?: boolean; error?: string }>({ action: "pronote_connect", username, password, pin: pin || undefined });
      if (r.needPin) { setNeedPin(true); if (r.error) setError(r.error); }
      else { setPassword(""); menuCache.clear(); nav("/nutrition"); }
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  async function disconnect() {
    await nutrition({ action: "pronote_disconnect" }).catch(() => undefined);
    menuCache.clear();
    setStatus({ linked: false, username: null });
  }

  return (
    <main className="pb-page screen no-nav">
      <div className="hdr"><BackButton to="/nutrition" /></div>
      <h1 className="t" style={{ margin: "18px 0 6px" }}>PRONOTE</h1>
      <p className="lead">Pour lire chaque jour le menu de la cantine publié par le collège.</p>
      <CantineDays />
      {status?.via === "noteflow" ? (
        <Notice tone="ok">Connecté par NoteFlow : l'app utilise ta connexion PRONOTE déjà faite dans NoteFlow. Rien à saisir ici.</Notice>
      ) : status?.linked ? (
        <div className="col" style={{ gap: 10, marginTop: 16 }}>
          <Notice tone="ok">Connecté en tant que {status.username}.</Notice>
          <button className="pb-btn lg danger" onClick={disconnect}>Déconnecter PRONOTE</button>
        </div>
      ) : (
        <form className="col" style={{ gap: 10, marginTop: 16 }} onSubmit={connect}>
          <label className="lbl" htmlFor="pu">Identifiant PRONOTE</label>
          <input id="pu" className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
          <label className="lbl" htmlFor="pp">Mot de passe</label>
          <input id="pp" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {needPin ? (
            <>
              <label className="lbl" htmlFor="pin">Code PIN PRONOTE (double authentification)</label>
              <input id="pin" className="input" inputMode="numeric" autoComplete="one-time-code" value={pin} onChange={(e) => setPin(e.target.value)} />
            </>
          ) : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          <button className="pb-btn primary lg" disabled={busy || !username || !password}>{busy ? "Connexion…" : "Connecter"}</button>
          <p className="pb-subtle" style={{ fontSize: 14, margin: 0 }}>Ton mot de passe sert une seule fois et n'est jamais enregistré : l'app garde seulement un jeton de connexion, que tu peux supprimer en te déconnectant.</p>
        </form>
      )}
    </main>
  );
}
