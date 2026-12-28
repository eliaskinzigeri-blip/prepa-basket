// Situations réactives : une possession générée sur le terrain, avec une défense qui réagit à chaque action.
// Le joueur (« toi », avec le ballon) choisit tir, drive, passe ou ressortir ; l'application calcule les points attendus
// de chaque option d'après la géométrie (distance au panier, défenseur le plus proche, ligne de passe, route vers le panier),
// anime l'action, replace la défense, et la possession continue avec le nouveau porteur.
import { SPOTS, dist, resolve, type Fleche, type Pos, type Pt, type Scene, type SceneUnit } from "./practice";

export type Systeme = "individuelle" | "pression" | "zone_2_3" | "zone_3_2" | "zone_1_3_1" | "zone_2_1_2";
export type Niveau = "debutant" | "intermediaire" | "pro";
export type OptionKind = "tir" | "drive" | "passe" | "reset";
export interface Option { id: string; kind: OptionKind; label: string; target?: string; ev: number; p: number; pts: number; why: string }
export interface Possession { scene: Scene; toi: string; systeme: Systeme; step: number }

const BASKET: Pt = [50, 10];
const M = 0.15; // 1 unité du terrain = 0,15 m (terrain de 15 m de large)
export const metres = (u: number) => Math.round(u * M * 10) / 10;
const fm = (u: number) => String(metres(u)).replace(".", ",");
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const norm = (v: Pt): Pt => { const d = Math.hypot(v[0], v[1]) || 1; return [v[0] / d, v[1] / d]; };
const pt = (u: SceneUnit): Pt => { const p = resolve(u.pos); return [p[0], p[1]]; };

// ---------------------------------------------------------------------------------------------
// Défense : placée par l'application selon le système, et glisse avec la balle
// ---------------------------------------------------------------------------------------------
const ZONES: Record<string, Pt[]> = {
  zone_2_3: [[38, 42], [62, 42], [34, 18], [50, 22], [66, 18]],
  zone_3_2: [[50, 46], [27, 38], [73, 38], [38, 18], [62, 18]],
  zone_2_1_2: [[38, 42], [62, 42], [50, 28], [32, 17], [68, 17]],
  zone_1_3_1: [[50, 44], [26, 30], [50, 26], [74, 30], [50, 16]],
};

/** Zone qui réagit à la balle : tout le monde glisse vers elle, le plus proche sort sur le porteur, le suivant couvre l'intervalle. */
export function placeZone(defense: SceneUnit[], tpl: Pt[], ball: Pt): SceneUnit[] {
  const base = defense.map((_, i) => tpl[Math.min(i, tpl.length - 1)]);
  const order = base.map((b, i) => [i, dist(b, ball)] as const).sort((a, b) => a[1] - b[1]).map(([i]) => i);
  const side = ball[0] - 50;
  const corner = ball[1] < 30;
  const pos: Pt[] = base.map((b) => {
    const weak = side !== 0 && Math.sign(b[0] - 50) === -Math.sign(side);
    const x = 50 + (b[0] - 50) * (weak ? 0.8 : 0.9) + side * (weak ? 0.22 : 0.3);
    const y = corner ? Math.max(14, b[1] - Math.max(0, b[1] - 16) * 0.18) : b[1];
    return [x, y];
  });
  const [first, second] = order;
  if (first !== undefined) {
    const v = norm([BASKET[0] - ball[0], BASKET[1] - ball[1]]);
    const gap = Math.max(5, Math.min(8, dist(ball, BASKET) - 6));
    const t: Pt = [ball[0] + v[0] * gap, ball[1] + v[1] * gap];
    pos[first] = [pos[first][0] + (t[0] - pos[first][0]) * 0.9, pos[first][1] + (t[1] - pos[first][1]) * 0.9];
  }
  if (second !== undefined && Math.abs(side) > 8) {
    const t: Pt = [50 + side * 0.55, Math.max(16, Math.min(40, ball[1] - 12))];
    pos[second] = [pos[second][0] + (t[0] - pos[second][0]) * 0.6, pos[second][1] + (t[1] - pos[second][1]) * 0.6];
  }
  for (let it = 0; it < 12; it++) for (let a = 0; a < pos.length; a++) for (let b = a + 1; b < pos.length; b++) {
    const dx = pos[b][0] - pos[a][0], dy = pos[b][1] - pos[a][1], d = Math.hypot(dx, dy);
    if (d >= 9) continue;
    const ux = d < 0.01 ? 1 : dx / d, uy = d < 0.01 ? 0 : dy / d, push = (9 - d) / 2;
    pos[a] = [pos[a][0] - ux * push, pos[a][1] - uy * push]; pos[b] = [pos[b][0] + ux * push, pos[b][1] + uy * push];
  }
  return defense.map((u, i) => ({ ...u, pos: [Math.round(clamp(pos[i][0], 8, 92) * 10) / 10, Math.round(clamp(pos[i][1], 12, 90) * 10) / 10] as Pos }));
}

