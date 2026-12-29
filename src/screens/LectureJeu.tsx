// Lecture de jeu : séances de 10 situations sur terrain (choisir l'action, le bon joueur, dessiner le déplacement),
// avec temps de décision et répétition espacée des erreurs.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Court } from "../components/Court";
import { Icon } from "../components/Icon";
import { BackButton, Chip, Notice, Spinner, Stat } from "../components/ui";
import { useApp } from "../state/app";
import { supabase } from "../lib/supabase";
import { judgeTrace, resolve, type Pt } from "../lib/practice";
import {
  LEVEL_LABEL, currentLevel, nextBox, pickSession, startLevel, summarize, weakThemes, loadSituations,
  type Answer, type Progress, type Situation,
} from "../lib/reading";
import { num } from "../lib/format";
import { ATTAQUE, DEFENSE, type Lecon } from "../lib/lectures";
import { lire, type Mode } from "../lib/parcours";
import { ReactiveGame } from "./ReactiveGame";

type Verdict = { ok: boolean; picked?: number | string; ms: number | null } | null;
const sec = (ms: number | null) => (ms == null ? "—" : num(ms / 1000, 1));

export default function LectureJeu() {
  const { profile, events } = useApp();
  const [bank, setBank] = useState<Situation[] | null>(null);
  const [progress, setProgress] = useState<Progress[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<Situation[] | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [prevMedian, setPrevMedian] = useState<number | null>(null);
  const [terrain, setTerrain] = useState<{ mode: Mode; n: number } | null>(null); // chaque lancement a son numéro pour repartir de zéro

  const refresh = useCallback(async () => {
    const [b, p, m] = await Promise.all([
      loadSituations(profile?.position),
      supabase.from("reading_progress").select("*"),
      supabase.from("measurements").select("value").eq("kind", "reading_ms").order("measured_at", { ascending: false }).limit(1),
    ]);
    setBank(b);
    setProgress(((p.data ?? []) as Progress[]).map((x) => ({ ...x, box: Number(x.box), seen: Number(x.seen), correct: Number(x.correct) })));
    setPrevMedian(m.data?.[0] ? Number(m.data[0].value) : null);
  }, [profile?.position]);
  useEffect(() => { refresh().catch(() => setError("Impossible de charger les situations. Vérifie ta connexion.")); }, [refresh]);

  const start = startLevel(profile?.level);
  const level = useMemo(() => (bank ? currentLevel(start, progress, bank) : start), [bank, progress, start]);
  const me = useMemo(() => ({ position: profile?.position ?? null, priorities: [...(profile?.priorities_high ?? []), ...(profile?.priorities_low ?? [])] }), [profile]);
  const nextMatch = useMemo(() => {
    const t = Date.now();
    return (events ?? []).filter((e) => e.type === "match" && e.status !== "skipped").map((e) => ({ e, ms: Date.parse(e.date + "T12:00:00") - t })).filter((x) => x.ms > -43200000 && x.ms < 2.5 * 86400000).sort((a, b) => a.ms - b.ms)[0]?.e;
  }, [events]);
  const begin = (n: number) => { if (bank) { setAnswers([]); setSession(pickSession(bank, progress, level, Date.now(), Math.random, n, me)); } };

  if (!bank) return <main className="pb-page screen no-nav"><div className="hdr"><BackButton /></div>{error ? <Notice tone="error">{error}</Notice> : <Spinner />}</main>;
  if (terrain) return <ReactiveGame key={terrain.n} mode={terrain.mode} position={profile?.position ?? null} startLevel={start} onExit={() => setTerrain(null)} onAgain={() => setTerrain({ mode: terrain.mode, n: terrain.n + 1 })} />;
  if (session && answers.length < session.length) {
    return <Play session={session} userId={profile!.id} progress={progress} onAnswer={(a) => setAnswers((l) => [...l, a])} onQuit={() => { setSession(null); setAnswers([]); void refresh(); }} />;
  }
  if (session) {
    return <Done session={session} answers={answers} prevMedian={prevMedian}
      onAgain={async () => { await refresh(); begin(10); }}
      onClose={() => { setSession(null); setAnswers([]); void refresh(); }} />;
  }
  return <Intro bank={bank} progress={progress} level={level} me={me} matchDate={nextMatch?.date} onStart={begin} onTerrain={(mode) => { window.scrollTo(0, 0); setTerrain({ mode, n: 1 }); }} />;
}

const POSITION_LABEL: Record<string, string> = { meneur: "Meneur", arriere: "Arrière", ailier: "Ailier", ailier_fort: "Ailier fort", pivot: "Pivot" };
const PRIORITY_LABEL: Record<string, string> = { shoot_ext: "tir extérieur", mi_distance: "mi-distance", lancers: "lancers", defense: "défense", vitesse: "vitesse", detente: "détente", finition: "finition" };

function Intro({ bank, progress, level, me, matchDate, onStart, onTerrain }: { bank: Situation[]; progress: Progress[]; level: ReturnType<typeof currentLevel>; me: { position: string | null; priorities: string[] }; matchDate?: string; onStart: (n: number) => void; onTerrain: (m: Mode) => void }) {
  const [parcours] = useState(lire);
  const [camp, setCamp] = useState<"attaque" | "defense">(() => { try { return localStorage.getItem("pb-camp") === "defense" ? "defense" : "attaque"; } catch { return "attaque"; } });
  const choisirCamp = (c: "attaque" | "defense") => { setCamp(c); try { localStorage.setItem("pb-camp", c); } catch { /* sans gravité */ } };
  const lecons: Lecon[] = camp === "attaque" ? ATTAQUE : DEFENSE, familles = [...new Set(lecons.map((l) => l.famille))];
  const focus = me.priorities.filter((p) => PRIORITY_LABEL[p]).slice(0, 2).map((p) => PRIORITY_LABEL[p]);
  const seen = progress.reduce((n, p) => n + p.seen, 0), right = progress.reduce((n, p) => n + p.correct, 0);
  const mastered = progress.filter((p) => p.box >= 3).length;
  const weak = weakThemes(bank, progress);
  const dueNow = progress.filter((p) => Date.parse(p.last_at) + [0, 1, 3, 7, 14][Math.min(p.box, 4)] * 86400000 <= Date.now()).length;
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 40 }}>
      <div className="hdr"><BackButton /></div>
      <h1 className="t" style={{ margin: "12px 0 16px" }}>Lecture de jeu</h1>

      <div className="pb-chips" style={{ marginBottom: 12 }}>
        <Chip active={camp === "attaque"} onClick={() => choisirCamp("attaque")}>Attaque</Chip>
        <Chip active={camp === "defense"} onClick={() => choisirCamp("defense")}>Défense</Chip>
      </div>
      <section className="peint" style={{ "--c": camp === "attaque" ? "var(--cat-club)" : "#ff7085" } as React.CSSProperties}>
        <svg className="lignes" viewBox="0 0 100 94" aria-hidden="true"><path d="M34 0V39H66V0M38 39A12 12 0 0 0 62 39M38 39A12 12 0 0 1 62 39M6 0V19.4A45 45 0 0 0 94 19.4V0M42 10A8 8 0 0 0 58 10M44 6H56" /></svg>
        <div className="titre">{camp === "attaque" ? "Entraînement mixte" : "Tu défends"}</div>
        <div className="infos" style={{ maxWidth: 280 }}>{camp === "attaque" ? "Une fois tu joues ton rôle, une fois tu diriges toute l'équipe. 10 actions." : "L'attaque bouge, tu choisis où aller. Si tu te trompes, elle marque. 10 actions."}</div>
        <button className="pb-btn primary lg block" onClick={() => onTerrain(camp === "attaque" ? "mixte" : "defense")}><Icon name="play" size="sm" />Jouer</button>
      </section>
      {camp === "attaque" ? <div className="pb-glass" style={{ marginTop: 12 }}>
        <button className="pb-li" onClick={() => onTerrain("moi")}><Icon name="user" style={{ color: "var(--cat-workout)" }} /><div className="t">Toi seul<small>Bien te placer et décider selon les autres</small></div><Icon name="right" size="sm" className="pb-muted" /></button>
        <button className="pb-li" onClick={() => onTerrain("equipe")}><Icon name="target" style={{ color: "var(--cat-basket)" }} /><div className="t">Toute l'équipe<small>Voir le joueur libre, poser des écrans</small></div><Icon name="right" size="sm" className="pb-muted" /></button>
      </div> : null}

      <div className="row between" style={{ margin: "28px 0 4px" }}><h2 className="s">Les {lecons.length} leçons</h2><span className="pb-muted" style={{ fontSize: 15 }}>{lecons.filter((l) => parcours[l.id]?.acquise).length} acquises</span></div>
      {familles.map((f) => (
        <section key={f}>
          <h3 className="lbl" style={{ margin: "16px 0 8px" }}>{f}</h3>
          <div className="pb-glass">
            {lecons.filter((l) => l.famille === f).map((l) => { const x = parcours[l.id]; return (
              <button key={l.id} className="pb-li" onClick={() => onTerrain({ lecon: l.id })}>
                <div className="t">{l.titre}<small>{l.resume}</small></div>
                {x?.acquise ? <Icon name="check" style={{ color: "var(--success)" }} /> : x?.vu ? <span className="pill-sm">Étape {x.etape}/3</span> : <Icon name="right" size="sm" className="pb-muted" />}
              </button>
            ); })}
          </div>
        </section>
      ))}

      <h2 className="s" style={{ margin: "28px 0 10px" }}>Questions de match</h2>
      <div className="pb-glass" style={{ marginBottom: 10 }}>
        {matchDate ? <button className="pb-li" onClick={() => onStart(5)}><Icon name="bolt" style={{ color: "var(--cat-match)" }} /><div className="t">Avant ton match<small>5 situations pour te mettre dedans</small></div><Icon name="right" size="sm" className="pb-muted" /></button> : null}
        <button className="pb-li" onClick={() => onStart(10)}><Icon name="target" /><div className="t">10 questions<small>Des situations arrêtées sur le terrain</small></div><Icon name="right" size="sm" className="pb-muted" /></button>
        <Link className="pb-li" to="/dessin"><Icon name="edit" /><div className="t">Tableau du coach<small>Dessine un système, la défense suit</small></div><Icon name="right" size="sm" className="pb-muted" /></Link>
      </div>
      <div className="grid2">
        <Stat k="Niveau" v={<span style={{ fontSize: 24 }}>{LEVEL_LABEL[level]}</span>} />
        <Stat k="Réussite" v={seen ? String(Math.round((right / seen) * 100)) : "—"} unit={seen ? "%" : undefined} />
        <Stat k="Maîtrisées" v={String(mastered)} unit={`sur ${bank.length}`} />
        <Stat k="À revoir" v={String(dueNow)} />
      </div>
      {weak.length ? (
        <div className="pb-glass" style={{ marginTop: 10, padding: 16 }}>
          <b>À travailler</b>
          {weak.map((w) => <div key={w.theme} className="row between" style={{ marginTop: 8, fontSize: 15 }}><span>{w.theme}</span><span className="pb-muted">{w.pct} % réussis</span></div>)}
        </div>
      ) : null}
      <p className="pb-subtle" style={{ fontSize: 15, lineHeight: "20px", margin: "14px 0 0" }}>À 75 % de réussite, tu passes au niveau suivant. Ce que tu rates revient quelques jours plus tard.{me.position ? ` Les questions sont choisies pour un ${(POSITION_LABEL[me.position] ?? me.position).toLowerCase()}${focus.length ? ` qui travaille : ${focus.join(", ")}` : ""}.` : ""}</p>
    </main>
  );
}

