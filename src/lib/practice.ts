// Pratique après chaque leçon : types des exercices, positions nommées du terrain et correction du tracé.
export type Pt = [number, number];
export type Pos = string | Pt;

export interface SceneUnit { id: string; pos: Pos; balle?: boolean; toi?: boolean }
export type FlecheType = "passe" | "coupe" | "dribble" | "ecran";
/** `de` / `vers` : une position nommée, des coordonnées ou l'id d'un joueur de la scène. */
export interface Fleche { type: FlecheType; de: Pos; vers: Pos; via?: Pos[] }
export interface Etiquette { pos: Pos; texte: string }
export interface Scene { attaque: SceneUnit[]; defense: SceneUnit[]; fleches?: Fleche[]; etiquettes?: Etiquette[] }

interface Base { consigne: string; explication: string; indice?: string }
export interface ExChoix extends Base { type: "choix"; options: string[]; bonne: number; scene?: Scene }
export interface ExJoueur extends Base { type: "joueur"; scene: Scene; reponse: string }
export interface ExTrace extends Base { type: "trace"; scene: Scene; reponse: Pos[]; autres?: Pos[][] }
export type Exercise = ExChoix | ExJoueur | ExTrace;

/** Demi-terrain vu du dessus : x 0..100 (gauche → droite), y 0..94 (ligne de fond → ligne médiane), panier en (50,10). */
export const SPOTS: Record<string, Pt> = {
  sommet: [50, 56], aile_g: [19, 42], aile_d: [81, 42], coin_g: [7, 13], coin_d: [93, 13],
  coude_g: [34, 39], coude_d: [66, 39], bloc_g: [34, 17], bloc_d: [66, 17], raquette: [50, 26], cercle: [50, 15],
  mi_g: [22, 30], mi_d: [78, 30], pointe_g: [33, 60], pointe_d: [67, 60], arriere_g: [14, 62], arriere_d: [86, 62], bas: [50, 78],
};

export const resolve = (p: Pos): Pt => (typeof p === "string" ? SPOTS[p] : p);
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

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
