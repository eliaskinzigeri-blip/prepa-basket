// Mode dessin : logique pure (sans React ni DOM).
// L'utilisateur trace des gestes sur le terrain ; on les reconnaît (passe, coupe, dribble, écran),
// on déplace les joueurs, on transmet la balle et la défense suit toute seule selon le système choisi.
import { dist, resolve, type Etiquette, type Fleche, type FlecheType, type Pos, type Pt, type Scene, type SceneUnit } from "./scene";
import { placeDefense, type Systeme } from "./tactics";

export type DrawMode = "attaque" | "defense" | "transition";
/** Côté de la scène : liste `scene.attaque` ou `scene.defense`. */
export type Cote = "attaque" | "defense";
/** « libre » = reconnaissance automatique du geste. */
export type Outil = FlecheType | "libre";

export interface DrawState {
  mode: DrawMode;
  terrain: "demi" | "complet";
  /** Positions courantes (les flèches sont dans `fleches` / `auto`). */
  scene: Scene;
  /** Défense jouée par les rouges (mode attaque) ou par nous (mode défense). */
  systeme: Systeme;
  fleches: Fleche[];
  /** Flèches AUTOMATIQUES : mouvements de l'ordinateur, mode défense seulement. */
  auto: Fleche[];
  /** Traits libres non reconnus, gardés tels quels. */
  annotations: Pt[][];
  /** Joueur de la dernière flèche (pour enchaîner des flèches du même joueur). */
  dernier: string | null;
  /** Défenseurs bloqués par un écran à ce pas. */
  bloques: string[];
  /** Défenseurs qui ont échangé leur joueur après un écran (switch) : [défenseur A, défenseur B]. */
  echanges: [string, string][];
  /** Défenseurs qui réagissent avec retard à ce mouvement (le temps de crier et de comprendre le switch). */
  lents: string[];
  /** Annotations écrites sur le terrain (ex. « SWITCH ! »), comme dans les leçons. */
  etiquettes: Etiquette[];
  /** Transition « presse tout terrain » : la défense presse (balle harcelée, pièges sur la touche, lignes de passe fermées). */
  presse?: boolean;
  message: string | null;
}

export type Historique = DrawState[];

// ---------------------------------------------------------------------------------------------
// Placements prêts à l'emploi
// ---------------------------------------------------------------------------------------------

export const ATTAQUES: { id: string; label: string; units: [string, Pos][] }[] = [
  { id: "spacing", label: "Spacing", units: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]] },
  { id: "4out", label: "4-out 1-in", units: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "bloc_d"]] },
  { id: "3out", label: "3-out 2-in", units: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "bloc_g"], ["5", "bloc_d"]] },
  { id: "jeu_place", label: "Jeu placé", units: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coude_g"], ["5", "bloc_d"]] },
  { id: "1_4_haut", label: "1-4 haut", units: [["1", "bas"], ["2", "aile_g"], ["3", "coude_g"], ["4", "coude_d"], ["5", "aile_d"]] },
];

export const DEFENSES: { id: Systeme; label: string }[] = [
  { id: "individuelle", label: "Individuelle" },
  { id: "pression", label: "Pression" },
  { id: "zone_2_3", label: "Zone 2-3" },
  { id: "zone_3_2", label: "Zone 3-2" },
  { id: "zone_1_3_1", label: "Zone 1-3-1" },
  { id: "zone_2_1_2", label: "Zone 2-1-2" },
];

export const TRANSITIONS: { id: string; label: string }[] = [
  { id: "remise_touche", label: "Remise en jeu (touche)" },
  { id: "remise_fond", label: "Remise en jeu (fond)" },
  { id: "contre_attaque", label: "Contre-attaque 3 couloirs" },
  { id: "cinq_contre_cinq", label: "5 contre 5" },
  { id: "deux_contre_un", label: "2 contre 1" },
  { id: "trois_contre_deux", label: "3 contre 2" },
  { id: "quatre_contre_trois", label: "4 contre 3" },
  { id: "presse", label: "Presse tout terrain" },
];

// ---------------------------------------------------------------------------------------------
// Outils géométriques
// ---------------------------------------------------------------------------------------------

