// Légende tactile d'une flèche du terrain : rendu exact du symbole et explication courte dans une feuille.
import { useId } from "react";
import { Sheet } from "./ui";
import { ARROW_STYLE, SCREEN_BAR_WIDTH, arrowPath, screenBar, zigzag } from "../lib/arrows";
import type { FlecheType, Pt } from "../lib/scene";

const LEGEND: Record<FlecheType, { titre: string; texte: string }> = {
  passe: {
    titre: "La passe",
    texte: "Le ballon voyage d'un joueur à un autre. Le trait est en pointillés, la pointe montre qui reçoit. Pendant une passe, personne ne dribble.",
  },
  coupe: {
    titre: "La coupe",
    texte: "Un joueur sans ballon court vers un endroit précis, souvent le panier, pour recevoir une passe. Trait plein avec une pointe : la pointe indique où il arrive.",
  },
  dribble: {
    titre: "Le dribble (drive)",
    texte: "Le joueur qui a le ballon avance en dribblant. Le trait en zigzag rappelle le ballon qui rebondit. Un drive, c'est un dribble qui fonce vers le panier.",
  },
  tir: {
    titre: "Le tir",
    texte: "Le joueur qui a le ballon tire vers le panier. Le trait est en petits points orange, la pointe montre le panier visé. Le tireur ne bouge pas : c'est le ballon qui part.",
  },
  ecran: {
    titre: "L'écran",
    texte: "Un joueur s'arrête et bloque un défenseur avec son corps pour libérer un coéquipier. Le trait finit par une barre : c'est l'endroit où il se plante, sans bouger, jambes écartées.",
  },
};

export function ArrowDefs({ uid }: { uid: string }) {
  return (
    <defs>
      {(["passe", "coupe", "dribble", "tir"] as const).map((k) => (
        <marker key={k} id={`${uid}-${k}`} viewBox="0 0 6 6" refX="4.5" refY="3" markerWidth="3.6" markerHeight="3.6" orient="auto">
          <path d="M0 0 6 3 0 6z" fill={ARROW_STYLE[k].color} />
        </marker>
      ))}
    </defs>
  );
}

export function ArrowStroke({ type, pts, uid }: { type: FlecheType; pts: Pt[]; uid: string }) {
  const st = ARROW_STYLE[type];
  const drawn = type === "dribble" ? zigzag(pts) : pts;
  const bar = type === "ecran" && pts.length >= 2 ? screenBar(pts[pts.length - 2], pts[pts.length - 1]) : null;
  return (
    <>
      <path
        d={arrowPath(drawn)}
        fill="none"
        stroke={st.color}
        strokeWidth={st.width}
        strokeDasharray={st.dash}
        strokeLinecap="round"
        strokeLinejoin="round"
        markerEnd={type === "ecran" ? undefined : `url(#${uid}-${type})`}
      />
      {bar ? (
        <line
          x1={bar[0][0]}
          y1={bar[0][1]}
          x2={bar[1][0]}
          y2={bar[1][1]}
          stroke={st.color}
          strokeWidth={SCREEN_BAR_WIDTH}
          strokeLinecap="round"
        />
      ) : null}
    </>
  );
}

export function ArrowLegend({ type, onClose }: { type: FlecheType; onClose: () => void }) {
  const uid = useId().replace(/:/g, "");
  const { titre, texte } = LEGEND[type];
  const pts: Pt[] = [[15.6, 14], [44.4, 14]];
  const hasBall = type === "passe" || type === "dribble" || type === "tir";

  return (
    <Sheet title={titre} onClose={onClose}>
      <svg
        viewBox="0 0 60 28"
        role="img"
        aria-label={`Symbole : ${titre}`}
        style={{ width: "100%", display: "block", borderRadius: 12, background: "rgba(255,255,255,.05)", marginBottom: 12 }}
      >
        <ArrowDefs uid={uid} />
        <g transform="translate(11 14)">
          <circle r={3.8} fill="rgba(255,255,255,.16)" stroke="rgba(255,255,255,.7)" strokeWidth={0.8} />
          <text textAnchor="middle" dy="1.2" fontSize={3.6} fontWeight="700" fill="#fff">2</text>
          {hasBall ? <circle cx={3.6} cy={-3.6} r={1.8} fill="#ff9b3d" stroke="#7a3b00" strokeWidth={0.4} /> : null}
        </g>
        <circle
          cx={49}
          cy={14}
          r={3.4}
          fill="rgba(255,255,255,.08)"
          stroke="rgba(255,255,255,.45)"
          strokeWidth={0.7}
          strokeDasharray={type === "ecran" ? undefined : "1.6 1.4"}
        />
        <ArrowStroke type={type} pts={pts} uid={uid} />
      </svg>
      <p style={{ margin: 0, fontSize: 15.5, lineHeight: "23px" }}>{texte}</p>
    </Sheet>
  );
}
