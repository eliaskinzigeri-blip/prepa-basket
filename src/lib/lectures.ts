// Leçons de lecture de jeu. Une leçon = une situation où la défense a plusieurs comportements possibles.
// Chaque comportement se voit à un indice (où va tel défenseur) et appelle une décision différente.
// Le moteur est celui du jeu libre : les conséquences d'un mauvais choix ne sont pas écrites, elles se jouent.
import { dist, type Pt } from "./scene";
import { PANIER, avancer, lancerTir, passer, suivre, type Attaquant, type Defenseur, type Jeu, type Niveau } from "./sim";

import { ATTAQUE } from "./lecons-attaque";
import { DEFENSE } from "./lecons-defense";
import { A, type Cibles, type Decision, type Lecon, type Lecture, type Prep } from "./lecon-outils";
export type { Decision, Lecon, Lecture } from "./lecon-outils";

export { ATTAQUE, DEFENSE };
export const LECONS: Lecon[] = [...ATTAQUE, ...DEFENSE];

export const lecon = (id: string) => LECONS.find((l) => l.id === id)!;

/** Miroir gauche-droite d'un texte : la situation est jouée des deux côtés. */
const MIROIR: [string, string][] = [["gauche", "droite"]];
export function texteMiroir(t: string, miroir: boolean): string {
  t = t.replace(/ ([?!:])/g, "\u00a0$1"); // le signe ne passe pas seul à la ligne
  if (!miroir) return t;
  for (const [a, b] of MIROIR) t = t.replace(new RegExp(`\\b(${a}|${b})\\b`, "g"), (m) => (m === a ? b : a));
  return t;
}

/** Prépare une situation : la leçon, le comportement de la défense, le côté. */
export function creer(l: Lecon, lecture: Lecture, niveau: Niveau, rng: () => number = Math.random): Jeu {
  const b = () => (rng() - 0.5) * 2;
  const att: Attaquant[] = l.att.map(([id, p]) => ({ id, pos: [p[0] + b(), p[1] + b()], vel: [0, 0], chemin: [] }));
  const def: Defenseur[] = l.def.map(([id, p]) => ({ id, pos: [p[0] + b(), p[1] + b()], vel: [0, 0], cible: att.some((a) => a.id === id.slice(1)) ? id.slice(1) : att[0].id, bloque: 0, ecranJoue: null, indecis: 0 }));
  const j: Jeu = { niveau, systeme: l.systeme, titre: l.titre, consigne: l.question, att, def, porteur: l.porteur, ballon: [...att.find((a) => a.id === l.porteur)!.pos] as Pt, vol: null, attente: null, t: 0, reste: 60, annonces: [], fin: null, vu: [], passes: 0, moment: null, auto: { decide: false, coupeur: null, pause: 0, depuis: 0 } };
  let quand = Infinity, fige: Cibles | null = null;
  // En défense, ton joueur attend à sa place, puis va où tu l'envoies
  const moi = (jeu: Jeu): Pt | null => (!l.camp ? null : jeu.auto!.place ? l.places!.find((p) => p.id === jeu.auto!.place)!.ou(jeu) : l.attends!(jeu));
  // Les leçons sont écrites d'un seul côté : le script raisonne toujours dans ce repère, le miroir s'applique à l'affichage et au doigt
  j.script = (jeu, base) => {
    if (jeu.auto!.decide && quand === Infinity) quand = jeu.t;
    if (jeu.t > quand + (lecture.engage ?? (l.camp ? 1 : 0.3))) return base;
    if (lecture.lance && quand !== Infinity) fige ??= lecture.def(jeu);
    const c = fige ?? lecture.def(jeu);
    return jeu.def.map((d, i) => (d.id === l.toi ? moi(jeu) : null) ?? c[d.id] ?? base[i]);
  };
  return j;
}

/** Fait avancer la leçon : déroule la mise en place (courses, passes) tant que tu n'as rien décidé. */
export function avancerLecon(l: Lecon, v: Lecture, j: Jeu, dt: number, rng: () => number = Math.random) {
  const jouer = (liste: Prep[], t: number) => { for (const p of liste) if (t <= p.t && t + dt > p.t) {
    if (p.passe) passer(j, p.passe);
    if (p.court) j.att.find((a) => a.id === p.court![0])!.chemin = p.court[1].map((q) => [...q] as Pt);
  } };
  if (!j.auto!.decide) jouer([...l.prep, ...(v.prep ?? [])], j.t);
  else if (v.suite && !j.fin) jouer(v.suite, j.t - j.auto!.quand!);
  avancer(j, dt, rng);
}

/** Joue ta décision. */
export function decider(l: Lecon, j: Jeu, d: Decision) {
  if (j.auto!.decide || j.fin) return;
  j.auto!.decide = true; j.auto!.quand = j.t;
  if (d.type === "place") { j.auto!.place = d.ou; return; }
  const moi = j.att.find((a) => a.id === l.toi)!;
  if (d.type === "tir") lancerTir(j);
  else if (d.type === "passe") passer(j, d.a);
  else if (d.type === "drive") suivre(j, l.toi, d.pts ?? routeDrive(j, l.toi));
  else if (d.type === "coupe") { suivre(j, l.toi, d.pts ?? routeCoupe(j, l.toi)); j.auto!.coupeur = l.toi; }
  else { moi.chemin = []; j.auto!.coupeur = l.toi; }
}

