// Entraînement sur terrain animé, deux façons de jouer :
// - « Toi seul » : tu lis un défenseur et tu choisis (se déplacer et décider en fonction des autres) ;
// - « Toute l'équipe » : tu diriges les cinq, et à la fin on te montre le joueur libre que tu n'as pas vu (vision de jeu).
import { useCallback, useEffect, useRef, useState } from "react";
import { LiveCourt } from "../components/LiveCourt";
import { Icon } from "../components/Icon";
import { Stat } from "../components/ui";
import { num } from "../lib/format";
import { supabase } from "../lib/supabase";
import type { Pt } from "../lib/scene";
import { avancerLecon, creer, decider, memeDecision, reconnaitre, texteMiroir } from "../lib/lectures";
import { PALIERS, apres, apresEquipe, composer, ecrire, ecrireEquipe, exige, lire, lireEquipe, niveauEtape, situation, vide, type Action, type Mode } from "../lib/parcours";
import { PANIER, avancer, chrono, momentRate, note, nouveauJeu, toucher, tracer, verdict, type Jeu, type Niveau } from "../lib/sim";

/** Vitesse du jeu à l'écran. */
const TEMPO = 1.5;
const NUMERO: Record<string, string> = { meneur: "1", arriere: "2", ailier: "3", ailier_fort: "4", pivot: "5" };
const hasard = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

type Phase = "regle" | "joue" | "resultat" | "demo";
interface Resultat { ok: boolean; note: number; type: Action["type"]; ms: number | null; tard?: boolean }

export function ReactiveGame({ mode, position, startLevel, onExit, onAgain }: { mode: Mode; position: string | null; startLevel: Niveau; onExit: () => void; onAgain: () => void }) {
  const parcours = useRef(lire());
  const equipe = useRef(lireEquipe(startLevel));
  const [palierDebut] = useState(equipe.current.palier);
  const [actions, setActions] = useState<Action[]>(() => composer(mode, parcours.current));
  const [i, setI] = useState(0);
  const [resultats, setResultats] = useState<Resultat[]>([]);
  const a = actions[i];

  const fini = i >= actions.length;
  const enregistre = useRef(false);
  const moyenne = resultats.length ? Math.round(resultats.reduce((n, r) => n + r.note, 0) / resultats.length) : 0;
  useEffect(() => {
    if (!fini || enregistre.current) return;
    enregistre.current = true;
    void supabase.from("measurements").insert({ kind: "reactive_pct", value: moyenne, source: "manual" });
  }, [fini, moyenne]);

  if (fini) return <Bilan resultats={resultats} palier={equipe.current.palier} monte={equipe.current.palier - palierDebut} onAgain={onAgain} onExit={onExit} />;

  const suite = (r: Resultat) => {
    if (a.type === "moi") {
      parcours.current = { ...parcours.current, [a.lecon.id]: apres(parcours.current[a.lecon.id], r.ok) };
      ecrire(parcours.current);
      // Ratée : la même leçon revient un peu plus loin, une seule fois
      if (!r.ok && actions.length < 13) setActions((l) => { const k = Math.min(l.length, i + (mode === "mixte" ? 4 : 3)); return [...l.slice(0, k), situation(a.lecon, Math.random), ...l.slice(k)]; });
    }
    else { equipe.current = apresEquipe(equipe.current, r.ok); ecrireEquipe(equipe.current); }
    setResultats((l) => [...l, r]);
  };
  const cadre = { rang: `${i + 1}/${actions.length}`, onExit, onResultat: suite, onSuivante: () => { window.scrollTo(0, 0); setI(i + 1); } };
  return a.type === "moi"
    ? <ToiSeul key={i} a={a} suivi={parcours.current[a.lecon.id] ?? vide()} {...cadre} />
    : <Equipe key={i} graine={a.graine} palier={equipe.current.palier} toi={NUMERO[position ?? "arriere"] ?? "2"} {...cadre} />;
}

interface Cadre { rang: string; onExit: () => void; onResultat: (r: Resultat) => void; onSuivante: () => void }
const Entete = ({ titre, rang, onExit }: { titre: string; rang: string; onExit: () => void }) => (
  <div className="hdr" style={{ marginBottom: 12 }}>
    <button className="pb-icon-btn sm" aria-label="Quitter" onClick={onExit}><Icon name="x" /></button>
    <h1 className="t" style={{ fontSize: 26, lineHeight: "28px", flex: 1 }}>{titre}</h1>
    <span className="pb-muted pb-num" style={{ fontSize: 17 }}>{rang}</span>
  </div>
);

