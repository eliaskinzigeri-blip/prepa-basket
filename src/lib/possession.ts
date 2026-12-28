// Situations réactives : une possession générée sur le terrain, avec une défense qui réagit à chaque action.
// Le joueur (« toi », avec le ballon) choisit tir, drive, passe ou ressortir ; l'application calcule les points attendus
// de chaque option d'après la géométrie (distance au panier, défenseur le plus proche, ligne de passe, route vers le panier),
// anime l'action, replace la défense, et la possession continue avec le nouveau porteur.
import { SPOTS, dist, resolve, type Fleche, type Pos, type Pt, type Scene, type SceneUnit } from "./practice";

export type Systeme = "individuelle" | "pression" | "zone_2_3" | "zone_3_2" | "zone_1_3_1" | "zone_2_1_2";
export type Niveau = "debutant" | "intermediaire" | "pro";
export type OptionKind = "tir" | "drive" | "passe" | "reset" | "ecran" | "coupe" | "ecarter" | "ecran_pour" | "rester";
export interface Option { id: string; kind: OptionKind; label: string; target?: string; variant?: "roule" | "ouvre"; ev: number; p: number; pts: number; why: string }
/** `toi` reste TON joueur pendant toute la possession ; le ballon, lui, circule. */
export interface Possession { scene: Scene; toi: string; systeme: Systeme; step: number; niveau: Niveau }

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
const lerp = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const holderOf = (sc: Scene) => (sc.attaque.find((u) => u.balle) ?? sc.attaque[0]).id;
const unit = (sc: Scene, id: string) => sc.attaque.find((u) => u.id === id)!;

/** Réussite d'un tir selon la distance et le défenseur le plus proche (tir contesté en dessous de 1,8 m). */
export function shot(p: Pt, defs: Pt[], openness?: number): { p: number; pts: number; c: number } {
  const d = dist(p, BASKET);
  const base = d <= 14 ? 0.55 : d <= 26 ? 0.4 : d < THREE ? 0.34 : 0.32;
  const c = openness ?? nearest(p, defs);
  // c en unités (1 u = 0,15 m) : tir contesté sous 0,9 m, gêné jusqu'à 2,1 m, ouvert au-delà de 3 m
  const f = c <= 6 ? 0.35 : c <= 10 ? 0.55 : c <= 14 ? 0.8 : c <= 20 ? 1 : 1.08;
  // Les coins (derrière la ligne droite à 6,6 m de l'axe) valent aussi 3 points
  const corner = p[1] < 19.4 && (p[0] <= 8 || p[0] >= 92);
  return { p: clamp(base * f, 0.05, 0.85), pts: d >= THREE || corner ? 3 : 2, c };
}
const ev1 = (s: { p: number; pts: number }) => Math.round(s.p * s.pts * 100) / 100;
const openWord = (c: number) => (c > 14 ? "seul" : c > 10 ? "à peine gêné" : "collé par son défenseur");

/** Retard des défenseurs à bouger : un défenseur ne se replace jamais instantanément (fermeture sur une passe, suivi d'une coupe). */
const LAG: Record<Niveau, { balle: number; coupe: number }> = { debutant: { balle: 0.45, coupe: 0.55 }, intermediaire: { balle: 0.3, coupe: 0.4 }, pro: { balle: 0.2, coupe: 0.25 } };

/** Personne ne se chevauche : deux défenseurs restent à 6 unités l'un de l'autre, et un défenseur ne se superpose pas à un attaquant qu'il ne marque pas. */
export function separate(sc: Scene): Scene {
  const d = sc.defense.map((u) => [...pt(u)] as Pt), a = sc.attaque.map(pt);
  for (let it = 0; it < 12; it++) {
    for (let i = 0; i < d.length; i++) {
      for (let j = i + 1; j < d.length; j++) {
        const dx = d[j][0] - d[i][0], dy = d[j][1] - d[i][1], l = Math.hypot(dx, dy);
        if (l >= 6) continue;
        const ux = l < 0.01 ? 1 : dx / l, uy = l < 0.01 ? 0 : dy / l, k = (6 - l) / 2;
        d[i] = [d[i][0] - ux * k, d[i][1] - uy * k]; d[j] = [d[j][0] + ux * k, d[j][1] + uy * k];
      }
      const mark = a.reduce((m, q, k) => (dist(d[i], q) < dist(d[i], a[m]) ? k : m), 0);
      a.forEach((q, k) => {
        if (k === mark) return;
        const l = dist(d[i], q);
        if (l >= 4.5) return;
        const ux = l < 0.01 ? 1 : (d[i][0] - q[0]) / l, uy = l < 0.01 ? 0 : (d[i][1] - q[1]) / l;
        d[i] = [d[i][0] + ux * (4.5 - l), d[i][1] + uy * (4.5 - l)];
      });
    }
  }
  return { ...sc, defense: sc.defense.map((u, i) => ({ ...u, pos: [Math.round(clamp(d[i][0], 4, 96) * 10) / 10, Math.round(clamp(d[i][1], 5, 90) * 10) / 10] as Pos })) };
}

