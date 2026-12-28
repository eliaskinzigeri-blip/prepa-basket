// Leçons de lecture de jeu. Une leçon = une situation où la défense a plusieurs comportements possibles.
// Chaque comportement se voit à un indice (où va tel défenseur) et appelle une décision différente.
// Le moteur est celui du jeu libre : les conséquences d'un mauvais choix ne sont pas écrites, elles se jouent.
import { dist, type Pt } from "./scene";
import { PANIER, avancer, lancerTir, passer, suivre, type Attaquant, type Defenseur, type Jeu, type Niveau } from "./sim";

export type Decision = { type: "passe"; a: string } | { type: "tir" } | { type: "drive"; pts?: Pt[] } | { type: "coupe"; pts?: Pt[] } | { type: "rester" };
type Cibles = Record<string, Pt>;
export interface Lecture {
  id: string;
  /** Ce qu'il faut voir, en une phrase. */
  indice: string;
  /** Ce qu'il faut faire, à l'impératif. */
  donc: string;
  /** Pourquoi, après coup. */
  pourquoi: string;
  /** Défenseur à regarder. */
  regarde: string;
  bon: Decision;
  /** Où vont les défenseurs scriptés, avant puis juste après la décision. */
  def: (j: Jeu) => Cibles;
  /** Durée (s) pendant laquelle ils restent engagés après la décision : ils se sont trompés, ils mettent du temps à revenir. */
  engage?: number;
  /** Il est lancé : après ta décision il finit sa course là où tu étais, il ne te suit pas. */
  lance?: boolean;
}
type Prep = { t: number; passe?: string; court?: [string, Pt[]] };
export interface Lecon {
  id: string; titre: string; resume: string; question: string;
  /** Tu joues ce numéro. */
  toi: string;
  att: [string, Pt][]; def: [string, Pt][]; porteur: string; systeme: Jeu["systeme"];
  prep: Prep[];
  /** Instant (s) où l'indice est clair : le jeu passe au ralenti et attend ta décision. */
  moment: number;
  lectures: Lecture[];
}

const RIEN: Cibles = {};
const vers = (a: Pt, b: Pt, d: number): Pt => { const l = dist(a, b) || 1; return [a[0] + ((b[0] - a[0]) / l) * d, a[1] + ((b[1] - a[1]) / l) * d]; };
const entre = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const A = (j: Jeu, id: string) => j.att.find((a) => a.id === id)!.pos;
/** Le défenseur scripté ferme quand même la raquette si tu fonces dedans. */
const aide = (j: Jeu, sinon: Pt): Pt => (j.porteur === "2" && dist(A(j, "2"), PANIER) < 40 ? vers(A(j, "2"), PANIER, Math.min(7, dist(A(j, "2"), PANIER) * 0.6)) : sinon);
/** Écran loin du ballon : tu as quitté l'aile pour le panier. */
const coupe = (j: Jeu) => j.auto!.decide && (A(j, "2")[0] > 25 || A(j, "2")[1] < 41);

