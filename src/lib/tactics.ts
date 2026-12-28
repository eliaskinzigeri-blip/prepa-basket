// Schémas tactiques renvoyés par l'assistant : on valide tout avant de dessiner (une réponse mal formée ne doit jamais casser l'écran).
import { SPOTS, dist, resolve, type Etiquette, type Fleche, type FlecheType, type Pos, type Pt, type Scene, type SceneUnit } from "./scene";

export interface TacticFrame { legende: string; scene: Scene }
/** `etapes` : images successives du schéma (départ, puis chaque déplacement) ; `scene` = la dernière image. */
export type Systeme = "individuelle" | "pression" | "zone_2_3" | "zone_3_2" | "zone_1_3_1" | "zone_2_1_2";
export interface TacticSchema { terrain?: "complet"; titre: string; phase: "attaque" | "defense" | "transition" | "special"; systeme?: Systeme; explication: string; scene: Scene; etapes?: TacticFrame[] }

const PHASES = ["attaque", "defense", "transition", "special"] as const;
const SYSTEMES: Systeme[] = ["individuelle", "pression", "zone_2_3", "zone_3_2", "zone_1_3_1", "zone_2_1_2"];
const ARROWS: FlecheType[] = ["passe", "coupe", "dribble", "ecran", "tir"];
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function pos(p: unknown): Pos | null {
  if (typeof p === "string") return p in SPOTS ? p : null;
  if (Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1])) return [Math.max(-8, Math.min(108, p[0])), Math.max(-8, Math.min(92, p[1]))];
  return null;
}
function units(raw: unknown, defense: boolean): SceneUnit[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SceneUnit[] = [];
  for (const u of raw.slice(0, 5)) {
    const o = u as Record<string, unknown>;
    let id = String(o?.id ?? "").trim();
    if (defense && id && !id.startsWith("D")) id = `D${id}`;
    const p = pos(o?.pos);
    if (!id || !p || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, pos: p, ...(o.balle === true && !defense ? { balle: true } : {}) });
  }
  return out;
}

/** Une scène de l'IA devient une scène valide : 5 joueurs par équipe au maximum (10 sur le terrain, jamais plus). */
function sanitizeScene(s: any): Scene | null {
  if (!s || typeof s !== "object") return null;
  const attaque = units(s.attaque, false), defense = units(s.defense, true);
  if (!attaque.length && !defense.length) return null;
  let withBall = false;
  for (const u of attaque) { if (u.balle) { if (withBall) delete u.balle; withBall = true; } }
  const ids = new Set([...attaque, ...defense].map((u) => u.id));
  const ref = (v: unknown): Pos | null => (typeof v === "string" && ids.has(v) ? v : pos(v));
  const fleches = (Array.isArray(s.fleches) ? s.fleches : []).slice(0, 8).flatMap((f: any) => {
    const de = ref(f?.de), vers = ref(f?.vers);
    if (!de || !vers || !ARROWS.includes(f?.type)) return [];
    const via = (Array.isArray(f.via) ? f.via : []).map(pos).filter((x: Pos | null): x is Pos => x !== null).slice(0, 3);
    return [{ type: f.type as FlecheType, de, vers, ...(via.length ? { via } : {}) }];
  });
  const etiquettes = (Array.isArray(s.etiquettes) ? s.etiquettes : []).slice(0, 3).flatMap((e: any) => {
    const p = pos(e?.pos);
    return p && typeof e?.texte === "string" && e.texte.trim() ? [{ pos: p, texte: e.texte.trim().slice(0, 28) }] : [];
  });
  return { attaque, defense, fleches, etiquettes };
}
/** Notre équipe est dans « defense » pour un schéma de défense, dans « attaque » sinon. */
const withSide = (sc: Scene, phase: string): Scene => ({ ...sc, equipe: phase === "defense" ? "defense" : "attaque" });

const BASKET: Pt = [50, 10];
const ZONES: Record<string, Pt[]> = {
  zone_2_3: [[38, 42], [62, 42], [34, 18], [50, 22], [66, 18]],
  zone_3_2: [[50, 46], [27, 38], [73, 38], [38, 18], [62, 18]],
  zone_2_1_2: [[38, 42], [62, 42], [50, 28], [32, 17], [68, 17]],
  zone_1_3_1: [[50, 44], [26, 30], [50, 26], [74, 30], [50, 16]],
};
/**
 * Zone qui réagit à la balle (principes des guides de zone : tout le monde glisse vers la balle,
 * le défenseur le plus proche sort sur le porteur, le suivant couvre l'intervalle / le milieu,
 * les autres se resserrent côté balle ; en coin, le bas de la zone descend sur la ligne de fond).
 * Chaque défenseur garde son rôle (même ordre que le gabarit) : le mouvement est continu quand la balle bouge.
 */
export function placeZone(defense: SceneUnit[], tpl: Pt[], ball: Pt): SceneUnit[] {
  const base = defense.map((_, i) => tpl[Math.min(i, tpl.length - 1)]);
  const order = base.map((b, i) => [i, dist(b, ball)] as const).sort((a, b) => a[1] - b[1]).map(([i]) => i);
  const side = ball[0] - 50;
  const corner = ball[1] < 30;
  const pos: Pt[] = base.map((b) => {
    // glissement général vers la balle + resserrement du côté faible
    const weak = side !== 0 && Math.sign(b[0] - 50) === -Math.sign(side);
    const x = 50 + (b[0] - 50) * (weak ? 0.8 : 0.9) + side * (weak ? 0.22 : 0.3);
    const y = corner ? Math.max(14, b[1] - Math.max(0, b[1] - 16) * 0.18) : b[1];
    return [x, y];
  });
  const [first, second] = order;
  if (first !== undefined) {
    // sort sur le porteur : à 8 unités de la balle, côté panier
    const v = norm([BASKET[0] - ball[0], BASKET[1] - ball[1]]);
    const gap = Math.max(5, Math.min(8, dist(ball, BASKET) - 6));
    const t: Pt = [ball[0] + v[0] * gap, ball[1] + v[1] * gap];
    pos[first] = [pos[first][0] + (t[0] - pos[first][0]) * 0.9, pos[first][1] + (t[1] - pos[first][1]) * 0.9];
  }
  if (second !== undefined && Math.abs(side) > 8) {
    // couvre l'intervalle côté balle : entre la balle et la raquette
    const t: Pt = [50 + side * 0.55, Math.max(16, Math.min(40, ball[1] - 12))];
    pos[second] = [pos[second][0] + (t[0] - pos[second][0]) * 0.6, pos[second][1] + (t[1] - pos[second][1]) * 0.6];
  }
  // personne ne se touche : écarte les défenseurs trop proches
  for (let it = 0; it < 12; it++) for (let a = 0; a < pos.length; a++) for (let b = a + 1; b < pos.length; b++) {
    const dx = pos[b][0] - pos[a][0], dy = pos[b][1] - pos[a][1], d = Math.hypot(dx, dy);
    if (d >= 9) continue;
    const ux = d < 0.01 ? 1 : dx / d, uy = d < 0.01 ? 0 : dy / d, push = (9 - d) / 2;
    pos[a] = [pos[a][0] - ux * push, pos[a][1] - uy * push]; pos[b] = [pos[b][0] + ux * push, pos[b][1] + uy * push];
  }
  return defense.map((u, i) => ({ ...u, pos: [Math.round(Math.max(8, Math.min(92, pos[i][0])) * 10) / 10, Math.round(Math.max(12, Math.min(90, pos[i][1])) * 10) / 10] as Pos }));
}
const norm = (v: Pt): Pt => { const d = Math.hypot(v[0], v[1]) || 1; return [v[0] / d, v[1] / d]; };

