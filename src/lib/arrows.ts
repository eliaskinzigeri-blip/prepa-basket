// Rendu des flèches de schéma tactique : styles, tracé en zigzag pour le dribble, barre d'écran.
import { dist, type FlecheType, type Pt } from "./scene";

export const ARROW_STYLE: Record<FlecheType, { color: string; width: number; dash?: string }> = {
  passe: { color: "#ffffff", width: 0.9, dash: "2.2 1.6" },
  coupe: { color: "#7ad7ff", width: 1.1 },
  dribble: { color: "#ffb054", width: 1.0 },
  ecran: { color: "#ffd54a", width: 1.1 },
  // Tir : pointillés serrés orange terminés par une pointe vers le panier (convention des diagrammes de jeu)
  tir: { color: "#ff6a2b", width: 1.3, dash: "0.1 1.7" },
};

export const ARROW_NAME: Record<FlecheType, string> = {
  passe: "passe",
  coupe: "coupe",
  dribble: "dribble (drive)",
  ecran: "écran",
  tir: "tir",
};

export const SCREEN_BAR_HALF = 3.6;
export const SCREEN_BAR_WIDTH = 1.8;

const ZIGZAG_AMP = 1.3;
const ZIGZAG_PERIOD = 3.2;
const ZIGZAG_MIN_LEN = 4;

export const arrowPath = (pts: Pt[]): string =>
  pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");

/** Extrémités de la barre perpendiculaire (en « T ») qui termine un écran. */
export function screenBar(prev: Pt, last: Pt, half = SCREEN_BAR_HALF): [Pt, Pt] {
  const ang = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
  const dx = Math.sin(ang) * half;
  const dy = Math.cos(ang) * half;
  return [
    [last[0] - dx, last[1] + dy],
    [last[0] + dx, last[1] - dy],
  ];
}

/** Transforme une polyligne en zigzag régulier pour le dribble, en gardant le départ et l'arrivée sur l'axe. */
export function zigzag(pts: Pt[]): Pt[] {
  if (pts.length < 2) return pts.map(([x, y]) => [x, y]);

  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  }
  const total = cum[cum.length - 1];
  if (total < ZIGZAG_MIN_LEN) return pts.map(([x, y]) => [x, y]);

  const first = pts[0];
  const last = pts[pts.length - 1];
  const lastSegLen = total - cum[cum.length - 2];
  // Court retour sur l'axe juste avant l'arrivée pour garder la pointe de flèche bien alignée.
  const tail = lastSegLen >= 0.5 ? Math.min(1.8, lastSegLen * 0.6) : 0;
  const span = total - tail;
  const half = ZIGZAG_PERIOD / 2;
  const count = Math.max(1, Math.round(span / half));
  const step = span / count;

  const sample = (s: number): { pt: Pt; nx: number; ny: number } => {
    let idx = 1;
    while (idx < cum.length - 1 && cum[idx] < s) idx++;
    let len = cum[idx] - cum[idx - 1];
    if (len < 1e-6) {
      const nonZero = cum.findIndex((c, k) => k > 0 && c - cum[k - 1] >= 1e-6);
      if (nonZero < 0) return { pt: [first[0], first[1]], nx: 0, ny: 0 };
      idx = nonZero;
      len = cum[idx] - cum[idx - 1];
    }
    const a = pts[idx - 1];
    const b = pts[idx];
    const t = Math.max(0, Math.min(1, (s - cum[idx - 1]) / len));
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    return {
      pt: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
      nx: -uy,
      ny: ux,
    };
  };

  const out: Pt[] = [[first[0], first[1]]];
  for (let k = 0; k < count; k++) {
    const s = (k + 0.5) * step;
    const sign = k % 2 === 0 ? 1 : -1;
    const { pt, nx, ny } = sample(s);
    out.push([pt[0] + nx * ZIGZAG_AMP * sign, pt[1] + ny * ZIGZAG_AMP * sign]);
  }
  if (tail > 0) {
    out.push(sample(span).pt);
  }
  out.push([last[0], last[1]]);
  return out;
}
