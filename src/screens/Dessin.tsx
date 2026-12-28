// Mode dessin : on trace des flèches sur le terrain, les joueurs bougent, la balle circule, la défense réagit.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Court } from "../components/Court";
import { Icon } from "../components/Icon";
import { BackButton, Chip } from "../components/ui";
import {
  appliquerTrait, ATTAQUES, choisirAttaque, choisirDefense, choisirTransition, DEFENSES, effacerTraits, initialState,
  pousser, retour, TRANSITIONS, versScene, type Cote, type DrawMode, type DrawState, type Historique, type Outil,
} from "../lib/draw";
import { ARROW_NAME, ARROW_STYLE } from "../lib/arrows";
import { resolve, type FlecheType, type Pt, type Scene } from "../lib/scene";
import type { Systeme } from "../lib/tactics";

interface Entree { scene?: Scene; mode?: DrawMode; systeme?: Systeme; titre?: string; retour?: string }
const MODES: { id: DrawMode; label: string; aide: string }[] = [
  { id: "attaque", label: "Attaque", aide: "Demi-terrain : tu diriges l'attaque, la défense choisie te suit sans flèches." },
  { id: "defense", label: "Défense", aide: "Terrain retourné : tu dessines l'attaque adverse, ta défense réagit et ses déplacements sont expliqués par des flèches." },
  { id: "transition", label: "Transition", aide: "Terrain complet : tu diriges ton équipe et la défense adverse revient seule (panier protégé, balle arrêtée). Départs au choix : 3 contre 2, 4 contre 3, 5 contre 5, remises en jeu ou presse tout terrain (la défense harcèle le porteur, piège sur la touche et ferme les passes). Pour déplacer un adversaire à la main, choisis « Adversaire »." },
];
const OUTILS: FlecheType[] = ["passe", "coupe", "dribble", "tir", "ecran"];