/** La défense rejoint sa position idéale pour la nouvelle attaque, mais avec du retard : c'est ce retard qui libère les joueurs. */
function react(prev: Scene, next: Scene, systeme: Systeme, lag: number): Scene {
  const target = placeDefense(next, systeme);
  return separate({ ...next, defense: prev.defense.map((d, i) => ({ ...d, pos: lerp(pt(d), pt(target.defense[i]), 1 - lag) as Pos })) });
}

/** Options du porteur de balle : tir, drive, passes, ressortir (évaluation à un coup d'avance, défense en retard comprise). */
export function evaluate(sc: Scene, holderId: string, ctx?: { systeme: Systeme; niveau: Niveau }): Option[] {
  const me = unit(sc, holderId);
  const mp = pt(me), defs = sc.defense.map(pt);
  const out: Option[] = [];

  const s = shot(mp, defs);
  out.push({ id: "tir", kind: "tir", label: "Tirer", ev: ev1(s), p: s.p, pts: s.pts,
    why: `Tu es à ${fm(dist(mp, BASKET))} m du panier et ton défenseur le plus proche est à ${fm(s.c)} m : un tir à ${s.pts} points ${s.c > 14 ? "ouvert" : s.c > 10 ? "à peine gêné" : s.c > 6 ? "gêné" : "très gêné"}.` });

  const blockers = defs.filter((d) => dist(d, BASKET) < dist(mp, BASKET) + 4 && segDist(d, mp, [BASKET[0], BASKET[1] + 5]) < 8);
  const dp = clamp(0.6 * Math.pow(0.5, blockers.length), 0.08, 0.6);
  out.push({ id: "drive", kind: "drive", label: "Driver", ev: dist(mp, BASKET) < 10 ? 0 : Math.round(dp * 2 * 0.95 * 100) / 100, p: dp, pts: 2,
    why: blockers.length === 0 ? "La route vers le panier est libre : personne entre toi et le cercle." : blockers.length === 1 ? "Un défenseur ferme la route vers le panier." : "Plusieurs défenseurs bouchent la route : drive risqué." });

  for (const t of sc.attaque) {
    if (t.id === holderId) continue;
    const tp = pt(t);
    const lane = defs.filter((d) => dist(d, tp) > 4).reduce((m, d) => Math.min(m, segDist(d, mp, tp)), Infinity);
    const risk = lane <= 3.5 ? 0.6 : lane <= 6 ? 0.25 : 0.05;
    // Après la passe, le défenseur du receveur ferme avec du retard : on compte la distance restante
    const after = ctx ? react(sc, { ...sc, attaque: sc.attaque.map((u) => ({ ...u, balle: u.id === t.id })) }, ctx.systeme, LAG[ctx.niveau].balle) : sc;
    const adefs = after.defense.map(pt);
    const rs = shot(tp, adefs, ctx ? undefined : nearest(tp, adefs) * 0.85);
    const dr = clamp(0.6 * Math.pow(0.5, adefs.filter((d) => dist(d, BASKET) < dist(tp, BASKET) + 4 && segDist(d, tp, [BASKET[0], BASKET[1] + 5]) < 8).length), 0.08, 0.6) * 2 * 0.8;
    const ev = Math.round((1 - risk) * Math.max(ev1(rs), dr) * 0.95 * 100) / 100;
    const c = nearest(tp, defs);
    out.push({ id: `passe:${t.id}`, kind: "passe", label: `Passer au ${t.id}`, target: t.id, ev, p: rs.p, pts: rs.pts,
      why: `Le ${t.id} est ${openWord(c)} (${fm(c)} m de son défenseur)${lane <= 6 ? ` mais un défenseur coupe la ligne de passe (${fm(lane)} m)` : lane > 6 && c > 8 ? " et la ligne de passe est libre" : ""}.` });
  }
  out.push({ id: "reset", kind: "reset", label: "Ressortir le ballon", ev: 0.55, p: 0, pts: 0, why: "Garder le ballon et relancer : sûr, mais ça ne crée rien." });
  return out.sort((a, b) => b.ev - a.ev);
}

