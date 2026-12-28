// Demi-terrain SVG « tableau de coach » : joueurs numérotés (toi en surbrillance), balle, flèches, étiquettes,
// déplacements animés d'une scène à l'autre, tracé au doigt et route attendue (exercices).
import { useId, useRef, useState } from "react";
import { ArrowDefs, ArrowLegend, ArrowStroke } from "./ArrowLegend";
import { ARROW_NAME, arrowPath } from "../lib/arrows";
import { dist, resolve, type Fleche, type FlecheType, type Pos, type Pt, type Scene } from "../lib/scene";

interface Props {
  scene: Scene;
  /** Dessin libre du joueur « toi » (exercice trace). */
  drawing?: { path: Pt[]; onChange: (p: Pt[]) => void; locked: boolean; onBadStart: () => void };
  /** Joueur touché (exercice joueur). */
  pick?: { value: string | null; onPick: (id: string) => void; locked: boolean };
  /** Route attendue, affichée après la correction. */
  solution?: Pt[];
  marks?: { ok?: string; ko?: string };
  /** Clé qui change à chaque écran : les flèches réapparaissent en fondu. */
  stepKey?: string | number;
  /** Ballon dessiné à cet endroit (animation : le ballon voyage entre deux joueurs) ; les ballons attachés aux joueurs sont alors masqués. */
  ballAt?: Pt;
  /** Pendant une animation pilotée de l'extérieur : les joueurs sautent à leur position sans glissement. */
  sansTransition?: boolean;
  /** Ouvre une feuille d'explication au toucher d'une flèche (actif par défaut hors tracé / choix de joueur). */
  explain?: boolean;
  /** « complet » : grand terrain (deux paniers), les deux équipes sont affichées sans retournement. */
  terrain?: "demi" | "complet";
  /** Tracé libre au doigt : reçoit les points du trait en coordonnées de la scène (terrain non retourné). */
  onStroke?: (pts: Pt[]) => void;
  /** Simple appui (sans glisser) en coordonnées de la scène, quand `onStroke` est actif. */
  onTap?: (p: Pt) => void;
  /** Traits libres déjà dessinés (coordonnées de la scène). */
  annotations?: Pt[][];
}

const MIN_GAP = 8.6;
/** Écarte les joueurs qui se chevauchent (ronds de 4 unités) ; « toi » ne bouge jamais. Déterministe : mêmes positions à chaque rendu. */
function spread(units: Scene["attaque"], maxY = 92): Record<string, Pt> {
  const pos: Record<string, Pt> = Object.fromEntries(units.map((u) => [u.id, [...resolve(u.pos)] as Pt]));
  for (let it = 0; it < 10; it++) {
    for (let a = 0; a < units.length; a++) for (let b = a + 1; b < units.length; b++) {
      const A = units[a], B = units[b], pa = pos[A.id], pb = pos[B.id];
      let dx = pb[0] - pa[0], dy = pb[1] - pa[1], d = Math.hypot(dx, dy);
      if (d >= MIN_GAP) continue;
      if (d < 0.01) { dx = 1; dy = 0.4; d = Math.hypot(dx, dy); }
      const push = MIN_GAP - d, ux = dx / d, uy = dy / d;
      const wa = A.toi ? 0 : B.toi ? 1 : 0.5, wb = B.toi ? 0 : A.toi ? 1 : 0.5;
      pa[0] -= ux * push * wa; pa[1] -= uy * push * wa; pb[0] += ux * push * wb; pb[1] += uy * push * wb;
    }
  }
  for (const p of Object.values(pos)) { p[0] = Math.max(-7, Math.min(107, p[0])); p[1] = Math.max(-7, Math.min(maxY, p[1])); }
  return pos;
}

