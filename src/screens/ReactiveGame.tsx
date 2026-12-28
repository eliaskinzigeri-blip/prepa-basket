// Jeu libre : tu diriges toute l'attaque au doigt, la défense réagit en continu. Rien n'interrompt la possession ;
// un seul verdict, à la fin, sur la qualité du tir obtenu.
import { useEffect, useRef, useState } from "react";
import { LiveCourt } from "../components/LiveCourt";
import { Icon } from "../components/Icon";
import { Stat } from "../components/ui";
import { supabase } from "../lib/supabase";
import { REGLAGES, avancer, note, nouveauJeu, toucher, tracer, verdict, type Jeu, type Niveau } from "../lib/sim";

const LEN = 8;
const KEY = "pb-reactive";
const ORDER: Niveau[] = ["debutant", "intermediaire", "pro"];
const LABEL: Record<Niveau, string> = { debutant: "Débutant", intermediaire: "Intermédiaire", pro: "Pro" };
const NUMERO: Record<string, string> = { meneur: "1", arriere: "2", ailier: "3", ailier_fort: "4", pivot: "5" };

/** Niveau mémorisé : on monte après deux séances à 75 de moyenne, on redescend sous 35. */
function readLevel(start: Niveau): { level: Niveau; good: number } {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (v && ORDER.includes(v.level)) return { level: v.level, good: Number(v.good) || 0 }; } catch { /* rien d'enregistré */ }
  return { level: start, good: 0 };
}
function saveLevel(cur: { level: Niveau; good: number }, moyenne: number) {
  let { level, good } = cur;
  if (moyenne >= 75) good++; else { good = 0; if (moyenne < 35) level = ORDER[Math.max(0, ORDER.indexOf(level) - 1)]; }
  if (good >= 2 && level !== "pro") { level = ORDER[ORDER.indexOf(level) + 1]; good = 0; }
  try { localStorage.setItem(KEY, JSON.stringify({ level, good })); } catch { /* stockage refusé : sans gravité */ }
}
const copie = (j: Jeu): Jeu => JSON.parse(JSON.stringify(j)) as Jeu;

