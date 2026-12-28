// Situations réactives : une possession sur le terrain animé. Tu as le ballon ; tu décides (tir, drive, passe, ressortir)
// avant la fin du chrono. Le terrain s'anime, la défense réagit, et la possession continue avec le nouveau porteur.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Court } from "../components/Court";
import { Icon } from "../components/Icon";
import { Notice, Stat } from "../components/ui";
import { supabase } from "../lib/supabase";
import { num } from "../lib/format";
import { resolve } from "../lib/practice";
import { makeAnimation } from "../lib/animate";
import { POSITION_NUM, SHOT_CLOCK, generate, options as optionsOf, play, quality, recognize, tapAction, type Frame, type Niveau, type Option, type Played, type Possession } from "../lib/possession";
import type { Pt, Scene } from "../lib/practice";

const LEN = 10;
const KEY = "pb-reactive";
const ORDER: Niveau[] = ["debutant", "intermediaire", "pro"];
const LABEL: Record<Niveau, string> = { debutant: "Débutant", intermediaire: "Intermédiaire", pro: "Pro" };

/** Niveau mémorisé : on monte après deux séances à 80 % de bonnes décisions, on redescend sous 45 %. */
function readLevel(start: Niveau): { level: Niveau; good: number } {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (v && ORDER.includes(v.level)) return { level: v.level, good: Number(v.good) || 0 }; } catch { /* rien d'enregistré */ }
  return { level: start, good: 0 };
}
function saveLevel(cur: { level: Niveau; good: number }, pct: number): { level: Niveau; good: number } {
  let { level, good } = cur;
  if (pct >= 80) good++; else if (pct < 45) { good = 0; level = ORDER[Math.max(0, ORDER.indexOf(level) - 1)]; } else good = 0;
  if (good >= 2 && level !== "pro") { level = ORDER[ORDER.indexOf(level) + 1]; good = 0; }
  try { localStorage.setItem(KEY, JSON.stringify({ level, good })); } catch { /* stockage refusé : sans gravité */ }
  return { level, good };
}

interface Rep { q: number; ms: number | null; kind: string }
const pts = (o: Option) => `${num(o.ev, 2)} pt`;