/**
 * Les défenseurs sont placés par l'application (pas par l'IA, qui se trompe de géométrie) :
 * individuelle = chacun entre son attaquant et le panier ; pression = au contact du porteur et en barrage de passe ;
 * zones = gabarit fixe qui glisse vers la balle.
 */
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
      // Côté faible : loin de la balle, le défenseur « rentre » vers la raquette pour aider (tout en gardant son joueur en vue)
      if (!press && a !== holder && (ap[0] - 50) * (hp[0] - 50) < -150) {
        const w = Math.min(0.5, Math.abs(ap[0] - 50) / 60);
        px = px + (50 - px) * w; py = py + (22 - py) * w;
      }
      return { ...u, pos: [Math.max(4, Math.min(96, px)), Math.max(4, py)] as Pos };
    }),
  };
}

/**
 * Image suivante = résultat des flèches de l'image précédente : celui qui coupe, dribble ou pose l'écran
 * se retrouve au bout de sa flèche, et la passe donne la balle au receveur. Ainsi le terrain évolue vraiment
 * à chaque « Continuer », même si l'IA a redessiné presque les mêmes positions.
 */
export function advanceFrame(prev: Scene, next: Scene): Scene {
  const byId = new Map([...prev.attaque, ...prev.defense].map((u) => [u.id, u]));
  const target = (v: Pos): Pt | null => {
    if (typeof v === "string") { const u = [...prev.attaque, ...prev.defense].find((x) => x.id === v); return u ? resolve(u.pos) : v in SPOTS ? SPOTS[v] : null; }
    return v;
  };
  const moved = new Map<string, Pt>();
  let holder: string | null = prev.attaque.find((u) => u.balle)?.id ?? null;
  /** Une flèche peut partir d'un numéro ou d'un endroit : on retrouve le joueur qui s'y trouve (à 8 unités près). */
  const unitAt = (v: Pos): string | null => {
    if (typeof v === "string" && byId.has(v)) return v;
    const pt = typeof v === "string" ? SPOTS[v] : v;
    if (!pt) return null;
    const near = prev.attaque.map((u) => [u, dist(resolve(u.pos), pt)] as const).filter(([, d]) => d <= 8).sort((a, b) => a[1] - b[1])[0];
    return near ? near[0].id : null;
  };
  const passes: Fleche[] = [];
  for (const f of prev.fleches ?? []) {
    if (f.type === "passe") { passes.push(f); continue; }
    if (f.type === "tir") continue; // un tir ne déplace personne
    const from = unitAt(f.de) ?? (typeof f.de === "string" && byId.has(f.de) ? f.de : null);
    if (!from) continue;
    const end = target(f.vers ?? (f.via ?? [])[0]);
    if (end && dist(resolve(byId.get(from)!.pos), end) >= 5) moved.set(from, [end[0], end[1]]);
  }
  // La passe va vers un joueur, ou vers l'endroit où un joueur vient d'arriver en coupant
  for (const f of passes) {
    const from = unitAt(f.de);
    if (!from) continue;
    let to = unitAt(f.vers);
    if (!to) {
      const pt = typeof f.vers === "string" ? SPOTS[f.vers] : f.vers;
      const hit = pt ? [...moved].find(([, e]) => dist(e, pt) <= 8) : undefined;
      to = hit ? hit[0] : null;
    }
    if (to && to !== from) holder = to;
  }
  if (!moved.size && holder === (prev.attaque.find((u) => u.balle)?.id ?? null)) return next;
  const nextIds = new Set(next.attaque.map((u) => u.id));
  const nextDef = next.defense.map((u) => (moved.has(u.id) ? { ...u, pos: moved.get(u.id) as Pos } : u));
  const base = next.attaque.length >= prev.attaque.length ? next.attaque : [...next.attaque, ...prev.attaque.filter((u) => !nextIds.has(u.id))];
  const attaque = base.map((u) => {
    const { balle: _b, ...rest } = u;
    const at = moved.get(u.id);
    return { ...rest, pos: (at ?? u.pos) as Pos, ...(u.id === holder ? { balle: true } : {}) };
  });
  return { ...next, attaque, defense: nextDef };
}