function Play({ session, userId, progress, onAnswer, onQuit }: { session: Situation[]; userId: string; progress: Progress[]; onAnswer: (a: Answer) => void; onQuit: () => void }) {
  const [i, setI] = useState(0);
  const [verdict, setVerdict] = useState<Verdict>(null);
  const [path, setPath] = useState<Pt[]>([]);
  const [badStart, setBadStart] = useState(false);
  const t0 = useRef(performance.now());
  const s = session[i];
  const ex = s.ex;
  useEffect(() => { t0.current = performance.now(); }, [i]);

  const solution = useMemo(() => {
    if (ex.type !== "trace") return undefined;
    const me = [...ex.scene.attaque, ...ex.scene.defense].find((u) => u.toi);
    return me ? [resolve(me.pos), ...ex.reponse.map(resolve)] : undefined;
  }, [ex]);

  async function answer(ok: boolean, picked?: number | string) {
    const ms = Math.round(performance.now() - t0.current);
    setVerdict({ ok, picked, ms });
    const prev = progress.find((p) => p.ex_key === s.key);
    const row = {
      user_id: userId, ex_key: s.key, box: nextBox(prev?.box ?? 0, ok), seen: (prev?.seen ?? 0) + 1, correct: (prev?.correct ?? 0) + (ok ? 1 : 0),
      last_at: new Date().toISOString(), last_ms: ms, best_ms: ok ? Math.min(prev?.best_ms ?? ms, ms) : prev?.best_ms ?? null,
    };
    await supabase.from("reading_progress").upsert(row, { onConflict: "user_id,ex_key" });
    onAnswer({ key: s.key, ok, ms });
  }
  const next = () => { setVerdict(null); setPath([]); setBadStart(false); setI(i + 1); };
  const marks = ex.type === "joueur" && verdict ? { ok: ex.reponse, ko: verdict.ok ? undefined : String(verdict.picked) } : undefined;

  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 150 }}>
      <div className="hdr"><button className="pb-icon-btn sm" aria-label="Quitter la séance" onClick={onQuit}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 26 }}>Situation {i + 1} sur {session.length}</h1></div>
      <div className="pb-glass acc-primary" style={{ marginTop: 14, padding: "14px 14px 16px", display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <span className="pb-subtle" style={{ fontSize: 13 }}>{s.theme} · {LEVEL_LABEL[s.level]}</span>
        <p style={{ margin: 0, fontSize: 16, lineHeight: "23px", fontWeight: 600 }}>{ex.consigne}</p>
        {ex.type === "choix" ? (
          <>
            {ex.scene ? <Court scene={ex.scene} /> : null}
            <div style={{ display: "grid", gap: 8 }} role="group" aria-label="Réponses">
              {ex.options.map((o, k) => {
                const good = verdict && k === ex.bonne, bad = verdict && !verdict.ok && verdict.picked === k;
                return (
                  <button key={k} className="pb-btn block" disabled={Boolean(verdict)} onClick={() => answer(k === ex.bonne, k)}
                    style={{ justifyContent: "flex-start", textAlign: "left", height: "auto", minHeight: 48, padding: "12px 14px", opacity: 1, whiteSpace: "normal", lineHeight: "21px", minWidth: 0,
                      borderColor: good ? "var(--success)" : bad ? "var(--danger)" : undefined, background: good ? "#1f5a4d" : bad ? "#5c2450" : undefined }}>{o}</button>
                );
              })}
            </div>
          </>
        ) : null}
        {ex.type === "joueur" ? (
          <>
            <Court scene={ex.scene} pick={{ value: verdict ? String(verdict.picked) : null, locked: Boolean(verdict), onPick: (id) => answer(id === ex.reponse, id) }} marks={marks} />
            {!verdict ? <p className="pb-subtle" style={{ margin: 0, fontSize: 14 }}>Touche le joueur de ton choix.</p> : null}
          </>
        ) : null}
        {ex.type === "trace" ? (
          <>
            <Court scene={ex.scene} solution={verdict ? solution : undefined}
              drawing={{ path, onChange: (p) => { setPath(p); setBadStart(false); }, locked: Boolean(verdict), onBadStart: () => setBadStart(true) }} />
            {!verdict ? (
              <>
                <p className="pb-subtle" style={{ margin: 0, fontSize: 14 }}>{badStart ? "Pose ton doigt sur ton joueur (le violet) puis glisse." : "Pose ton doigt sur ton joueur (le violet) et dessine son déplacement."}</p>
                <div style={{ display: "flex", gap: 10 }}>
                  <button className="pb-btn lg" style={{ flex: 1 }} onClick={() => setPath([])} disabled={!path.length}>Effacer</button>
                  <button className="pb-btn primary lg" style={{ flex: 1 }} disabled={path.length < 3}
                    onClick={() => { const me = [...ex.scene.attaque, ...ex.scene.defense].find((u) => u.toi); void answer(Boolean(me) && judgeTrace(path, resolve(me!.pos), [ex.reponse, ...(ex.autres ?? [])])); }}>Valider</button>
                </div>
              </>
            ) : null}
          </>
        ) : null}
        {verdict ? (
          <>
            <Notice tone={verdict.ok ? "ok" : "error"}><strong>{verdict.ok ? "Bien lu. " : "Pas tout à fait. "}</strong>{ex.explication}</Notice>
            {s.poste ? <div className="pb-glass inset" style={{ padding: "10px 12px", borderRadius: 14 }}><span className="lbl">Pour ton poste</span><p style={{ margin: "6px 0 0", fontSize: 15, lineHeight: "20px" }}>{s.poste}</p></div> : null}
            <p className="pb-subtle" style={{ margin: 0, fontSize: 14 }}>Décision en {sec(verdict.ms)} s{progress.find((p) => p.ex_key === s.key)?.best_ms ? ` · ton record : ${sec(progress.find((p) => p.ex_key === s.key)!.best_ms)} s` : ""}{!verdict.ok ? " · cette situation reviendra bientôt" : ""}.</p>
          </>
        ) : null}
      </div>
      {verdict ? <div className="bottom-action"><button className="pb-btn primary lg block" onClick={next}>{i + 1 >= session.length ? "Voir mon bilan" : "Situation suivante"}</button></div> : null}
    </main>
  );
}

