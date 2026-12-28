// Animation naturelle d'une image à l'autre : chaque joueur court à sa vitesse (les coupes et les drives en courbe),
// la défense réagit avec un temps de retard, le ballon voyage en vol entre deux joueurs au lieu de sauter.
import { dist, resolve, type Pt, type Scene, type SceneUnit } from "./scene";

const SPEED = 38; // unités par seconde (≈ 5,7 m/s : un joueur qui court)
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const pt = (u: SceneUnit): Pt => { const p = resolve(u.pos); return [p[0], p[1]]; };
const holderOf = (s: Scene) => (s.attaque.find((u) => u.balle) ?? s.attaque[0])?.id;

interface Mover { id: string; side: "attaque" | "defense"; from: Pt; to: Pt; delay: number; dur: number; ctrl: Pt | null; u: SceneUnit }

export interface Animation {
  /** Durée totale en secondes. */
  duration: number;
  /** Image à l'instant t (0 à 1) : positions des joueurs et position du ballon. */
  at: (t: number) => { scene: Scene; ball: Pt };
}

export function makeAnimation(a: Scene, b: Scene, shot?: Pt): Animation {
  const before = new Map([...a.attaque, ...a.defense].map((u) => [u.id, pt(u)]));
  const movers: Mover[] = [];
  const add = (units: SceneUnit[], side: Mover["side"]) => units.forEach((u, i) => {
    const to = pt(u), from = before.get(u.id) ?? to, d = dist(from, to);
    // Une coupe ou un drive part en courbe (on contourne le défenseur) ; un petit ajustement reste droit
    const mid: Pt = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const nx = d ? -(to[1] - from[1]) / d : 0, ny = d ? (to[0] - from[0]) / d : 0, bow = side === "attaque" && d > 14 ? (from[0] < 50 ? 1 : -1) * d * 0.16 : 0;
    movers.push({ id: u.id, side, from, to, u, delay: side === "defense" ? 0.14 + i * 0.03 : 0, dur: Math.max(0.3, d / SPEED), ctrl: bow ? [mid[0] + nx * bow, mid[1] + ny * bow] : null });
  });
  add(b.attaque, "attaque"); add(b.defense, "defense");
  const total = shot ? 0.9 : Math.max(0.6, ...movers.map((m) => m.delay + m.dur)) + 0.1;

  const h0 = holderOf(a), h1 = holderOf(b);
  const passe = h0 !== h1;
  const flight0 = 0.12, flight1 = flight0 + 0.4; // le ballon part presque tout de suite et voyage 0,4 s
  const posAt = (m: Mover, s: number): Pt => {
    const t = ease(clamp01((s - m.delay) / m.dur));
    if (!m.ctrl) return [m.from[0] + (m.to[0] - m.from[0]) * t, m.from[1] + (m.to[1] - m.from[1]) * t];
    const k = 1 - t;
    return [k * k * m.from[0] + 2 * k * t * m.ctrl[0] + t * t * m.to[0], k * k * m.from[1] + 2 * k * t * m.ctrl[1] + t * t * m.to[1]];
  };
  const byId = new Map(movers.map((m) => [m.id, m]));
  const BALL: Pt = [3.6, -3.6];
  const BASKET: Pt = [50, 10];

  return {
    duration: Math.max(total, passe ? flight1 + 0.1 : 0),
    at(t: number) {
      const s = clamp01(t) * Math.max(total, passe ? flight1 + 0.1 : 0);
      const cur = (side: Mover["side"]) => movers.filter((m) => m.side === side).map((m) => ({ ...m.u, balle: false, pos: posAt(m, s) as Pt }));
      const scene: Scene = { ...b, attaque: cur("attaque"), defense: cur("defense") };
      const at = (id: string | undefined): Pt => { const m = id ? byId.get(id) : undefined; return m ? posAt(m, s) : [50, 50]; };
      let ball: Pt;
      if (shot) {
        // Tir : le ballon quitte les mains du tireur, monte vers le panier (arc dans l'axe de la vue du dessus : il ralentit en arrivant)
        const k = Math.min(1, s / 0.8), e = 1 - Math.pow(1 - k, 2);
        ball = [shot[0] + BALL[0] + (BASKET[0] - shot[0] - BALL[0]) * e, shot[1] + BALL[1] + (BASKET[1] - shot[1] - BALL[1]) * e];
      } else if (!passe) { const p = at(h1); ball = [p[0] + BALL[0], p[1] + BALL[1]]; }
      else if (s <= flight0) { const p = at(h0); ball = [p[0] + BALL[0], p[1] + BALL[1]]; }
      else if (s >= flight1) { const p = at(h1); ball = [p[0] + BALL[0], p[1] + BALL[1]]; }
      else {
        const k = (s - flight0) / (flight1 - flight0), p0 = at(h0), p1 = at(h1);
        ball = [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k];
      }
      return { scene, ball };
    },
  };
}