/** Individuelle : chacun entre son joueur et le panier, le côté faible aide ; pression : au contact et en barrage de passe ; zones : gabarit qui glisse. */
export function placeDefense(scene: Scene, systeme: Systeme): Scene {
  const att = scene.attaque;
  if (!att.length || !scene.defense.length) return scene;
  const holder = att.find((u) => u.balle) ?? att[0];
  const hp = resolve(holder.pos);
  if (systeme in ZONES) return { ...scene, defense: placeZone(scene.defense, ZONES[systeme], hp) };
  const press = systeme === "pression";
  return {
    ...scene,
    defense: scene.defense.map((u, i) => {
      const a = att.find((x) => x.id === u.id.replace(/^D/, "")) ?? att[Math.min(i, att.length - 1)];
      const ap = resolve(a.pos);
      const toBasket = norm([BASKET[0] - ap[0], BASKET[1] - ap[1]]);
      const dBasket = dist(ap, BASKET);
      let dir = toBasket, gap = press ? 8 : 9.5;
      if (a === holder) gap = press ? 6 : 8;
      else if (press && dist(ap, hp) > 1) { const toBall = norm([hp[0] - ap[0], hp[1] - ap[1]]); dir = norm([toBasket[0] * 0.4 + toBall[0] * 0.6, toBasket[1] * 0.4 + toBall[1] * 0.6]); }
      gap = Math.max(5, Math.min(gap, dBasket - 6));
      let px = ap[0] + dir[0] * gap, py = ap[1] + dir[1] * gap;
      if (!press && a !== holder && (ap[0] - 50) * (hp[0] - 50) < -150) {
        const w = Math.min(0.5, Math.abs(ap[0] - 50) / 60);
        px = px + (50 - px) * w; py = py + (22 - py) * w;
      }
      return { ...u, pos: [clamp(px, 4, 96), Math.max(4, py)] as Pos };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Évaluation : points attendus de chaque option
// ---------------------------------------------------------------------------------------------
const THREE = 44.5; // distance du panier à partir de laquelle le tir vaut 3 points (ligne à 6,75 m)

/** Distance du point p au segment [a, b]. */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1) : 0;
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}
const nearest = (p: Pt, defs: Pt[]) => defs.reduce((m, d) => Math.min(m, dist(p, d)), Infinity);

/** Réussite d'un tir selon la distance et le défenseur le plus proche (tir contesté en dessous de 1,8 m). */
export function shot(p: Pt, defs: Pt[], openness?: number): { p: number; pts: number; c: number } {
  const d = dist(p, BASKET);
  const base = d <= 14 ? 0.55 : d <= 26 ? 0.4 : d < THREE ? 0.34 : 0.32; // le corner (~3 pts) tire comme un tir à 3 points
  const c = openness ?? nearest(p, defs);
  const f = c <= 5 ? 0.4 : c <= 8 ? 0.6 : c <= 12 ? 0.82 : c <= 18 ? 1 : 1.08;
  // Les coins (derrière la ligne droite à 6,6 m de l'axe) valent aussi 3 points
  const corner = p[1] < 19.4 && (p[0] <= 8 || p[0] >= 92);
  return { p: clamp(base * f, 0.05, 0.85), pts: d >= THREE || corner ? 3 : 2, c };
}
const ev1 = (s: { p: number; pts: number }) => Math.round(s.p * s.pts * 100) / 100;
const openWord = (c: number) => (c > 12 ? "seul" : c > 8 ? "gêné" : "collé par son défenseur");

/** Toutes les options du porteur, de la meilleure à la moins bonne. */
export function evaluate(sc: Scene, toiId: string): Option[] {
  const me = sc.attaque.find((u) => u.id === toiId)!;
  const mp = pt(me), defs = sc.defense.map(pt);
  const out: Option[] = [];

  const s = shot(mp, defs);
  out.push({ id: "tir", kind: "tir", label: "Tirer", ev: ev1(s), p: s.p, pts: s.pts,
    why: `Tu es à ${fm(dist(mp, BASKET))} m du panier et ton défenseur le plus proche est à ${fm(s.c)} m : un tir à ${s.pts} points ${s.c > 12 ? "ouvert" : s.c > 8 ? "gêné" : "très gêné"}.` });

  const toBasket: [Pt, Pt] = [mp, [BASKET[0], BASKET[1] + 5]];
  const blockers = defs.filter((d) => dist(d, BASKET) < dist(mp, BASKET) + 4 && segDist(d, toBasket[0], toBasket[1]) < 8);
  const dp = clamp(0.6 * Math.pow(0.5, blockers.length), 0.08, 0.6);
  const driveEv = Math.round(dp * 2 * 0.95 * 100) / 100;
  const dBasket = dist(mp, BASKET);
  out.push({ id: "drive", kind: "drive", label: "Driver", ev: dBasket < 10 ? 0 : driveEv, p: dp, pts: 2,
    why: blockers.length === 0 ? "La route vers le panier est libre : personne entre toi et le cercle." : blockers.length === 1 ? "Un défenseur ferme la route vers le panier." : "Plusieurs défenseurs bouchent la route : drive risqué." });

  for (const t of sc.attaque) {
    if (t.id === toiId) continue;
    const tp = pt(t);
    const dmin = defs.reduce((m, d) => Math.min(m, segDist(d, mp, tp)), Infinity);
    // un défenseur sur la ligne de passe (hors proximité immédiate du receveur) peut intercepter
    const lane = defs.filter((d) => dist(d, tp) > 4).reduce((m, d) => Math.min(m, segDist(d, mp, tp)), Infinity);
    const risk = lane <= 3.5 ? 0.6 : lane <= 6 ? 0.25 : 0.05;
    const rs = shot(tp, defs, nearest(tp, defs) * 0.85); // le défenseur du receveur revient vite : on compte un peu moins d'espace
    const drive = clamp(0.6 * Math.pow(0.5, defs.filter((d) => dist(d, BASKET) < dist(tp, BASKET) + 4 && segDist(d, tp, [BASKET[0], BASKET[1] + 5]) < 8).length), 0.08, 0.6) * 2 * 0.8;
    const ev = Math.round((1 - risk) * Math.max(ev1(rs), drive) * 0.95 * 100) / 100;
    const c = nearest(tp, defs);
    out.push({ id: `passe:${t.id}`, kind: "passe", label: `Passer au ${t.id}`, target: t.id, ev, p: rs.p, pts: rs.pts,
      why: `Le ${t.id} est ${openWord(c)} (${fm(c)} m de son défenseur)${lane <= 6 ? ` mais un défenseur coupe la ligne de passe (${fm(lane)} m)` : lane > 6 && dmin > 6 ? " et la ligne de passe est libre" : ""}.` });
  }
  out.push({ id: "reset", kind: "reset", label: "Ressortir le ballon", ev: 0.55, p: 0, pts: 0, why: "Garder le ballon et relancer : sûr, mais ça ne crée rien." });
  return out.sort((a, b) => b.ev - a.ev);
}

// ---------------------------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------------------------
const FORMATIONS: Record<string, [string, string][]> = {
  spacing: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]],
  quatre_out: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "bloc_d"]],
  trois_out: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "bloc_g"], ["5", "bloc_d"]],
  jeu_place: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coude_g"], ["5", "bloc_d"]],
  haut: [["1", "bas"], ["2", "aile_g"], ["3", "coude_g"], ["4", "coude_d"], ["5", "aile_d"]],
};
const POOL: Record<Niveau, Systeme[]> = {
  debutant: ["individuelle", "individuelle", "individuelle", "zone_2_3"],
  intermediaire: ["individuelle", "pression", "zone_2_3", "zone_3_2", "zone_2_1_2"],
  pro: ["individuelle", "pression", "zone_2_3", "zone_3_2", "zone_1_3_1", "zone_2_1_2"],
};
/** Écart minimal entre la meilleure option et la deuxième : plus l'écart est grand, plus la bonne décision est évidente. */
const MARGIN: Record<Niveau, number> = { debutant: 0.25, intermediaire: 0.12, pro: 0.05 };
export const SHOT_CLOCK: Record<Niveau, number> = { debutant: 14, intermediaire: 9, pro: 6 };
export const POSITION_NUM: Record<string, number> = { meneur: 1, arriere: 2, ailier: 3, ailier_fort: 4, pivot: 5 };

