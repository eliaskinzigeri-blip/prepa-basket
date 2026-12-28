// Lecture de jeu : séances de 10 situations sur terrain (choisir l'action, le bon joueur, dessiner le déplacement),
// avec temps de décision et répétition espacée des erreurs.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Court } from "../components/Court";
import { Icon } from "../components/Icon";
import { BackButton, Notice, Spinner, Stat } from "../components/ui";
import { useApp } from "../state/app";
import { supabase } from "../lib/supabase";
import { judgeTrace, resolve, type Pt } from "../lib/practice";
import {
  LEVEL_LABEL, currentLevel, nextBox, pickSession, startLevel, summarize, weakThemes, loadSituations,
  type Answer, type Progress, type Situation,
} from "../lib/reading";
import { num } from "../lib/format";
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
  const [reactive, setReactive] = useState(0); // 0 = fermé ; chaque lancement a son numéro pour repartir de zéro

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
  if (reactive) return <ReactiveGame key={reactive} position={profile?.position ?? null} startLevel={start} onExit={() => setReactive(0)} onAgain={() => setReactive((n) => n + 1)} />;
  if (session && answers.length < session.length) {
    return <Play session={session} userId={profile!.id} progress={progress} onAnswer={(a) => setAnswers((l) => [...l, a])} onQuit={() => { setSession(null); setAnswers([]); void refresh(); }} />;
  }
  if (session) {
    return <Done session={session} answers={answers} prevMedian={prevMedian}
      onAgain={async () => { await refresh(); begin(10); }}
      onClose={() => { setSession(null); setAnswers([]); void refresh(); }} />;
  }
  return <Intro bank={bank} progress={progress} level={level} me={me} matchDate={nextMatch?.date} onStart={begin} onReactive={() => setReactive((n) => n + 1)} />;
}

const POSITION_LABEL: Record<string, string> = { meneur: "Meneur", arriere: "Arrière", ailier: "Ailier", ailier_fort: "Ailier fort", pivot: "Pivot" };
const PRIORITY_LABEL: Record<string, string> = { shoot_ext: "tir extérieur", mi_distance: "mi-distance", lancers: "lancers", defense: "défense", vitesse: "vitesse", detente: "détente", finition: "finition" };

