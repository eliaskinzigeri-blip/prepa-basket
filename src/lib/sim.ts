// Jeu libre : une vraie possession simulée en continu. Tu dessines ce que tu veux, pour n'importe quel attaquant ;
// il suit exactement ton trait, et la défense réagit pendant le mouvement (vitesse, inertie, temps de réaction, aides, switchs).
// Aucun tracé n'est refusé. Logique pure : ni React ni DOM, le temps avance par `step`.
import { dist, type Pt, type Scene } from "./scene";
import { placeDefense, type Systeme } from "./tactics";

export type Niveau = "debutant" | "intermediaire" | "pro";
export const PANIER: Pt = [50, 10];
const M = 0.15; // 1 unité du terrain = 0,15 m
export const metres = (u: number) => Math.round(u * M * 10) / 10;

interface Reglage { reaction: number; vitesse: number; interception: number; chrono: number }
/** Défense selon le niveau : temps de réaction (s), vitesse (unités/s), chance de couper une passe qui passe à portée, chrono (s). */
export const REGLAGES: Record<Niveau, Reglage> = {
  debutant: { reaction: 0.45, vitesse: 26, interception: 0.55, chrono: 40 },
  intermediaire: { reaction: 0.32, vitesse: 29, interception: 0.75, chrono: 32 },
  pro: { reaction: 0.22, vitesse: 32, interception: 0.9, chrono: 26 },
};
/** Réglage de la défense de cette partie : `serre` (0 à 1) la rend plus vive en plus de la rapprocher des tireurs. */
export const reglage = (j: Pick<Jeu, "niveau" | "serre">): Reglage => { const r = REGLAGES[j.niveau], s = j.serre ?? 0; return s ? { ...r, reaction: r.reaction * (1 - 0.45 * s), vitesse: r.vitesse * (1 + 0.14 * s), interception: Math.min(0.95, r.interception + 0.1 * s) } : r; };
const V_COURSE = 33, V_DRIBBLE = 28, V_PASSE = 85, ACCEL = 95;
/** Distance minimale entre deux joueurs (ils ne se traversent pas). */
export const CORPS = 6.6;

/** Temps pour marquer (s de jeu) : il baisse quand la défense monte. */
export const chrono = (j: Pick<Jeu, "niveau" | "serre">) => Math.round(REGLAGES[j.niveau].chrono * (1 - 0.4 * (j.serre ?? 0)));

export interface Joueur { id: string; pos: Pt; vel: Pt }
export interface Attaquant extends Joueur {
  chemin: Pt[];
  /** Écran demandé : défenseur visé, côté où se placer (±1), et s'il est posé. */
  ecran?: { sur: string; pour: string; cote: number; pose: boolean; contact: number } | null;
}
export interface Defenseur extends Joueur { cible: string; bloque: number; ecranJoue: string | null; indecis: number }
export interface Vol { de: Pt; vers: string | "panier"; t: number; duree: number; testes: string[] }
export interface Annonce { texte: string; pos: Pt; reste: number }
export type FinType = "tir" | "interception" | "chrono";
export interface Fin { type: FinType; tireur?: string; dedans?: boolean; points?: number; ev: number; espace?: number; distance?: number; par?: string; mieux: Occasion | null }
export interface Occasion { id: string; ev: number; espace: number; points: number; pres: boolean }

export interface Moment { occ: Occasion; porteur: string; t: number; duree: number; att: Pt[]; def: Pt[]; ballon: Pt }