/** Un trait raccourci aux extrémités pour ne pas recouvrir les ronds des joueurs. */
function arrowPoints(f: Fleche, scene: Scene, lay: Record<string, Pt>, fy: (p: Pt) => Pt): Pt[] {
  const units = [...scene.attaque, ...scene.defense];
  const at = (p: Pos): { pt: Pt; unit: boolean } => {
    const u = typeof p === "string" ? units.find((x) => x.id === p) : undefined;
    return u ? { pt: lay[u.id], unit: true } : { pt: fy(resolve(p)), unit: false };
  };
  const a = at(f.de), b = at(f.vers);
  const pts: Pt[] = [a.pt, ...(f.via ?? []).map((v) => at(v).pt), b.pt];
  const trim = (from: Pt, to: Pt, by: number): Pt => { const d = dist(from, to); return d < by * 2 ? from : [from[0] + ((to[0] - from[0]) * by) / d, from[1] + ((to[1] - from[1]) * by) / d]; };
  if (a.unit) pts[0] = trim(pts[0], pts[1], 4.6);
  if (b.unit) pts[pts.length - 1] = trim(pts[pts.length - 1], pts[pts.length - 2], 4.6);
  return pts;
}

export function Court({ scene, drawing, pick, solution, marks, stepKey, explain = true, terrain = "demi", onStroke, onTap, annotations, sansTransition, ballAt }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/:/g, "");
  const [active, setActive] = useState(false);
  const [legend, setLegend] = useState<FlecheType | null>(null);
  const full = terrain === "complet";
  const H = full ? 188 : 94;
  const [live, setLive] = useState<Pt[]>([]);
  const strokeRef = useRef<Pt[]>([]);
  const canExplain = explain !== false && !drawing && !pick && !onStroke;
  const everyone = [...scene.attaque, ...scene.defense];
  // Quand ton équipe défend, le terrain est retourné (miroir haut/bas) : ton panier est en bas de l'écran
  const flip = scene.equipe === "defense" && !full;
  const fy = (p: Pt): Pt => (flip ? [p[0], 94 - p[1]] : p);
  const lay0 = spread(everyone, full ? 186 : 92);
  const lay: Record<string, Pt> = Object.fromEntries(Object.entries(lay0).map(([k, v]) => [k, fy(v)]));
  // Un joueur hors du terrain (remise en jeu) : on élargit la vue pour le voir
  const outside = full || Object.values(lay0).some(([x, y]) => x < 1 || x > 99 || y < 1 || y > H - 1);
  const me = everyone.find((u) => u.toi);
  const meAt = me ? resolve(me.pos) : null;

  const toCourt = (e: React.PointerEvent): Pt => {
    const svg = ref.current!, m = svg.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [Math.max(0, Math.min(100, p.x)), Math.max(0, Math.min(94, p.y))];
  };
  /** Point en coordonnées d'écran du terrain, puis remis dans le repère de la scène (terrain retourné ou non). */
  const rawPoint = (e: React.PointerEvent): Pt => {
    const svg = ref.current!, m = svg.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, flip ? 94 - p.y : p.y];
  };
  const down = (e: React.PointerEvent) => {
    if (onStroke) {
      ref.current!.setPointerCapture(e.pointerId);
      strokeRef.current = [rawPoint(e)];
      setLive(strokeRef.current);
      return;
    }
    if (!drawing || drawing.locked || !meAt) return;
    const p = toCourt(e);
    if (dist(p, meAt) > 14) { drawing.onBadStart(); return; }
    ref.current!.setPointerCapture(e.pointerId);
    setActive(true);
    drawing.onChange([meAt, p]);
  };
  const move = (e: React.PointerEvent) => {
    if (onStroke) {
      if (!strokeRef.current.length) return;
      const p = rawPoint(e), last = strokeRef.current[strokeRef.current.length - 1];
      if (dist(p, last) > 0.8) { strokeRef.current = [...strokeRef.current, p]; setLive(strokeRef.current); }
      return;
    }
    if (!drawing || !active) return;
    const p = toCourt(e), last = drawing.path[drawing.path.length - 1];
    if (!last || dist(p, last) > 1.2) drawing.onChange([...drawing.path, p]);
  };
  const up = () => {
    setActive(false);
    if (onStroke && strokeRef.current.length) {
      const pts = strokeRef.current;
      strokeRef.current = [];
      setLive([]);
      const len = pts.reduce((n, q, i) => (i ? n + dist(q, pts[i - 1]) : 0), 0);
      if (pts.length >= 2 && len >= 4) onStroke(pts); else onTap?.(pts[0]);
    }
  };

  const unit = (u: Scene["attaque"][number], def: boolean) => {
    const [x, y] = lay[u.id];
    const picked = pick?.value === u.id;
    const state = marks?.ok === u.id ? "ok" : marks?.ko === u.id ? "ko" : picked ? "sel" : "";
    // Stratégies : TON équipe est toujours violette, l'adversaire toujours rouge, que l'on attaque ou que l'on défende
    const mine = scene.equipe ? (scene.equipe === "defense") === def : false;
    const fill = u.toi ? "var(--primary-bright, #7a63ff)" : scene.equipe ? (mine ? "rgba(122,99,255,.55)" : "rgba(255,90,90,.18)") : def ? "rgba(255,90,90,.12)" : "rgba(255,255,255,.16)";
    const stroke = state === "ok" ? "#2ecc71" : state === "ko" ? "#ff5c5c" : state === "sel" ? "#fff" : u.toi ? "#fff" : scene.equipe ? (mine ? "#c9bcff" : "#ff7a7a") : def ? "#ff7a7a" : "rgba(255,255,255,.7)";
    return (
      <g key={u.id} className="court-unit" style={{ transform: `translate(${x}px, ${y}px)`, ...(sansTransition ? { transition: "none" } : {}), cursor: pick && !pick.locked ? "pointer" : "default" }}
        onClick={pick && !pick.locked ? () => pick.onPick(u.id) : undefined}>
        {pick ? <circle r="7" fill="transparent" /> : null}
        {u.toi ? <circle className="court-halo" r="6.4" fill="rgba(122,99,255,.35)" /> : null}
        <circle r={def ? 3.2 : 3.8} fill={fill} stroke={stroke} strokeWidth={state || u.toi ? 1.2 : 0.8} />
        <text textAnchor="middle" dy="1.2" fontSize={def ? 3 : 3.6} fontWeight="700" fill={u.toi || (scene.equipe ? mine : !def) ? "#fff" : "#ff9a9a"} style={{ pointerEvents: "none" }}>{def ? u.id.replace("D", "") : u.id}</text>
        {u.balle && !ballAt ? <circle cx="3.6" cy="-3.6" r="1.8" fill="#ff9b3d" stroke="#7a3b00" strokeWidth=".4" /> : null}
      </g>
    );
  };

  return (
    <>
      <svg ref={ref} viewBox={full ? "-9 -9 118 206" : outside ? "-9 -9 118 112" : "0 0 100 94"} role="img" aria-label="Demi-terrain de basket vu du dessus, panier en haut"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        style={{ width: "100%", maxHeight: full ? "66vh" : undefined, display: "block", touchAction: onStroke || (drawing && !drawing.locked) ? "none" : "auto", borderRadius: 16, background: "rgba(255,255,255,.05)" }}>
        <ArrowDefs uid={uid} />
        <g fill="none" stroke="rgba(255,255,255,.35)" strokeWidth=".6" transform={flip ? "translate(0 94) scale(1 -1)" : undefined}>

          <rect x=".3" y=".3" width="99.4" height="93.4" />
          <rect x="34" y="0" width="32" height="39" />
          <path d="M38 39 A12 12 0 0 0 62 39" /><path d="M38 39 A12 12 0 0 1 62 39" strokeDasharray="2 2" />
          <path d="M6 0 V19.4 A45 45 0 0 0 94 19.4 V0" />
          <path d="M42 10 A8 8 0 0 0 58 10" />
          <path d="M44 6 H56" strokeWidth="1" /><circle cx="50" cy="10" r="1.8" stroke="#ff9b3d" />
                  {full ? (
            <g transform="translate(0 188) scale(1 -1)">

          <rect x=".3" y=".3" width="99.4" height="93.4" />
          <rect x="34" y="0" width="32" height="39" />
          <path d="M38 39 A12 12 0 0 0 62 39" /><path d="M38 39 A12 12 0 0 1 62 39" strokeDasharray="2 2" />
          <path d="M6 0 V19.4 A45 45 0 0 0 94 19.4 V0" />
          <path d="M42 10 A8 8 0 0 0 58 10" />
          <path d="M44 6 H56" strokeWidth="1" /><circle cx="50" cy="10" r="1.8" stroke="#ff9b3d" />
                    </g>
          ) : null}
          {full ? <><path d="M0 94 H100" /><circle cx="50" cy="94" r="12" /></> : null}
        </g>
        {scene.equipe && !full ? (() => {
          const [lx, ly] = fy([50, 3.6]);
          return <text x={lx} y={ly} textAnchor="middle" fontSize="2.6" fontWeight="700" fill="rgba(255,255,255,.55)" style={{ pointerEvents: "none" }}>{flip ? "TON PANIER" : "PANIER ADVERSE"}</text>;
        })() : null}
        {solution ? <path d={arrowPath(solution)} fill="none" stroke="#2ecc71" strokeWidth="1.3" strokeDasharray="3 2" strokeLinecap="round" strokeLinejoin="round" /> : null}
        {drawing && drawing.path.length > 1 ? <path d={arrowPath(drawing.path)} fill="none" stroke="#7ad7ff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /> : null}
        <g key={`f${stepKey ?? ""}`} className="court-fade">
          {(scene.fleches ?? []).map((f, i) => {
            const pts = arrowPoints(f, scene, lay, fy);
            // Trop courte : la pointe se retrouverait sur les ronds des joueurs, on ne la trace pas
            if (pts.reduce((t, p, k) => (k ? t + dist(pts[k - 1], p) : 0), 0) < 2) return null;
            return (
              <g key={i}>
                <ArrowStroke type={f.type} pts={pts} uid={uid} />
                {canExplain ? (
                  <path
                    d={arrowPath(pts)}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents="stroke"
                    style={{ cursor: "pointer" }}
                    role="button"
                    tabIndex={0}
                    aria-label={`Explication de la flèche : ${ARROW_NAME[f.type]}`}
                    onClick={() => setLegend(f.type)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setLegend(f.type);
                      }
                    }}
                  />
                ) : null}
              </g>
            );
          })}
        </g>
        <g key={`e${stepKey ?? ""}`} className="court-fade">
          {(scene.etiquettes ?? []).map((t, i) => {
            const [x0, y0] = fy(resolve(t.pos));
            // le texte reste entièrement dans le terrain (pas coupé au bord)
            const demi = t.texte.length * 1.05, x = Math.max(demi + 1, Math.min(100 - demi - 1, x0));
            // première hauteur libre (aucun joueur sous le texte), en descendant ou en montant
            const free = [0, 8, -8, 15, -15].map((o) => y0 + o).find((yy) => yy > 3 && yy < 92 && everyone.every((u) => Math.abs(lay[u.id][1] - (yy - 1)) > 6 || Math.abs(lay[u.id][0] - x) > 6 + t.texte.length * 0.9)) ?? y0;
            const y = free;
            return <text key={i} x={x} y={y} textAnchor="middle" fontSize="3.4" fontWeight="700" fill="#ffe9a8" stroke="#0b1026" strokeWidth=".9" paintOrder="stroke" style={{ pointerEvents: "none" }}>{t.texte}</text>;
          })}
        </g>
        {(annotations ?? []).map((pts, i) => <path key={`n${i}`} d={arrowPath(pts.map(fy))} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth=".7" strokeLinecap="round" strokeLinejoin="round" />)}
        {live.length > 1 ? <path d={arrowPath(live.map(fy))} fill="none" stroke="#7ad7ff" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" /> : null}
        {scene.defense.map((u) => unit(u, true))}
        {scene.attaque.map((u) => unit(u, false))}
        {ballAt ? <circle cx={fy(ballAt)[0]} cy={fy(ballAt)[1]} r="1.8" fill="#ff9b3d" stroke="#7a3b00" strokeWidth=".4" style={{ pointerEvents: "none" }} /> : null}
      </svg>
      {canExplain && legend ? <ArrowLegend type={legend} onClose={() => setLegend(null)} /> : null}
    </>
  );
}