export const LECONS: Lecon[] = [
  {
    id: "deux-un", titre: "2 contre 1", resume: "Fixer le défenseur", question: "Le défenseur, il vient sur qui ?", toi: "2",
    att: [["2", [38, 74]], ["3", [70, 72]]], def: [["D2", [52, 26]]], porteur: "2", systeme: "inferiorite",
    prep: [{ t: 0, court: ["2", [[38, 60], [40, 46], [42, 34]]] }, { t: 0, court: ["3", [[71, 56], [72, 36], [67, 16]]] }], moment: 1.05,
    lectures: [
      { id: "vient", indice: "Le défenseur vient sur toi.", donc: "Passe à ton coéquipier.", pourquoi: "En venant sur toi, il a laissé ton coéquipier seul au panier.", regarde: "D2", bon: { type: "passe", a: "3" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7) }), engage: 0.5 },
      { id: "reste", indice: "Le défenseur reste sur ton coéquipier.", donc: "Va au panier.", pourquoi: "Personne ne t'arrête : continue jusqu'au bout au lieu de donner à un joueur marqué.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: entre(vers(A(j, "3"), PANIER, 4), A(j, "2"), 0.1) }), engage: 1.6 },
    ],
  },
  {
    id: "retard", titre: "Le défenseur en retard", resume: "Tirer ou driver à la réception", question: "Ton défenseur, il arrive comment ?", toi: "2",
    att: [["1", [52, 61]], ["2", [15, 42]], ["3", [86, 42]]], def: [["D1", [52, 51]], ["D2", [44, 27]], ["D3", [76, 36]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0.15, passe: "2" }], moment: 1.15,
    lectures: [
      { id: "loin", indice: "Il s'arrête loin de toi.", donc: "Tire.", pourquoi: "Il te laisse plus de 2 mètres : c'est un tir ouvert, prends-le tout de suite.", regarde: "D2", bon: { type: "tir" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 18), D1: vers(A(j, "1"), PANIER, 8), D3: vers(A(j, "3"), PANIER, 8) }), engage: 0.4 },
      { id: "sprint", indice: "Il te fonce dessus.", donc: "Drive à côté de lui.", pourquoi: "Lancé à fond, il ne peut plus s'arrêter : un dribble et il est derrière toi.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 5.5), D1: vers(A(j, "1"), PANIER, 7), D3: vers(A(j, "3"), PANIER, 7) }), engage: 1.1, lance: true },
    ],
  },
  {
    id: "aide", titre: "Drive et ressort", resume: "Trouver qui est venu aider", question: "Qui vient t'aider, ou personne ?", toi: "2",
    att: [["2", [20, 48]], ["1", [58, 61]], ["3", [94, 15]], ["4", [6, 15]]], def: [["D2", [20, 41]], ["D1", [55, 50]], ["D3", [78, 20]], ["D4", [20, 19]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0, court: ["2", [[28, 46], [36, 38], [42, 30]]] }], moment: 1.0,
    lectures: [
      { id: "droite", indice: "Le défenseur du coin opposé vient fermer.", donc: "Passe au 3 dans le coin.", pourquoi: "C'est son joueur qui devient libre : toujours passer à celui dont le défenseur t'a aidé.", regarde: "D3", bon: { type: "passe", a: "3" }, def: (j) => ({ D3: vers(A(j, "2"), PANIER, 9), D2: vers(A(j, "2"), [26, 50], 7), D1: [57, 52], D4: [13, 17] }), engage: 0.95 },
      { id: "gauche", indice: "Le défenseur du coin proche vient fermer.", donc: "Passe au 4 dans le coin.", pourquoi: "Il a quitté le 4 pour toi : le 4 est seul à 3 points.", regarde: "D4", bon: { type: "passe", a: "4" }, def: (j) => ({ D4: vers(A(j, "2"), PANIER, 8), D2: vers(A(j, "2"), [30, 54], 7), D1: [57, 52], D3: [87, 17] }), engage: 0.65 },
      { id: "personne", indice: "Personne ne vient t'aider.", donc: "Finis au panier.", pourquoi: "Les autres défenseurs sont restés sur leur joueur : la route est ouverte.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: vers(A(j, "2"), [20, 56], 9), D1: [57, 53], D3: [87, 17], D4: [13, 17] }), engage: 1.5 },
    ],
  },
  {
    id: "passe-va", titre: "Passe et va", resume: "Couper après ta passe", question: "Après ta passe, ton défenseur fait quoi ?", toi: "2",
    att: [["2", [46, 60]], ["3", [84, 42]], ["1", [12, 40]]], def: [["D2", [47, 50]], ["D3", [74, 35]], ["D1", [24, 32]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0.15, passe: "3" }], moment: 1.0,
    lectures: [
      { id: "regarde", indice: "Il se tourne vers le ballon et t'oublie.", donc: "Coupe au panier.", pourquoi: "Il ne te voit plus : passe dans son dos, le 3 te donne la balle sous le panier.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: [53, 55], D1: [16, 35], D3: vers(A(j, "3"), PANIER, 7) }), engage: 0.55 },
      { id: "recule", indice: "Il recule dans la raquette.", donc: "Reste dehors et redemande la balle.", pourquoi: "Couper dans un joueur qui t'attend ne sert à rien. En reculant, il te laisse un tir.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: [48, 20], D1: [16, 35], D3: vers(A(j, "3"), PANIER, 7) }), engage: 1.4 },
    ],
  },
  {
    id: "porte", titre: "La porte arrière", resume: "Punir celui qui te colle", question: "Ton défenseur est où par rapport à la passe ?", toi: "2",
    att: [["1", [54, 62]], ["2", [16, 44]], ["3", [90, 34]]], def: [["D1", [53, 53]], ["D2", [26, 36]], ["D3", [78, 30]]], porteur: "1", systeme: "individuelle",
    prep: [], moment: 0.9,
    lectures: [
      { id: "ligne", indice: "Il se met sur la ligne de passe.", donc: "Coupe dans son dos.", pourquoi: "Il te coupe la passe, donc plus personne entre toi et le panier.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: [25, 48], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 29] }), engage: 0.5 },
      { id: "recul", indice: "Il recule et te laisse de la place.", donc: "Reste et demande la balle.", pourquoi: "La passe est facile et il est trop loin pour gêner ton tir.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: [33, 27], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 29] }), engage: 0.2 },
    ],
  },
  {
    id: "ecran", titre: "Pick and roll", resume: "Lire les deux défenseurs", question: "Après l'écran, qui est devant toi ?", toi: "2",
    att: [["2", [46, 62]], ["5", [62, 44]], ["1", [6, 16]], ["3", [94, 16]]], def: [["D2", [47, 53]], ["D5", [59, 35]], ["D1", [20, 20]], ["D3", [82, 20]]], porteur: "2", systeme: "individuelle",
    prep: [{ t: 0, court: ["5", [[58, 50], [53.5, 53]]] }, { t: 0.75, court: ["2", [[54, 62], [62, 59], [67, 55]]] }, { t: 1.15, court: ["5", [[52, 44], [42, 21]]] }], moment: 1.75,
    lectures: [
      { id: "dessous", indice: "Ton défenseur passe derrière l'écran.", donc: "Tire.", pourquoi: "Le temps qu'il fasse le tour, tu es seul à 3 points.", regarde: "D2", bon: { type: "tir" }, def: (j) => (j.t < 0.7 ? RIEN : { D2: j.t < 1.2 ? [48, 42] : [53, 32], D5: [45, 26], D1: [16, 19], D3: [84, 19] }), engage: 0.3 },
      { id: "deux", indice: "Ils sont deux sur toi.", donc: "Passe au 5 qui roule.", pourquoi: "Deux sur toi, donc un joueur seul : le 5 file au panier.", regarde: "D5", bon: { type: "passe", a: "5" }, def: (j) => (j.t < 0.55 ? RIEN : { D5: vers(A(j, "2"), [72, 32], 7), D2: vers(A(j, "2"), [54, 64], 7), D1: [16, 19], D3: [87, 19] }), engage: 0.9 },
{ id: "colle", indice: "Ton défenseur te colle, le grand reste avec le 5.", donc: "Drive au panier.", pourquoi: "Il est trop près pour que tu tires, et le grand ne vient pas aider : dépasse-le.", regarde: "D5", bon: { type: "drive" }, def: (j) => (j.t < 0.7 ? RIEN : { D5: j.t < 1.2 ? [52, 37] : vers(A(j, "5"), A(j, "2"), 6.7), D2: j.t < 1.15 ? [50, 71] : vers(A(j, "2"), [56, 40], 5.5), D1: [14, 18], D3: [88, 18] }), engage: 0.6, lance: true },
    ],
  },
  {
    id: "trois-deux", titre: "3 contre 2", resume: "Passer du bon côté", question: "Le dernier défenseur part de quel côté ?", toi: "2",
    att: [["2", [50, 74]], ["1", [16, 68]], ["3", [84, 68]]], def: [["D2", [50, 40]], ["D1", [50, 22]]], porteur: "2", systeme: "inferiorite",
    prep: [{ t: 0, court: ["2", [[50, 62], [50, 50]]] }, { t: 0, court: ["1", [[17, 50], [23, 32], [31, 18]]] }, { t: 0, court: ["3", [[83, 50], [77, 32], [69, 18]]] }], moment: 1.05,
    lectures: [
      { id: "gauche", indice: "Le dernier défenseur part à gauche.", donc: "Passe à droite, au 3.", pourquoi: "Un défenseur sur toi, un à gauche : à droite il n'y a plus personne.", regarde: "D1", bon: { type: "passe", a: "3" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), D1: vers(A(j, "1"), [46, 14], 7) }), engage: 0.6 },
      { id: "droite", indice: "Le dernier défenseur part à droite.", donc: "Passe à gauche, au 1.", pourquoi: "Un défenseur sur toi, un à droite : à gauche il n'y a plus personne.", regarde: "D1", bon: { type: "passe", a: "1" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), D1: vers(A(j, "3"), [54, 14], 7) }), engage: 0.6 },
      { id: "ouvert", indice: "Ils s'écartent tous les deux.", donc: "Va au panier.", pourquoi: "Ils ont pris tes deux coéquipiers : le milieu est vide.", regarde: "D2", bon: { type: "drive" }, def: (j) => ({ D2: vers(A(j, "1"), [48, 20], 7), D1: vers(A(j, "3"), [52, 20], 7) }), engage: 1.6 },
    ],
  },
  {
    id: "drive-ami", titre: "Un coéquipier drive", resume: "Te placer sans le ballon", question: "Ton défenseur aide sur le drive, ou il reste ?", toi: "2",
    att: [["2", [15, 43]], ["1", [56, 62]], ["3", [92, 34]]], def: [["D2", [27, 36]], ["D1", [55, 53]], ["D3", [80, 30]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["1", [[60, 54], [59, 46], [56, 39]]] }], moment: 0.95,
    lectures: [
      { id: "aide", indice: "Ton défenseur part aider dans la raquette.", donc: "Reste écarté et demande la balle.", pourquoi: "Il t'a laissé seul. Si tu coupes, tu ramènes ton défenseur sur le drive.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: [47, 28], D1: vers(A(j, "1"), [66, 48], 7), D3: [86, 30] }), engage: 0.8 },
      { id: "colle", indice: "Il se colle à toi et tourne le dos au panier.", donc: "Coupe au panier dans son dos.", pourquoi: "Rester ne sert à rien, il est sur toi. Dans son dos, la raquette est vide.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: j.auto!.decide ? [20, 47] : vers(A(j, "2"), [40, 56], 6.7), D1: vers(A(j, "1"), PANIER, 8), D3: [86, 30] }), engage: 0.7 },
    ],
  },
  {
    id: "ecran-loin", titre: "Un écran pour toi", resume: "Sortir ou couper après l'écran", question: "Ton défenseur te suit, ou il coupe au plus court ?", toi: "2",
    att: [["2", [9, 22]], ["5", [30, 30]], ["1", [58, 60]], ["3", [92, 36]]], def: [["D2", [17, 21]], ["D5", [36, 24]], ["D1", [56, 51]], ["D3", [80, 31]]], porteur: "1", systeme: "individuelle",
    prep: [{ t: 0, court: ["5", [[26, 35]]] }, { t: 0.35, court: ["2", [[10, 32], [14, 42], [19, 48]]] }], moment: 1.35,
    lectures: [
      { id: "suit", indice: "Il te suit par derrière.", donc: "Tourne autour de l'écran et va au panier.", pourquoi: "Il est derrière toi : en tournant tu arrives au panier avant lui.", regarde: "D2", bon: { type: "coupe" }, def: (j) => ({ D2: j.t < 0.5 ? [16, 23] : vers(A(j, "2"), [9, 36], coupe(j) ? 13 : 7), D5: [19, 30], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 32] }), engage: 1.7 },
      { id: "court", indice: "Il coupe au plus court, derrière l'écran.", donc: "Reste dehors et demande la balle.", pourquoi: "Il est de l'autre côté de l'écran : il ne peut pas arriver à temps sur ton tir.", regarde: "D2", bon: { type: "rester" }, def: (j) => ({ D2: coupe(j) ? vers(A(j, "2"), PANIER, 7) : [37, 33], D5: [29, 25], D1: vers(A(j, "1"), PANIER, 8), D3: [84, 32] }), engage: 1.4 },
    ],
  },
  {
    id: "zone", titre: "Contre une zone", resume: "Trouver le trou", question: "Les deux défenseurs du haut sont où ?", toi: "2",
    att: [["2", [50, 68]], ["1", [14, 44]], ["3", [86, 44]], ["4", [64, 24]]], def: [["D2", [40, 44]], ["D3", [60, 44]], ["D1", [30, 20]], ["D5", [50, 20]], ["D4", [70, 20]]], porteur: "2", systeme: "zone_2_3",
    prep: [{ t: 0.1, court: ["4", [[58, 28], [50, 31]]] }], moment: 1.0,
    lectures: [
      { id: "trou", indice: "Ils s'écartent : il y a un trou au milieu.", donc: "Passe au 4 au milieu.", pourquoi: "Au milieu d'une zone, le 4 est tout près du panier et personne n'est sur lui.", regarde: "D3", bon: { type: "passe", a: "4" }, def: () => ({ D2: [22, 44], D3: [78, 44], D1: [22, 21], D5: [50, 14], D4: [78, 21] }), engage: 0.7 },
      { id: "serre", indice: "Celui de droite vient fermer le milieu.", donc: "Passe au 3 sur l'aile.", pourquoi: "Il a quitté l'aile droite pour le milieu : le 3 est seul à 3 points.", regarde: "D3", bon: { type: "passe", a: "3" }, def: () => ({ D2: [23, 44], D3: [54, 45], D1: [23, 26], D5: [47, 22], D4: [64, 18] }), engage: 0.5 },
    ],
  },
  {
    id: "renverse", titre: "Renverser le jeu", resume: "La longue passe ou la courte", question: "Quelqu'un attend la longue passe ?", toi: "2",
    att: [["2", [10, 38]], ["1", [47, 58]], ["3", [94, 16]], ["4", [90, 46]]], def: [["D2", [18, 32]], ["D1", [42, 50]], ["D3", [66, 22]], ["D4", [66, 38]]], porteur: "2", systeme: "individuelle",
    prep: [], moment: 0.95,
    lectures: [
      { id: "longue", indice: "Le défenseur du 3 est parti dans la raquette.", donc: "Longue passe au 3 dans le coin.", pourquoi: "Il est trop loin de son joueur pour revenir : le 3 a le temps de tirer.", regarde: "D3", bon: { type: "passe", a: "3" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), D1: [43, 51], ...(j.porteur === "3" ? {} : { D3: aide(j, [47, 17]) }), D4: [82, 42] }), engage: 2.4 },
      { id: "courte", indice: "Il attend sur la ligne de la longue passe.", donc: "Passe courte au 1.", pourquoi: "La longue passe serait volée. Le 1 est plus près et son défenseur a reculé.", regarde: "D3", bon: { type: "passe", a: "1" }, def: (j) => ({ D2: vers(A(j, "2"), PANIER, 7), ...(j.porteur === "1" ? {} : { D1: [42, 36] as Pt }), D3: aide(j, [72, 21]), D4: [82, 41] }), engage: 2.4 },
    ],
  },
];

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
  // Les leçons sont écrites d'un seul côté : le script raisonne toujours dans ce repère, le miroir s'applique à l'affichage et au doigt
  j.script = (jeu, base) => {
    if (jeu.auto!.decide && quand === Infinity) quand = jeu.t;
    if (jeu.t > quand + (lecture.engage ?? 0.3)) return base;
    if (lecture.lance && quand !== Infinity) fige ??= lecture.def(jeu);
    const c = fige ?? lecture.def(jeu);
    return jeu.def.map((d, i) => c[d.id] ?? base[i]);
  };
  return j;
}