/** Contre-attaque : toujours le même schéma clair, dessiné par l'application (l'IA se trompait sur les transitions). */
const frame = (legende: string, attaque: [string, Pos, boolean?][], defense: [string, Pos][], fleches: Scene["fleches"]): TacticFrame => ({
  legende,
  scene: { equipe: "attaque", attaque: attaque.map(([id, pos, b]) => ({ id, pos, ...(b ? { balle: true } : {}) })), defense: defense.map(([id, pos]) => ({ id, pos })), fleches, etiquettes: [] },
});
export const TRANSITION_SCHEMA: TacticSchema = (() => {
  const etapes = [
    frame("On vient de récupérer la balle : on repart tout de suite vers l'avant. Le 1 (meneur) a la balle au centre du terrain. Le 2 et le 3 courent le long des lignes de touche, le 4 et le 5 suivent derrière.",
      [["1", [50, 86], true], ["2", [12, 80]], ["3", [88, 80]], ["4", [36, 92]], ["5", [64, 92]]], [["D1", [46, 52]], ["D2", [56, 60]]],
      [{ type: "coupe", de: "2", vers: [14, 52] }, { type: "coupe", de: "3", vers: [86, 52] }, { type: "dribble", de: "1", vers: [50, 64] }]),
    frame("Le 1 arrive devant la zone des 3 points. Il n'y a que 2 défenseurs revenus : l'un se place sur le 1, l'autre sous le panier. Le 2 et le 3 restent écartés sur les côtés : c'est ce qui donne de la place. Le 1 passe au 2, qui est libre.",
      [["1", [50, 64], true], ["2", [14, 52]], ["3", [86, 52]], ["4", [36, 78]], ["5", [64, 78]]], [["D1", [46, 40]], ["D2", [58, 26]]],
      [{ type: "passe", de: "1", vers: "2" }]),
    frame("Le 2 reçoit sur l'aile : un seul défenseur est près de lui. Il attaque le panier en dribble. Le 3 coupe de l'autre côté pour offrir une passe. Le 4 et le 5 arrivent derrière pour prendre le rebond.",
      [["1", [50, 64]], ["2", [14, 52], true], ["3", [86, 52]], ["4", [36, 72]], ["5", [64, 72]]], [["D1", [34, 40]], ["D2", [56, 26]]],
      [{ type: "dribble", de: "2", vers: [30, 24] }, { type: "coupe", de: "3", vers: [70, 30] }]),
  ];
  return { titre: "Contre-attaque : on court en 3 couloirs", phase: "transition", explication: "Après une récupération, on court vite sur 3 couloirs (centre et deux côtés) pour attaquer avant que la défense soit revenue.", scene: etapes[2].scene, etapes };
})();

/** Transitions sur TERRAIN COMPLET (notre panier en bas, on attaque vers le haut), dessinées par l'application. */
type Fr = [string, [string, Pos, boolean?][], [string, Pos][], Scene["fleches"]];
const fullSchema = (titre: string, explication: string, frames: Fr[]): TacticSchema => {
  const etapes = frames.map(([l, a, d, f]) => frame(l, a, d, f));
  return { terrain: "complet", titre, phase: "transition", explication, scene: etapes[0].scene, etapes };
};
const BASKET_UP: Pos = [50, 10];

export const TRANSITION_REBOND: TacticSchema = fullSchema("Transition : contre-attaque après un rebond", "On récupère le rebond sous notre panier (en bas) et on court en 3 couloirs pour attaquer avant que la défense soit revenue.", [
  ["On vient de prendre le rebond sous NOTRE panier (en bas). Le 5 protège la balle, puis la donne tout de suite au 1, qui s'est ouvert vers la touche. Le 2 et le 3 sont déjà partis vers l'avant le long des lignes de touche.",
    [["5", [50, 156], true], ["4", [64, 148]], ["1", [30, 138]], ["2", [12, 126]], ["3", [88, 126]]], [["D1", [38, 158]], ["D2", [62, 160]], ["D3", [30, 110]], ["D4", [70, 110]], ["D5", [50, 96]]],
    [{ type: "passe", de: "5", vers: "1" }, { type: "coupe", de: "2", vers: [12, 96] }, { type: "coupe", de: "3", vers: [88, 96] }]],
  ["Le 1 a la balle sur le côté. Il va au milieu du terrain en dribble, pendant que le 2 et le 3 sprintent le long des touches, plus vite que les défenseurs. Le 4 et le 5 suivent derrière.",
    [["5", [50, 156]], ["4", [64, 148]], ["1", [30, 138], true], ["2", [12, 96]], ["3", [88, 96]]], [["D1", [38, 158]], ["D2", [62, 160]], ["D3", [30, 82]], ["D4", [70, 82]], ["D5", [50, 70]]],
    [{ type: "dribble", de: "1", vers: [50, 112] }, { type: "coupe", de: "2", vers: [12, 52] }, { type: "coupe", de: "3", vers: [88, 52] }]],
  ["Le 1 est au milieu avec le 2 et le 3 écartés à fond sur les côtés : trois couloirs. Il n'y a que 2 défenseurs devant et 3 attaquants : on a un joueur de plus. Le 1 continue en dribble.",
    [["5", [44, 142]], ["4", [60, 134]], ["1", [50, 112], true], ["2", [12, 52]], ["3", [88, 52]]], [["D1", [40, 132]], ["D2", [60, 128]], ["D3", [42, 60]], ["D4", [58, 48]], ["D5", [50, 120]]],
    [{ type: "dribble", de: "1", vers: [50, 86] }]],
  ["Un défenseur sort sur le 1 : il est arrêté. Alors le 1 passe à l'aile du 2, qui n'est plus gardée. Le 4 et le 5 arrivent derrière pour le rebond d'attaque.",
    [["5", [44, 118]], ["4", [56, 112]], ["1", [50, 86], true], ["2", [12, 52]], ["3", [88, 52]]], [["D1", [44, 104]], ["D2", [60, 102]], ["D3", [46, 66]], ["D4", [56, 36]], ["D5", [50, 98]]],
    [{ type: "passe", de: "1", vers: "2" }]],
  ["Le 2 reçoit seul sur l'aile : il tire tout de suite ou attaque le panier. C'est ça, une contre-attaque réussie : on tire AVANT que la défense soit installée.",
    [["5", [44, 100]], ["4", [56, 96]], ["1", [50, 86]], ["2", [12, 52], true], ["3", [88, 52]]], [["D1", [44, 92]], ["D2", [60, 90]], ["D3", [36, 60]], ["D4", [56, 36]], ["D5", [50, 84]]],
    [{ type: "tir", de: "2", vers: BASKET_UP }]],
]);