// ---------------------------------------------------------------------------------------------
// Écrans, switch et actions sans ballon
// ---------------------------------------------------------------------------------------------
export type Couverture = "switch" | "drop" | "hedge" | "over";
export const COUVERTURE_LABEL: Record<Couverture, string> = { switch: "Les défenseurs switchent", drop: "Le grand défenseur recule sous le panier (drop)", hedge: "Le grand défenseur sort pour gêner le porteur (hedge)", over: "Le défenseur du porteur passe par-dessus l'écran" };
const COVERAGE_W: Record<Systeme, [Couverture, number][]> = {
  individuelle: [["switch", 0.3], ["drop", 0.3], ["hedge", 0.2], ["over", 0.2]],
  pression: [["switch", 0.45], ["hedge", 0.3], ["over", 0.25]],
  zone_2_3: [["drop", 0.5], ["over", 0.2], ["hedge", 0.3]], zone_3_2: [["drop", 0.4], ["hedge", 0.4], ["over", 0.2]],
  zone_2_1_2: [["drop", 0.5], ["hedge", 0.3], ["over", 0.2]], zone_1_3_1: [["drop", 0.4], ["hedge", 0.3], ["over", 0.3]],
};
interface Outcome { w: number; scene: Scene; couverture: Couverture; switched: boolean }

function setPos(sc: Scene, side: "attaque" | "defense", id: string, to: Pt): Scene {
  return { ...sc, [side]: sc[side].map((u) => (u.id === id ? { ...u, pos: [Math.round(clamp(to[0], 4, 96) * 10) / 10, Math.round(clamp(to[1], 5, 90) * 10) / 10] as Pos } : u)) };
}
const nearestDef = (sc: Scene, p: Pt, not: string[] = []) => sc.defense.filter((d) => !not.includes(d.id)).sort((a, b) => dist(pt(a), p) - dist(pt(b), p))[0];

/**
 * Écran sur le porteur : le défenseur du porteur (DB) et celui de l'écran (DS) répondent par une couverture (switch, drop, hedge ou over)
 * tirée au sort selon le système ; chaque issue donne une position différente des dix joueurs.
 */
function screenOutcomes(sc: Scene, B: string, S: string, systeme: Systeme, variant: "roule" | "ouvre"): Outcome[] {
  const b0 = pt(unit(sc, B)), s0 = pt(unit(sc, S));
  const DB = nearestDef(sc, b0), DS = nearestDef(sc, s0, [DB.id]);
  const db0 = pt(DB);
  const SP = lerp(db0, s0, 0.55); // l'écran se pose à côté du défenseur du porteur
  const side = b0[0] <= 50 ? 1 : -1;
  const BN: Pt = [b0[0] + (BASKET[0] - b0[0]) * 0.25 + side * 3, b0[1] + (BASKET[1] + 16 - b0[1]) * 0.25]; // le porteur utilise l'écran
  const roll: Pt = [50 + (SP[0] - 50) * 0.3, 21];
  const pop: Pt = (() => { const v = norm([SP[0] - BASKET[0], SP[1] - BASKET[1]]); return [clamp(BASKET[0] + v[0] * 46, 8, 92), clamp(BASKET[1] + v[1] * 46, 20, 82)]; })();
  const S1: Pt = variant === "roule" ? roll : pop;
  const behind = (p: Pt, d: number): Pt => { const v = norm([p[0] - BASKET[0], p[1] - BASKET[1]]); return [p[0] + v[0] * d, p[1] + v[1] * d]; };
  const front = (p: Pt, d: number): Pt => { const v = norm([BASKET[0] - p[0], BASKET[1] - p[1]]); return [p[0] + v[0] * d, p[1] + v[1] * d]; };
  const weights = COVERAGE_W[systeme];
  return weights.map(([cov, w]) => {
    let o: Scene = setPos(setPos(sc, "attaque", B, BN), "attaque", S, S1);
    let switched = false;
    if (cov === "switch") {
      switched = true;
      o = setPos(o, "defense", DS.id, front(BN, 7.5));      // le défenseur de l'écran prend le porteur : plus lent, il garde un mètre de plus
      o = setPos(o, "defense", DB.id, behind(S1, variant === "roule" ? 8 : 7)); // celui du porteur se retrouve sur l'écran, dans son dos
    } else if (cov === "drop") {
      o = setPos(o, "defense", DS.id, variant === "roule" ? [50 + (SP[0] - 50) * 0.2, 19.5] : [50 + (SP[0] - 50) * 0.4, 24]);
      o = setPos(o, "defense", DB.id, behind(BN, 8.5));      // il suit derrière l'écran : le tir à mi-distance est ouvert
    } else if (cov === "hedge") {
      o = setPos(o, "defense", DS.id, front(BN, 6));         // il sort pour gêner le porteur
      o = setPos(o, "defense", DB.id, behind(BN, 7));
    } else {
      o = setPos(o, "defense", DB.id, front(BN, 7));         // il passe au-dessus : l'écran n'a rien changé
      o = setPos(o, "defense", DS.id, behind(S1, 4.5));
    }
    return { w, scene: separate(o), couverture: cov, switched };
  });
}

