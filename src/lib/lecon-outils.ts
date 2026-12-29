// Types et petites fonctions de placement partagés par les leçons d'attaque et de défense.
import { dist, type Pt } from "./scene";
import { PANIER, type Jeu } from "./sim";

export type Decision = { type: "passe"; a: string } | { type: "tir" } | { type: "drive"; pts?: Pt[] } | { type: "coupe"; pts?: Pt[] } | { type: "rester" }
  /** Défense : aller à un endroit de la leçon. */
  | { type: "place"; ou: string };
export type Cibles = Record<string, Pt>;
export interface Prep { t: number; passe?: string; court?: [string, Pt[]] }
export interface Lecture {
  id: string;
  /** Ce qu'il faut voir, en une phrase. */
  indice: string;
  /** Ce qu'il faut faire, à l'impératif. */
  donc: string;
  /** Pourquoi, après coup. */
  pourquoi: string;
  /** Joueur à regarder. */
  regarde: string;
  bon: Decision;
  /** Où vont les défenseurs scriptés, avant puis juste après la décision. */
  def: (j: Jeu) => Cibles;
  /** Durée (s) pendant laquelle ils restent engagés après la décision : ils se sont trompés, ils mettent du temps à revenir. */
  engage?: number;
  /** Il est lancé : après ta décision il finit sa course là où tu étais, il ne te suit pas. */
  lance?: boolean;
  /** Mouvements de l'attaque propres à ce comportement (en plus de ceux de la leçon). */
  prep?: Prep[];
  /** Défense : ce que fait l'attaque après ta décision (temps compté à partir d'elle). */
  suite?: Prep[];
}
/** Défense : un endroit où aller. */
export interface Place { id: string; ou: (j: Jeu) => Pt }
export interface Lecon {
  id: string; camp?: "defense"; famille: string; titre: string; resume: string; question: string;
  /** Tu joues ce joueur (« 2 » en attaque, « D2 » en défense). */
  toi: string;
  att: [string, Pt][]; def: [string, Pt][]; porteur: string; systeme: Jeu["systeme"];
  prep: Prep[];
  /** Instant (s) où l'indice est clair : le jeu passe au ralenti et attend ta décision. */
  moment: number;
  lectures: Lecture[];
  /** Défense : où tu te tiens avant de décider, et les endroits possibles. */
  attends?: (j: Jeu) => Pt;
  places?: Place[];
}

export const RIEN: Cibles = {};
/** De `a` vers `b`, à la distance `d`. */
export const vers = (a: Pt, b: Pt, d: number): Pt => { const l = dist(a, b) || 1; return [a[0] + ((b[0] - a[0]) / l) * d, a[1] + ((b[1] - a[1]) / l) * d]; };
export const entre = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
export const A = (j: Jeu, id: string): Pt => j.att.find((a) => a.id === id)!.pos;
/** Défenseur de `id`, entre lui et le panier, à la distance `d`. */
export const sur = (j: Jeu, id: string, d = 7): Pt => vers(A(j, id), PANIER, Math.min(d, dist(A(j, id), PANIER) * 0.6));
/** Le défenseur scripté ferme quand même la raquette si tu fonces dedans. */
export const aide = (j: Jeu, sinon: Pt): Pt => (j.porteur === "2" && dist(A(j, "2"), PANIER) < 40 ? sur(j, "2") : sinon);
/** Écran loin du ballon : tu as quitté l'aile pour le panier. */
export const coupe = (j: Jeu) => j.auto!.decide && (A(j, "2")[0] > 25 || A(j, "2")[1] < 41);
