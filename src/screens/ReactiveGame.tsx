// Situations réactives : une possession sur le terrain animé. Tu as le ballon ; tu décides (tir, drive, passe, ressortir)
// avant la fin du chrono. Le terrain s'anime, la défense réagit, et la possession continue avec le nouveau porteur.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Court } from "../components/Court";
import { Icon } from "../components/Icon";
import { Notice, Stat } from "../components/ui";
import { supabase } from "../lib/supabase";
import { num } from "../lib/format";
import { resolve } from "../lib/practice";
import { POSITION_NUM, SHOT_CLOCK, evaluate, generate, play, quality, type Niveau, type Option, type Possession } from "../lib/possession";
import type { Scene } from "../lib/practice";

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
  const [options, setOptions] = useState<Option[]>(() => evaluate(poss.scene, poss.toi));
  const [phase, setPhase] = useState<"choose" | "reveal">("choose");
  const [picked, setPicked] = useState<Option | null>(null);
  const [next, setNext] = useState<Possession | null>(null);
  const [reps, setReps] = useState<Rep[]>([]);
  const [left, setLeft] = useState(SHOT_CLOCK[lvl.level]);
  const [done, setDone] = useState(false);
  const t0 = useRef(performance.now());
  const clock = SHOT_CLOCK[lvl.level];
  const finished = useRef(false);

  const show = useCallback((p: Possession) => {
    setPoss(p); setScene(p.scene); setOptions(evaluate(p.scene, p.toi)); setPhase("choose"); setPicked(null); setNext(null);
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
    if (opt) {
      const r = play(poss, opt);
      // Le terrain bouge : joueurs et défense glissent vers leurs nouvelles places
      setScene({ ...r.after, fleches: r.arrow ? [r.arrow] : [] });
      setNext(r.next);
    }
  }

  const goOn = () => {
    if (reps.length >= LEN) { setDone(true); return; }
    // Passe jouée : la possession continue avec le nouveau porteur ; sinon, nouvelle situation
    show(next && picked?.kind === "passe" ? next : generate(Math.random, lvl.level, toiNum));
  };

  const onPick = (id: string) => {
    if (phase !== "choose") return;
    if (id === poss.toi) return choose(options.find((o) => o.kind === "tir")!);
    const o = options.find((x) => x.target === id);
    if (o) choose(o);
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

  const best = options[0];
  // Après la décision, la meilleure option est tracée en vert pour comparer avec ce que tu as joué
  const bestPath = useMemo(() => {
    if (phase !== "reveal" || best.kind === "tir" || best.kind === "reset" || picked?.id === best.id) return undefined;
    const a = play(poss, best).arrow;
    return a ? [resolve(a.de), resolve(a.vers)] : undefined;
  }, [phase, best, picked, poss]);
  const chosen = picked ? options.find((o) => o.id === picked.id) : null;
  const qLast = reps.at(-1)?.q ?? 0;
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 170 }}>
      <div className="hdr"><button className="pb-icon-btn sm" aria-label="Quitter" onClick={onExit}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 18 }}>Décision {Math.min(reps.length + (phase === "choose" ? 1 : 0), LEN)} sur {LEN}</h1></div>
      <div className="pb-glass acc-primary" style={{ marginTop: 12, padding: "14px 14px 16px", display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }}>
        <p style={{ margin: 0, fontSize: 15, lineHeight: "22px", fontWeight: 600 }}>
          {phase === "choose" ? (poss.step === 0 ? "Tu as le ballon (violet). Que fais-tu ?" : "La défense a bougé : tu as le ballon. Que fais-tu ?") : picked ? `Tu as choisi : ${picked.label.toLowerCase()}.` : "Chrono écoulé : ballon perdu."}
        </p>
        {phase === "choose" ? (
          <div role="progressbar" aria-label="Chrono de possession" aria-valuemin={0} aria-valuemax={clock} aria-valuenow={Math.ceil(left)} style={{ height: 8, borderRadius: 4, background: "rgba(255,255,255,.1)", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${(left / clock) * 100}%`, background: left < clock * 0.3 ? "#ff5c5c" : "var(--primary-bright)", transition: "width .1s linear" }} />
          </div>
        ) : null}
        <Court scene={scene} stepKey={`${reps.length}-${phase}`} explain={false} solution={bestPath}
          pick={{ value: picked?.target ?? (picked?.kind === "tir" ? poss.toi : null), locked: phase !== "choose", onPick }} />
        {phase === "choose" ? (
          <>
            <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>Touche un coéquipier pour lui passer le ballon, ou choisis :</p>
            <div className="grid2">
              <button className="pb-btn lg" onClick={() => choose(options.find((o) => o.kind === "tir")!)}>Tirer</button>
              <button className="pb-btn lg" onClick={() => choose(options.find((o) => o.kind === "drive")!)}>Driver</button>
            </div>
            <button className="pb-btn ghost" onClick={() => choose(options.find((o) => o.kind === "reset")!)}>Ressortir le ballon</button>
          </>
        ) : (
          <>
            <Notice tone={qLast >= 0.9 ? "ok" : qLast >= 0.6 ? "info" : "error"}>
              <strong>{!picked ? "Trop lent. " : qLast >= 0.9 ? "Excellente décision. " : qLast >= 0.6 ? "Correct, mais il y avait mieux. " : "Pas la meilleure option. "}</strong>
              {best.kind === "reset" ? best.why : `Meilleur choix : ${best.label.toLowerCase()} (${pts(best)} attendu). ${best.why}`}
            </Notice>
            {bestPath ? <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>En vert : le meilleur choix.</p> : null}
            {picked && chosen && chosen.id !== best.id ? <p className="pb-subtle" style={{ margin: 0, fontSize: 13 }}>Ton choix : {chosen.label.toLowerCase()} ({pts(chosen)}). {chosen.why}</p> : null}
            <div style={{ display: "grid", gap: 6 }} aria-label="Points attendus par option">
              {options.slice(0, 4).map((o) => (
                <div key={o.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, alignItems: "center", fontSize: 13 }}>
                  <div>
                    <div className="row between"><span>{o.label}{o.id === best.id ? " · meilleur" : ""}{picked?.id === o.id ? " · ton choix" : ""}</span></div>
                    <div className="nu-bar"><span style={{ width: `${Math.min(100, (o.ev / 1.2) * 100)}%`, background: o.id === best.id ? "var(--success)" : picked?.id === o.id ? "var(--primary-bright)" : "rgba(255,255,255,.35)" }} /></div>
                  </div>
                  <b className="pb-num">{num(o.ev, 2)}</b>
                </div>
              ))}
            </div>
            <p className="pb-subtle" style={{ margin: 0, fontSize: 12 }}>« Points attendus » : réussite probable × valeur du tir. {picked?.kind === "passe" && next ? "La possession continue avec le receveur." : ""}</p>
          </>
        )}
      </div>
      {phase === "reveal" ? <div className="bottom-action"><button className="pb-btn primary lg block" onClick={goOn}>{reps.length >= LEN ? "Voir mon bilan" : picked?.kind === "passe" && next ? "Continuer la possession" : "Situation suivante"}</button></div> : null}
    </main>
  );
}