function Intro({ bank, progress, level, me, matchDate, onStart, onReactive }: { bank: Situation[]; progress: Progress[]; level: ReturnType<typeof currentLevel>; me: { position: string | null; priorities: string[] }; matchDate?: string; onStart: (n: number) => void; onReactive: () => void }) {
  const focus = me.priorities.filter((p) => PRIORITY_LABEL[p]).slice(0, 2).map((p) => PRIORITY_LABEL[p]);
  const seen = progress.reduce((n, p) => n + p.seen, 0), right = progress.reduce((n, p) => n + p.correct, 0);
  const mastered = progress.filter((p) => p.box >= 3).length;
  const weak = weakThemes(bank, progress);
  const dueNow = progress.filter((p) => Date.parse(p.last_at) + [0, 1, 3, 7, 14][Math.min(p.box, 4)] * 86400000 <= Date.now()).length;
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 140 }}>
      <div className="hdr"><BackButton /><h1 className="t" style={{ fontSize: 22 }}>Lecture de jeu</h1></div>
      <p className="lead" style={{ marginTop: 12 }}>Un joueur qui lit vite le jeu joue plus juste. Deux entraînements : des <b>situations réactives</b> où tu as le ballon, la défense bouge à chaque action et un chrono tourne ; et des <b>questions de leçons</b> sur terrain.</p>
      {matchDate ? (
        <div className="pb-glass acc-match" style={{ marginTop: 12, padding: "12px 16px" }}>
          <span className="lbl">Avant ton match</span>
          <p className="pb-muted" style={{ margin: "6px 0 10px", fontSize: 14 }}>Cinq situations pour te mettre dans le jeu, sans te fatiguer.</p>
          <button className="pb-btn lg block" onClick={() => onStart(5)}>Séance express de 5</button>
        </div>
      ) : null}
      <div className="pb-glass acc-primary" style={{ marginTop: 12, padding: 16 }}>
        <span className="lbl">Ton niveau</span>
        <h2 className="s" style={{ margin: "6px 0 4px" }}>{LEVEL_LABEL[level]}</h2>
        <p className="pb-muted" style={{ margin: 0, fontSize: 14 }}>Tu passes au niveau suivant quand tu réussis 75 % des situations du niveau d'avant.</p>
        {me.position ? <p style={{ margin: "10px 0 0", fontSize: 14 }}>Séances réglées pour un <b>{(POSITION_LABEL[me.position] ?? me.position).toLowerCase()}</b>{focus.length ? <> qui travaille son <b>{focus.join(" et son ")}</b></> : null} : les situations de ton poste et de tes objectifs reviennent plus souvent.</p> : null}
      </div>
      <div className="grid2 fill-last" style={{ marginTop: 12 }}>
        <Stat k="Situations jouées" v={String(seen)} />
        <Stat k="Réussite" v={seen ? String(Math.round((right / seen) * 100)) : "—"} unit={seen ? "%" : undefined} />
        <Stat k="Maîtrisées" v={String(mastered)} unit={`/ ${bank.length}`} />
        <Stat k="À revoir" v={String(dueNow)} />
      </div>
      {weak.length ? (
        <div className="pb-glass acc-basket" style={{ marginTop: 12, padding: "12px 16px" }}>
          <span className="lbl">À travailler</span>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 14, display: "grid", gap: 4 }}>{weak.map((w) => <li key={w.theme}>{w.theme} · {w.pct} % de réussite</li>)}</ul>
        </div>
      ) : null}
      <p className="pb-subtle" style={{ fontSize: 12, marginTop: 14 }}>Les situations que tu rates reviennent 1, 3, 7 puis 14 jours plus tard : c'est la répétition espacée, la méthode qui fixe le mieux ce qu'on apprend. Ton temps de décision est mesuré à chaque réponse.</p>
      <div className="bottom-action" style={{ display: "grid", gap: 10 }}>
        <button className="pb-btn primary lg block" onClick={onReactive}><Icon name="play" size="sm" />Situations réactives (terrain animé)</button>
        <button className="pb-btn lg block" onClick={() => onStart(10)}>Questions de leçons · 10 situations</button>
        <Link to="/dessin" className="pb-btn lg block">Tableau animé : dessine, la défense réagit</Link>
      </div>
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
      <div className="hdr"><button className="pb-icon-btn sm" aria-label="Quitter la séance" onClick={onQuit}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 18 }}>Situation {i + 1} sur {session.length}</h1></div>
      <div className="pb-glass acc-primary" style={{ marginTop: 14, padding: "14px 14px 16px", display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <span className="pb-subtle" style={{ fontSize: 12 }}>{s.theme} · {LEVEL_LABEL[s.level]}</span>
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
                      borderColor: good ? "#2ecc71" : bad ? "#ff5c5c" : undefined, background: good ? "rgba(46,204,113,.15)" : bad ? "rgba(255,92,92,.15)" : undefined }}>{o}</button>
                );
              })}
            </div>
          </>
        ) : null}
        {ex.type === "joueur" ? (
          <>
            <Court scene={ex.scene} pick={{ value: verdict ? String(verdict.picked) : null, locked: Boolean(verdict), onPick: (id) => answer(id === ex.reponse, id) }} marks={marks} />
            {!verdict ? <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>Touche le joueur de ton choix.</p> : null}
          </>
        ) : null}
        {ex.type === "trace" ? (
          <>
            <Court scene={ex.scene} solution={verdict ? solution : undefined}
              drawing={{ path, onChange: (p) => { setPath(p); setBadStart(false); }, locked: Boolean(verdict), onBadStart: () => setBadStart(true) }} />
            {!verdict ? (
              <>
                <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>{badStart ? "Pose ton doigt sur ton joueur (le violet) puis glisse." : "Pose ton doigt sur ton joueur (le violet) et dessine son déplacement."}</p>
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
            {s.poste ? <div className="pb-glass inset" style={{ padding: "10px 12px", borderRadius: 14 }}><span className="lbl">Pour ton poste</span><p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: "20px" }}>{s.poste}</p></div> : null}
            <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>Décision en {sec(verdict.ms)} s{progress.find((p) => p.ex_key === s.key)?.best_ms ? ` · ton record : ${sec(progress.find((p) => p.ex_key === s.key)!.best_ms)} s` : ""}{!verdict.ok ? " · cette situation reviendra bientôt" : ""}.</p>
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
      <div className="hdr"><button className="pb-icon-btn sm" aria-label="Fermer" onClick={onClose}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 20 }}>Bilan de la séance</h1></div>
      <div className="pb-glass acc-success" style={{ marginTop: 14, padding: 18, textAlign: "center" }}>
        <div className="pb-num" style={{ fontSize: 40, fontWeight: 800 }}>{r.ok} / {r.total}</div>
        <p className="pb-muted" style={{ margin: "6px 0 0" }}>{r.pct >= 90 ? "Excellente lecture." : r.pct >= 70 ? "Bonne lecture : les erreurs reviennent bientôt." : "Les erreurs d'aujourd'hui sont celles qui te font progresser."}</p>
      </div>
      <div className="grid2 fill-last" style={{ marginTop: 12 }}>
        <Stat k="Décision médiane" v={sec(r.medianMs)} unit="s" />
        <Stat k="Séance précédente" v={sec(prevMedian)} unit={prevMedian != null ? "s" : undefined} />
      </div>
      {faster != null ? <p className="pb-subtle" style={{ fontSize: 13, margin: "8px 4px 0" }}>{faster ? "Tu décides plus vite que la dernière fois." : "Un peu plus lent que la dernière fois : la précision d'abord, la vitesse suit."}</p> : null}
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