const copyUnit = (u: SceneUnit): SceneUnit => ({ ...u, pos: Array.isArray(u.pos) ? ([u.pos[0], u.pos[1]] as Pt) : u.pos });
const copyScene = (s: Scene): Scene => ({
  ...(s.equipe ? { equipe: s.equipe } : {}),
  attaque: s.attaque.map(copyUnit),
  defense: s.defense.map(copyUnit),
});
const pt = (u: SceneUnit): Pt => { const p = resolve(u.pos); return [p[0], p[1]]; };
const clampPt = (p: Pt, terrain: "demi" | "complet"): Pt => [Math.max(-8, Math.min(108, p[0])), Math.max(-8, Math.min(terrain === "complet" ? 196 : 94, p[1]))];
const round1 = (n: number) => Math.round(n * 10) / 10;

function pathLength(pts: Pt[]): number {
  let t = 0;
  for (let i = 1; i < pts.length; i++) t += dist(pts[i - 1], pts[i]);
  return t;
}

/** Rééchantillonne un tracé à pas régulier (garde départ et arrivée). */
function resample(pts: Pt[], step: number): Pt[] {
  if (pts.length < 2) return pts.map((p) => [p[0], p[1]] as Pt);
  const out: Pt[] = [[pts[0][0], pts[0][1]]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = dist(a, b);
    if (d === 0) continue;
    let at = step - carry;
    while (at <= d) {
      out.push([a[0] + ((b[0] - a[0]) * at) / d, a[1] + ((b[1] - a[1]) * at) / d]);
      at += step;
    }
    carry = d - (at - step);
  }
  const last = pts[pts.length - 1];
  if (dist(out[out.length - 1], last) > 0.01) out.push([last[0], last[1]]);
  return out;
}

const angleBetween = (a: Pt, b: Pt): number => {
  const na = Math.hypot(a[0], a[1]), nb = Math.hypot(b[0], b[1]);
  if (!na || !nb) return 0;
  const c = Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1]) / (na * nb)));
  return (Math.acos(c) * 180) / Math.PI;
};

/** Raccourcit le dernier segment pour que la pointe s'arrête avant le rond du joueur. */
function trimEnd(pts: Pt[], by: number): Pt[] {
  if (pts.length < 2) return pts;
  const out = pts.map((p) => [p[0], p[1]] as Pt);
  const a = out[out.length - 2], b = out[out.length - 1];
  const d = dist(a, b);
  if (d > by + 1) out[out.length - 1] = [b[0] + ((a[0] - b[0]) * by) / d, b[1] + ((a[1] - b[1]) * by) / d];
  return out;
}

const PANIERS: Pt[] = [[50, 10], [50, 178]];
const RAYON_TIR = 14;
/** Panier le plus proche d'un point, et sa distance. */
function panierProche(p: Pt): { panier: Pt; d: number } {
  const [a, b] = PANIERS;
  const da = dist(p, a), db = dist(p, b);
  return da <= db ? { panier: a, d: da } : { panier: b, d: db };
}