type Twist = "aide" | "toi_libre" | "route_libre" | "aucun";

function build(rng: () => number, niveau: Niveau, toiNum: number): Possession {
  const keys = Object.keys(FORMATIONS);
  const form = FORMATIONS[keys[Math.floor(rng() * keys.length)]];
  const mirror = rng() < 0.5;
  const jitter = () => (rng() - 0.5) * 6;
  const attaque: SceneUnit[] = form.map(([id, spot]) => {
    const p = SPOTS[spot];
    const x = clamp((mirror ? 100 - p[0] : p[0]) + jitter(), 5, 95), y = clamp(p[1] + jitter(), 8, 80);
    return { id, pos: [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as Pos, ...(id === String(toiNum) ? { balle: true, toi: true } : {}) };
  });
  const systeme = POOL[niveau][Math.floor(rng() * POOL[niveau].length)];
  let scene: Scene = placeDefense({ attaque, defense: attaque.map((u) => ({ id: `D${u.id}`, pos: u.pos })) }, systeme);
  if (systeme === "individuelle" || systeme === "pression") {
    const twists: Twist[] = ["aide", "aide", "toi_libre", "route_libre", "aucun"];
    const twist = twists[Math.floor(rng() * twists.length)];
    const others = attaque.filter((u) => !u.toi);
    const moveDef = (id: string, to: Pt) => { scene = { ...scene, defense: scene.defense.map((d) => (d.id === `D${id}` ? { ...d, pos: [clamp(to[0], 4, 96), clamp(to[1], 6, 90)] as Pos } : d)) }; };
    if (twist === "aide") {
      const t = others[Math.floor(rng() * others.length)], d = scene.defense.find((x) => x.id === `D${t.id}`)!;
      const p = pt(d), v = norm([50 - p[0], 22 - p[1]]);
      moveDef(t.id, [p[0] + v[0] * 15, p[1] + v[1] * 15]);
    } else if (twist === "toi_libre" || twist === "route_libre") {
      const d = scene.defense.find((x) => x.id === `D${toiNum}`)!, p = pt(d), side = p[0] < 50 ? -1 : 1;
      moveDef(String(toiNum), [p[0] + side * 14, p[1] + (twist === "toi_libre" ? 6 : 2)]);
      if (twist === "route_libre") for (const o of others) { const od = scene.defense.find((x) => x.id === `D${o.id}`)!, q = pt(od); if (dist(q, BASKET) < 30) moveDef(o.id, [q[0] + (q[0] < 50 ? -10 : 10), q[1] + 6]); }
    }
  }
  return { scene, toi: String(toiNum), systeme, step: 0 };
}

/** Génère une possession dont la meilleure décision se détache nettement (selon le niveau) et dont le type varie : un peu de tirs, de drives et surtout de passes. */
export function generate(rng: () => number, niveau: Niveau, toiNum = 2): Possession {
  const r = rng();
  const want: OptionKind = r < 0.28 ? "tir" : r < 0.6 ? "drive" : "passe";
  let best: Possession | null = null, bestScore = -1;
  for (let k = 0; k < 80; k++) {
    const p = build(rng, niveau, toiNum);
    const o = evaluate(p.scene, p.toi);
    if (o[0].kind === "reset") continue;
    const gap = o[0].ev - o[1].ev;
    const score = gap + (o[0].kind === want ? 1 : 0);
    if (o[0].kind === want && gap >= MARGIN[niveau]) return p;
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best ?? build(rng, niveau, toiNum);
}

export interface Played { after: Scene; arrow: Fleche | null; next: Possession | null; label: string }

/** Joue l'option choisie : le ballon ou le joueur bouge, la défense se replace, et on prépare la décision suivante. */
export function play(p: Possession, opt: Option, maxStep = 2): Played {
  const sc = p.scene;
  const me = sc.attaque.find((u) => u.id === p.toi)!;
  const mp = pt(me);
  if (opt.kind === "tir") return { after: { ...sc, etiquettes: [{ pos: [clamp(mp[0], 14, 86), Math.max(4, mp[1] - 7)] as Pt, texte: "TIR" }] }, arrow: null, next: null, label: "Tir" };
  if (opt.kind === "drive") {
    const to: Pt = [mp[0] + (BASKET[0] - mp[0]) * 0.72, mp[1] + (16 - mp[1]) * 0.8];
    const moved = sc.attaque.map((u) => (u.id === p.toi ? { ...u, pos: to as Pos } : u));
    return { after: { ...placeDefense({ ...sc, attaque: moved }, p.systeme), etiquettes: [] }, arrow: { type: "dribble", de: mp, vers: to }, next: null, label: "Drive" };
  }
  const target = opt.kind === "reset" ? [...sc.attaque].filter((u) => u.id !== p.toi).sort((a, b) => pt(b)[1] - pt(a)[1])[0].id : opt.target!;
  const attaque = sc.attaque.map((u) => {
    const { balle: _b, toi: _t, ...rest } = u;
    return u.id === target ? { ...rest, balle: true, toi: true } : rest;
  });
  const after = { ...placeDefense({ ...sc, attaque }, p.systeme), etiquettes: [] as Scene["etiquettes"] };
  const to = pt(attaque.find((u) => u.id === target)!);
  const next: Possession | null = p.step < maxStep ? { scene: { ...after, fleches: [] }, toi: target, systeme: p.systeme, step: p.step + 1 } : null;
  return { after, arrow: { type: "passe", de: mp, vers: to }, next, label: opt.kind === "reset" ? "Ressortir" : `Passe au ${target}` };
}

/** Qualité de la décision : points attendus du choix sur ceux du meilleur choix (0 à 1). */
export const quality = (chosen: Option | null, all: Option[]) => (chosen && all[0].ev > 0 ? clamp(chosen.ev / all[0].ev, 0, 1) : 0);