export function ReactiveGame({ position, startLevel, onExit, onAgain }: { position: string | null; startLevel: Niveau; onExit: () => void; onAgain: () => void }) {
  const toiNum = POSITION_NUM[position ?? "arriere"] ?? 2;
  const [lvl] = useState(() => readLevel(startLevel));
  const [poss, setPoss] = useState<Possession>(() => generate(Math.random, lvl.level, toiNum));
  const [scene, setScene] = useState<Scene>(poss.scene);
  const [options, setOptions] = useState<Option[]>(() => optionsOf(poss));
  const [phase, setPhase] = useState<"choose" | "reveal">("choose");
  const [picked, setPicked] = useState<Option | null>(null);
  const [played, setPlayed] = useState<Played | null>(null);
  const [shown, setShown] = useState<Frame[]>([]); // images déjà jouées de la décision en cours
  const [reps, setReps] = useState<Rep[]>([]);
  const [left, setLeft] = useState(SHOT_CLOCK[lvl.level]);
  const [done, setDone] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const t0 = useRef(performance.now());
  const clock = SHOT_CLOCK[lvl.level];
  const finished = useRef(false);
  const [ball, setBall] = useState<Pt | null>(null);
  const [moving, setMoving] = useState(false);
  const raf = useRef(0);
  const runId = useRef(0);
  useEffect(() => () => { runId.current++; cancelAnimationFrame(raf.current); }, []);
  const onBall = poss.scene.attaque.find((u) => u.balle)?.id === poss.toi;

  const show = useCallback((p: Possession) => {
    runId.current++; cancelAnimationFrame(raf.current); setMoving(false); setBall(null);
    setPoss(p); setScene(p.scene); setOptions(optionsOf(p)); setPhase("choose"); setPicked(null); setPlayed(null); setShown([]);
    setLeft(SHOT_CLOCK[lvl.level]); t0.current = performance.now();
  }, [lvl.level]);

  // Chrono de possession : à zéro, le ballon est perdu (décision comptée à 0)
  useEffect(() => {
    if (phase !== "choose" || done) return;
    const id = window.setInterval(() => {
      const rest = clock - (performance.now() - t0.current) / 1000;
      if (rest <= 0) { window.clearInterval(id); choose(null); } else setLeft(rest);
    }, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, poss, done]);

  function choose(opt: Option | null) {
    if (phase !== "choose") return;
    const ms = opt ? Math.round(performance.now() - t0.current) : null;
    setPicked(opt);
    setReps((l) => [...l, { q: quality(opt, options), ms, kind: opt?.kind ?? "temps" }]);
    setPhase("reveal");
    if (!opt) { setPlayed({ frames: [], next: null, fin: { texte: "Chrono écoulé : ballon perdu.", ev: 0 } }); return; }
    const r = play(poss, opt);
    setPlayed(r);
    void playFrames(r.frames, scene);
  }

  /** Le terrain s'anime image par image : chaque joueur court à sa vitesse, la défense réagit avec du retard, le ballon voyage en vol. */
  async function playFrames(frames: Frame[], from: Scene) {
    const id = ++runId.current;
    let prev = from;
    setMoving(true);
    for (const f of frames) {
      if (id !== runId.current) return;
      setShown((l) => [...l, f]);
      const anim = makeAnimation(prev, f.scene, f.tir);
      await new Promise<void>((done) => {
        const t0 = performance.now();
        const step = (now: number) => {
          if (id !== runId.current) return done();
          const k = Math.min(1, (now - t0) / (anim.duration * 1000));
          const cur = anim.at(k);
          setScene({ ...cur.scene, fleches: f.scene.fleches, etiquettes: [] });
          setBall(cur.ball);
          if (k < 1) raf.current = requestAnimationFrame(step); else done();
        };
        raf.current = requestAnimationFrame(step);
      });
      if (id !== runId.current) return;
      setScene({ ...f.scene }); setBall(null); prev = f.scene;
      await new Promise((r) => setTimeout(r, 500));
    }
    if (id === runId.current) setMoving(false);
  }

  const goOn = () => {
    if (reps.length >= LEN) { setDone(true); return; }
    show(played?.next ?? generate(Math.random, lvl.level, toiNum));
  };

  // Tu dessines ton action au doigt : vers un coéquipier = passe, vers le panier = drive, un appui sur ton joueur = tir (ou rester)
  const onStroke = (pts: Pt[]) => {
    if (phase !== "choose") return;
    const o = recognize(poss, pts, options);
    if (o) { setHint(null); choose(o); } else setHint(onBall ? "Je n'ai pas compris ton tracé : pars de ton joueur et finis sur un coéquipier (passe), au cercle (tir) ou juste avant (drive)." : "Je n'ai pas compris ton tracé : pars de ton joueur et finis près du panier (coupe), à l'extérieur (s'écarter) ou sur le porteur (écran).");
  };
  const onTap = (at: Pt) => {
    if (phase !== "choose") return;
    const o = tapAction(poss, at, options);
    if (o) { setHint(null); choose(o); }
  };

  const summary = useMemo(() => {
    const avg = reps.length ? Math.round((reps.reduce((n, r) => n + r.q, 0) / reps.length) * 100) : 0;
    const ms = reps.map((r) => r.ms).filter((m): m is number => m != null).sort((a, b) => a - b);
    return { avg, good: reps.filter((r) => r.q >= 0.9).length, median: ms.length ? ms[Math.floor(ms.length / 2)] : null, timeouts: reps.filter((r) => r.kind === "temps").length };
  }, [reps]);
  useEffect(() => {
    if (!done || finished.current) return;
    finished.current = true;
    saveLevel(lvl, summary.avg);
    void supabase.from("measurements").insert({ kind: "reactive_pct", value: summary.avg, source: "manual" });
  }, [done, lvl, summary.avg]);

  const best = options[0];
  const animating = phase === "reveal" && (moving || (played != null && shown.length < played.frames.length));
  // Le meilleur choix est tracé en vert après la décision, pour comparer avec ce que tu as joué
  const bestPath = useMemo(() => {
    if (phase !== "reveal" || animating || picked?.id === best.id) return undefined;
    const a = play(poss, best, () => 0.5).frames[0]?.scene.fleches?.find((f) => f.type === "passe" || f.type === "dribble" || f.type === "coupe");
    return a ? [resolve(a.de), resolve(a.vers)] : undefined;
  }, [phase, animating, best, picked, poss]);

  if (done) {
    const after = readLevel(lvl.level);
    return (
      <main className="pb-page screen no-nav" style={{ paddingBottom: 150 }}>
        <div className="hdr"><button className="pb-icon-btn sm" aria-label="Fermer" onClick={onExit}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 20 }}>Bilan de la séance</h1></div>
        <div className="pb-glass acc-success" style={{ marginTop: 14, padding: 18, textAlign: "center" }}>
          <div className="pb-num" style={{ fontSize: 40, fontWeight: 800 }}>{summary.avg} %</div>
          <p className="pb-muted" style={{ margin: "6px 0 0" }}>de bonnes décisions · {summary.good} sur {reps.length} au top</p>
        </div>
        <div className="grid2 fill-last" style={{ marginTop: 12 }}>
          <Stat k="Décision médiane" v={summary.median != null ? num(summary.median / 1000, 1) : "—"} unit={summary.median != null ? "s" : undefined} />
          <Stat k="Niveau" v={LABEL[after.level]} />
        </div>
        {summary.timeouts ? <div style={{ marginTop: 12 }}><Notice tone="error">{summary.timeouts} fois, le chrono est tombé à zéro : décide plus tôt, un ballon gardé trop longtemps est un ballon perdu.</Notice></div> : null}
        {after.level !== lvl.level ? <div style={{ marginTop: 12 }}><Notice tone="ok">{ORDER.indexOf(after.level) > ORDER.indexOf(lvl.level) ? `Niveau supérieur : ${LABEL[after.level]}. Le chrono raccourcit et la défense devient plus subtile.` : `Retour au niveau ${LABEL[after.level]} pour consolider.`}</Notice></div> : null}
        <div className="bottom-action" style={{ display: "grid", gap: 10 }}>
          <button className="pb-btn primary lg block" onClick={onAgain}>Une autre séance</button>
          <button className="pb-btn lg block" onClick={onExit}>Retour</button>
        </div>
      </main>
    );
  }

  const chosen = picked ? options.find((o) => o.id === picked.id) : null;
  const qLast = reps.at(-1)?.q ?? 0;
  const titre = phase === "choose"
    ? (poss.step === 0 ? (onBall ? "Tu as le ballon (violet). Que fais-tu ?" : "Tu n'as pas le ballon (tu es en violet). Que fais-tu ?") : onBall ? "Le ballon revient vers toi. Que fais-tu ?" : "Tu es toujours sans ballon : la défense a bougé. Que fais-tu ?")
    : picked ? `Tu as choisi : ${picked.label.toLowerCase()}.` : "Chrono écoulé : ballon perdu.";
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 170 }}>
      <div className="hdr"><button className="pb-icon-btn sm" aria-label="Quitter" onClick={onExit}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 18 }}>Décision {Math.min(reps.length + (phase === "choose" ? 1 : 0), LEN)} sur {LEN}{poss.step ? ` · possession, action ${poss.step + 1}` : ""}</h1></div>
      <div className="pb-glass acc-primary" style={{ marginTop: 12, padding: "14px 14px 16px", display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <p style={{ margin: 0, fontSize: 15, lineHeight: "22px", fontWeight: 600 }}>{titre}</p>
        {phase === "choose" ? (
          <div role="progressbar" aria-label="Chrono de possession" aria-valuemin={0} aria-valuemax={clock} aria-valuenow={Math.ceil(left)} style={{ height: 8, borderRadius: 4, background: "rgba(255,255,255,.1)", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${(left / clock) * 100}%`, background: left < clock * 0.3 ? "#ff5c5c" : "var(--primary-bright)", transition: "width .1s linear" }} />
          </div>
        ) : null}
        <Court scene={scene} stepKey={`${reps.length}-${phase}-${shown.length}`} explain={false} solution={bestPath} ballAt={ball ?? undefined} sansTransition={moving}
          onStroke={phase === "choose" ? onStroke : undefined} onTap={phase === "choose" ? onTap : undefined} />
        {phase === "choose" ? (
          <>
            <p className="pb-subtle" style={{ margin: 0, fontSize: 13, lineHeight: "19px" }}>
              {onBall ? "Dessine ton action au doigt, en partant de ton joueur : vers un coéquipier = passe, jusqu'au cercle = tir (un simple appui sur ton joueur aussi), vers le panier en t'arrêtant avant = drive, vers l'arrière = ressortir. D'un grand vers toi = écran." : "Dessine ton mouvement au doigt, en partant de ton joueur : vers le panier = coupe, vers l'extérieur = t'écarter, vers le porteur = écran pour lui. Un appui sur ton joueur = rester."}
            </p>
            {hint ? <Notice tone="error">{hint}</Notice> : null}
            <details>
              <summary className="pb-muted" style={{ fontSize: 13, cursor: "pointer" }}>Ou choisis dans la liste</summary>
              <div style={{ display: "grid", gap: 8, marginTop: 8 }} role="group" aria-label="Actions">
                {options.filter((o) => o.kind !== "passe").map((o) => <button key={o.id} className="pb-btn" style={{ justifyContent: "flex-start", textAlign: "left", height: "auto", minHeight: 44, padding: "8px 14px", whiteSpace: "normal" }} onClick={() => choose(o)}>{o.label}</button>)}
                {options.filter((o) => o.kind === "passe").map((o) => <button key={o.id} className="pb-btn" style={{ justifyContent: "flex-start", height: "auto", minHeight: 44, padding: "8px 14px" }} onClick={() => choose(o)}>{o.label}</button>)}
              </div>
            </details>
          </>
        ) : (
          <>
            {shown.map((f, i) => <p key={i} className="pb-subtle" style={{ margin: 0, fontSize: 13, lineHeight: "19px" }}><b>{i + 1}.</b> {f.texte}</p>)}
            {animating ? <p className="pb-muted" style={{ margin: 0, fontSize: 13 }} aria-live="polite">Le jeu se déroule…</p> : (
              <>
                {played?.fin ? <Notice tone="info"><strong>Fin de la possession. </strong>{played.fin.texte}{played.fin.ev > 0 ? ` Elle valait environ ${num(played.fin.ev, 2)} point.` : ""}</Notice> : null}
                <Notice tone={qLast >= 0.9 ? "ok" : qLast >= 0.6 ? "info" : "error"}>
                  <strong>{!picked ? "Trop lent. " : qLast >= 0.9 ? "Excellente décision. " : qLast >= 0.6 ? "Correct, mais il y avait mieux. " : "Pas la meilleure option. "}</strong>
                  {best.kind === "reset" || best.kind === "rester" ? best.why : `Meilleur choix : ${best.label.toLowerCase()} (${pts(best)} attendu). ${best.why}`}
                </Notice>
                {bestPath ? <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>En vert : le meilleur choix.</p> : null}
                {picked && chosen && chosen.id !== best.id ? <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>Ton choix : {chosen.label.toLowerCase()} ({pts(chosen)}). {chosen.why}</p> : null}
                <div style={{ display: "grid", gap: 6 }} aria-label="Points attendus par option">
                  {options.slice(0, 5).map((o) => (
                    <div key={o.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, alignItems: "center", fontSize: 13 }}>
                      <div>
                        <div className="row between"><span>{o.label}{o.id === best.id ? " · meilleur" : ""}{picked?.id === o.id ? " · ton choix" : ""}</span></div>
                        <div className="nu-bar"><span style={{ width: `${Math.min(100, (o.ev / 1.2) * 100)}%`, background: o.id === best.id ? "var(--success)" : picked?.id === o.id ? "var(--primary-bright)" : "rgba(255,255,255,.35)" }} /></div>
                      </div>
                      <b className="pb-num">{num(o.ev, 2)}</b>
                    </div>
                  ))}
                </div>
                <p className="pb-subtle" style={{ margin: 0, fontSize: 12 }}>« Points attendus » : réussite probable × valeur du tir, en comptant la réaction de la défense.</p>
              </>
            )}
          </>
        )}
      </div>
      {phase === "reveal" && !animating ? <div className="bottom-action"><button className="pb-btn primary lg block" onClick={goOn}>{reps.length >= LEN ? "Voir mon bilan" : played?.next ? "Continuer la possession" : "Situation suivante"}</button></div> : null}
    </main>
  );
}