export function Dessin() {
  const entree = (useLocation().state ?? {}) as Entree;
  const [etat, setEtat] = useState<DrawState>(() => initialState(entree.mode ?? "attaque", { scene: entree.scene, systeme: entree.systeme, presse: /presse/i.test(entree.titre ?? "") }));
  const [hist, setHist] = useState<Historique>([]);
  const [libre, setLibre] = useState(true);
  const [outil, setOutil] = useState<FlecheType>("passe");
  const [cote, setCote] = useState<Cote>("attaque");

  // Animation : le joueur qui bouge suit exactement la courbe dessinée, les autres glissent vers leur nouvelle place.
  const [anim, setAnim] = useState<Scene | null>(null);
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const animer = useCallback((avant: DrawState, apres: DrawState) => {
    cancelAnimationFrame(raf.current);
    const unites = (sc: Scene) => [...sc.attaque, ...sc.defense];
    const old = new Map(unites(avant.scene).map((u) => [u.id, resolve(u.pos)]));
    const bouge = unites(apres.scene).filter((u) => { const o = old.get(u.id); const n = resolve(u.pos); return o && Math.hypot(o[0] - n[0], o[1] - n[1]) > 0.5; });
    if (!bouge.length) { setAnim(null); return; }
    const mover = bouge.find((u) => u.id === apres.dernier);
    const f = [...apres.fleches].reverse().find((x) => (x.type === "coupe" || x.type === "dribble") && typeof x.de !== "string");
    const chemin: Pt[] | null = mover && f && typeof f.de !== "string" ? [resolve(f.de), ...(f.via ?? []).map((v) => resolve(v)), resolve(mover.pos)] : null;
    const lens: number[] = [0];
    chemin?.forEach((p, i) => { if (i) lens.push(lens[i - 1] + Math.hypot(p[0] - chemin[i - 1][0], p[1] - chemin[i - 1][1])); });
    const t0 = performance.now(), D = 650;
    const pas = (now: number) => {
      const t = Math.min(1, (now - t0) / D), e = t * t * (3 - 2 * t);
      const mix = (u: Scene["attaque"][number]) => {
        const o = old.get(u.id), n = resolve(u.pos);
        if (!o) return u;
        if (chemin && mover && u.id === mover.id) {
          const target = e * lens[lens.length - 1];
          let i = 1; while (i < lens.length - 1 && lens[i] < target) i++;
          const seg = (lens[i] - lens[i - 1]) || 1, k = Math.min(1, Math.max(0, (target - lens[i - 1]) / seg));
          const a = chemin[i - 1], b = chemin[i];
          return { ...u, pos: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] as Pt };
        }
        return { ...u, pos: [o[0] + (n[0] - o[0]) * e, o[1] + (n[1] - o[1]) * e] as Pt };
      };
      const sc = versScene(apres);
      setAnim(t < 1 ? { ...sc, attaque: sc.attaque.map(mix), defense: sc.defense.map(mix) } : null);
      if (t < 1) raf.current = requestAnimationFrame(pas);
    };
    raf.current = requestAnimationFrame(pas);
  }, []);

  const change = useCallback((n: DrawState) => { setHist((h) => pousser(h, etat)); setEtat(n); }, [etat]);
  const trait = useCallback((pts: [number, number][]) => {
    const n = appliquerTrait(etat, pts, libre ? "libre" : (outil as Outil), cote);
    if (n === etat) return;
    setHist((h) => pousser(h, etat));
    setEtat(n);
    animer(etat, n);
  }, [etat, libre, outil, cote, animer]);
  const scene = useMemo(() => anim ?? versScene(etat), [etat, anim]);
  const mode = MODES.find((m) => m.id === etat.mode)!;
  const nouveau = (m: DrawMode) => { setHist([]); setEtat(initialState(m, { systeme: etat.systeme })); };

  return (
    <main className="pb-page screen">
      <div className="hdr"><BackButton to={entree.retour ?? "/lecture-jeu"} /><h1 className="t" style={{ margin: 0 }}>Dessin{entree.titre ? ` · ${entree.titre}` : ""}</h1></div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", margin: "10px 0" }}>
        {MODES.map((m) => <Chip key={m.id} active={etat.mode === m.id} onClick={() => nouveau(m.id)}>{m.label}</Chip>)}
      </div>
      <p className="muted-s" style={{ margin: "0 2px 8px" }}>{mode.aide}</p>

      <div className="dz">
      <div className="dz-court" style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Court scene={scene} terrain={etat.terrain} sansTransition={!!anim} onStroke={trait} annotations={etat.annotations} explain={false} stepKey={`dessin-${etat.mode}-${etat.fleches.length}-${etat.auto.length}`} />
        </div>
        {!libre ? (
          <div role="radiogroup" aria-label="Type de flèche" style={{ display: "flex", flexDirection: "column", gap: 6, justifyContent: "center" }}>
            {OUTILS.map((o) => (
              <button key={o} type="button" role="radio" aria-checked={outil === o} className={`pb-btn${outil === o ? " primary" : ""}`} style={{ padding: "8px 10px", fontSize: 12, borderLeft: `4px solid ${ARROW_STYLE[o].color}` }} onClick={() => setOutil(o)}>{ARROW_NAME[o].replace(" (drive)", "")}</button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="dz-side">
      <p className="muted-s" style={{ minHeight: 20, margin: "6px 2px", color: etat.message ? "#ffd54a" : undefined }} aria-live="polite">
        {etat.message ?? (libre ? "Trace au doigt : passe, écran, drive sont reconnus ; le reste reste en annotation." : `Prochain trait = ${ARROW_NAME[outil]}.`)}
      </p>

      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <Chip active={libre} onClick={() => setLibre(true)}>Dessin libre</Chip>
        <Chip active={!libre} onClick={() => setLibre(false)}>Flèches</Chip>
        {etat.mode === "transition" ? (<>
          <Chip active={cote === "attaque"} swatch="#7a63ff" onClick={() => setCote("attaque")}>Mon équipe</Chip>
          <Chip active={cote === "defense"} swatch="#ff6b6b" onClick={() => setCote("defense")}>Adversaire</Chip>
        </>) : null}
      </div>

      {etat.mode === "transition" ? (
        <><div className="lbl" style={{ margin: "12px 0 6px" }}>Placements de transition</div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{TRANSITIONS.map((t) => <Chip key={t.id} onClick={() => { setHist((h) => pousser(h, etat)); setEtat(choisirTransition(etat, t.id)); }}>{t.label}</Chip>)}</div></>
      ) : (<>
        <div className="lbl" style={{ margin: "12px 0 6px" }}>Placement de l'attaque</div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{ATTAQUES.map((a) => <Chip key={a.id} onClick={() => change(choisirAttaque(etat, a.id))}>{a.label}</Chip>)}</div>
        <div className="lbl" style={{ margin: "12px 0 6px" }}>{etat.mode === "defense" ? "Ta défense" : "Défense adverse"}</div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>{DEFENSES.map((d) => <Chip key={d.id} active={etat.systeme === d.id} onClick={() => change(choisirDefense(etat, d.id))}>{d.label}</Chip>)}</div>
      </>)}

      <div className="grid2" style={{ margin: "16px 0 0" }}>
        <button type="button" className="pb-btn" disabled={!hist.length} onClick={() => { const r = retour(hist); if (r.etat) { setHist(r.historique); setEtat(r.etat); } }}><Icon name="left" size="sm" /> Annuler</button>
        <button type="button" className="pb-btn" onClick={() => change(effacerTraits(etat))}>Effacer les traits</button>
      </div>
      </div>
      </div>
      <div style={{ height: 96 }} />
    </main>
  );
}

export default Dessin;