/** Fait avancer la leçon : déroule la mise en place (courses, passes) tant que tu n'as rien décidé. */
export function avancerLecon(l: Lecon, j: Jeu, dt: number, rng: () => number = Math.random) {
  if (!j.auto!.decide) for (const p of l.prep) if (j.t <= p.t && j.t + dt > p.t) {
    if (p.passe) passer(j, p.passe);
    if (p.court) j.att.find((a) => a.id === p.court![0])!.chemin = p.court[1].map((q) => [...q] as Pt);
  }
  avancer(j, dt, rng);
}

/** Joue ta décision. */
export function decider(l: Lecon, j: Jeu, d: Decision) {
  if (j.auto!.decide || j.fin) return;
  j.auto!.decide = true;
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
  if ((j.vol ? j.vol.vers : j.porteur) !== l.toi) return [{ type: "coupe" }, { type: "rester" }];
  return [{ type: "tir" }, { type: "drive" }, ...j.att.filter((a) => a.id !== l.toi).map((a): Decision => ({ type: "passe", a: a.id }))];
}
export const memeDecision = (a: Decision, b: Decision) => a.type === b.type && (a.type !== "passe" || a.a === (b as { a: string }).a);

/** Ton geste devient une décision. Un trait finit sur un coéquipier : passe ; ailleurs : tu y vas (jusqu'au panier s'il en est proche).
 *  Un appui : sur toi, tu tires (ou tu demandes la balle si tu ne l'as pas) ; sur un coéquipier, passe. */
export function reconnaitre(l: Lecon, j: Jeu, pts: Pt[]): Decision | null {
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