export const TRANSITION_PANIER: TacticSchema = fullSchema("Transition : remise rapide après un panier encaissé", "Après un panier encaissé, le joueur le plus proche remet vite en jeu derrière la ligne de fond et on repart avant que la défense soit installée.", [
  ["Panier encaissé : on repart tout de suite ! Le 1 ramasse la balle et la remet en jeu HORS du terrain, derrière notre ligne de fond (en bas). Il a 5 secondes. Le 2 et le 3 se placent sur les côtés, le 4 au milieu, le 5 est déjà lancé vers l'avant.",
    [["1", [50, 193], true], ["2", [26, 166]], ["3", [74, 166]], ["4", [50, 146]], ["5", [50, 116]]], [["D1", [38, 96]], ["D2", [62, 96]], ["D3", [26, 80]], ["D4", [74, 80]], ["D5", [50, 70]]],
    []],
  ["Avant de recevoir, il faut se démarquer : le 2 fait un pas vers la ligne de fond, puis ressort en « L » vers la touche. Le 3 fait pareil de l'autre côté. Le 5 file vers l'avant.",
    [["1", [50, 193], true], ["2", [26, 166]], ["3", [74, 166]], ["4", [50, 146]], ["5", [50, 116]]], [["D1", [38, 96]], ["D2", [62, 96]], ["D3", [26, 80]], ["D4", [74, 80]], ["D5", [50, 70]]],
    [{ type: "coupe", de: "2", vers: [12, 146], via: [[32, 174]] }, { type: "coupe", de: "3", vers: [88, 146], via: [[68, 174]] }, { type: "coupe", de: "5", vers: [50, 84] }]],
  ["Le 2 est libre sur le côté : le 1 lui passe la balle puis entre sur le terrain pour proposer une passe de retour.",
    [["1", [50, 193], true], ["2", [12, 146]], ["3", [88, 146]], ["4", [50, 146]], ["5", [50, 84]]], [["D1", [38, 96]], ["D2", [62, 96]], ["D3", [26, 80]], ["D4", [74, 80]], ["D5", [50, 70]]],
    [{ type: "passe", de: "1", vers: "2" }]],
  ["Le 2 avance le long de la touche en dribble court. Le 3 monte de l'autre côté pour écarter, le 4 suit au milieu. Le 5 est devant, près du panier adverse, et se démarque.",
    [["1", [50, 193]], ["2", [12, 146], true], ["3", [88, 146]], ["4", [50, 146]], ["5", [50, 84]]], [["D1", [40, 100]], ["D2", [60, 100]], ["D3", [28, 74]], ["D4", [72, 74]], ["D5", [50, 60]]],
    [{ type: "dribble", de: "2", vers: [14, 100] }, { type: "coupe", de: "3", vers: [88, 96] }, { type: "coupe", de: "4", vers: [50, 112] }]],
  ["On arrive en attaque : le 2 voit le 5 qui s'est démarqué devant le panier et lui passe, ou il écarte vers le 3. Si la défense est déjà revenue, on ralentit et on s'installe en demi-terrain.",
    [["1", [50, 170]], ["2", [14, 100], true], ["3", [88, 96]], ["4", [50, 112]], ["5", [50, 84]]], [["D1", [42, 96]], ["D2", [60, 90]], ["D3", [26, 70]], ["D4", [72, 70]], ["D5", [50, 52]]],
    [{ type: "passe", de: "2", vers: "5" }]],
]);

export const TRANSITION_PRESSE: TacticSchema = fullSchema("Transition : sortir d'une défense qui presse", "Contre une presse tout terrain : passes courtes, un joueur au milieu du terrain, jamais de dribble au milieu des défenseurs.", [
  ["Ils pressent tout le terrain : chaque défenseur colle son joueur dès la remise. Le 1 remet en jeu derrière la ligne de fond. Règles : on ne dribble pas au milieu des défenseurs, on fait des passes courtes, et on garde TOUJOURS un joueur libre au milieu du terrain (le 5).",
    [["1", [50, 193], true], ["2", [28, 168]], ["3", [72, 168]], ["4", [50, 146]], ["5", [50, 114]]], [["D1", [50, 181]], ["D2", [30, 158]], ["D3", [70, 158]], ["D4", [50, 134]], ["D5", [50, 102]]],
    []],
  ["Le 2 se démarque en « L » : un pas vers la ligne de fond pour tromper son défenseur, puis il ressort vers la touche pour recevoir. Le 5 monte au milieu du terrain.",
    [["1", [50, 193], true], ["2", [28, 168]], ["3", [72, 168]], ["4", [50, 146]], ["5", [50, 114]]], [["D1", [50, 181]], ["D2", [30, 158]], ["D3", [70, 158]], ["D4", [50, 134]], ["D5", [50, 102]]],
    [{ type: "coupe", de: "2", vers: [16, 150], via: [[30, 176]] }, { type: "coupe", de: "5", vers: [50, 98] }]],
  ["Le 2 est démarqué : le 1 lui fait une passe courte, puis il entre sur le terrain pour offrir une passe de sécurité.",
    [["1", [50, 193], true], ["2", [16, 150]], ["3", [72, 168]], ["4", [50, 146]], ["5", [50, 98]]], [["D1", [48, 181]], ["D2", [26, 156]], ["D3", [70, 158]], ["D4", [50, 134]], ["D5", [50, 92]]],
    [{ type: "passe", de: "1", vers: "2" }, { type: "coupe", de: "1", vers: [38, 172] }]],
  ["Le 2 ne dribble pas : il passe tout de suite au 5, au milieu du terrain. C'est la passe clé contre la presse, car le milieu est vide de défenseurs.",
    [["1", [38, 172]], ["2", [16, 150], true], ["3", [72, 168]], ["4", [50, 146]], ["5", [50, 98]]], [["D1", [40, 178]], ["D2", [24, 154]], ["D3", [70, 158]], ["D4", [50, 134]], ["D5", [50, 90]]],
    [{ type: "passe", de: "2", vers: "5" }]],
  ["Le 5 reçoit face au panier et regarde devant. Le 3 a filé sur l'aile, loin de la presse : les défenseurs sont restés derrière, on a un joueur de plus devant. Le 5 passe au 3 ou avance en dribble court.",
    [["1", [38, 172]], ["2", [16, 150]], ["3", [86, 70]], ["4", [50, 128]], ["5", [50, 98], true]], [["D1", [40, 160]], ["D2", [26, 146]], ["D3", [74, 120]], ["D4", [56, 112]], ["D5", [50, 82]]],
    [{ type: "passe", de: "5", vers: "3" }]],
]);