/** Actions de l'utilisateur sans le ballon : mouvement du joueur, la défense réagit avec du retard. */
function moveOutcome(sc: Scene, toi: string, to: Pt, ctx: { systeme: Systeme; niveau: Niveau }): Scene {
  return react(sc, setPos(sc, "attaque", toi, to), ctx.systeme, LAG[ctx.niveau].coupe);
}
function arcSpot(sc: Scene, toi: string): Pt {
  const mine = pt(unit(sc, toi)), defs = sc.defense.map(pt), mates = sc.attaque.filter((u) => u.id !== toi).map(pt);
  const cand = (["coin_g", "coin_d", "aile_g", "aile_d", "sommet"] as const).map((k) => SPOTS[k]).filter((c) => mates.every((m) => dist(m, c) > 16));
  return (cand.length ? cand : [SPOTS.coin_d]).sort((a, b) => nearest(b, defs) - nearest(a, defs) || dist(a, mine) - dist(b, mine))[0] as Pt;
}

/** Le meilleur coup du porteur (joué par un coéquipier de l'ordinateur) : tout sauf « ressortir » tant qu'un coup rapporte. */
const mateBest = (sc: Scene, ctx: { systeme: Systeme; niveau: Niveau }) => evaluate(sc, holderOf(sc), ctx)[0];

/** Toutes les options de TON joueur : avec le ballon (tir, drive, passes, écran à appeler) ou sans (couper, s'écarter, poser un écran, rester). */
export function options(p: Possession): Option[] {
  const sc = p.scene, ctx = { systeme: p.systeme, niveau: p.niveau };
  const holder = holderOf(sc);
  if (holder === p.toi) {
    const out = evaluate(sc, p.toi, ctx);
    // Un écran n'a de sens que loin du panier, avec un coéquipier assez loin pour venir le poser (grands d'abord)
    const farFromRim = dist(pt(unit(sc, p.toi)), BASKET) > 24 && pt(unit(sc, p.toi))[1] > 24;
    const screeners = farFromRim ? sc.attaque.filter((u) => u.id !== p.toi && dist(pt(u), pt(unit(sc, p.toi))) >= 12).sort((a, b) => Number(b.id >= "4") - Number(a.id >= "4")).slice(0, 2) : [];
    for (const x of screeners) {
      const outs = screenOutcomes(sc, p.toi, x.id, p.systeme, "roule");
      const ev = Math.round(outs.reduce((n, o) => n + o.w * evaluate(o.scene, p.toi, ctx)[0].ev, 0) * 0.93 * 100) / 100;
      out.push({ id: `ecran:${x.id}`, kind: "ecran", label: `Appeler l'écran du ${x.id}`, target: x.id, variant: "roule", ev, p: 0, pts: 0,
        why: `Un écran du ${x.id} force la défense à choisir (switch, drop, hedge ou over) : ça vaut en moyenne ${String(ev).replace(".", ",")} point pour toi après la couverture.` });
    }
    return out.sort((a, b) => b.ev - a.ev);
  }
  const H = holder;
  const me = pt(unit(sc, p.toi));
  const out: Option[] = [];
  const val = (scn: Scene) => mateBest(scn, ctx).ev;
  const cut = moveOutcome(sc, p.toi, [clamp(me[0] + (50 - me[0]) * 0.8, 20, 80), 16], ctx);
  out.push({ id: "coupe", kind: "coupe", label: "Couper au panier", ev: Math.round(val(cut) * 0.95 * 100) / 100, p: 0, pts: 0, why: "Une coupe derrière la défense crée un tir ou une passe facile près du panier, si le porteur te voit et si la ligne de passe est libre." });
  const spot = arcSpot(sc, p.toi);
  const spread = moveOutcome(sc, p.toi, spot, ctx);
  out.push({ id: "ecarter", kind: "ecarter", label: "S'écarter à 3 points", ev: Math.round(val(spread) * 0.95 * 100) / 100, p: 0, pts: 0, why: "En t'écartant derrière la ligne, tu étires la défense et tu offres une passe vers un tir ouvert." });
  const holderFar = dist(pt(unit(sc, H)), BASKET) > 24 && pt(unit(sc, H))[1] > 24;
  for (const variant of holderFar ? (["roule", "ouvre"] as const) : []) {
    const outs = screenOutcomes(sc, H, p.toi, p.systeme, variant);
    const ev = Math.round(outs.reduce((n, o) => n + o.w * val(o.scene), 0) * 0.93 * 100) / 100;
    out.push({ id: `ecran_pour:${variant}`, kind: "ecran_pour", variant, label: variant === "roule" ? `Écran pour le ${H} puis rouler` : `Écran pour le ${H} puis ouvrir`, target: H, ev, p: 0, pts: 0,
      why: variant === "roule" ? "L'écran puis la roulée vers le panier : le défenseur de l'écran doit choisir entre le porteur et toi." : "L'écran puis l'ouverture à 3 points (pick and pop) : si ton défenseur plonge, tu tires ouvert." });
  }
  const stay = react(sc, sc, p.systeme, LAG[p.niveau].coupe);
  out.push({ id: "rester", kind: "rester", label: "Rester en place", ev: Math.round(val(stay) * 0.9 * 100) / 100, p: 0, pts: 0, why: "Ne rien faire : le porteur n'a pas de nouvelle option." });
  return out.sort((a, b) => b.ev - a.ev);
}