/** Trajets de référence (démonstration) : contourner le défenseur le plus proche par le côté libre. */
export function routeDrive(j: Jeu, id: string): Pt[] {
  const p = A(j, id), fin: Pt = [50 + Math.max(-5, Math.min(5, (p[0] - 50) * 0.3)), 15.5];
  return contourner(j, p, fin);
}
export function routeCoupe(j: Jeu, id: string): Pt[] {
  const p = A(j, id);
  return contourner(j, p, [50 + (p[0] < 50 ? -6 : 6), 16]);
}
function contourner(j: Jeu, p: Pt, fin: Pt): Pt[] {
  let best: Pt[] = [], cout = Infinity;
  for (const e of [0, 9, -9, 15, -15, 21, -21]) {
    const l = dist(p, fin) || 1, n: Pt = [-(fin[1] - p[1]) / l, (fin[0] - p[0]) / l], c: Pt = [(p[0] + fin[0]) / 2 + n[0] * e * 1.3, (p[1] + fin[1]) / 2 + n[1] * e * 1.3];
    const pts = Array.from({ length: 13 }, (_, i): Pt => { const t = i / 12, u = 1 - t; return [u * u * p[0] + 2 * u * t * c[0] + t * t * fin[0], u * u * p[1] + 2 * u * t * c[1] + t * t * fin[1]]; });
    if (pts.some((q) => q[0] < 4 || q[0] > 96)) continue;
    const k = Math.abs(e) * 0.12 + pts.reduce((s, q) => s + j.def.reduce((m, d) => m + Math.max(0, 9 - dist(d.pos, q)), 0) + j.att.reduce((m, a) => m + (a.pos === p ? 0 : Math.max(0, 6.5 - dist(a.pos, q))), 0), 0);
    if (k < cout) { cout = k; best = pts; }
  }
  return best;
}

/** Décisions possibles à cet instant (pour vérifier les leçons et reconnaître un geste). */
export function choix(l: Lecon, j: Jeu): Decision[] {
  if (l.camp) return l.places!.map((p) => ({ type: "place", ou: p.id }));
  if ((j.vol ? j.vol.vers : j.porteur) !== l.toi) return [{ type: "coupe" }, { type: "rester" }];
  return [{ type: "tir" }, { type: "drive" }, ...j.att.filter((a) => a.id !== l.toi).map((a): Decision => ({ type: "passe", a: a.id }))];
}
export const memeDecision = (a: Decision, b: Decision) => a.type === b.type && (a.type !== "passe" || a.a === (b as { a: string }).a) && (a.type !== "place" || a.ou === (b as { ou: string }).ou);

/** Ton geste devient une décision. Un trait finit sur un coéquipier : passe ; ailleurs : tu y vas (jusqu'au panier s'il en est proche).
 *  Un appui : sur toi, tu tires (ou tu demandes la balle si tu ne l'as pas) ; sur un coéquipier, passe. */
export function reconnaitre(l: Lecon, j: Jeu, pts: Pt[]): Decision | null {
  if (l.camp) {
    // L'endroit le plus proche de la fin du trait (ou de l'appui)
    const f = pts[pts.length - 1], c = l.places!.map((p) => ({ id: p.id, d: dist(p.ou(j), f) })).sort((x, y) => x.d - y.d)[0];
    return c.d < 20 ? { type: "place", ou: c.id } : null;
  }
  const moi = A(j, l.toi), balle = (j.vol ? j.vol.vers : j.porteur) === l.toi, fin = pts[pts.length - 1];
  const autres = j.att.filter((a) => a.id !== l.toi).map((a) => ({ id: a.id, d: Math.min(dist(a.pos, fin), ...a.chemin.map((q) => dist(q, fin))) })).sort((x, y) => x.d - y.d);
  if (Math.max(...pts.map((p) => dist(p, pts[0]))) < 4) {
    const d = dist(moi, fin);
    if (balle && autres[0].d < d && autres[0].d < 12) return { type: "passe", a: autres[0].id };
    return d < 12 ? (balle ? { type: "tir" } : { type: "rester" }) : null;
  }
  const versPanier = dist(fin, PANIER);
  if (balle && autres[0].d < 11 && autres[0].d < versPanier) return { type: "passe", a: autres[0].id };
  // Trait proche du panier : on le prolonge jusqu'à une position de tir au cercle
  let route = pts.filter((p) => dist(p, PANIER) > 5.5);
  if (versPanier < 22) { const u = route[route.length - 1] ?? moi, k = dist(u, PANIER) || 1; route = [...route, [PANIER[0] + ((u[0] - PANIER[0]) / k) * 6, PANIER[1] + ((u[1] - PANIER[1]) / k) * 6]]; }
  return { type: balle ? "drive" : "coupe", pts: route };
}