/** Boucle d'animation : appelle `pas` avec le temps réel écoulé tant qu'il ne répond pas `false`. */
function useBoucle(actif: boolean, pas: (dt: number) => boolean) {
  const f = useRef(pas); f.current = pas;
  const [, image] = useState(0);
  useEffect(() => {
    if (!actif) return;
    let id = 0, avant = performance.now();
    const tour = (t: number) => {
      const dt = Math.max(0, Math.min(0.05, (t - avant) / 1000)); avant = t;
      const suite = f.current(dt);
      image((n) => n + 1);
      if (suite) id = requestAnimationFrame(tour);
    };
    id = requestAnimationFrame(tour);
    return () => cancelAnimationFrame(id);
  }, [actif]);
}

// ------------------------------------------------------------------ Toi seul

function ToiSeul({ a, suivi, rang, onExit, onResultat, onSuivante }: { a: Extract<Action, { type: "moi" }>; suivi: ReturnType<typeof vide> } & Cadre) {
  const { lecon: l, lecture: v } = a;
  const [etape] = useState(suivi.etape); // figée : elle peut monter quand le résultat est enregistré
  const [phase, setPhase] = useState<Phase>(suivi.vu ? "joue" : "regle");
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [astuce, setAstuce] = useState<string | null>(null);
  const neuf = useCallback(() => { const rng = hasard(a.graine); return { j: creer(l, v, niveauEtape(etape), rng), rng }; }, [a, l, v, etape]);
  const jeu = useRef(neuf());
  const attente = useRef(0), fin = useRef(0), doigt = useRef(false);
  const choix = useRef<{ ok: boolean; ms: number; tard?: boolean } | null>(null);
  const t = (s: string) => texteMiroir(s, a.miroir);
  const limite = etape === 3 ? 3 : Infinity;

  const boucle = phase === "joue" || phase === "demo";
  useBoucle(boucle, (dt) => {
    const { j, rng } = jeu.current, decide = j.auto!.decide;
    let k = TEMPO;
    if (!decide && j.t >= l.moment) {
      attente.current += dt;
      if (phase === "demo") { if (attente.current > 1.3) decider(l, j, v.bon); k = 0.03; }
      else {
        if (attente.current > limite && !doigt.current) { choix.current = { ok: false, ms: limite * 1000, tard: true }; terminer(); return false; }
        // Presque arrêté le temps de lire ; à l'étape 3 le jeu continue
        k = j.t > l.moment + 0.35 ? 0 : etape === 3 ? 0.25 : 0.1;
      }
    }
    if (k) avancerLecon(l, v, j, dt * k, rng);
    if (j.fin && !j.vol) { fin.current += dt; if (fin.current > 0.5) { if (phase === "demo") setPhase("resultat"); else terminer(); return false; } }
    return true;
  });

  function terminer() {
    const c = choix.current!;
    const r: Resultat = { ok: c.ok, note: c.ok ? 100 : 0, type: "moi", ms: c.tard ? null : c.ms, tard: c.tard };
    setResultat(r); setPhase("resultat"); onResultat(r);
  }
  const geste = (pts: Pt[]) => {
    const { j } = jeu.current;
    if (phase !== "joue" || j.auto!.decide || choix.current) return;
    if (j.t < l.moment - 0.12) { setAstuce(l.camp ? "Attends de voir ce que fait l'attaque." : "Attends de voir ce que fait la défense."); return; }
    const d = reconnaitre(l, j, pts);
    if (!d) return;
    setAstuce(null);
    choix.current = { ok: memeDecision(d, v.bon), ms: Math.round(attente.current * 1000) };
    decider(l, j, d);
  };
  const relancer = (p: Phase) => { jeu.current = neuf(); attente.current = 0; fin.current = 0; setPhase(p); };

  const { j } = jeu.current, defend = l.camp === "defense", balle = !defend && (j.vol ? j.vol.vers : j.porteur) === l.toi, lire = !j.auto!.decide && j.t >= l.moment;
  const halo = phase === "demo" ? (lire ? v.regarde : null) : phase === "joue" && etape === 1 && !j.auto!.decide ? v.regarde : null;

  if (phase === "regle") return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 24 }}>
      <Entete titre={l.titre} rang={rang} onExit={onExit} />
      <p className="lead">{l.camp ? "Nouvelle leçon. Tu es le défenseur, en rose. Une seule question à te poser :" : "Nouvelle leçon. Une seule question à te poser :"}</p>
      <h2 className="t" style={{ margin: "8px 0 18px", fontSize: 30 }}>{t(l.question)}</h2>
      <div className="pb-glass">
        {l.lectures.map((x) => <div key={x.id} className="pb-li"><div className="t">{t(x.donc)}<small style={{ fontSize: 15 }}>{t(x.indice)}</small></div></div>)}
      </div>
      <button className="pb-btn primary lg block" style={{ marginTop: 18 }} onClick={() => setPhase("joue")}><Icon name="play" size="sm" />C'est parti</button>
    </main>
  );
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 24 }}>
      <Entete titre={l.titre} rang={rang} onExit={onExit} />
      <div style={{ margin: "0 -8px" }}>
        <LiveCourt jeu={j} moi={l.toi} miroir={a.miroir} halo={halo} places={defend && etape === 1 && phase === "joue" && lire ? l.places!.map((p) => p.ou(j)) : undefined} bloque={phase !== "joue" || j.auto!.decide}
          onDebut={() => { doigt.current = true; }} onFin={() => { doigt.current = false; }}
          onTrait={(_, pts) => geste(pts)} onAppui={(p) => geste([p])} />
      </div>
      <div style={{ minHeight: 220, marginTop: 14 }} aria-live="polite">
        {phase === "resultat" && resultat ? (
          <>
            <h2 className="t" style={{ fontSize: 28, color: resultat.ok ? "var(--success)" : "var(--danger)" }}>{resultat.ok ? "Bien lu" : resultat.tard ? "Trop tard" : "Mauvaise lecture"}</h2>
            <p style={{ margin: "6px 0 4px", fontSize: 17, lineHeight: "23px", fontWeight: 650 }}>{t(v.indice)} {t(v.donc)}</p>
            <p className="pb-muted" style={{ margin: "0 0 14px", fontSize: 16, lineHeight: "22px" }}>{t(v.pourquoi)}{resultat.ok && resultat.ms != null ? ` Décidé en ${num(resultat.ms / 1000, 1)} s.` : ""}</p>
            <div className="grid2">
              <button className="pb-btn lg" onClick={() => relancer("demo")}>{resultat.ok ? "Revoir" : "Voir la bonne"}</button>
              <button className="pb-btn primary lg" onClick={onSuivante}>Suivante</button>
            </div>
          </>
        ) : phase === "demo" ? (
          <p style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 700 }}>{j.auto!.decide ? t(v.donc) : lire ? t(v.indice) : "Regarde le joueur entouré."}</p>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 700 }}>{astuce ?? t(l.question)}</p>
            <p className="pb-muted" style={{ margin: "8px 0 0", fontSize: 15, lineHeight: "21px" }}>{defend ? "Trace un trait jusqu'à l'endroit où tu veux aller." : balle ? "Trait vers un coéquipier : passe. Trait vers le panier : drive. Appuie sur toi : tir." : "Trait vers le panier : tu coupes. Appuie sur toi : tu restes et tu demandes la balle."}</p>
          </>
        )}
      </div>
    </main>
  );
}