// ---------------------------------------------------------------------------------------------
// Reconnaissance d'un tracé au doigt (comme sur le tableau de dessin) : passe, drive, coupe, écran, ressortir…
// ---------------------------------------------------------------------------------------------
const pathLen = (pts: Pt[]) => pts.reduce((n, q, i) => (i ? n + dist(q, pts[i - 1]) : 0), 0);

/** Points d'arrivée « idéaux » des actions : servent à la fois à jouer l'action et à reconnaître ton tracé. */
const driveTarget = (mp: Pt): Pt => [mp[0] + (BASKET[0] - mp[0]) * 0.72, mp[1] + (16 - mp[1]) * 0.8];
const cutTarget = (mp: Pt): Pt => [clamp(mp[0] + (50 - mp[0]) * 0.8, 20, 80), 16];
const resetTarget = (sc: Scene, toi: string): Pt => pt([...sc.attaque].filter((u) => u.id !== toi).sort((a, b) => pt(b)[1] - pt(a)[1])[0]);

/**
 * Ce que ton tracé veut dire : on le compare au tracé idéal de chaque action possible (départ, arrivée, direction) et on garde le plus proche.
 * Très tolérant : un doigt n'est jamais précis, et on préfère comprendre une intention approximative que refuser le trait.
 * Avec le ballon : vers un coéquipier = passe ; jusqu'au cercle = tir ; vers le panier en t'arrêtant avant = drive ; vers l'arrière = ressortir ; d'un grand vers toi = écran.
 * Sans le ballon : vers le panier = coupe ; vers l'extérieur = s'écarter ; vers le porteur = écran pour lui.
 */
export function recognize(p: Possession, pts: Pt[], opts: Option[] = options(p)): Option | null {
  if (pts.length < 2 || pathLen(pts) < 5) return null;
  const sc = p.scene, start = pts[0], end = pts[pts.length - 1];
  const me = pt(unit(sc, p.toi)), holder = holderOf(sc);
  const cands: { o: Option; from: Pt; to: Pt }[] = [];
  for (const o of opts) {
    if (o.kind === "tir") cands.push({ o, from: me, to: BASKET });
    else if (o.kind === "passe") cands.push({ o, from: me, to: pt(unit(sc, o.target!)) });
    else if (o.kind === "drive") cands.push({ o, from: me, to: driveTarget(me) });
    else if (o.kind === "reset") cands.push({ o, from: me, to: resetTarget(sc, p.toi) });
    else if (o.kind === "ecran") cands.push({ o, from: pt(unit(sc, o.target!)), to: me });
    else if (o.kind === "coupe") cands.push({ o, from: me, to: cutTarget(me) });
    else if (o.kind === "ecarter") cands.push({ o, from: me, to: arcSpot(sc, p.toi) });
    else if (o.id === "ecran_pour:roule") cands.push({ o, from: me, to: pt(unit(sc, holder)) });
  }
  const v = [end[0] - start[0], end[1] - start[1]], lv = Math.hypot(v[0], v[1]) || 1;
  let best: Option | null = null, bestScore = Infinity;
  for (const c of cands) {
    const ds = dist(start, c.from), de = dist(end, c.to);
    if (ds > 24) continue;
    const w = [c.to[0] - c.from[0], c.to[1] - c.from[1]], lw = Math.hypot(w[0], w[1]) || 1;
    const cos = (v[0] * w[0] + v[1] * w[1]) / (lv * lw);
    if (cos < 0.25) continue;
    const score = de + ds * 0.4 + (1 - cos) * 16;
    if (score < bestScore) { best = c.o; bestScore = score; }
  }
  return bestScore <= 40 ? best : null;
}

