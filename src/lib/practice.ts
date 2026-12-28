// Pratique après chaque leçon : types des exercices, positions nommées du terrain et correction du tracé.
import type { Pos, Pt, Scene } from "./scene";
export { SPOTS, dist, resolve } from "./scene";
export type { Etiquette, Fleche, FlecheType, Pos, Pt, Scene, SceneUnit } from "./scene";
import { dist, resolve } from "./scene";

interface Base { consigne: string; explication: string; indice?: string }
export interface ExChoix extends Base { type: "choix"; options: string[]; bonne: number; scene?: Scene }
export interface ExJoueur extends Base { type: "joueur"; scene: Scene; reponse: string }
export interface ExTrace extends Base { type: "trace"; scene: Scene; reponse: Pos[]; autres?: Pos[][] }
export type Exercise = ExChoix | ExJoueur | ExTrace;


/** Ajoute des points intermédiaires : un doigt rapide laisse des trous entre deux échantillons. */
export function densify(path: Pt[], step = 2): Pt[] {
  const out: Pt[] = [];
  path.forEach((p, i) => {
    if (i === 0) { out.push(p); return; }
    const q = path[i - 1], n = Math.max(1, Math.ceil(dist(p, q) / step));
    for (let k = 1; k <= n; k++) out.push([q[0] + ((p[0] - q[0]) * k) / n, q[1] + ((p[1] - q[1]) * k) / n]);
  });
  return out;
}

/** Vrai si le tracé passe près de chaque point d'une des routes acceptées, dans l'ordre, en partant du joueur. */
export function judgeTrace(path: Pt[], start: Pt, routes: Pos[][], tol = 13): boolean {
  if (path.length < 2 || dist(path[0], start) > tol + 4) return false;
  const dense = densify(path);
  return routes.some((route) => {
    let from = 0;
    for (const wp of route.map(resolve)) {
      const i = dense.findIndex((p, k) => k >= from && dist(p, wp) <= tol);
      if (i < 0) return false;
      from = i;
    }
    return true;
  });
}

const KEY = "pb-practice";
export type PracticeState = Record<string, { ok: number; total: number }>;
export function practiceState(): PracticeState {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as PracticeState; } catch { return {}; }
}
export function savePractice(id: string, ok: number, total: number) {
  const s = practiceState();
  if (s[id] && s[id].ok / s[id].total >= ok / total) return; // on garde le meilleur score
  s[id] = { ok, total };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage refusé : sans gravité */ }
}