/** Quelle(s) transition(s) dessiner : selon ce que dit la stratégie (presse, panier encaissé, rebond…). */
export function transitionSchemasFor(sectionText: string, strategy: string): TacticSchema[] {
  const t = sectionText.toLowerCase(), all = strategy.toLowerCase();
  // presse ADVERSE seulement (pas notre propre pression tout terrain)
  const presse = /(ils|elles|l'adversaire|leur|adverse|adversaire)[^.\n]{0,50}press|contre (la |une )?presse|sortie de presse|casser la presse|d[eé]fense (tout[- ]terrain )?qui presse/.test(all);
  const panier = /panier encaiss|remise (en jeu )?(rapide|vite)|apr[eè]s (un )?panier/.test(t);
  const rebond = /rebond|r[eé]cup|interception|balle perdue|contre-attaque|vol de balle/.test(t);
  const out: TacticSchema[] = [];
  if (rebond || (!panier && !presse)) out.push(TRANSITION_REBOND);
  if (panier) out.push(TRANSITION_PANIER);
  if (presse) out.push(TRANSITION_PRESSE);
  return out;
}

/** Remise en jeu sur la touche : le passeur est HORS du terrain ; dessinée par l'application. */
const REMISE_DEF: [string, Pos][] = [["D1", "bas"], ["D2", "bas"], ["D3", "bas"], ["D4", "bas"], ["D5", "bas"]];
const withDef = (f: TacticFrame): TacticFrame => ({ ...f, scene: placeDefense(f.scene, "individuelle") });
export const REMISE_SCHEMA: TacticSchema = (() => {
  const etapes = [
    withDef(frame("Remise en jeu sur la touche. Le 1 est HORS du terrain, sur la ligne de touche, avec la balle. Il compte 5 secondes au maximum pour passer. Les 4 autres sont sur le terrain : 2 près de la balle (le 2 et le 3), 2 de l'autre côté (le 4 et le 5). Chacun est marqué par un défenseur.",
      [["1", [-4, 50], true], ["2", [30, 56]], ["3", [24, 36]], ["4", [72, 46]], ["5", [80, 64]]], REMISE_DEF, [])),
    withDef(frame("Il faut se démarquer avant de recevoir. Le 2 fait un pas vers le panier, puis ressort vite vers la balle (en « L »). Le 3 coupe vers le panier pour attirer son défenseur loin de la balle.",
      [["1", [-4, 50], true], ["2", [30, 56]], ["3", [24, 36]], ["4", [72, 46]], ["5", [80, 64]]], REMISE_DEF,
      [{ type: "coupe", de: "2", vers: [12, 50], via: [[38, 46]] }, { type: "coupe", de: "3", vers: [38, 22] }])),
    withDef(frame("Le 2 est libre près de la touche : le 1 lui passe la balle, puis il entre sur le terrain pour proposer une passe de retour. Le 3 reste en menace près du panier.",
      [["1", [-4, 50], true], ["2", [12, 50]], ["3", [38, 22]], ["4", [72, 46]], ["5", [80, 64]]], REMISE_DEF,
      [{ type: "passe", de: "1", vers: "2" }])),
  ];
  return { titre: "Remise en jeu sur la touche", phase: "special", explication: "Le passeur est hors du terrain ; un joueur se démarque en L, puis reçoit la passe.", scene: etapes[2].scene, etapes };
})();

// ---------------------------------------------------------------------------------------------
// Jeux d'attaque et défenses dessinés par l'application (l'IA écrit le texte, l'app dessine juste et lisible)
// ---------------------------------------------------------------------------------------------

type Att = [string, Pos, boolean?][];
interface PlayStep { legende: string; attaque: Att; fleches: Scene["fleches"]; defOverride?: Record<string, Pos> }
const DEF_IDS = ["D1", "D2", "D3", "D4", "D5"];
const playSchema = (titre: string, explication: string, systeme: Systeme, steps: PlayStep[]): TacticSchema => {
  const etapes: TacticFrame[] = steps.map((st) => {
    const base: Scene = { equipe: "attaque", attaque: st.attaque.map(([id, pos, b]) => ({ id, pos, ...(b ? { balle: true } : {}) })), defense: DEF_IDS.map((id) => ({ id, pos: [50, 50] as Pt })), fleches: st.fleches, etiquettes: [] };
    const placed = placeDefense(base, systeme);
    if (st.defOverride) placed.defense = placed.defense.map((u) => (st.defOverride![u.id] ? { ...u, pos: st.defOverride![u.id] } : u));
    return { legende: st.legende, scene: placed };
  });
  return { titre, phase: "attaque", systeme, explication, scene: etapes[0].scene, etapes };
};
const SPACED: Att = [["1", "sommet", true], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]];

export const playPasseEtCoupe = (sys: Systeme) => playSchema("Attaque : la passe et va (passe et coupe)", "Je passe, puis je coupe vers le panier pour recevoir le ballon de retour.", sys, [
  { legende: "Placement : les 5 sont écartés, ça donne de la place. Le 1 (meneur) a la balle au sommet, le 2 et le 3 sont sur les ailes, le 4 et le 5 dans les coins. Le 1 passe au 2.", attaque: SPACED, fleches: [{ type: "passe", de: "1", vers: "2" }] },
  { legende: "Le 2 a la balle sur l'aile. Le 1 coupe tout de suite vers le panier après sa passe : c'est la « passe et va ». Son défenseur regardait la balle, il a pris de l'avance.", attaque: [["1", "sommet"], ["2", "aile_g", true], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]], fleches: [{ type: "coupe", de: "1", vers: [38, 24] }] },
  { legende: "Le 1 est démarqué près du panier : le 2 lui redonne la balle.", attaque: [["1", [38, 24]], ["2", "aile_g", true], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]], fleches: [{ type: "passe", de: "2", vers: "1" }] },
  { legende: "Le 1 reçoit et finit au panier. Le 3, le 4 et le 5 restent écartés : ils sont prêts pour une passe ou pour le rebond.", attaque: [["1", [38, 24], true], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]], fleches: [{ type: "tir", de: "1", vers: BASKET_UP }] },
]);

export const playEcranPorteur = (sys: Systeme) => playSchema("Attaque : écran pour le porteur de balle", "Le 4 pose un écran sur le défenseur du 1, qui passe devant ; le 4 roule vers le panier et reçoit.", sys, [
  { legende: "Placement : le 1 a la balle au sommet. Le 4 est sur l'aile gauche, le 5 sur l'aile droite, le 2 et le 3 dans les coins. Le 4 monte poser un écran sur le défenseur du 1 : il se plante sur le côté, jambes écartées, sans bouger.",
    attaque: [["1", "sommet", true], ["4", "aile_g"], ["5", "aile_d"], ["2", "coin_g"], ["3", "coin_d"]], fleches: [{ type: "ecran", de: "4", vers: [43, 52] }] },
  { legende: "Le 4 est en place. Le 1 dribble en frôlant l'écran, épaule contre épaule : son défenseur est bloqué derrière le 4.",
    attaque: [["1", "sommet", true], ["4", [43, 52]], ["5", "aile_d"], ["2", "coin_g"], ["3", "coin_d"]], fleches: [{ type: "dribble", de: "1", vers: [30, 38], via: [[42, 57]] }], defOverride: { D1: [49, 50] } },
  { legende: "Le 1 est passé, son défenseur est coincé. Le 4 « roule » : il pivote et file vers le panier, ouvert vers la balle. Le défenseur du 4 doit choisir : aider sur le 1 ou rester sur le 4.",
    attaque: [["1", [30, 38], true], ["4", [43, 52]], ["5", "aile_d"], ["2", "coin_g"], ["3", "coin_d"]], fleches: [{ type: "coupe", de: "4", vers: [48, 26] }], defOverride: { D1: [49, 50] } },
  { legende: "Le 4 est libre près du panier : le 1 lui passe. Si le défenseur du 4 est resté sur lui, le 1 peut tirer lui-même.",
    attaque: [["1", [30, 38], true], ["4", [48, 26]], ["5", "aile_d"], ["2", "coin_g"], ["3", "coin_d"]], fleches: [{ type: "passe", de: "1", vers: "4" }], defOverride: { D1: [44, 48] } },
]);

