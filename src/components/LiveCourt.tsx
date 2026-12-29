// Terrain du jeu libre : dessine la simulation à chaque image et capte le doigt (n'importe quel attaquant, aucun trait refusé).
import { useRef, useState } from "react";
import { arrowPath } from "../lib/arrows";
import { dist, type Pt } from "../lib/scene";
import { PANIER, viser, type Jeu } from "../lib/sim";

interface Props {
  jeu: Jeu;
  /** Le doigt se pose : le jeu passe au ralenti le temps du tracé. */
  onDebut: () => void;
  onFin: () => void;
  onTrait: (id: string, pts: Pt[]) => void;
  onAppui: (p: Pt) => void;
  bloque: boolean;
  /** Mode « toi seul » : tous les traits partent de ce joueur, affiché « Toi ». */
  moi?: string;
  /** Terrain retourné (la situation se joue de l'autre côté). */
  miroir?: boolean;
  /** Joueur entouré : le défenseur à lire, ou le coéquipier libre. */
  halo?: string | null;
  /** Défense, première étape : les endroits où tu peux aller. */
  places?: Pt[];
  /** Passe ou tir à montrer sur l'image arrêtée. */
  ligne?: [Pt, Pt] | null;
}

export function LiveCourt({ jeu, onDebut, onFin, onTrait, onAppui, bloque, moi, miroir, halo, ligne, places }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const trait = useRef<{ doigt: number; id: string; pts: Pt[] } | null>(null);
  const [, dessine] = useState(0);

  const X = (p: Pt): Pt => (miroir ? [100 - p[0], p[1]] : p);
  const point = (e: { clientX: number; clientY: number }): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return X([((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 94]);
  };
  const pose = (e: React.PointerEvent) => {
    if (bloque || trait.current) return;
    e.preventDefault();
    try { svg.current!.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
    const p = point(e);
    trait.current = { doigt: e.pointerId, id: moi ?? viser(jeu, p), pts: [p] };
    onDebut(); dessine((n) => n + 1);
  };
  const bouge = (e: React.PointerEvent) => {
    const t = trait.current;
    if (!t || t.doigt !== e.pointerId) return;
    // Safari regroupe les mouvements rapides : on récupère tous les points intermédiaires
    const tous = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const q of tous.length ? tous : [e.nativeEvent]) { const p = point(q); if (dist(p, t.pts[t.pts.length - 1]) > 0.7) t.pts.push(p); }
    dessine((n) => n + 1);
  };
  const leve = (e: React.PointerEvent) => {
    const t = trait.current;
    if (!t || t.doigt !== e.pointerId) return;
    trait.current = null; onFin();
    const loin = Math.max(...t.pts.map((p) => dist(p, t.pts[0])));
    if (loin < 4) onAppui(t.pts[0]); else onTrait(t.id, t.pts);
    dessine((n) => n + 1);
  };

  const t = trait.current, vol = jeu.vol;
  const k = vol ? Math.min(1, vol.t / vol.duree) : 0;
  const haut = vol ? Math.sin(k * Math.PI) * (vol.vers === "panier" ? 1.1 : 0.45) : 0; // le ballon grossit quand il est en l'air
  const fini = jeu.fin?.type === "tir" && !vol;
  const bl = X(jeu.ballon), ballon: Pt = vol || !jeu.porteur ? bl : [bl[0] + 3.4, bl[1] - 3.4];
  const cercle = halo ? [...jeu.att, ...jeu.def].find((q) => q.id === halo) : null;

  return (
    <svg ref={svg} viewBox="0 0 100 94" role="img" aria-label="Terrain de basket : dessine les déplacements des attaquants"
      onPointerDown={pose} onPointerMove={bouge} onPointerUp={leve} onPointerCancel={leve} onContextMenu={(e) => e.preventDefault()}
      style={{ width: "100%", display: "block", touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", borderRadius: 16, background: "var(--bg-800)" }}>
      <g fill="none" stroke="#7a6bb8" strokeWidth=".6">
        <rect x=".3" y=".3" width="99.4" height="93.4" />
        <rect x="34" y="0" width="32" height="39" />
        <path d="M38 39 A12 12 0 0 0 62 39" /><path d="M38 39 A12 12 0 0 1 62 39" strokeDasharray="2 2" />
        <path d="M6 0 V19.4 A45 45 0 0 0 94 19.4 V0" />
        <path d="M42 10 A8 8 0 0 0 58 10" />
        <path d="M44 6 H56" strokeWidth="1" />
      </g>
      <circle cx={PANIER[0]} cy={PANIER[1]} r="1.9" fill="none" stroke="#ff7d33" strokeWidth=".9" />
      {fini ? <circle cx={PANIER[0]} cy={PANIER[1]} r="4.6" fill={jeu.fin!.dedans ? "rgba(61,220,151,.3)" : "rgba(255,107,129,.25)"} stroke={jeu.fin!.dedans ? "#3ddc97" : "#ff6b81"} strokeWidth=".9" /> : null}

      {/* Ce qui reste à courir de chaque trait */}
      {jeu.att.map((a) => (a.chemin.length ? <path key={a.id} d={arrowPath([a.pos, ...a.chemin].map(X))} fill="none" stroke={a.id === jeu.porteur ? "#ffb054" : "#7ad7ff"} strokeOpacity=".55" strokeWidth=".9" strokeDasharray={a.id === jeu.porteur ? "1.6 1.2" : undefined} strokeLinecap="round" strokeLinejoin="round" /> : null))}
      {t && t.pts.length > 1 ? <path d={arrowPath([[...jeu.att, ...jeu.def].find((a) => a.id === t.id)!.pos, ...t.pts].map(X))} fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /> : null}

      {places?.map((p, i) => <circle key={i} cx={X(p)[0]} cy={X(p)[1]} r="5" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth=".7" strokeDasharray="1.7 1.5" />)}
      {ligne ? <path d={arrowPath(ligne.map(X))} fill="none" stroke="#ffd84a" strokeWidth="1.2" strokeDasharray="2.4 1.8" strokeLinecap="round" /> : null}
      {cercle ? <circle className="halo" cx={X(cercle.pos)[0]} cy={X(cercle.pos)[1]} r="6.4" fill="none" stroke="#ffd84a" strokeWidth="1.3" /> : null}
      {jeu.att.map((a) => { // écran : une barre entre lui et le défenseur
        const d = a.ecran?.pose ? jeu.def.find((q) => q.id === a.ecran!.sur) : null;
        if (!d) return null;
        const p = X(a.pos), q = X(d.pos), l = dist(p, q) || 1, u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], c = [p[0] + u[0] * 4.6, p[1] + u[1] * 4.6];
        return <path key={`e${a.id}`} d={`M${c[0] - u[1] * 4} ${c[1] + u[0] * 4}L${c[0] + u[1] * 4} ${c[1] - u[0] * 4}`} stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />;
      })}
      {jeu.def.map((d) => (
        <g key={d.id} transform={`translate(${X(d.pos)[0].toFixed(2)} ${d.pos[1].toFixed(2)})`}>
          {t?.id === d.id ? <circle r="6.6" fill="rgba(255,255,255,.18)" /> : null}
          <circle r={d.id === moi ? 4.2 : 3.1} fill={d.id === moi ? "#ff7085" : "#5c1f3f"} stroke={d.id === moi ? "#fff" : "#ff7a7a"} strokeWidth={d.id === moi ? 1 : 0.8} />
          <text textAnchor="middle" dy="1.05" fontSize={d.id === moi ? 3.1 : 2.9} fontWeight={d.id === moi ? 800 : 700} fill={d.id === moi ? "#160e33" : "#ffb3b3"} style={d.id === moi ? { fontFamily: "var(--font-display)" } : undefined}>{d.id === moi ? "Toi" : d.id.slice(1)}</text>
        </g>
      ))}
      {jeu.att.map((a) => {
        const balle = a.id === jeu.porteur, vise = t?.id === a.id;
        return (
          <g key={a.id} transform={`translate(${X(a.pos)[0].toFixed(2)} ${a.pos[1].toFixed(2)})`}>
            {vise ? <circle r="6.6" fill="rgba(255,255,255,.18)" /> : null}
            <circle r={a.id === moi ? 4.2 : 3.6} fill={balle ? "#fff" : a.id === moi ? "#5a3df0" : "#7657ff"} stroke="#fff" strokeWidth={balle || vise ? 1.1 : 0.8} />
            <text textAnchor="middle" dy="1.2" fontSize={a.id === moi ? 3.1 : 3.4} fontWeight="800" fill={balle ? "#160e33" : "#fff"} style={{ fontFamily: "var(--font-display)" }}>{a.id === moi ? "Toi" : a.id}</text>
          </g>
        );
      })}
      <circle cx={ballon[0]} cy={ballon[1]} r={1.7 + haut} fill="#ff7d33" stroke="#7a3b00" strokeWidth=".4" />
      {jeu.annonces.map((n) => (
        <text key={n.texte} x={Math.max(12, Math.min(88, X(n.pos)[0]))} y={Math.max(5, n.pos[1] - 6)} textAnchor="middle" fontSize="4.4" fontWeight="800" fill="#ffd54a" stroke="#0b1026" strokeWidth="1.1" paintOrder="stroke" opacity={Math.min(1, n.reste * 3)}>{n.texte}</text>
      ))}
    </svg>
  );
}