// ------------------------------------------------------------------ Toute l'équipe

const copie = (j: Jeu): Jeu => JSON.parse(JSON.stringify(j)) as Jeu;

function Equipe({ graine, palier, toi, rang, onExit, onResultat, onSuivante }: { graine: number; palier: number; toi: string } & Cadre) {
  const [p] = useState(PALIERS[palier]); // figé : il peut monter quand le résultat est enregistré
  const [depart] = useState(() => nouveauJeu(p.niveau, hasard(graine), toi, undefined, p.serre));
  const jeu = useRef(copie(depart));
  const [lance, setLance] = useState(false); // le chrono part à ta première action
  const [resultat, setResultat] = useState(false);
  const [, image] = useState(0);
  const compte = useRef(false), doigt = useRef(false), fin = useRef(0);
  useBoucle(lance && !resultat, (dt) => {
    const j = jeu.current;
    avancer(j, dt * (doigt.current ? p.ralenti : TEMPO));
    if (j.fin && !j.vol) { fin.current += dt; if (fin.current > 0.9) { finir(); return false; } }
    return true;
  });
  function finir() {
    const j = jeu.current, n = note(j.fin!);
    setResultat(true);
    if (!compte.current) { compte.current = true; onResultat({ ok: n >= exige(p.serre) && !momentRate(j), note: n, type: "equipe", ms: null }); }
  }
  const rejouer = () => { jeu.current = copie(depart); fin.current = 0; setLance(false); setResultat(false); image((n) => n + 1); };

  const j = jeu.current, rate = resultat ? momentRate(j) : null, v = resultat && j.fin ? verdict(j.fin, rate) : null;
  const vue: Jeu = rate ? { ...j, fin: null, vol: null, porteur: rate.porteur, ballon: rate.ballon, annonces: [], att: j.att.map((q, k) => ({ ...q, pos: rate.att[k], chemin: [], ecran: null })), def: j.def.map((q, k) => ({ ...q, pos: rate.def[k] })) } : j;
  const libre = rate ? vue.att.find((q) => q.id === rate.occ.id)! : null;
  const part = j.reste / chrono(j);
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 24 }}>
      <Entete titre={j.titre} rang={rang} onExit={onExit} />
      <div role="progressbar" aria-label="Chrono de possession" aria-valuemin={0} aria-valuemax={chrono(j)} aria-valuenow={Math.ceil(j.reste)} style={{ height: 6, borderRadius: 3, margin: "0 0 8px", background: "var(--bg-700)", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${part * 100}%`, background: part < 0.25 ? "var(--danger)" : "#fff" }} />
      </div>
      <div style={{ margin: "0 -8px" }}>
        <LiveCourt jeu={vue} bloque={resultat || !!j.fin} halo={libre?.id} ligne={libre ? [libre.id === rate!.porteur ? libre.pos : rate!.ballon, libre.id === rate!.porteur ? PANIER : libre.pos] : null}
          onDebut={() => { doigt.current = true; }} onFin={() => { doigt.current = false; }}
          onTrait={(id, pts) => { if (tracer(jeu.current, id, pts)) setLance(true); image((n) => n + 1); }}
          onAppui={(p) => { if (toucher(jeu.current, p)) setLance(true); image((n) => n + 1); }} />
      </div>
      <div style={{ minHeight: 220, marginTop: 14 }} aria-live="polite">
        {v ? (
          <>
            <h2 className="t" style={{ fontSize: 28, color: v.ton === "ok" ? "var(--success)" : v.ton === "error" ? "var(--danger)" : undefined }}>{v.titre}</h2>
            <p className="pb-muted" style={{ margin: "6px 0 14px", fontSize: 16, lineHeight: "22px" }}>{v.texte}</p>
            <div className="grid2">
              <button className="pb-btn lg" onClick={rejouer}>Rejouer</button>
              <button className="pb-btn primary lg" onClick={onSuivante}>Suivante</button>
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 20, lineHeight: "26px", fontWeight: 700 }}>{j.consigne}</p>
            <p className="pb-muted" style={{ margin: "8px 0 0", fontSize: 15, lineHeight: "21px" }}>Tu diriges tout le monde. Trait depuis un joueur : il court. Jusqu'à un défenseur ou un coéquipier : il pose un écran. Depuis le ballon : passe, dribble, ou tir au cercle.</p>
          </>
        )}
      </div>
    </main>
  );
}

// ------------------------------------------------------------------ Bilan

function Bilan({ resultats, palier, monte, onAgain, onExit }: { resultats: Resultat[]; palier: number; monte: number; onAgain: () => void; onExit: () => void }) {
  const moi = resultats.filter((r) => r.type === "moi"), eq = resultats.filter((r) => r.type === "equipe");
  const ms = moi.filter((r) => r.ok && r.ms != null).map((r) => r.ms!), vite = ms.length ? ms.reduce((x, y) => x + y, 0) / ms.length / 1000 : null;
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 40 }}>
      <Entete titre="Séance finie" rang="" onExit={onExit} />
      <div className="grid2">
        {moi.length ? <Stat k="Bonnes lectures" v={String(moi.filter((r) => r.ok).length)} unit={`sur ${moi.length}`} /> : null}
        {vite != null ? <Stat k="Temps de décision" v={num(vite, 1)} unit="s" /> : null}
        {eq.length ? <Stat k="Joueur libre trouvé" v={String(eq.filter((r) => r.ok).length)} unit={`sur ${eq.length}`} /> : null}
        {eq.length ? <Stat k="Qualité des tirs" v={String(Math.round(eq.reduce((n, r) => n + r.note, 0) / eq.length))} unit="sur 100" /> : null}
      </div>
      {eq.length ? <div className="pb-glass" style={{ marginTop: 10, padding: 16 }}>
        <div className="row between"><b>Défense adverse</b><span className="pb-muted">niveau {palier + 1} sur {PALIERS.length}</span></div>
        <p className="pb-muted" style={{ margin: "6px 0 0", fontSize: 15, lineHeight: "21px" }}>{monte > 0 ? "Elle vient de monter : elle réagit plus vite, et tu as moins de temps pour dessiner." : monte < 0 ? "Elle redescend d'un niveau, le temps de retrouver tes repères." : palier === PALIERS.length - 1 ? "Niveau maximum : plus aucun ralenti." : "Réussis 4 possessions sur 5 pour la faire monter."}</p>
      </div> : null}
      <p className="lead" style={{ margin: "16px 0" }}>{!moi.length ? "Cherche le joueur libre avant de chercher ton tir." : moi.some((r) => !r.ok) ? "Les leçons ratées reviendront en premier la prochaine fois." : "Tu as tout lu juste."}</p>
      <button className="pb-btn primary lg block" onClick={onAgain}>Une autre séance</button>
      <button className="pb-btn lg block" style={{ marginTop: 10 }} onClick={onExit}>Retour</button>
    </main>
  );
}