export const playContreZone = (sys: Systeme) => playSchema("Attaque : contre une zone (passes rapides + joueur dans l'intervalle)", "Contre une zone, on fait circuler la balle vite, et un joueur se place au milieu de la zone pour la casser.", sys, [
  { legende: "Contre une zone, personne ne garde un joueur précis : on déplace la zone avec des passes rapides. Le 1 passe au 2, sur l'aile gauche.",
    attaque: [["1", "sommet", true], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", [66, 17]]], fleches: [{ type: "passe", de: "1", vers: "2" }] },
  { legende: "La zone a glissé vers la balle. Le 5, qui était sous le panier, coupe vers le milieu de la zone, au niveau de la ligne des lancers francs, dans l'espace entre les défenseurs.",
    attaque: [["1", "sommet"], ["2", "aile_g", true], ["3", "aile_d"], ["4", "coin_g"], ["5", [66, 17]]], fleches: [{ type: "coupe", de: "5", vers: [50, 32] }] },
  { legende: "Le 5 est libre au milieu : le 2 lui passe. Les défenseurs de la zone doivent venir sur lui, ce qui libère les autres.",
    attaque: [["1", "sommet"], ["2", "aile_g", true], ["3", "aile_d"], ["4", "coin_g"], ["5", [50, 32]]], fleches: [{ type: "passe", de: "2", vers: "5" }] },
  { legende: "Le 5 reçoit face au panier : il tire ou attaque. Si deux défenseurs se jettent sur lui, il ressort la balle vers un coin libre.",
    attaque: [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", [50, 32], true]], fleches: [{ type: "tir", de: "5", vers: BASKET_UP }] },
]);

export const playDriveEtEcarte = (sys: Systeme) => playSchema("Attaque : drive et passe à l'extérieur", "Le 1 attaque le panier en dribble, attire un défenseur, puis passe au joueur libre qui tire.", sys, [
  { legende: "Placement : les 5 sont écartés. Le 1 a la balle au sommet. Il attaque le panier en dribble (drive) dans l'espace libre. Les autres restent écartés : leurs défenseurs ne peuvent pas aider sans laisser un joueur seul.",
    attaque: SPACED, fleches: [{ type: "dribble", de: "1", vers: [44, 32] }] },
  { legende: "Le 1 est arrivé près de la raquette. Le défenseur du 3 a quitté son joueur pour l'arrêter : le 3 est seul sur l'aile. Le 1 lui passe.",
    attaque: [["1", [44, 32], true], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]], fleches: [{ type: "passe", de: "1", vers: "3" }], defOverride: { D3: [56, 26] } },
  { legende: "Le 3 reçoit seul : il tire. Les autres restent écartés, prêts pour le rebond.",
    attaque: [["1", [44, 32]], ["2", "aile_g"], ["3", "aile_d", true], ["4", "coin_g"], ["5", "coin_d"]], fleches: [{ type: "tir", de: "3", vers: BASKET_UP }], defOverride: { D3: [56, 26] } },
]);

/** Défense adverse / notre défense citée dans un texte (zone 2-3, 2-1-2, individuelle…). */
export function detectSysteme(text: string): Systeme | null {
  const t = text.toLowerCase();
  if (/2\s*-\s*1\s*-\s*2/.test(t)) return "zone_2_1_2";
  if (/1\s*-\s*3\s*-\s*1/.test(t)) return "zone_1_3_1";
  if (/3\s*-\s*2/.test(t) && /zone|défen|defen/.test(t)) return "zone_3_2";
  if (/2\s*-\s*3/.test(t) && /zone|défen|defen/.test(t)) return "zone_2_3";
  if (/tout[- ]terrain|presse|pression/.test(t)) return "pression";
  if (/individuelle|homme[- ]?à[- ]?homme|homme[- ]?a[- ]?homme/.test(t)) return "individuelle";
  if (/\bzone\b/.test(t)) return "zone_2_3";
  return null;
}

/** Jeux d'attaque à dessiner selon le texte de la stratégie (1 ou 2). */
export function attackPlaysFor(sectionText: string, strategy: string): TacticSchema[] {
  const t = sectionText.toLowerCase();
  const adverse = strategy.split(/\n|(?<=\.)\s/).filter((l) => /(ils|elles|adverse|adversaire|leur|contre)/i.test(l) && /zone|individuelle|homme|press|tout.terrain/i.test(l)).join(" ");
  const sys: Systeme = detectSysteme(adverse) ?? "individuelle";
  const zone = sys.startsWith("zone");
  const out: TacticSchema[] = [];
  const add = (x: TacticSchema) => { if (!out.some((o) => o.titre === x.titre)) out.push(x); };
  // 1) le jeu nommé par l'IA (« Jeu : … ») passe en premier
  const jeu = (/jeu\s*:\s*([^\n]*)/i.exec(sectionText)?.[1] ?? "").toLowerCase();
  if (/passe et (va|coupe)/.test(jeu)) add(playPasseEtCoupe(sys));
  else if (/[ée]cran/.test(jeu)) add(playEcranPorteur(sys));
  else if (/drive|ext[ée]rieur/.test(jeu)) add(playDriveEtEcarte(sys));
  else if (/zone/.test(jeu)) add(playContreZone(sys));
  // 2) contre une zone adverse, le jeu contre zone ; puis les jeux cités dans le texte
  if (zone) add(playContreZone(sys));
  if (/[ée]cran|pick|roll/.test(t)) add(playEcranPorteur(sys));
  if (/drive|p[ée]n[ée]tr|un[- ]contre[- ]un|1 contre 1/.test(t)) add(playDriveEtEcarte(sys));
  if (!out.length) add(/coupe|passe et/.test(t) ? playPasseEtCoupe(sys) : zone ? playContreZone(sys) : playPasseEtCoupe(sys));
  return out.slice(0, 2);
}

const SYS_NOM: Record<Systeme, string> = { individuelle: "défense individuelle (homme à homme)", pression: "pression", zone_2_3: "zone 2-3", zone_3_2: "zone 3-2", zone_1_3_1: "zone 1-3-1", zone_2_1_2: "zone 2-1-2" };

/** Notre défense : la balle voyage chez l'adversaire (passes adverses), nos défenseurs se déplacent, chaque déplacement est une flèche. */
export function defenseSchemaFor(sys: Systeme): TacticSchema {
  const att = (ball: string): Scene["attaque"] => [["1", "sommet"], ["2", "aile_g"], ["3", "aile_d"], ["4", "coin_g"], ["5", "coin_d"]].map(([id, pos]) => ({ id, pos: pos as Pos, ...(id === ball ? { balle: true } : {}) }));
  const sceneOf = (ball: string, fleches: Scene["fleches"]): Scene => placeDefense({ equipe: "defense", attaque: att(ball), defense: DEF_IDS.map((id) => ({ id, pos: [50, 50] as Pt })), fleches, etiquettes: [] }, sys);
  const zone = sys.startsWith("zone");
  const seq: [string, string][] = [["1", "3"], ["3", "5"]];
  const scenes: Scene[] = [sceneOf("1", [])];
  seq.forEach(([from, to], i) => {
    const prev = scenes[i];
    const next = sceneOf(to, []);
    const moves: Fleche[] = next.defense.flatMap((u, k) => {
      const a = resolve(prev.defense[k].pos), b = resolve(u.pos);
      if (dist(a, b) < 3) return [];
      const d = dist(a, b), cut = Math.min(4.2, d * 0.35);
      return [{ type: "coupe" as const, de: [a[0], a[1]] as Pt, vers: [b[0] + ((a[0] - b[0]) / d) * cut, b[1] + ((a[1] - b[1]) / d) * cut] as Pt }];
    });
    prev.fleches = ([{ type: "passe" as const, de: from, vers: to }, ...moves] as Fleche[]).slice(0, 8);
    scenes.push(next);
  });
  if (!zone) scenes.forEach((sc, i) => {
    if (i === 0) return;
    const hp = resolve(sc.attaque.find((u) => u.balle)!.pos);
    const tags: Etiquette[] = [];
    sc.defense.forEach((u, k) => {
      const ap = resolve(sc.attaque[k].pos), up = resolve(u.pos);
      if (dist(ap, hp) < 1) tags.push({ pos: [up[0], up[1] + 7] as Pt, texte: "BALLE !" });
      else if (sys === "individuelle" && (ap[0] - 50) * (hp[0] - 50) < -150) tags.push({ pos: [up[0], up[1] + 7] as Pt, texte: "AIDE" });
    });
    sc.etiquettes = tags;
  });
  const legendes = zone ? [
    `Ton équipe défend en ${SYS_NOM[sys]} : notre panier est EN BAS. Chaque défenseur garde une ZONE du terrain, pas un joueur. Ballon au sommet : seuls les deux défenseurs du haut bougent, les autres restent en place. Les attaquants (rouge) font passer la balle.`,
    "La balle est passée à l'aile : le défenseur le plus proche SORT sur le porteur, un deuxième couvre l'intervalle côté balle, les autres se resserrent vers la balle. Les flèches montrent qui bouge. Dites « balle ! » à voix haute.",
    "La balle est dans le coin : le défenseur du bas ferme le coin et empêche le dribble vers la ligne de fond, les autres descendent vers la raquette. Le côté opposé se resserre : on ne laisse jamais le milieu ouvert.",
  ] : sys === "pression" ? [
    "Ton équipe défend en pression : notre panier est EN BAS. Chaque défenseur reste proche de son joueur, celui qui garde le porteur est collé à lui, les autres se placent sur les lignes de passe pour gêner.",
    "La balle est passée à l'aile : le défenseur de l'ancien porteur lâche pour aider côté balle, le défenseur du nouveau porteur ferme tout de suite. Les flèches montrent les déplacements.",
    "La balle est dans le coin : on piège ou on ferme la ligne de fond, et tous les défenseurs resserrent vers la balle en gardant un œil sur leur joueur.",
  ] : [
    "Ton équipe défend en individuelle (homme à homme) : notre panier est EN BAS. Chaque défenseur violet garde SON joueur rouge (même numéro) en restant entre lui et le panier. Celui qui garde le porteur est collé à lui.",
    "La balle est passée à l'aile : le 3 violet ferme vite sur le nouveau porteur. Les défenseurs LOIN de la balle (les 4 et 5) rentrent vers la raquette pour aider. Les flèches pointillées montrent qui bouge.",
    "La balle est dans le coin : le 5 violet force le porteur vers la touche, jamais vers le milieu. Le côté opposé reste dans la raquette pour aider, sans perdre son joueur de vue.",
  ];
  const etapes: TacticFrame[] = scenes.map((sc, i) => ({ legende: legendes[i], scene: sc }));
  return { titre: `Défense : ${SYS_NOM[sys]}`, phase: "defense", systeme: sys, explication: "Notre défense réagit aux passes de l'adversaire.", scene: etapes[0].scene, etapes };
}

export function sanitizeSchemas(raw: unknown): TacticSchema[] {
  if (!Array.isArray(raw)) return [];
  const out: TacticSchema[] = [];
  for (const r of raw.slice(0, 4)) {
    const o = r as Record<string, any>;
    if (o?.phase === "transition") continue; // la transition est dessinée par l'application (TRANSITION_SCHEMA)
    const frames: TacticFrame[] = (Array.isArray(o?.etapes) ? o.etapes : []).slice(0, 4).flatMap((e: any) => {
      const sc = sanitizeScene(e?.scene);
      return sc ? [{ legende: String(e?.legende ?? "").slice(0, 400), scene: sc }] : [];
    });
    for (let k = 1; k < frames.length; k++) frames[k] = { ...frames[k], scene: advanceFrame(frames[k - 1].scene, frames[k].scene) };
    const systeme = (SYSTEMES as string[]).includes(o?.systeme) ? (o.systeme as Systeme) : undefined;
    if (systeme) for (let k = 0; k < frames.length; k++) frames[k] = { ...frames[k], scene: placeDefense(frames[k].scene, systeme) };
    // Défense avec une seule image : on ajoute celle qui montre le plus important, la défense qui bouge avec la balle
    if (systeme && o?.phase === "defense" && frames.length === 1) {
      const sc = frames[0].scene, from = sc.attaque.find((u) => u.balle);
      const to = [...sc.attaque].filter((u) => u !== from).sort((a, b) => Math.abs(resolve(b.pos)[0] - 50) - Math.abs(resolve(a.pos)[0] - 50))[0];
      if (from && to) {
        const left = resolve(to.pos)[0] < 50;
        const next: Scene = placeDefense({
          ...sc, fleches: [{ type: "passe", de: from.id, vers: to.id }], etiquettes: [],
          attaque: sc.attaque.map((u) => { const { balle: _b, ...r } = u; return u === to ? { ...r, balle: true } : r; }),
        }, systeme);
        const how = systeme === "individuelle" || systeme === "pression" ? "chaque défenseur reste entre son joueur et le panier, et celui qui est loin de la balle se rapproche de la raquette pour aider" : "toute la zone glisse d'un bloc vers la balle : personne ne reste figé";
        frames.push({ legende: `Le ballon passe à l'aile ${left ? "gauche" : "droite"} (le ${to.id}) : ${how}.`, scene: next });
      }
    }
    const press = /pression|tout.terrain|presse|piège|piege/i.test([o?.titre, o?.explication, ...frames.map((f) => f.legende)].join(" "));
    if (!systeme && o?.phase === "defense" && !press) {
      // défense installée : nos défenseurs restent dans la zone du panier (jamais au-delà du haut de la raquette)
      const hold = (sc: Scene): Scene => ({ ...sc, defense: sc.defense.map((u) => { const [x, y] = resolve(u.pos); return y > 52 ? { ...u, pos: [x, 52] as Pt } : u; }) });
      for (let k = 0; k < frames.length; k++) frames[k] = { ...frames[k], scene: hold(frames[k].scene) };
    }
    const ph = (PHASES as readonly string[]).includes(o?.phase) ? (o.phase as string) : "attaque";
    for (let k = 0; k < frames.length; k++) frames[k] = { ...frames[k], scene: withSide(frames[k].scene, ph) };
    const single = sanitizeScene(o?.scene);
    const scene = frames.length ? frames[frames.length - 1].scene : single ? withSide(single, ph) : null;
    if (!scene) continue;
    out.push({
      titre: String(o.titre ?? "Schéma").slice(0, 80),
      phase: (PHASES as readonly string[]).includes(o.phase) ? o.phase : "attaque",
      explication: String(o.explication ?? "").slice(0, 500),
      scene, ...(systeme ? { systeme } : {}), ...(frames.length ? { etapes: frames } : {}),
    });
  }
  return out;
}

/** Les schémas d'une réponse « en direct » remplacent ceux de même phase ; les autres sont conservés. */
export function mergeSchemas(old: TacticSchema[], fresh: TacticSchema[]): TacticSchema[] {
  if (!fresh.length) return old;
  const phases = new Set(fresh.map((s) => s.phase));
  return [...fresh, ...old.filter((s) => !phases.has(s.phase))].slice(0, 6);
}

export interface StrategyScreen { label: string; title: string; text: string; schema?: TacticSchema; scene?: Scene; terrain?: "complet" }

const PHASE_OF = (t: string): TacticSchema["phase"] | null => {
  const s = t.toLowerCase();
  if (s.includes("attaque")) return "attaque";
  if (s.includes("défense") || s.includes("defense")) return "defense";
  if (s.includes("transition")) return "transition";
  if (s.includes("situation")) return "special";
  return null;
};

/** Découpe la stratégie (titres en **gras**) en écrans ; chaque schéma s'affiche avec la section de sa phase. */
export function buildStrategyScreens(strategy: string, schemas: TacticSchema[]): StrategyScreen[] {
  const sections: { title: string; text: string }[] = [];
  for (const line of strategy.split("\n")) {
    const m = /^\s*\*\*([^*]+)\*\*\s*:?\s*(.*)$/.exec(line);
    if (m && (m[2] === "" || /^\(/.test(m[2]) || m[1].length < 60)) sections.push({ title: m[1].replace(/\s*:\s*$/, "").trim(), text: m[2] });
    else if (sections.length) sections[sections.length - 1].text += `\n${line}`;
    else if (line.trim()) sections.push({ title: "Plan de jeu", text: line });
  }
  if (!sections.length && strategy.trim()) sections.push({ title: "Plan de jeu", text: strategy });
  const used = new Set<TacticSchema>();
  const screens: StrategyScreen[] = [];
  const total = sections.length;
  /** Un schéma = un écran par image (départ, puis chaque déplacement), chacune avec sa légende. */
  const framesOf = (x: TacticSchema, label: string): StrategyScreen[] => {
    const fr = x.etapes?.length ? x.etapes : [{ legende: x.explication, scene: x.scene }];
    return fr.map((f, k) => ({ label: fr.length > 1 ? `${label} · image ${k + 1} sur ${fr.length}` : label, title: x.titre, text: f.legende, schema: x, scene: f.scene, ...(x.terrain ? { terrain: x.terrain } : {}) }));
  };
  sections.forEach((s, i) => {
    const phase = PHASE_OF(s.title);
    let mine = phase ? schemas.filter((x) => x.phase === phase && !used.has(x)) : [];
    // L'IA écrit le texte ; l'application dessine les jeux (justes et lisibles), sauf pour les situations spéciales qu'elle a bien dessinées
    if (phase === "attaque") mine = attackPlaysFor(s.text, strategy);
    if (phase === "defense") mine = [defenseSchemaFor(detectSysteme(`${s.title} ${s.text}`) ?? schemas.find((x) => x.phase === "defense")?.systeme ?? "individuelle")];
    if (phase === "transition" && !mine.length) mine = transitionSchemasFor(s.text, strategy);
    if (phase === "special" && !mine.length) mine = [REMISE_SCHEMA];
    mine.forEach((x) => used.add(x));
    const label = `Partie ${i + 1} sur ${total}`;
    // 1) le texte de la partie (avec le terrain de départ du premier schéma) ; 2) chaque image des schémas
    screens.push({ label, title: s.title, text: s.text.trim(), ...(mine[0] ? { schema: mine[0], scene: (mine[0].etapes?.[0] ?? mine[0]).scene, ...(mine[0].terrain ? { terrain: mine[0].terrain } : {}) } : {}) });
    for (const x of mine) {
      const fr = framesOf(x, label);
      screens.push(...(x.etapes?.length ? fr.slice(0) : mine[0] === x ? [] : fr));
    }
  });
  // Schémas dont la phase n'a pas de section : écrans en plus, avant la fin
  const extra = schemas.filter((x) => !used.has(x) && x.phase === "special").flatMap((x) => framesOf(x, "Schéma"));
  screens.splice(Math.max(0, screens.length - 2), 0, ...extra);
  return screens;
}