function Done({ session, answers, prevMedian, onAgain, onClose }: { session: Situation[]; answers: Answer[]; prevMedian: number | null; onAgain: () => void; onClose: () => void }) {
  const r = useMemo(() => summarize(answers), [answers]);
  const saved = useRef(false);
  useEffect(() => {
    if (saved.current) return;
    saved.current = true;
    void supabase.from("measurements").insert([{ kind: "reading_pct", value: r.pct, source: "manual" }, ...(r.medianMs != null ? [{ kind: "reading_ms", value: r.medianMs, source: "manual" }] : [])]);
  }, [r]);
  const missed = answers.map((a, k) => ({ a, s: session[k] })).filter((x) => !x.a.ok);
  const faster = prevMedian != null && r.medianMs != null ? r.medianMs < prevMedian : null;
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 150 }}>
      <div className="hdr"><button className="pb-icon-btn sm" aria-label="Fermer" onClick={onClose}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 26 }}>Bilan de la séance</h1></div>
      <div className="pb-glass acc-success" style={{ marginTop: 14, padding: 18, textAlign: "center" }}>
        <div className="pb-num" style={{ fontSize: 40, fontWeight: 800 }}>{r.ok} / {r.total}</div>
        <p className="pb-muted" style={{ margin: "6px 0 0" }}>{r.pct >= 90 ? "Excellente lecture." : r.pct >= 70 ? "Bonne lecture : les erreurs reviennent bientôt." : "Les erreurs d'aujourd'hui sont celles qui te font progresser."}</p>
      </div>
      <div className="grid2 fill-last" style={{ marginTop: 12 }}>
        <Stat k="Décision médiane" v={sec(r.medianMs)} unit="s" />
        <Stat k="Séance précédente" v={sec(prevMedian)} unit={prevMedian != null ? "s" : undefined} />
      </div>
      {faster != null ? <p className="pb-subtle" style={{ fontSize: 14, margin: "8px 4px 0" }}>{faster ? "Tu décides plus vite que la dernière fois." : "Un peu plus lent que la dernière fois : la précision d'abord, la vitesse suit."}</p> : null}
      {missed.length ? (
        <>
          <div className="lbl section">À retenir</div>
          <div className="pb-glass" style={{ padding: "4px 0" }}>
            {missed.map(({ s }) => <div key={s.key} className="pb-li" style={{ alignItems: "flex-start" }}><div className="t" style={{ whiteSpace: "normal" }}>{s.ex.consigne}<small style={{ whiteSpace: "normal" }}>{s.ex.explication}</small></div></div>)}
          </div>
        </>
      ) : null}
      <div className="bottom-action" style={{ display: "grid", gap: 10 }}>
        <button className="pb-btn primary lg block" onClick={onAgain}>Une autre séance</button>
        <Link to="/" className="pb-btn lg block">Retour à l'accueil</Link>
      </div>
    </main>
  );
}