/** Un simple appui sur ton joueur : tirer avec le ballon, rester en place sans. Sur un coéquipier avec le ballon : lui passer. */
export function tapAction(p: Possession, at: Pt, opts: Option[] = options(p)): Option | null {
  const sc = p.scene, holder = holderOf(sc);
  const hit = sc.attaque.filter((u) => dist(pt(u), at) <= 12).sort((a, b) => dist(pt(a), at) - dist(pt(b), at))[0];
  if (!hit) return null;
  if (hit.id === p.toi) return opts.find((o) => (holder === p.toi ? o.kind === "tir" : o.kind === "rester")) ?? null;
  return holder === p.toi ? opts.find((o) => o.kind === "passe" && o.target === hit.id) ?? null : null;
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
const MARGIN: Record<Niveau, number> = { debutant: 0.2, intermediaire: 0.1, pro: 0.04 };
export const SHOT_CLOCK: Record<Niveau, number> = { debutant: 14, intermediaire: 9, pro: 6 };
export const POSITION_NUM: Record<string, number> = { meneur: 1, arriere: 2, ailier: 3, ailier_fort: 4, pivot: 5 };

type Twist = "aide" | "toi_libre" | "route_libre" | "aucun";

function build(rng: () => number, niveau: Niveau, toiNum: number, sansBallon: boolean): Possession {
  const keys = Object.keys(FORMATIONS);
  const form = FORMATIONS[keys[Math.floor(rng() * keys.length)]];
  const mirror = rng() < 0.5;
  const jitter = () => (rng() - 0.5) * 6;
  const ballId = sansBallon ? (toiNum === 1 ? "2" : "1") : String(toiNum);
  const attaque: SceneUnit[] = form.map(([id, spot]) => {
    const p = SPOTS[spot];
    const x = clamp((mirror ? 100 - p[0] : p[0]) + jitter(), 5, 95), y = clamp(p[1] + jitter(), 8, 80);
    return { id, pos: [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as Pos, ...(id === ballId ? { balle: true } : {}), ...(id === String(toiNum) ? { toi: true } : {}) };
  });
  const systeme = POOL[niveau][Math.floor(rng() * POOL[niveau].length)];
  let scene: Scene = placeDefense({ attaque, defense: attaque.map((u) => ({ id: `D${u.id}`, pos: u.pos })) }, systeme);
  if (systeme === "individuelle" || systeme === "pression") {
    const twists: Twist[] = ["aide", "aide", "toi_libre", "route_libre", "aucun"];
    const twist = twists[Math.floor(rng() * twists.length)];
    const others = attaque.filter((u) => !u.toi);
    const moveDef = (id: string, to: Pt) => { scene = setPos(scene, "defense", `D${id}`, to); };
    if (twist === "aide") {
      const t = others[Math.floor(rng() * others.length)], d = scene.defense.find((x) => x.id === `D${t.id}`)!;
      const p = pt(d), v = norm([50 - p[0], 22 - p[1]]);
      moveDef(t.id, [p[0] + v[0] * 15, p[1] + v[1] * 15]);
    } else if (twist === "toi_libre" || twist === "route_libre") {
      const d = scene.defense.find((x) => x.id === `D${toiNum}`)!, p = pt(d), side = p[0] < 50 ? -1 : 1;
      moveDef(String(toiNum), [p[0] + side * (twist === "toi_libre" ? 19 : 14), p[1] + (twist === "toi_libre" ? 9 : 2)]);
      if (twist === "route_libre") for (const o of others) { const od = scene.defense.find((x) => x.id === `D${o.id}`)!, q = pt(od); if (dist(q, BASKET) < 30) moveDef(o.id, [q[0] + (q[0] < 50 ? -10 : 10), q[1] + 6]); }
    }
  }
  return { scene, toi: String(toiNum), systeme, step: 0, niveau };
}

/** Génère une possession dont la meilleure décision se détache nettement (selon le niveau), avec ou sans le ballon au départ. */
export function generate(rng: () => number, niveau: Niveau, toiNum = 2): Possession {
  const sansBallon = rng() < 0.4;
  const wants: OptionKind[] = sansBallon ? ["coupe", "ecarter", "ecran_pour"] : ["tir", "drive", "passe", "ecran"];
  const want = wants[Math.floor(rng() * wants.length)];
  let best: Possession | null = null, bestScore = -Infinity;
  for (let k = 0; k < 60; k++) {
    const p = build(rng, niveau, toiNum, sansBallon);
    const o = options(p);
    if (o[0].kind === "reset" || o[0].kind === "rester") continue;
    const gap = o[0].ev - o[1].ev;
    if (o[0].kind === want && gap >= MARGIN[niveau]) return p;
    const score = gap + (o[0].kind === want ? 1 : 0);
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best ?? build(rng, niveau, toiNum, sansBallon);
}

// ---------------------------------------------------------------------------------------------
// Jouer une décision : une suite d'images (ton action, la couverture, la réponse du coéquipier)
// ---------------------------------------------------------------------------------------------
/** `tir` : position du tireur quand l'image est un tir (le ballon part vers le panier). */
export interface Frame { scene: Scene; texte: string; tir?: Pt }
export interface Played {
  frames: Frame[];
  /** Possession suivante (même joueur, ballon qui a circulé) ; null si elle est terminée. */
  next: Possession | null;
  /** Fin de possession : ce qui s'est passé et les points attendus du dernier tir. */
  fin: { texte: string; ev: number } | null;
}

const withArrows = (sc: Scene, fleches: Fleche[], etiquettes: Scene["etiquettes"] = []): Scene => ({ ...sc, fleches, etiquettes });
const noBall = (u: SceneUnit): SceneUnit => { const { balle: _b, ...r } = u; return r; };
function giveBall(sc: Scene, id: string): Scene { return { ...sc, attaque: sc.attaque.map((u) => (u.id === id ? { ...u, balle: true } : noBall(u))) }; }

function pickWeighted<T extends { w: number }>(list: T[], rng: () => number): T {
  let r = rng() * list.reduce((n, o) => n + o.w, 0);
  for (const o of list) { r -= o.w; if (r <= 0) return o; }
  return list[list.length - 1];
}

/** Réponse de l'ordinateur : le porteur joue son meilleur coup (tir, drive, passe, ressortir). */
function mate(sc: Scene, p: Possession, forcer: boolean, rng: () => number): { frames: Frame[]; next: Possession | null; fin: Played["fin"] } {
  const ctx = { systeme: p.systeme, niveau: p.niveau };
  const H = holderOf(sc), hp = pt(unit(sc, H));
  const act = evaluate(sc, H, ctx).filter((o) => !forcer || o.kind === "tir" || o.kind === "drive")[0] ?? evaluate(sc, H, ctx)[0];
  const mk = (scene: Scene, texte: string) => ({ scene, texte });
  if (act.kind === "tir") {
    const dedans = rng() < act.p;
    return { frames: [{ ...mk(withArrows(sc, [{ type: "tir", de: hp, vers: BASKET }]), `Le ${H} tire à ${act.pts} points${nearest(hp, sc.defense.map(pt)) > 14 ? ", ouvert" : nearest(hp, sc.defense.map(pt)) > 6 ? ", gêné" : ", très gêné"}.`), tir: hp }], next: null, fin: { texte: `Le ${H} prend le tir à ${act.pts} points : ${dedans ? "dedans !" : "raté."}`, ev: act.ev } };
  }
  if (act.kind === "drive") {
    const to: Pt = [hp[0] + (BASKET[0] - hp[0]) * 0.72, hp[1] + (16 - hp[1]) * 0.8];
    const after = react(sc, setPos(sc, "attaque", H, to), p.systeme, LAG[p.niveau].balle);
    return { frames: [mk(withArrows(after, [{ type: "dribble", de: hp, vers: to }]), `Le ${H} attaque le panier.`)], next: null, fin: { texte: `Le ${H} finit au panier.`, ev: act.ev } };
  }
  const target = act.kind === "reset" ? [...sc.attaque].filter((u) => u.id !== H).sort((a, b) => pt(b)[1] - pt(a)[1])[0].id : act.target!;
  const passed = giveBall(sc, target);
  const after = react(sc, passed, p.systeme, LAG[p.niveau].balle);
  const tp = pt(unit(passed, target));
  const texte = target === p.toi ? `Le ${H} te voit et te passe le ballon.` : `Le ${H} passe au ${target}.`;
  return { frames: [mk(withArrows(after, [{ type: "passe", de: hp, vers: tp }]), texte)], next: { scene: withArrows(after, []), toi: p.toi, systeme: p.systeme, step: p.step + 1, niveau: p.niveau }, fin: null };
}

/** Joue l'option choisie. Une action de ta part est suivie, si besoin, de la réponse d'un coéquipier jusqu'à ta prochaine décision. */
export function play(p: Possession, opt: Option, rng: () => number = Math.random, maxStep = 5): Played {
  const sc = p.scene, me = unit(sc, p.toi), mp = pt(me);
  const ctx = { systeme: p.systeme, niveau: p.niveau };
  const last = p.step >= maxStep;
  const mk = (scene: Scene, texte: string): Frame => ({ scene, texte });
  const continuer = (scene: Scene): Possession | null => (last ? null : { scene: withArrows(scene, []), toi: p.toi, systeme: p.systeme, step: p.step + 1, niveau: p.niveau });

  if (opt.kind === "tir") {
    const dedans = rng() < opt.p;
    return { frames: [{ ...mk(withArrows(sc, [{ type: "tir", de: mp, vers: BASKET }]), "Tu tires."), tir: mp }], next: null, fin: { texte: `Tu as pris le tir à ${opt.pts} points : ${dedans ? "dedans !" : "raté."} (le résultat dépend du hasard, ce qui compte c'est la qualité du tir)`, ev: opt.ev } };
  }
  if (opt.kind === "drive") {
    const to = driveTarget(mp);
    const after = react(sc, setPos(sc, "attaque", p.toi, to), p.systeme, LAG[p.niveau].balle);
    return { frames: [mk(withArrows(after, [{ type: "dribble", de: mp, vers: to }]), "Tu attaques le panier.")], next: null, fin: { texte: "Tu as attaqué le panier.", ev: opt.ev } };
  }
  if (opt.kind === "passe" || opt.kind === "reset") {
    const target = opt.kind === "reset" ? [...sc.attaque].filter((u) => u.id !== p.toi).sort((a, b) => pt(b)[1] - pt(a)[1])[0].id : opt.target!;
    const passed = giveBall(sc, target);
    const after = react(sc, passed, p.systeme, LAG[p.niveau].balle);
    const tp = pt(unit(passed, target));
    return { frames: [mk(withArrows(after, [{ type: "passe", de: mp, vers: tp }]), `Tu passes au ${target}. Tu n'as plus le ballon : à toi de jouer sans ballon.`)], next: continuer(after), fin: last ? { texte: "Fin de la possession.", ev: opt.ev } : null };
  }
  if (opt.kind === "ecran") {
    const outs = screenOutcomes(sc, p.toi, opt.target!, p.systeme, "roule");
    const o = pickWeighted(outs, rng);
    const BN = pt(unit(o.scene, p.toi)), SPt = pt(unit(o.scene, opt.target!));
    const sc1 = withArrows(o.scene, [{ type: "ecran", de: pt(unit(sc, opt.target!)), vers: lerp(mp, SPt, 0.9) }, { type: "dribble", de: mp, vers: BN }],
      o.switched ? [{ pos: [clamp(SPt[0], 14, 86), Math.max(4, SPt[1] - 6)] as Pt, texte: "SWITCH !" }] : []);
    return { frames: [mk(sc1, `Le ${opt.target} pose l'écran. ${COUVERTURE_LABEL[o.couverture]}.`)], next: continuer(o.scene), fin: last ? { texte: "Fin de la possession.", ev: opt.ev } : null };
  }

  // Actions sans ballon : ton mouvement, puis la réponse du porteur (ordinateur)
  const H = holderOf(sc);
  let after: Scene, texte: string, arrows: Fleche[] = [], labels: Scene["etiquettes"] = [];
  if (opt.kind === "coupe") {
    const to = cutTarget(mp);
    after = moveOutcome(sc, p.toi, to, ctx); arrows = [{ type: "coupe", de: mp, vers: to }]; texte = "Tu coupes vers le panier.";
  } else if (opt.kind === "ecarter") {
    const to = arcSpot(sc, p.toi);
    after = moveOutcome(sc, p.toi, to, ctx); arrows = [{ type: "coupe", de: mp, vers: to }]; texte = "Tu t'écartes derrière la ligne à 3 points.";
  } else if (opt.kind === "ecran_pour") {
    const outs = screenOutcomes(sc, H, p.toi, p.systeme, opt.variant ?? "roule");
    const o = pickWeighted(outs, rng);
    after = o.scene;
    const SPt = pt(unit(o.scene, p.toi)), hp0 = pt(unit(sc, H));
    arrows = [{ type: "ecran", de: mp, vers: lerp(hp0, mp, 0.1) }, { type: "dribble", de: hp0, vers: pt(unit(o.scene, H)) }];
    if (o.switched) labels = [{ pos: [clamp(SPt[0], 14, 86), Math.max(4, SPt[1] - 6)] as Pt, texte: "SWITCH !" }];
    texte = `Tu poses l'écran pour le ${H}. ${COUVERTURE_LABEL[o.couverture]}.`;
  } else {
    after = react(sc, sc, p.systeme, LAG[p.niveau].coupe); texte = "Tu restes en place.";
  }
  const f1 = mk(withArrows(after, arrows, labels), texte);
  const reply = mate(after, p, last, rng);
  const frames = [f1, ...reply.frames];
  return { frames, next: reply.next, fin: reply.fin };
}

/** Qualité de la décision : points attendus du choix sur ceux du meilleur choix (0 à 1). */
export const quality = (chosen: Option | null, all: Option[]) => (chosen && all[0].ev > 0 ? clamp(chosen.ev / all[0].ev, 0, 1) : 0);