export interface Jeu {
  niveau: Niveau;
  /** Défense serrée, de 0 (elle aide loin de son joueur) à 1 (elle garde les tireurs et sort vite). */
  serre?: number; systeme: Systeme | "inferiorite"; titre: string; consigne: string;
  att: Attaquant[]; def: Defenseur[];
  porteur: string | null; ballon: Pt; vol: Vol | null;
  /** Action dessinée pour un joueur qui n'a pas encore reçu le ballon : jouée à la réception. */
  attente: { id: string; pts: Pt[] } | null;
  t: number; reste: number; annonces: Annonce[]; fin: Fin | null;
  /** Ce que la défense a vu récemment : elle joue sur une image en retard (temps de réaction). */
  vu: { t: number; att: Pt[]; ballon: Pt; porteur: string | null }[];
  passes: number;
  /** Le meilleur moment de la possession : ce que tu aurais pu voir. */
  moment: Moment | null;
  /** Leçon : la défense suit un comportement précis (l'indice à lire) ; reçoit ses positions habituelles et les corrige. */
  script?: (j: Jeu, base: Pt[]) => Pt[];
  /** Leçon : une seule décision, puis les coéquipiers terminent l'action seuls (tir du receveur, passe au coupeur, panier au bout du drive). */
  auto?: { decide: boolean; coupeur: string | null; pause: number; depuis: number;
    /** Leçon de défense : ton placement, et l'instant de ta décision ; l'attaque joue alors toute seule. */
    place?: string; quand?: number };
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const len = (v: Pt) => Math.hypot(v[0], v[1]);
const vers = (a: Pt, b: Pt, d: number): Pt => { const v = sub(b, a), l = len(v) || 1; return [a[0] + (v[0] / l) * d, a[1] + (v[1] / l) * d]; };
const lerp = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const dans = (p: Pt): Pt => [clamp(p[0], 3, 97), clamp(p[1], 4, 91)];
export const longueur = (pts: Pt[]) => pts.reduce((n, p, i) => (i ? n + dist(p, pts[i - 1]) : 0), 0);
function aSegment(p: Pt, a: Pt, b: Pt): number {
  const v = sub(b, a), l2 = v[0] * v[0] + v[1] * v[1];
  return dist(p, lerp(a, b, l2 ? clamp(((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / l2, 0, 1) : 0));
}

// ------------------------------------------------------------------ Tir

export const troisPoints = (p: Pt) => (p[1] < 19.4 ? p[0] <= 7 || p[0] >= 93 : dist(p, PANIER) >= 45);
/** Espace du tireur : distance du défenseur le plus proche ; un défenseur dans son dos gêne moins. */
export function espace(p: Pt, defs: Pt[]): number {
  const versP = sub(PANIER, p), l = len(versP) || 1;
  return defs.reduce((m, d) => {
    const v = sub(d, p), dd = len(v) || 0.01;
    const face = (v[0] * versP[0] + v[1] * versP[1]) / (dd * l); // 1 = entre lui et le panier, -1 = dans son dos
    return Math.min(m, dd * (face < 0 ? 1.35 : 1));
  }, 60);
}
/** Réussite d'un tir : baisse avec la distance (vite au-delà de 7,5 m) et quand un défenseur est près. */
export function tir(p: Pt, defs: Pt[]): { p: number; points: number; ev: number; espace: number } {
  const m = dist(p, PANIER) * M, e = espace(p, defs);
  const table: [number, number][] = [[0, 0.68], [1.5, 0.62], [3, 0.46], [5, 0.4], [6.75, 0.35], [7.6, 0.31], [8.5, 0.18], [10, 0.05], [14, 0.01]];
  let k = 0; while (k < table.length - 2 && table[k + 1][0] < m) k++;
  const base = table[k][1] + ((table[k + 1][1] - table[k][1]) * clamp(m - table[k][0], 0, table[k + 1][0] - table[k][0])) / (table[k + 1][0] - table[k][0]);
  const gene = clamp(0.35 + (e - 5) * 0.075, 0.35, 1); // collé (≤ 0,8 m) : 35 % ; libre à partir de 2 m
  const points = troisPoints(p) ? 3 : 2, r = base * gene;
  return { p: r, points, ev: r * points, espace: e };
}
/** Le meilleur tir possible maintenant : celui du porteur, ou celui d'un coéquipier que la passe peut atteindre. */
export function meilleureOccasion(j: Jeu, sauf?: string): Occasion | null {
  const h = j.att.find((a) => a.id === j.porteur);
  if (!h) return null;
  const defs = j.def.map((d) => d.pos);
  let best: Occasion | null = null;
  for (const a of j.att) {
    if (a.id === sauf) continue;
    let p = a.pos, ds = defs, k = 1;
    if (a.id !== h.id) {
      if (defs.some((d) => dist(d, h.pos) > 7.5 && dist(d, a.pos) > 4 && aSegment(d, h.pos, a.pos) < 4.5)) continue; // passe coupée
      // pendant la passe, le défenseur le plus proche revient sur lui
      const tps = Math.max(0, dist(h.pos, a.pos) / V_PASSE - 0.1) * reglage(j).vitesse * 0.7;
      ds = defs.map((d) => (dist(d, a.pos) > 7 ? vers(d, a.pos, Math.min(tps, dist(d, a.pos) - 6)) : d));
      p = a.pos; k = 0.96;
    }
    const t = tir(p, ds), ev = t.ev * k;
    if (!best || ev > best.ev) best = { id: a.id, ev, espace: t.espace, points: t.points, pres: dist(p, PANIER) < 16 };
  }
  return best;
}

// ------------------------------------------------------------------ Situations de départ

type Depart = { titre: string; consigne: string; att: [string, Pt][]; def?: Pt[]; systeme: Systeme | "inferiorite"; ballon?: string; niveaux: Niveau[] };
const TOUS: Niveau[] = ["debutant", "intermediaire", "pro"];
const DEHORS: [string, Pt][] = [["1", [50, 60]], ["2", [17, 44]], ["3", [83, 44]], ["4", [6, 15]], ["5", [94, 15]]];
const QUATRE_UN: [string, Pt][] = [["1", [42, 60]], ["2", [14, 40]], ["3", [84, 45]], ["4", [94, 15]], ["5", [32, 18]]];
const CORNES: [string, Pt][] = [["1", [50, 62]], ["2", [6, 15]], ["3", [94, 15]], ["4", [35, 41]], ["5", [65, 41]]];
const TROIS_DEUX: [string, Pt][] = [["1", [50, 60]], ["2", [16, 43]], ["3", [84, 43]], ["4", [32, 19]], ["5", [68, 19]]];
export const DEPARTS: Depart[] = [
  { titre: "2 contre 1", consigne: "Fixe le défenseur, puis donne ou termine.", att: [["1", [36, 72]], ["2", [68, 70]]], def: [[50, 34]], systeme: "inferiorite", niveaux: ["debutant", "intermediaire"] },
  { titre: "3 contre 2", consigne: "Un joueur est forcément libre : trouve-le vite.", att: [["1", [50, 74]], ["2", [16, 64]], ["3", [84, 64]]], def: [[50, 44], [50, 24]], systeme: "inferiorite", niveaux: TOUS },
  { titre: "4 contre 3", consigne: "Fais bouger la défense, puis passe au joueur libre.", att: [["1", [44, 66]], ["2", [14, 48]], ["3", [86, 46]], ["4", [92, 16]]], def: [[46, 48], [34, 24], [66, 22]], systeme: "inferiorite", niveaux: TOUS },
  { titre: "Défenseur en retard", consigne: "Ton défenseur court vers toi : tire vite ou attaque-le.", att: DEHORS, systeme: "individuelle", niveaux: TOUS, ballon: "retard" },
  { titre: "5 contre 5, tous dehors", consigne: "La raquette est vide : coupes et drives.", att: DEHORS, systeme: "individuelle", niveaux: TOUS },
  { titre: "Pick and roll", consigne: "Amène un grand poser un écran sur le défenseur du porteur.", att: CORNES, systeme: "individuelle", niveaux: TOUS, ballon: "1" },
  { titre: "Un joueur à l'intérieur", consigne: "Sers-toi du 5 près du panier, ou des tireurs autour.", att: QUATRE_UN, systeme: "individuelle", niveaux: TOUS },
  { titre: "Contre la pression", consigne: "Ils sont collés à vous : coupe dans leur dos.", att: DEHORS, systeme: "pression", niveaux: ["intermediaire", "pro"] },
  { titre: "Contre une zone 2-3", consigne: "Fais circuler vite et place quelqu'un au milieu.", att: TROIS_DEUX, systeme: "zone_2_3", niveaux: ["intermediaire", "pro"] },
  { titre: "Contre une zone 3-2", consigne: "Les coins et la ligne de fond sont ouverts.", att: DEHORS, systeme: "zone_3_2", niveaux: ["pro"] },
];

export function nouveauJeu(niveau: Niveau, rng: () => number = Math.random, toi = "2", index?: number, serre = 0): Jeu {
  // Défense serrée : plus de situations où l'on est déjà libre au départ
  const choix = DEPARTS.filter((d) => d.niveaux.includes(niveau) && !(serre >= 0.5 && (d.ballon === "retard" || d.systeme === "inferiorite")));
  const d = index != null ? DEPARTS[index] : choix[Math.floor(rng() * choix.length)];
  const miroir = rng() < 0.5, bruit = () => (rng() - 0.5) * 3;
  const m = (p: Pt): Pt => dans([miroir ? 100 - p[0] : p[0], p[1]]);
  const att: Attaquant[] = d.att.map(([id, p]) => ({ id, pos: dans([m(p)[0] + bruit(), p[1] + bruit()]), vel: [0, 0], chemin: [] }));
  const aMoi = att.some((a) => a.id === toi) ? toi : "1";
  const retard = d.ballon === "retard";
  const porteur = retard ? aMoi : d.ballon ?? (rng() < 0.5 ? aMoi : "1");
  const nd = (id: string, pos: Pt, cible: string): Defenseur => ({ id, pos, vel: [0, 0], cible, bloque: 0, ecranJoue: null, indecis: 0 });
  const def = d.def ? d.def.map((p, i) => nd(`D${i + 1}`, m(p), att[Math.min(i, att.length - 1)].id)) : att.map((a) => nd(`D${a.id}`, [...a.pos] as Pt, a.id));
  const h = att.find((a) => a.id === porteur)!;
  const j: Jeu = { niveau, systeme: d.systeme, titre: d.titre, consigne: d.consigne, att, def, porteur, ballon: [...h.pos] as Pt, vol: null, attente: null, t: 0, reste: chrono({ niveau, serre }), annonces: [], fin: null, vu: [], passes: 0, moment: null, ...(serre ? { serre } : {}) };
  if (!d.def) {
    const c = cibles(j, att.map((a) => a.pos), h.pos, porteur);
    j.def.forEach((x, i) => { x.pos = [...c[i]] as Pt; });
  }
  if (retard) { const x = j.def.find((q) => q.cible === porteur)!; x.pos = lerp(h.pos, [50, 26], 0.75); } // il était parti aider
  return j;
}

export const versScene = (j: Jeu): Scene => ({ attaque: j.att.map((a) => ({ id: a.id, pos: a.pos, ...(a.id === j.porteur ? { balle: true } : {}) })), defense: j.def.map((d) => ({ id: d.id, pos: d.pos })) });

// ------------------------------------------------------------------ Tes ordres

export type Ordre = "ecran" | "passe" | "tir" | "dribble" | "course" | "attente";
/** Attaquant visé par le doigt : le plus proche du début du trait (jamais de refus). */
export const viser = (j: Jeu, p: Pt): string => [...j.att].sort((a, b) => dist(a.pos, p) - dist(b.pos, p))[0].id;
const annoncer = (j: Jeu, texte: string, pos: Pt) => { j.annonces = [...j.annonces.filter((a) => a.texte !== texte), { texte, pos: [...pos] as Pt, reste: 1.2 }]; };

/** Un trait = un ordre. Porteur : vers un coéquipier, passe ; jusqu'au cercle, tir ; ailleurs, dribble. Les autres courent le long du trait. */
export function tracer(j: Jeu, id: string, pts: Pt[]): Ordre | null {
  if (j.fin || !pts.length) return null;
  const a = j.att.find((x) => x.id === id);
  if (!a) return null;
  if (j.vol && j.vol.vers === id) { j.attente = { id, pts }; return "attente"; }
  const fin = pts[pts.length - 1];
  if (id === j.porteur) {
    if (dist(fin, PANIER) <= 6) { lancerTir(j); return "tir"; }
    const t = j.att.filter((x) => x.id !== id && dist(x.pos, fin) <= 9).sort((x, y) => dist(x.pos, fin) - dist(y.pos, fin))[0];
    if (t) { passer(j, t.id); return "passe"; }
  }
  a.ecran = null;
  if (id !== j.porteur) {
    const e = viserEcran(j, a, fin);
    if (e) { a.ecran = e; a.chemin = [placeEcran(j, e)]; annoncer(j, "ÉCRAN", j.def.find((d) => d.id === e.sur)!.pos); return "ecran"; }
  }
  // Le trait commence sous le doigt, pas exactement sur le joueur : l'écart se résorbe au début du parcours
  const ecart = sub(a.pos, pts[0]), total = longueur(pts) || 1;
  let fait = 0;
  a.chemin = pts.map((p, i) => { if (i) fait += dist(p, pts[i - 1]); const k = Math.max(0, 1 - fait / Math.min(total, 14)); return dans([p[0] + ecart[0] * k, p[1] + ecart[1] * k]); }).slice(1);
  if (!a.chemin.length) a.chemin = [dans(fin)];
  return id === j.porteur ? "dribble" : "course";
}
/** Un trait qui finit sur un coéquipier ou sur le défenseur qui le marque = un écran sur ce défenseur. Pas besoin d'être précis. */
function viserEcran(j: Jeu, a: Attaquant, fin: Pt): Attaquant["ecran"] {
  const homme = (d: Defenseur) => j.att.find((x) => x.id !== a.id && (dist(x.pos, d.pos) < 16 || x.id === j.porteur) && x.id === (j.systeme === "individuelle" || j.systeme === "pression" ? d.cible : [...j.att].sort((p, q) => dist(p.pos, d.pos) - dist(q.pos, d.pos))[0].id));
  const c = j.def.map((d) => ({ d, h: homme(d) })).filter((x) => x.h && x.d.cible !== a.id)
    .map((x) => ({ ...x, l: Math.min(dist(x.d.pos, fin), dist(x.h!.pos, fin) + (x.h!.id === j.porteur ? 0 : 3)) + dist(x.d.pos, x.h!.pos) * 0.05 })).sort((x, y) => x.l - y.l)[0];
  if (!c || c.l > 10.5) return null;
  // Du côté où finit le trait ; s'il finit pile dessus, du côté d'où arrive l'écran
  const axe = sub(c.h!.pos, c.d.pos), l = len(axe) || 1, n: Pt = [-axe[1] / l, axe[0] / l];
  const lat = (p: Pt) => (p[0] - c.d.pos[0]) * n[0] + (p[1] - c.d.pos[1]) * n[1];
  return { sur: c.d.id, pour: c.h!.id, contact: 0, cote: (Math.abs(lat(fin)) > 2.5 ? lat(fin) : lat(a.pos)) >= 0 ? 1 : -1, pose: false };
}
/** Où se planter : épaule contre épaule avec le défenseur, sur le côté. */
function placeEcran(j: Jeu, e: NonNullable<Attaquant["ecran"]>): Pt {
  const d = j.def.find((x) => x.id === e.sur)!, h = j.att.find((a) => a.id === e.pour)!, axe = sub(h.pos, d.pos), l = len(axe) || 1;
  return dans([d.pos[0] + (-axe[1] / l) * e.cote * (CORPS + 0.2), d.pos[1] + (axe[0] / l) * e.cote * (CORPS + 0.2)]);
}

/** Fait courir un joueur le long d'un trait, sans l'interpréter (leçons : la décision est déjà reconnue). */
export function suivre(j: Jeu, id: string, pts: Pt[]) {
  const a = j.att.find((x) => x.id === id);
  if (a) a.chemin = pts.map(dans);
}
/** Un appui : sur le porteur il tire, sur un coéquipier il reçoit la passe. */
export function toucher(j: Jeu, p: Pt): Ordre | null {
  if (j.fin || !j.porteur) return null;
  const id = viser(j, p);
  if (dist(j.att.find((a) => a.id === id)!.pos, p) > 12) return null;
  if (id === j.porteur) { lancerTir(j); return "tir"; }
  passer(j, id); return "passe";
}
export function passer(j: Jeu, id: string) {
  const h = j.att.find((a) => a.id === j.porteur), r = j.att.find((a) => a.id === id);
  if (!h || !r) return;
  h.chemin = []; j.porteur = null; j.passes++;
  j.vol = { de: [...h.pos] as Pt, vers: id, t: 0, duree: Math.max(0.16, dist(h.pos, r.pos) / V_PASSE), testes: [] };
}
let tirage: () => number = Math.random;
export function lancerTir(j: Jeu) {
  const h = j.att.find((a) => a.id === j.porteur);
  if (!h) return;
  const s = tir(h.pos, j.def.map((d) => d.pos)), autre = meilleureOccasion(j, h.id);
  j.att.forEach((a) => { a.chemin = []; });
  j.porteur = null;
  j.vol = { de: [...h.pos] as Pt, vers: "panier", t: 0, duree: 0.45 + dist(h.pos, PANIER) / 110, testes: [] };
  j.fin = { type: "tir", tireur: h.id, dedans: tirage() < s.p, points: s.points, ev: s.ev, espace: s.espace, distance: dist(h.pos, PANIER), mieux: autre && autre.ev > s.ev + 0.15 ? autre : null };
}

// ------------------------------------------------------------------ La défense réfléchit

/** Où chaque défenseur veut être, d'après ce qu'il voit (positions, ballon, porteur). */
export function cibles(j: Jeu, att: Pt[], ballon: Pt, porteur: string | null): Pt[] {
  const pos = (id: string) => att[j.att.findIndex((a) => a.id === id)];
  if (j.systeme === "inferiorite") {
    // En infériorité : le plus proche arrête le ballon, les autres se partagent les attaquants restants en protégeant le panier
    const ordre = j.def.map((d, i) => [i, dist(d.pos, vers(ballon, PANIER, 8))] as const).sort((a, b) => a[1] - b[1]).map(([i]) => i);
    const out: Pt[] = [];
    const loin = dist(ballon, PANIER);
    const libres = att.filter((_, i) => j.att[i].id !== porteur).sort((a, b) => dist(a, PANIER) - dist(b, PANIER));
    ordre.forEach((i, rang) => {
      if (rang === 0) { out[i] = loin > 48 ? lerp(ballon, PANIER, 0.45) : vers(ballon, PANIER, Math.min(7.5, Math.max(4, loin - 5))); return; }
      const n = j.def.length - 1, part = libres.filter((_, k) => k % n === rang - 1);
      const g = part.length ? ([part.reduce((s, p) => s + p[0], 0) / part.length, part.reduce((s, p) => s + p[1], 0) / part.length] as Pt) : PANIER;
      out[i] = lerp(g, [50, 18], 0.5);
    });
    return out;
  }
  if (j.systeme !== "individuelle" && j.systeme !== "pression") {
    const sc: Scene = { attaque: j.att.map((a, i) => ({ id: a.id, pos: att[i], ...(dist(att[i], ballon) < 1 ? { balle: true } : {}) })), defense: j.def.map((d) => ({ id: d.id, pos: d.pos })) };
    if (!sc.attaque.some((u) => u.balle)) sc.attaque = [{ id: "b", pos: ballon, balle: true }, ...sc.attaque];
    const z = placeDefense(sc, j.systeme).defense.map((u) => u.pos as Pt);
    return j.serre ? zoneSerree(z, att, ballon, j.serre) : z;
  }
  const press = j.systeme === "pression", serre = j.serre ?? 0;
  const out = j.def.map((d) => {
    const m = pos(d.cible), dp = dist(m, PANIER);
    if (d.cible === porteur || dist(m, ballon) < 2) {
      const loin = Math.max(0, dp - 56) * 0.6; // porteur loin du panier : on ne va pas le chercher trop haut
      return vers(m, PANIER, Math.min(dp * 0.6, (press ? 6.6 : 7.5) + (press ? 0 : loin)));
    }
    // Son joueur pose un écran sur le ballon : il recule pour protéger le panier (c'est ce qui ouvre le jeu à deux)
    const pose = j.att.find((a) => a.id === d.cible)?.ecran;
    if (pose && porteur && j.def.find((x) => x.id === pose.sur)?.cible === porteur) return lerp(m, PANIER, 0.5);
    if (dp < 20) return lerp(vers(m, PANIER, Math.min(6.6, dp * 0.6)), ballon, 0.06); // près du panier : entre lui et le cercle
    if (press) return lerp(vers(m, PANIER, 6), ballon, 0.12);
    const ecart = clamp((dist(m, ballon) - 20) / 60, 0, 1); // plus le ballon est loin, plus on s'écarte de son joueur pour aider
    return lerp(vers(m, PANIER, 8), [50, 24], 0.08 * (1 - serre) + ecart * 0.38 * (1 - 0.72 * serre));
  });
  // Aide : le porteur a dépassé son défenseur et approche du panier, le plus proche du chemin vient fermer
  const gardien = j.def.findIndex((d) => d.cible === porteur);
  if (porteur && gardien >= 0 && dist(ballon, PANIER) < 38) {
    const battu = dist(j.def[gardien].pos, PANIER) > dist(ballon, PANIER) - 1 || aSegment(j.def[gardien].pos, ballon, PANIER) > 8;
    if (battu) {
      const barrage = vers(ballon, PANIER, Math.min(9, dist(ballon, PANIER) * 0.55));
      const k = j.def.map((d, i) => [i, dist(d.pos, barrage)] as const).filter(([i]) => i !== gardien).sort((a, b) => a[1] - b[1])[0];
      if (k && k[1] < 26 && !j.script) { out[k[0]] = barrage; if (j.def[k[0]].indecis <= 0) { annoncer(j, "AIDE !", j.def[k[0]].pos); j.def[k[0]].indecis = 2.5; } }
    }
  }
  return out;
}

/** Une bonne défense se parle : si deux défenseurs sont chacun plus près du joueur de l'autre, ils échangent. */
function echanger(j: Jeu, att: Pt[]) {
  const pos = (id: string) => att[j.att.findIndex((a) => a.id === id)], seuil = 22 - 16 * j.serre!;
  // Loin du panier et sans ballon, un retard coûte moins cher
  const c = (d: Defenseur, id: string) => dist(d.pos, vers(pos(id), PANIER, 7)) * (id === j.porteur ? 1.5 : 1);
  for (let a = 0; a < j.def.length; a++) for (let b = a + 1; b < j.def.length; b++) {
    const x = j.def[a], y = j.def[b];
    if (c(x, x.cible) + c(y, y.cible) - c(x, y.cible) - c(y, x.cible) <= seuil) continue;
    [x.cible, y.cible] = [y.cible, x.cible];
    x.ecranJoue = y.ecranJoue = null; x.bloque = y.bloque = 0;
    annoncer(j, "SWITCH !", x.pos);
  }
}

/** Zone d'une bonne équipe : quelqu'un sort toujours sur le ballon, et les plus proches se rapprochent des tireurs. */
function zoneSerree(z: Pt[], att: Pt[], ballon: Pt, serre: number): Pt[] {
  const pris = new Set<number>(), out = z.map((p) => [...p] as Pt);
  const tireurs = [...att].filter((a) => dist(a, PANIER) < 54).sort((a, b) => dist(a, ballon) - dist(b, ballon));
  tireurs.forEach((a, k) => {
    const i = z.map((p, n) => [n, dist(p, a)] as const).filter(([n]) => !pris.has(n)).sort((x, y) => x[1] - y[1])[0]?.[0];
    if (i == null || dist(z[i], a) > 34) return;
    pris.add(i);
    out[i] = lerp(z[i], vers(a, PANIER, Math.min(7.5, dist(a, PANIER) * 0.6)), k === 0 ? serre : serre * 0.62);
  });
  return out;
}

/** Accélère vers la cible et ralentit en arrivant (pas de glissement à vitesse constante). */
function courir(q: Joueur, but: Pt, vmax: number, dt: number) {
  const v = sub(but, q.pos), l = len(v), voulu = Math.min(vmax, l * 5.5);
  const cible: Pt = l > 0.05 ? [(v[0] / l) * voulu, (v[1] / l) * voulu] : [0, 0];
  const dv = sub(cible, q.vel), ld = len(dv), k = ld > ACCEL * dt ? (ACCEL * dt) / ld : 1;
  q.vel = [q.vel[0] + dv[0] * k, q.vel[1] + dv[1] * k];
  q.pos = [q.pos[0] + q.vel[0] * dt, q.pos[1] + q.vel[1] * dt];
}

/** Avance le jeu de `dt` secondes (petits pas internes). Modifie `j` sur place. */
export function avancer(j: Jeu, dt: number, rng: () => number = Math.random) {
  tirage = rng;
  let r = Math.min(dt, 0.1);
  while (r > 1e-6) { const h = Math.min(r, 1 / 60); pas(j, h, rng); r -= h; }
}

function pas(j: Jeu, dt: number, rng: () => number) {
  const regl = reglage(j);
  j.t += dt;
  j.annonces = j.annonces.map((a) => ({ ...a, reste: a.reste - dt })).filter((a) => a.reste > 0);
  if (!j.fin) {
    j.reste -= dt;
    if (j.reste <= 0 && !j.vol) { j.reste = 0; j.fin = { type: "chrono", ev: 0, mieux: meilleureOccasion(j) }; }
  }

  // --- Attaquants : ils suivent leur trait
  for (const a of j.att) {
    const balle = a.id === j.porteur;
    if (a.ecran && !a.ecran.pose && !j.fin) {
      // Il suit le défenseur jusqu'au contact, puis ne bouge plus
      const but = placeEcran(j, a.ecran), d = j.def.find((x) => x.id === a.ecran!.sur)!;
      if (dist(a.pos, d.pos) < CORPS + 1.8) a.ecran.contact += dt;
      if (dist(a.pos, but) < 1.6 || (dist(a.pos, d.pos) < CORPS + 0.6 && dist(a.pos, but) < 5) || a.ecran.contact > 0.35) { a.ecran.pose = true; a.chemin = []; j.annonces = j.annonces.filter((x) => x.texte !== "ÉCRAN"); annoncer(j, "ÉCRAN POSÉ", a.pos); }
      else {
        // Le défenseur est sur la ligne droite : on passe derrière lui
        const h = j.att.find((x) => x.id === a.ecran!.pour), axe = h ? sub(d.pos, h.pos) : ([0, -1] as Pt), l = len(axe) || 1;
        a.chemin = aSegment(d.pos, a.pos, but) < CORPS - 0.6 && dist(a.pos, but) > 5 ? [dans([d.pos[0] + (axe[0] / l) * (CORPS + 2.5) + (but[0] - d.pos[0]) * 0.45, d.pos[1] + (axe[1] / l) * (CORPS + 2.5) + (but[1] - d.pos[1]) * 0.45]), but] : [but];
      }
    }
    if (!a.chemin.length || j.fin) { courir(a, a.pos, 0, dt); a.pos = dans(a.pos); continue; }
    let vmax = balle ? V_DRIBBLE : V_COURSE;
    // Un défenseur planté devant ralentit : on ne passe pas à travers lui
    const suite = a.chemin[Math.min(2, a.chemin.length - 1)], dir = sub(suite, a.pos), ld = len(dir) || 1;
    for (const d of j.def) { const v = sub(d.pos, a.pos), l = len(v) || 0.01; if (l < CORPS + 1.2 && (v[0] * dir[0] + v[1] * dir[1]) / (l * ld) > 0.6) vmax *= balle ? 0.4 : 0.55; }
    let reste = 0; for (let k = 0; k < a.chemin.length; k++) reste += dist(k ? a.chemin[k - 1] : a.pos, a.chemin[k]);
    const v = Math.min(vmax, len(a.vel) + ACCEL * dt, Math.max(6, reste * 6));
    let av = v * dt; const avant = a.pos;
    while (av > 0 && a.chemin.length) { const d = dist(a.pos, a.chemin[0]); if (d <= av) { a.pos = a.chemin.shift()!; av -= d; } else { a.pos = vers(a.pos, a.chemin[0], av); av = 0; } }
    a.vel = [(a.pos[0] - avant[0]) / dt, (a.pos[1] - avant[1]) / dt];
    // Il ne s'arrête pas sur un coéquipier
    if (j.att.some((b) => b !== a && dist(b.pos, a.pos) < CORPS && reste < CORPS + 2)) a.chemin = [];
  }

  // Deux attaquants se contournent au lieu de se traverser : le plus rapide s'écarte
  for (let x = 0; x < j.att.length; x++) for (let y = x + 1; y < j.att.length; y++) {
    const a = j.att[x], b = j.att[y], v = sub(b.pos, a.pos), l = len(v) || 0.01, manque = 5.4 - l;
    if (manque <= 0) continue;
    const part = len(b.vel) / (len(a.vel) + len(b.vel) || 1), u: Pt = [v[0] / l, v[1] / l];
    b.pos = dans([b.pos[0] + u[0] * manque * part, b.pos[1] + u[1] * manque * part]);
    a.pos = dans([a.pos[0] - u[0] * manque * (1 - part), a.pos[1] - u[1] * manque * (1 - part)]);
    // De face, on ne reste pas collé : celui qui court glisse autour de l'autre
    const [q, o] = part > 0.5 ? [b, a] : [a, b];
    while (q.chemin.length > 1 && dist(q.chemin[0], o.pos) < 6) q.chemin.shift();
    if (q.chemin.length && len(q.vel) > 1) {
      const w = sub(q.pos, o.pos), lw = len(w) || 1, g = sub(q.chemin[0], q.pos), sens = -w[1] * g[0] + w[0] * g[1] >= 0 ? 1 : -1;
      q.pos = dans([q.pos[0] + (-w[1] / lw) * sens * 24 * dt, q.pos[1] + (w[0] / lw) * sens * 24 * dt]);
    }
  }

  if (j.auto?.decide && !j.fin) terminer(j, dt);
  if (!j.auto && !j.fin && j.porteur) reperer(j, dt);

  // --- Ballon
  const h = j.att.find((a) => a.id === j.porteur);
  if (h) j.ballon = [...h.pos] as Pt;
  if (j.vol) {
    const v = j.vol; v.t += dt;
    const but = v.vers === "panier" ? PANIER : j.att.find((a) => a.id === v.vers)!.pos, k = clamp(v.t / v.duree, 0, 1);
    j.ballon = lerp(v.de, but, k);
    if (v.vers !== "panier") {
      for (const d of j.def) {
        if ((j.script && dist(d.pos, v.de) < 9.5) || v.testes.includes(d.id) || dist(d.pos, j.ballon) > 3.6 || dist(v.de, j.ballon) < 7 || dist(but, j.ballon) < 3) continue;
        v.testes.push(d.id);
        if (rng() < regl.interception) { j.vol = null; j.ballon = [...d.pos] as Pt; j.att.forEach((a) => { a.chemin = []; }); j.fin = { type: "interception", par: d.id, ev: 0, mieux: null }; return; }
      }
    }
    if (k >= 1) {
      j.vol = null;
      if (v.vers !== "panier") {
        j.porteur = v.vers;
        const w = j.attente; j.attente = null;
        if (w && w.id === v.vers) tracer(j, w.id, w.pts);
      }
    }
  }

  // --- Défense : elle joue sur ce qu'elle a vu il y a un instant
  j.vu.push({ t: j.t, att: j.att.map((a) => [...a.pos] as Pt), ballon: [...j.ballon] as Pt, porteur: j.porteur ?? (j.vol && j.vol.vers !== "panier" ? j.vol.vers : null) });
  while (j.vu.length > 2 && j.vu[1].t <= j.t - regl.reaction) j.vu.shift();
  if (j.fin && !j.vol) { j.def.forEach((d) => courir(d, d.pos, 0, dt)); return; }
  const vu = j.vu[0];
  if (j.serre && !j.script && (j.systeme === "individuelle" || j.systeme === "pression")) echanger(j, vu.att);
  let but = cibles(j, vu.att, vu.ballon, vu.porteur);
  if (j.script) but = j.script(j, but);
  // Bloqué par un écran : il pousse, puis fait le tour côté panier
  if (!j.script) j.def.forEach((d, i) => {
    const s = d.bloque > 0.35 - 0.22 * (j.serre ?? 0) && d.ecranJoue ? j.att.find((a) => a.id === d.ecranJoue) : null;
    if (s && dist(s.pos, d.pos) < CORPS + 2) but[i] = vers(s.pos, PANIER, CORPS + 2);
  });
  j.def.forEach((d, i) => {
    d.indecis = Math.max(0, d.indecis - dt);
    courir(d, but[i], regl.vitesse, dt);
  });
  // Les corps : un défenseur ne traverse ni un attaquant (c'est ce qui fait marcher un écran) ni un autre défenseur
  for (let it = 0; it < 3; it++) {
    j.def.forEach((d, i) => {
      for (const a of j.att) {
        const v = sub(d.pos, a.pos), l = len(v) || 0.01;
        if (l >= CORPS) continue;
        d.pos = [d.pos[0] + (v[0] / l) * (CORPS - l), d.pos[1] + (v[1] / l) * (CORPS - l)];
        const vn = (d.vel[0] * v[0] + d.vel[1] * v[1]) / l;
        if (vn < 0) d.vel = [d.vel[0] - (vn * v[0]) / l, d.vel[1] - (vn * v[1]) / l];
      }
      for (let k = i + 1; k < j.def.length; k++) {
        const e = j.def[k], v = sub(e.pos, d.pos), l = len(v) || 0.01;
        if (l >= CORPS) continue;
        const p = (CORPS - l) / 2;
        d.pos = [d.pos[0] - (v[0] / l) * p, d.pos[1] - (v[1] / l) * p]; e.pos = [e.pos[0] + (v[0] / l) * p, e.pos[1] + (v[1] / l) * p];
      }
      d.pos = dans(d.pos);
    });
  }
  if (!j.script && (j.systeme === "individuelle" || j.systeme === "pression")) ecrans(j, but, dt, rng);
}

/** Retient la meilleure occasion de la possession, si elle a duré assez longtemps pour être jouable. */
function reperer(j: Jeu, dt: number) {
  const o = meilleureOccasion(j), m = j.moment;
  if (!o || o.ev < 0.85) return;
  const suite = m && m.occ.id === o.id && j.t - (m.t + m.duree) < dt * 1.6;
  if (suite) { m.duree += dt; if (o.ev > m.occ.ev) { m.occ = o; m.att = j.att.map((a) => [...a.pos] as Pt); m.def = j.def.map((d) => [...d.pos] as Pt); m.ballon = [...j.ballon] as Pt; m.porteur = j.porteur!; } return; }
  if (m && m.duree >= 0.3 && o.ev < m.occ.ev + 0.08) return; // on garde l'ancien : il était au moins aussi bon
  j.moment = { occ: o, porteur: j.porteur!, t: j.t, duree: dt, att: j.att.map((a) => [...a.pos] as Pt), def: j.def.map((d) => [...d.pos] as Pt), ballon: [...j.ballon] as Pt };
}
/** Le moment à montrer à la fin : seulement s'il valait nettement mieux que ce qui a été fait. */
export const momentRate = (j: Jeu): Moment | null => (j.fin && j.moment && j.moment.duree >= 0.3 && j.moment.occ.ev > j.fin.ev + 0.2 ? j.moment : null);

/** Fin automatique d'une action de leçon : une décision, et l'action se joue jusqu'au tir. */
function terminer(j: Jeu, dt: number) {
  const a = j.auto!, h = j.att.find((x) => x.id === j.porteur);
  if (!h) { a.pause = 0; return; }
  if (a.place) { attaquer(j, h); return; }
  const c = a.coupeur && a.coupeur !== h.id ? j.att.find((x) => x.id === a.coupeur) : null;
  if (c) { a.depuis += dt; if (dist(c.pos, PANIER) < 27 || !c.chemin.length || a.depuis > 2.4) { a.depuis = 0; passer(j, c.id); } return; }
  a.depuis += dt;
  if (h.chemin.length && a.depuis < 2.4) return; // il dribble encore (arrêté par la défense, il finit par tirer)
  a.pause += dt;
  if (a.pause > (dist(h.pos, PANIER) < 18 ? 0.05 : 0.22)) lancerTir(j);
}

/** L'attaque punit : elle prend le bon tir ou la bonne passe dès qu'ils existent, et devient moins exigeante avec le temps. */
function attaquer(j: Jeu, h: Attaquant) {
  const t = j.t - j.auto!.quand! - 0.65;
  if (t < 0) return;
  // Lancé vers le panier avec de la place : il va au bout
  if (h.chemin.length && t < 1.6 && espace(h.pos, j.def.map((d) => d.pos)) > 9) return;
  const o = meilleureOccasion(j), seuil = Math.max(0.3, 1.05 - 0.45 * t);
  if (t > 2.2 || (o && o.ev >= seuil && o.id === h.id)) lancerTir(j);
  else if (o && o.ev >= seuil) passer(j, o.id);
}

/** Écran : un attaquant arrêté sur la route d'un défenseur. Celui-ci lutte pour passer, ou les deux défenseurs switchent. */
function ecrans(j: Jeu, but: Pt[], dt: number, rng: () => number) {
  j.def.forEach((d, i) => {
    const s = j.att.find((a) => a.id !== d.cible && len(a.vel) < 9 && dist(a.pos, d.pos) < CORPS + 0.9 && dist(d.pos, but[i]) > 5
      && ((a.pos[0] - d.pos[0]) * (but[i][0] - d.pos[0]) + (a.pos[1] - d.pos[1]) * (but[i][1] - d.pos[1])) > 0);
    if (!s) { d.bloque = Math.max(0, d.bloque - dt * 0.5); if (d.bloque === 0) d.ecranJoue = null; return; }
    d.vel = [d.vel[0] * 0.8, d.vel[1] * 0.8];
    d.bloque += dt;
    if (d.bloque < 0.18 || d.ecranJoue === s.id) return;
    d.ecranJoue = s.id;
    const e = j.def.find((x) => x.cible === s.id);
    if (e && rng() < 0.6) { e.cible = d.cible; d.cible = s.id; annoncer(j, "SWITCH !", d.pos); }
    else if (!s.ecran) annoncer(j, "ÉCRAN", s.pos);
  });
}

// ------------------------------------------------------------------ Verdict

/** Note de la possession, de 0 à 100 : la qualité du tir obtenu, pas sa réussite. */
export const note = (f: Fin) => (f.type === "tir" ? Math.round(clamp(f.ev / 1.0, 0, 1) * 100) : 0);
const m1 = (u: number) => String(metres(u)).replace(".", ",");
export function verdict(f: Fin, rate: Moment | null = null): { titre: string; texte: string; ton: "ok" | "info" | "error" } {
  if (rate) {
    const o = rate.occ, moi = o.id === rate.porteur, ou = o.pres ? "tout près du panier" : o.points === 3 ? "à 3 points" : "à mi-distance";
    const texte = moi ? `Regarde ce moment : le ${o.id} avait le ballon ${ou}, avec ${m1(o.espace)} m d'espace. Il fallait tirer.` : `Regarde ce moment : le ${o.id} était libre ${ou}, avec ${m1(o.espace)} m d'espace. Il fallait lui passer.`;
    return { titre: f.type === "interception" ? "Passe interceptée" : f.type === "chrono" ? "Temps écoulé" : `Tir ${note(f) >= 45 ? "moyen" : "difficile"} : ${f.dedans ? "dedans quand même" : "raté"}`, texte, ton: f.type === "tir" ? "info" : "error" };
  }
  if (f.type === "interception") return { titre: "Passe interceptée", texte: `Le défenseur ${f.par?.replace("D", "")} était sur la ligne de passe. Attends qu'il bouge, ou passe d'abord par un autre joueur.`, ton: "error" };
  const mieux = f.mieux ? ` Le ${f.mieux.id} était mieux placé : ${f.mieux.pres ? "près du panier" : f.mieux.points === 3 ? "libre à 3 points" : "à mi-distance"}, avec ${m1(f.mieux.espace)} m d'espace.` : "";
  if (f.type === "chrono") return { titre: "Temps écoulé", texte: `Personne n'a tiré.${mieux}`, ton: "error" };
  const n = note(f), e = f.espace ?? 0;
  const place = e >= 13 ? "seul" : e >= 9 ? "un peu gêné" : (f.distance ?? 0) < 16 ? "au contact" : "collé par un défenseur";
  const titre = `${n >= 85 ? "Super tir" : n >= 65 ? "Bon tir" : n >= 45 ? "Tir moyen" : "Tir difficile"} : ${f.dedans ? "dedans !" : "raté"}`;
  return { titre, texte: `Le ${f.tireur} tire à ${m1(f.distance ?? 0)} m, ${place}.${mieux}`, ton: n >= 65 ? "ok" : "info" };
}