export function ReactiveGame({ position, startLevel, onExit, onAgain }: { position: string | null; startLevel: Niveau; onExit: () => void; onAgain: () => void }) {
  const [lvl] = useState(() => readLevel(startLevel));
  const neuf = () => nouveauJeu(lvl.level, Math.random, NUMERO[position ?? "arriere"] ?? "2");
  const [depart, setDepart] = useState<Jeu>(neuf);
  const jeu = useRef<Jeu>(copie(depart));
  const [, image] = useState(0);
  const [lance, setLance] = useState(false); // le chrono part à ta première action
  const [notes, setNotes] = useState<number[]>([]);
  const [rejoue, setRejoue] = useState(false);
  const [bilan, setBilan] = useState(false);
  const ralenti = useRef(false);
  const enregistre = useRef(false);
  const j = jeu.current;
  const fini = !!j.fin && !j.vol;

  // Boucle de jeu : au ralenti pendant que tu dessines
  useEffect(() => {
    if (!lance || bilan) return;
    let id = 0, avant = performance.now(), fin = 0;
    const tour = (t: number) => {
      const dt = Math.min(0.05, (t - avant) / 1000); avant = t;
      avancer(jeu.current, dt * (ralenti.current ? 0.3 : 1));
      image((n) => n + 1);
      if (jeu.current.fin && !jeu.current.vol) fin += dt;
      if (fin < 1.5) id = requestAnimationFrame(tour); // laisse finir les annonces, puis s'arrête
    };
    id = requestAnimationFrame(tour);
    return () => cancelAnimationFrame(id);
  }, [lance, bilan, depart, rejoue]);

  // La première tentative compte, « Rejouer » sert à s'entraîner
  useEffect(() => { if (fini && !rejoue && j.fin) { const n = note(j.fin); setNotes((l) => [...l, n]); } }, [fini, rejoue, depart]); // eslint-disable-line react-hooks/exhaustive-deps

  const moyenne = notes.length ? Math.round(notes.reduce((a, b) => a + b, 0) / notes.length) : 0;
  useEffect(() => {
    if (!bilan || enregistre.current) return;
    enregistre.current = true;
    saveLevel(lvl, moyenne);
    void supabase.from("measurements").insert({ kind: "reactive_pct", value: moyenne, source: "manual" });
  }, [bilan, lvl, moyenne]);

  const recommencer = () => { jeu.current = copie(depart); setLance(false); setRejoue((r) => r || fini); image((n) => n + 1); };
  const suivante = () => {
    if (notes.length >= LEN) { setBilan(true); return; }
    let d = neuf(); for (let k = 0; k < 6 && d.titre === depart.titre; k++) d = neuf();
    jeu.current = copie(d); setDepart(d); setLance(false); setRejoue(false);
  };

  if (bilan) {
    const apres = readLevel(lvl.level).level, monte = ORDER.indexOf(apres) - ORDER.indexOf(lvl.level);
    return (
      <main className="pb-page screen no-nav" style={{ paddingBottom: 150 }}>
        <div className="hdr"><button className="pb-icon-btn sm" aria-label="Fermer" onClick={onExit}><Icon name="x" /></button><h1 className="t" style={{ fontSize: 20 }}>Bilan</h1></div>
        <div className="pb-glass acc-success" style={{ marginTop: 14, padding: 18, textAlign: "center" }}>
          <div className="pb-num" style={{ fontSize: 40, fontWeight: 800 }}>{moyenne}<small style={{ fontSize: 18 }}> / 100</small></div>
          <p className="pb-muted" style={{ margin: "6px 0 0" }}>qualité moyenne de tes tirs</p>
        </div>
        <div className="grid2" style={{ marginTop: 12 }}>
          <Stat k="Bons tirs" v={String(notes.filter((n) => n >= 65).length)} unit={`/ ${notes.length}`} />
          <Stat k="Niveau" v={LABEL[apres]} />
        </div>
        {monte ? <p className="pb-muted" style={{ fontSize: 14, marginTop: 12 }}>{monte > 0 ? "Niveau supérieur : la défense réagit plus vite." : "On redescend d'un niveau : la défense te laissera un peu plus de temps."}</p> : null}
        <div className="bottom-action" style={{ display: "grid", gap: 10 }}>
          <button className="pb-btn primary lg block" onClick={onAgain}>Une autre séance</button>
          <button className="pb-btn lg block" onClick={onExit}>Retour</button>
        </div>
      </main>
    );
  }

  const v = fini && j.fin ? verdict(j.fin) : null;
  const part = j.reste / REGLAGES[j.niveau].chrono;
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 24 }}>
      <div className="hdr">
        <button className="pb-icon-btn sm" aria-label="Quitter" onClick={onExit}><Icon name="x" /></button>
        <h1 className="t" style={{ fontSize: 18, flex: 1 }}>{j.titre}</h1>
        <span className="pb-muted pb-num" style={{ fontSize: 14 }}>{Math.min(LEN, notes.length + (fini || rejoue ? 0 : 1))}/{LEN}</span>
      </div>
      <div role="progressbar" aria-label="Chrono de possession" aria-valuemin={0} aria-valuemax={REGLAGES[j.niveau].chrono} aria-valuenow={Math.ceil(j.reste)} style={{ height: 6, borderRadius: 3, margin: "14px 0 8px", background: "rgba(255,255,255,.1)", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${part * 100}%`, background: part < 0.25 ? "#ff5c5c" : "var(--primary-bright)" }} />
      </div>
      <div style={{ margin: "0 -8px" }}>
        <LiveCourt jeu={j} bloque={!!j.fin}
          onDebut={() => { ralenti.current = true; }} onFin={() => { ralenti.current = false; }}
          onTrait={(id, pts) => { if (tracer(jeu.current, id, pts)) setLance(true); image((n) => n + 1); }}
          onAppui={(p) => { if (toucher(jeu.current, p)) setLance(true); image((n) => n + 1); }} />
      </div>
      <div style={{ minHeight: 190, marginTop: 12 }} aria-live="polite">
        {v ? (
          <div className={`pb-glass ${v.ton === "ok" ? "acc-success" : v.ton === "error" ? "acc-match" : "acc-primary"}`} style={{ padding: 16 }}>
            <h2 className="s" style={{ margin: 0, fontSize: 18, color: v.ton === "ok" ? "var(--success)" : undefined }}>{v.titre}</h2>
            <p className="pb-muted" style={{ margin: "6px 0 14px", fontSize: 14, lineHeight: "20px" }}>{v.texte}</p>
            <div className="grid2">
              <button className="pb-btn lg" onClick={recommencer}>Rejouer</button>
              <button className="pb-btn primary lg" onClick={suivante}>{notes.length >= LEN ? "Mon bilan" : "Suivante"}</button>
            </div>
          </div>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 15, lineHeight: "21px", fontWeight: 600 }}>{j.consigne}</p>
            <p className="pb-muted" style={{ margin: "6px 0 0", fontSize: 13, lineHeight: "19px" }}>Tu diriges toute l'attaque. Trace un trait depuis n'importe lequel : il le suit. Le violet a le ballon : trait vers un coéquipier, passe ; vers le cercle, tir.</p>
          </>
        )}
      </div>
    </main>
  );
}
