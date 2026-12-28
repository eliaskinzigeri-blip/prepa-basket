// Types de la scène « terrain » (positions, flèches), positions nommées et distances. Repris de Prépa Basket.
// Pratique après chaque leçon : types des exercices, positions nommées du terrain et correction du tracé.
export type Pt = [number, number];
export type Pos = string | Pt;

export interface SceneUnit { id: string; pos: Pos; balle?: boolean; toi?: boolean }
export type FlecheType = "passe" | "coupe" | "dribble" | "ecran" | "tir";
/** `de` / `vers` : une position nommée, des coordonnées ou l'id d'un joueur de la scène. */
export interface Fleche { type: FlecheType; de: Pos; vers: Pos; via?: Pos[] }
export interface Etiquette { pos: Pos; texte: string }
/** `equipe` : le côté qui est TON équipe (stratégies). Absent = comportement des exercices (« toi » en surbrillance). */
export interface Scene { equipe?: "attaque" | "defense"; attaque: SceneUnit[]; defense: SceneUnit[]; fleches?: Fleche[]; etiquettes?: Etiquette[] }

export const SPOTS: Record<string, Pt> = {
  sommet: [50, 56], aile_g: [19, 42], aile_d: [81, 42], coin_g: [7, 13], coin_d: [93, 13],
  coude_g: [34, 39], coude_d: [66, 39], bloc_g: [34, 17], bloc_d: [66, 17], raquette: [50, 26], cercle: [50, 15],
  mi_g: [22, 30], mi_d: [78, 30], pointe_g: [33, 60], pointe_d: [67, 60], arriere_g: [14, 62], arriere_d: [86, 62], bas: [50, 78],
  // Hors du terrain (remises en jeu) : touche à côté de l'aile, ligne de fond derrière le panier
  touche_g: [-4, 45], touche_d: [104, 45], touche_haut_g: [-4, 22], touche_haut_d: [104, 22], fond: [50, -5], fond_g: [30, -5], fond_d: [70, -5],
};
export const resolve = (p: Pos): Pt => (typeof p === "string" ? SPOTS[p] : p);
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