/** Points intermédiaires d'un tracé courbe (jusqu'à 8, Douglas-Peucker), vide si presque droit : la flèche suit la courbe dessinée. */
function viaOf(pts: Pt[]): Pt[] {
  const r = resample(pts, 1);
  if (r.length < 6) return [];
  const devOf = (p: Pt, a: Pt, b: Pt) => { const c = dist(a, b) || 1; return Math.abs(((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / c); };
  let maxDev = 0;
  for (const p of r) maxDev = Math.max(maxDev, devOf(p, r[0], r[r.length - 1]));
  if (maxDev < 2.5) return [];
  const keep = new Set<number>([0, r.length - 1]);
  let tol = 1.2;
  const simplify = (tolerance: number) => {
    keep.clear(); keep.add(0); keep.add(r.length - 1);
    const rec = (i: number, j: number) => {
      let m = 0, k = -1;
      for (let x = i + 1; x < j; x++) { const d = devOf(r[x], r[i], r[j]); if (d > m) { m = d; k = x; } }
      if (k >= 0 && m > tolerance) { keep.add(k); rec(i, k); rec(k, j); }
    };
    rec(0, r.length - 1);
  };
  simplify(tol);
  while (keep.size - 2 > 8 && tol < 12) { tol *= 1.4; simplify(tol); }
  return [...keep].sort((x, y) => x - y).slice(1, -1).map((i) => [round1(r[i][0]), round1(r[i][1])] as Pt);
}

function nearest(units: SceneUnit[], p: Pt, max: number, exclude?: string): SceneUnit | null {
  let best: SceneUnit | null = null, bd = max;
  for (const u of units) {
    if (u.id === exclude) continue;
    const d = dist(pt(u), p);
    if (d <= bd) { bd = d; best = u; }
  }
  return best;
}

/** Une seule balle dans toute la scène. */
function setBall(sc: Scene, id: string | null): void {
  for (const u of [...sc.attaque, ...sc.defense]) { if (u.id === id) u.balle = true; else delete u.balle; }
}

// ---------------------------------------------------------------------------------------------
// États de départ
// ---------------------------------------------------------------------------------------------

const attaqueScene = (id: string): SceneUnit[] => {
  const p = ATTAQUES.find((a) => a.id === id) ?? ATTAQUES[0];
  return p.units.map(([uid, pos]) => ({ id: uid, pos: Array.isArray(pos) ? ([pos[0], pos[1]] as Pt) : pos, ...(uid === "1" ? { balle: true } : {}) }));
};

const U = (id: string, x: number, y: number, balle = false): SceneUnit => ({ id, pos: [x, y], ...(balle ? { balle: true } : {}) });

function transitionScene(id: string): Scene {
  switch (id) {
    case "remise_touche":
      return placeDefense({
        equipe: "attaque",
        attaque: [U("1", -4, 60, true), U("2", 30, 66), U("3", 24, 46), U("4", 72, 56), U("5", 80, 74)],
        defense: ["D1", "D2", "D3", "D4", "D5"].map((d) => U(d, 50, 50)),
      }, "individuelle");
    case "remise_fond":
      // Après un panier encaissé : remise derrière NOTRE ligne de fond (en bas), on attaque vers le haut
      return {
        equipe: "attaque",
        attaque: [U("1", 50, 193, true), U("2", 28, 166), U("3", 72, 166), U("4", 50, 140), U("5", 50, 118)],
        defense: [U("D1", 50, 181), U("D2", 38, 156), U("D3", 62, 156), U("D4", 50, 128), U("D5", 50, 104)],
      };
    case "contre_attaque":
      return {
        equipe: "attaque",
        attaque: [U("1", 50, 112, true), U("2", 14, 106), U("3", 86, 106), U("4", 36, 124), U("5", 64, 124)],
        defense: [U("D1", 46, 62), U("D2", 58, 70)],
      };
    case "deux_contre_un":
      // 2 attaquants côte à côte contre 1 défenseur qui recule devant le panier
      return {
        equipe: "attaque",
        attaque: [U("1", 40, 98, true), U("2", 62, 98)],
        defense: [U("D1", 50, 40)],
      };
    case "trois_contre_deux":
      // 3 attaquants en trois couloirs contre 2 défenseurs en tandem (un haut, un bas)
      return {
        equipe: "attaque",
        attaque: [U("1", 50, 100, true), U("2", 14, 94), U("3", 86, 94)],
        defense: [U("D1", 50, 52), U("D2", 50, 32)],
      };
    case "quatre_contre_trois":
      // 4 attaquants (porteur, deux ailes, un suiveur) contre 3 défenseurs en triangle
      return {
        equipe: "attaque",
        attaque: [U("1", 50, 100, true), U("2", 14, 94), U("3", 86, 94), U("4", 50, 116)],
        defense: [U("D1", 50, 50), U("D2", 34, 32), U("D3", 66, 32)],
      };
    case "presse":
      // Remise en jeu sous NOTRE panier (en bas) après un panier encaissé ; l'adversaire presse tout le terrain, homme à homme
      return {
        equipe: "attaque",
        attaque: [U("1", 50, 193, true), U("2", 28, 166), U("3", 72, 166), U("4", 50, 138), U("5", 50, 112)],
        defense: [U("D1", 50, 182), U("D2", 28, 156), U("D3", 72, 156), U("D4", 50, 128), U("D5", 50, 100)],
      };
    default:
      return {
        equipe: "attaque",
        attaque: [U("1", 50, 112, true), U("2", 20, 104), U("3", 80, 104), U("4", 36, 98), U("5", 64, 98)],
        defense: [U("D1", 50, 100), U("D2", 26, 92), U("D3", 74, 92), U("D4", 40, 86), U("D5", 60, 86)],
      };
  }
}

const base = (mode: DrawMode, terrain: "demi" | "complet", scene: Scene, systeme: Systeme): DrawState => ({
  mode, terrain, scene, systeme, fleches: [], auto: [], annotations: [], dernier: null, bloques: [], echanges: [], lents: [], etiquettes: [], message: null,
});

export function initialState(mode: DrawMode, opts: { attaque?: string; transition?: string; systeme?: Systeme; scene?: Scene; presse?: boolean } = {}): DrawState {
  if (mode === "transition") {
    const sc = opts.scene ? copyScene(opts.scene) : transitionScene(opts.transition ?? "cinq_contre_cinq");
    sc.equipe = "attaque";
    return { ...base(mode, "complet", sc, opts.systeme ?? "individuelle"), ...(opts.presse || opts.transition === "presse" ? { presse: true } : {}) };
  }
  const systeme = opts.systeme ?? (mode === "defense" ? "zone_2_3" : "individuelle");
  let sc: Scene;
  if (opts.scene) {
    sc = copyScene(opts.scene);
    if (opts.systeme) sc = placeDefense(sc, systeme);
  } else {
    sc = placeDefense({ attaque: attaqueScene(opts.attaque ?? "spacing"), defense: ["D1", "D2", "D3", "D4", "D5"].map((d) => U(d, 50, 50)) }, systeme);
  }
  sc.equipe = mode === "defense" ? "defense" : "attaque";
  for (const u of sc.attaque) delete u.toi;
  if (![...sc.attaque, ...sc.defense].some((u) => u.balle)) setBall(sc, sc.attaque[0]?.id ?? null);
  return base(mode, "demi", sc, systeme);
}

function replaceDefense(s: DrawState, systeme: Systeme): DrawState {
  const sc = copyScene(s.scene);
  const ids = sc.defense.length ? sc.defense : ["D1", "D2", "D3", "D4", "D5"].map((d) => U(d, 50, 50));
  const placed = placeDefense({ ...sc, defense: ids }, systeme);
  return { ...s, systeme, scene: placed, fleches: [], auto: [], bloques: [], echanges: [], lents: [], etiquettes: [], dernier: null, message: null };
}

export function choisirDefense(s: DrawState, id: Systeme): DrawState {
  return replaceDefense(s, id);
}

export function choisirAttaque(s: DrawState, id: string): DrawState {
  if (s.mode === "transition") return s;
  const sc = copyScene(s.scene);
  sc.attaque = attaqueScene(id);
  setBall(sc, "1");
  const placed = placeDefense(sc, s.systeme);
  return { ...s, scene: placed, fleches: [], auto: [], annotations: [], bloques: [], echanges: [], lents: [], etiquettes: [], dernier: null, message: null };
}

export function choisirTransition(s: DrawState, id: string): DrawState {
  return { ...base("transition", "complet", transitionScene(id), s.systeme), ...(id === "presse" ? { presse: true } : {}) };
}

// ---------------------------------------------------------------------------------------------
// Reconnaissance d'un geste libre
// ---------------------------------------------------------------------------------------------

/**
 * Règles (le trait doit partir d'un joueur du côté `cote`, à 10 unités au plus) :
 *  - écran : le tracé se termine par un petit segment perpendiculaire (un « T ») : coude de 60° à 120°
 *    dans le dernier tiers, segment final ≤ 40 % de la longueur ;
 *  - dribble : zigzag, la déviation perpendiculaire à l'axe change de signe au moins 3 fois, amplitude ≥ 1,5 ;
 *  - trait presque droit ou courbe douce : passe si l'arrivée est à 9 unités au plus d'un AUTRE joueur du même
 *    côté, sinon coupe ;
 *  - tout le reste : null (le trait reste une annotation).
 */
export function reconnaitre(pts: Pt[], scene: Scene, cote: Cote): { type: FlecheType } | null {
  if (pts.length < 4) return null;
  const len = pathLength(pts);
  if (len < 6) return null;
  const mine = scene[cote];
  const start = nearest(mine, pts[0], 10);
  if (!start) return null;
  const r = resample(pts, 1.5);
  const N = r.length;
  if (N < 4) return null;

  const porteur = !!start.balle;
  // Porteur du ballon : tout déplacement est un drive, sauf un trait qui finit sur un coéquipier (passe).
  if (porteur) {
    const cible = nearest(mine, pts[pts.length - 1], 9, start.id);
    const droit = dist(r[0], r[N - 1]) >= 6 && len <= dist(r[0], r[N - 1]) * 1.6;
    // Un trait presque droit du porteur vers le panier = un tir.
    if (!cible && droit && len <= dist(r[0], r[N - 1]) * 1.35 && panierProche(pts[pts.length - 1]).d <= RAYON_TIR) return { type: "tir" };
    if (cible && droit) return { type: "passe" };
    return dist(r[0], r[N - 1]) >= 3 || len >= 8 ? { type: "dribble" } : null;
  }

  // Écran : coude proche de la fin
  for (let c = Math.floor(N * 0.5); c <= N - 3; c++) {
    const tail = pathLength(r.slice(c));
    if (tail > len * 0.4 || tail < 2) continue;
    const before: Pt = [r[c][0] - r[Math.max(0, c - 3)][0], r[c][1] - r[Math.max(0, c - 3)][1]];
    const after: Pt = [r[N - 1][0] - r[c][0], r[N - 1][1] - r[c][1]];
    const a = angleBetween(before, after);
    const body = r.slice(0, c + 1);
    const bodyLen = pathLength(body), bodyChord = dist(body[0], body[body.length - 1]);
    // le corps du tracé doit être presque droit (sinon c'est un zigzag ou un gribouillis)
    if (a >= 60 && a <= 120 && bodyLen > len * 0.55 && bodyChord >= 8 && bodyLen <= bodyChord * 1.2) return { type: "ecran" };
  }

  // Dribble : zigzag autour de l'axe départ → arrivée
  const a0 = r[0], b0 = r[N - 1];
  const chord = dist(a0, b0);
  if (chord >= 10 && chord >= len * 0.2) {
    const ux = (b0[0] - a0[0]) / chord, uy = (b0[1] - a0[1]) / chord;
    // déviation perpendiculaire et avancement le long de l'axe, pour chaque point
    const devs = r.map((p) => (-(p[0] - a0[0]) * uy + (p[1] - a0[1]) * ux));
    const proj = r.map((p) => (p[0] - a0[0]) * ux + (p[1] - a0[1]) * uy);
    const mean = devs.reduce((t, d) => t + d, 0) / devs.length;
    let signChanges = 0, prev = 0, amp = 0, back = 0;
    devs.forEach((d, i) => {
      const dv = d - mean;
      amp = Math.max(amp, Math.abs(dv));
      const sg = dv > 0.8 ? 1 : dv < -0.8 ? -1 : 0;
      if (sg !== 0) { if (prev !== 0 && sg !== prev) signChanges++; prev = sg; }
      if (i && proj[i] - proj[i - 1] < -0.3) back++;
    });
    // un zigzag avance en gros dans une direction (un cercle ou un gribouillis revient en arrière)
    if (signChanges >= 3 && amp >= 1.5 && back <= devs.length * 0.15) return { type: "dribble" };
  }

  // Trait lisse : passe ou coupe
  if (chord < 6 || len > chord * 1.6) return null;
  const end = pts[pts.length - 1];
  const target = nearest(mine, end, 9, start.id);
  return { type: target ? "passe" : "coupe" };
}

// ---------------------------------------------------------------------------------------------
// Défense qui suit
// ---------------------------------------------------------------------------------------------

/** Part de l'écart avec son poste qu'un défenseur libre rattrape à chaque mouvement. */
const RATTRAPE = 0.6;
/** Réaction lente à un switch (jeunes joueurs) : le défenseur ne parcourt qu'un tiers du chemin. */
const RATTRAPE_LENT = 0.35;

export function suivreDefense(s: DrawState, avecFleches: boolean, avant?: Scene): DrawState {
  const old = (avant ?? s.scene).defense;
  const oldPos = new Map(old.map((u) => [u.id, pt(u)]));
  const placed = placeDefense(copyScene(s.scene), s.systeme);
  // Switch : les deux défenseurs échangent leur joueur
  for (const [a, b] of s.echanges) {
    const ua = placed.defense.find((u) => u.id === a), ub = placed.defense.find((u) => u.id === b);
    if (ua && ub) { const t = ua.pos; ua.pos = ub.pos; ub.pos = t; }
  }
  // Un défenseur bloqué par un écran reste sur place, un peu repoussé
  for (const u of placed.defense) {
    if (!s.bloques.includes(u.id)) continue;
    const was = oldPos.get(u.id);
    if (!was) continue;
    const screener = nearest(placed.attaque, was, 40);
    let dx = 0, dy = 0;
    if (screener) { const sp = pt(screener), d = dist(was, sp) || 1; dx = ((was[0] - sp[0]) / d) * 4; dy = ((was[1] - sp[1]) / d) * 4; }
    u.pos = clampPt([was[0] + dx, was[1] + dy], s.terrain);
  }
  // Un défenseur libre ne rejoint pas son poste d'un coup : il en rattrape ~60 % à chaque mouvement.
  // Seul, il revient donc petit à petit ; au fil des coupes il peut prendre du retard et s'éloigner.
  for (const u of placed.defense) {
    if (s.bloques.includes(u.id)) continue;
    const was = oldPos.get(u.id);
    if (!was) continue;
    const ideal = pt(u);
    const k = s.lents.includes(u.id) ? RATTRAPE_LENT : RATTRAPE;
    u.pos = clampPt([round1(was[0] + (ideal[0] - was[0]) * k), round1(was[1] + (ideal[1] - was[1]) * k)], s.terrain);
  }
  const auto: Fleche[] = avecFleches ? [...s.auto] : [];
  if (avecFleches) {
    for (const u of placed.defense) {
      const was = oldPos.get(u.id);
      if (!was) continue;
      const now = pt(u);
      const dd = dist(was, now);
      if (dd >= 1.5) {
        const [from, to] = trimEnd([was, now], Math.min(4.2, dd * 0.35));
        auto.push({ type: "coupe", de: [round1(from[0]), round1(from[1])], vers: [round1(to[0]), round1(to[1])] });
      }
    }
  }
  return { ...s, scene: placed, auto };
}

// ---------------------------------------------------------------------------------------------
// Application d'un trait
// ---------------------------------------------------------------------------------------------

const msg = (s: DrawState, m: string): DrawState => ({ ...s, message: m });

/** Un tir s'efface dès que l'on trace autre chose (flèche ou annotation). */
function sansTir(s: DrawState): DrawState {
  if (!s.fleches.some((f) => f.type === "tir")) return s;
  const dernierEstTir = s.fleches[s.fleches.length - 1].type === "tir";
  return { ...s, fleches: s.fleches.filter((f) => f.type !== "tir"), dernier: dernierEstTir ? null : s.dernier, message: null };
}

export function appliquerTrait(s0: DrawState, pts: Pt[], outil: Outil, coteDemande: Cote): DrawState {
  let s = s0;
  const cote: Cote = s.mode === "transition" ? coteDemande : "attaque";
  if (pts.length < 2 || pathLength(pts) < 2) return { ...s, message: null };
  s = sansTir(s);

  let type: FlecheType;
  if (outil === "libre") {
    const rec = reconnaitre(pts, s.scene, cote);
    if (!rec) {
      const keep = resample(pts, 1.5).map((p) => [round1(p[0]), round1(p[1])] as Pt);
      return { ...s, annotations: [...s.annotations, keep].slice(-30), etiquettes: [], message: null };
    }
    type = rec.type;
  } else {
    type = outil;
  }

  const mine = s.scene[cote];
  const starter = nearest(mine, pts[0], 10);
  if (!starter) return msg(s, "Commence le trait sur un joueur.");

  const sc = copyScene(s.scene);
  const me = sc[cote].find((u) => u.id === starter.id)!;
  const from = pt(me);
  const end: Pt = clampPt(pts[pts.length - 1], s.terrain);
  const chained = s.dernier === starter.id;
  // Un écran suivi de la coupe d'un AUTRE joueur forme une seule action : l'écran reste affiché et la défense reste bloquée.
  const apresEcran = !chained && s.fleches.length > 0 && s.fleches[s.fleches.length - 1].type === "ecran" && s.mode !== "transition";
  let fleches = chained || apresEcran ? [...s.fleches] : [];
  // Les flèches automatiques de la défense n'expliquent que le mouvement en cours (sauf juste après un écran).
  let auto = apresEcran ? [...s.auto] : [];
  // La défense n'est retenue que pour le mouvement qui suit l'écran ; au trait suivant elle revient sur son joueur.
  const derniereEstEcran = s.fleches.length > 0 && s.fleches[s.fleches.length - 1].type === "ecran";
  let bloques = derniereEstEcran ? [...s.bloques] : [];
  let message: string | null = null;
  let echanges = s.echanges;
  let lents: string[] = [];
  let etiquettes: Etiquette[] = [];
  if (apresEcran && type !== "passe") {
    const autre: Cote = cote === "attaque" ? "defense" : "attaque";
    const garde = nearest(s.scene[autre], from, 16);
    if (garde && !bloques.includes(garde.id)) bloques = [garde.id];
    // Switch : le défenseur du poseur d'écran prend le joueur qui coupe, le défenseur bloqué prend le poseur d'écran.
    // Défense individuelle ou pression seulement ; le défenseur qui doit courir réagit avec retard.
    if (garde && s.mode !== "transition" && (s.systeme === "individuelle" || s.systeme === "pression") && s.dernier) {
      const poseur = s.scene[cote].find((u) => u.id === s.dernier);
      const dPoseur = s.scene[autre].find((u) => u.id === "D" + s.dernier) ?? (poseur ? nearest(s.scene[autre], pt(poseur), 30) : null);
      const pris = echanges.flat();
      if (dPoseur && dPoseur.id !== garde.id && !pris.includes(dPoseur.id) && !pris.includes(garde.id)) {
        echanges = [...echanges, [dPoseur.id, garde.id]];
        lents = [dPoseur.id];
        if (s.mode === "defense" && poseur) etiquettes = [{ pos: [...pt(poseur)] as Pt, texte: "SWITCH !" }];
      }
    }
  }

  if (type === "tir") {
    if (!me.balle) return msg(s, "Seul le porteur de balle peut tirer.");
    const cible = panierProche(outil === "libre" ? end : from).panier;
    const visee = outil === "libre" && panierProche(end).d <= RAYON_TIR ? panierProche(end).panier : cible;
    fleches.push({ type: "tir", de: me.id, vers: [visee[0], visee[1]] });
    message = "Tir !";
  } else if (type === "passe") {
    if (!me.balle) return msg(s, "Le passeur doit avoir le ballon.");
    const target = nearest(sc[cote], pts[pts.length - 1], 9, me.id);
    if (!target) return msg(s, "Termine la passe sur un joueur.");
    setBall(sc, target.id);
    fleches.push({ type: "passe", de: me.id, vers: target.id });
  } else {
    let kind: FlecheType = type;
    if (type === "dribble" && !me.balle) { kind = "coupe"; message = "Seul le porteur de balle dribble : c'est une coupe."; }
    const path: Pt[] = [from, ...viaOf([from, ...pts.slice(1)]), end];
    const shown = trimEnd(path, 4.6);
    const [first, ...rest] = shown;
    const last = rest.pop() ?? first;
    const via = rest.length ? rest : undefined;
    fleches.push({ type: kind, de: [round1(first[0]), round1(first[1])], vers: [round1(last[0]), round1(last[1])], ...(via ? { via } : {}) });
    me.pos = [round1(end[0]), round1(end[1])];
    if (kind === "ecran") {
      const other: Cote = cote === "attaque" ? "defense" : "attaque";
      const blocked = nearest(sc[other], end, 14);
      if (blocked && !bloques.includes(blocked.id)) bloques.push(blocked.id);
    }
  }

  // Jamais plus de 2 flèches d'attaque à l'écran : sinon le terrain devient illisible.
  fleches = fleches.slice(-2);
  let next: DrawState = { ...s, scene: sc, fleches, auto, bloques, echanges, lents, etiquettes, dernier: starter.id, message };
  if (type === "tir") return next;
  if (s.mode === "attaque") next = suivreDefense(next, false, s.scene);
  else if (s.mode === "defense") next = suivreDefense(next, true, s.scene);
  else if (s.mode === "transition" && cote === "attaque") next = suivreTransition(next, s.scene);
  return next;
}

// ---------------------------------------------------------------------------------------------
// Défense de transition : revenir vite, protéger le panier, arrêter la balle, puis reprendre un joueur
// ---------------------------------------------------------------------------------------------

/** Les défenseurs sprintent : ils rattrapent environ 55 % du chemin à chaque mouvement de l'attaque. */
const RATTRAPE_TRANSITION = 0.55;
const PANIER_TRANSITION: Pt = [50, 10];

export function suivreTransition(s: DrawState, avant?: Scene): DrawState {
  const defs = s.scene.defense;
  const atts = s.scene.attaque;
  if (!defs.length || !atts.length) return s;
  const oldPos = new Map((avant ?? s.scene).defense.map((u) => [u.id, pt(u)]));
  const cible = new Map<string, Pt>();
  const libres = new Set(defs.map((d) => d.id));
  const vers = (from: Pt, gap: number): Pt => {
    const d = dist(from, PANIER_TRANSITION) || 1;
    const g = Math.max(4, Math.min(gap, d - 6));
    return [from[0] + ((PANIER_TRANSITION[0] - from[0]) / d) * g, from[1] + ((PANIER_TRANSITION[1] - from[1]) / d) * g];
  };
  const prochePos = (ids: Set<string>, p: Pt) => defs.filter((d) => ids.has(d.id)).sort((a, b) => dist(oldPos.get(a.id) ?? pt(a), p) - dist(oldPos.get(b.id) ?? pt(b), p))[0];
  const porteur = atts.find((u) => u.balle) ?? atts[0];
  if (s.presse) {
    // Presse tout terrain : balle harcelée, piège sur la touche, lignes de passe fermées, un défenseur reste en sécurité derrière
    const bp = pt(porteur);
    const deepest = [...atts].filter((u) => u.id !== porteur.id).sort((a, b) => pt(a)[1] - pt(b)[1])[0];
    if (deepest && libres.size > 2) {
      const sec = prochePos(libres, [pt(deepest)[0], Math.max(16, pt(deepest)[1] - 12)]);
      cible.set(sec.id, [pt(deepest)[0], Math.max(16, pt(deepest)[1] - 12)]); libres.delete(sec.id);
    }
    const onBall = prochePos(libres, bp);
    if (onBall) { cible.set(onBall.id, vers(bp, 4.5)); libres.delete(onBall.id); }
    if ((bp[0] < 32 || bp[0] > 68) && libres.size) {
      const piege: Pt = [bp[0] + (bp[0] < 50 ? 6 : -6), bp[1] - 5];
      const t = prochePos(libres, piege);
      cible.set(t.id, piege); libres.delete(t.id);
    }
    const receveurs = atts.filter((u) => u.id !== porteur.id).sort((a, b) => dist(pt(a), bp) - dist(pt(b), bp));
    for (const a of receveurs) {
      if (!libres.size) break;
      const ap = pt(a), dd = dist(ap, bp) || 1;
      const lane: Pt = [ap[0] + ((bp[0] - ap[0]) / dd) * 5, ap[1] + ((bp[1] - ap[1]) / dd) * 5 - 2];
      const d = prochePos(libres, lane);
      cible.set(d.id, lane); libres.delete(d.id);
    }
  } else {
  // 2 contre 1 : le défenseur seul recule et se place entre les deux attaquants, il n'« attaque » le porteur que s'il est tout près
  if (defs.length === 1 && atts.length === 2) {
    const bp = pt(porteur), autre = pt(atts.find((u) => u.id !== porteur.id)!);
    const d0 = oldPos.get(defs[0].id) ?? pt(defs[0]);
    cible.set(defs[0].id, dist(d0, bp) < 14 ? vers(bp, 7) : [bp[0] * 0.6 + autre[0] * 0.4, Math.max(18, bp[1] - 16)]);
    libres.clear();
  }
  // 1) un défenseur arrête la balle : il se met entre le porteur et le panier
  const surBalle = prochePos(libres, pt(porteur));
  if (surBalle) { cible.set(surBalle.id, vers(pt(porteur), 7)); libres.delete(surBalle.id); }
  // 2) un défenseur protège le panier (un pas devant), surtout quand on est en infériorité
  if (defs.length < atts.length && libres.size) {
    const gardien = prochePos(libres, PANIER_TRANSITION);
    if (gardien) { cible.set(gardien.id, [50, 17]); libres.delete(gardien.id); }
  }
  // 3) les autres reprennent les attaquants les plus dangereux (les plus proches du panier), côté panier
  const autres = atts.filter((u) => u.id !== porteur.id).sort((a, b) => dist(pt(a), PANIER_TRANSITION) - dist(pt(b), PANIER_TRANSITION));
  for (const a of autres) {
    if (!libres.size) break;
    const d = prochePos(libres, pt(a));
    cible.set(d.id, vers(pt(a), 9));
    libres.delete(d.id);
  }
  }
  const lag = s.presse ? 0.7 : RATTRAPE_TRANSITION;
  const placed = copyScene(s.scene);
  const auto: Fleche[] = [];
  for (const u of placed.defense) {
    const was = oldPos.get(u.id) ?? pt(u), t = cible.get(u.id);
    if (!t) continue;
    const now = clampPt([round1(was[0] + (t[0] - was[0]) * lag), round1(was[1] + (t[1] - was[1]) * lag)], s.terrain);
    u.pos = now;
    const dd = dist(was, now);
    if (dd >= 1.5) {
      const [from, to] = trimEnd([was, now], Math.min(4.2, dd * 0.35));
      auto.push({ type: "coupe", de: [round1(from[0]), round1(from[1])], vers: [round1(to[0]), round1(to[1])] });
    }
  }
  return { ...s, scene: placed, auto };
}

// ---------------------------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------------------------

export function effacerTraits(s: DrawState): DrawState {
  return { ...s, fleches: [], auto: [], annotations: [], bloques: [], lents: [], etiquettes: [], message: null, dernier: null };
}

export function versScene(s: DrawState): Scene {
  return { ...s.scene, fleches: [...s.fleches, ...s.auto], ...(s.etiquettes.length ? { etiquettes: s.etiquettes } : {}) };
}

export function pousser(h: Historique, s: DrawState): Historique {
  return [...h, s].slice(-30);
}

export function retour(h: Historique): { historique: Historique; etat: DrawState | null } {
  if (!h.length) return { historique: h, etat: null };
  return { historique: h.slice(0, -1), etat: h[h.length - 1] };
}

