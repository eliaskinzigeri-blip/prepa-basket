import { describe, expect, it } from "vitest";
import {
  appliquerTrait, choisirAttaque, choisirDefense, choisirTransition, effacerTraits, initialState, pousser, reconnaitre, retour, versScene,
  type DrawState,
} from "./draw";
import { dist, resolve, type Pt } from "./scene";

const line = (a: Pt, b: Pt, n = 12): Pt[] => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n] as Pt);
const posOf = (s: DrawState, id: string): Pt => {
  const u = [...s.scene.attaque, ...s.scene.defense].find((x) => x.id === id)!;
  return resolve(u.pos);
};
const holder = (s: DrawState) => [...s.scene.attaque, ...s.scene.defense].filter((u) => u.balle).map((u) => u.id);

describe("initialState", () => {
  it("mode attaque : demi-terrain, 5 contre 5, le 1 a la balle", () => {
    const s = initialState("attaque");
    expect(s.terrain).toBe("demi");
    expect(s.scene.equipe).toBe("attaque");
    expect(s.scene.attaque).toHaveLength(5);
    expect(s.scene.defense).toHaveLength(5);
    expect(holder(s)).toEqual(["1"]);
    expect(s.systeme).toBe("individuelle");
  });
  it("mode défense : terrain retourné, zone 2-3 par défaut", () => {
    const s = initialState("defense");
    expect(s.scene.equipe).toBe("defense");
    expect(s.systeme).toBe("zone_2_3");
    expect(s.scene.defense).toHaveLength(5);
  });
  it("mode transition : grand terrain, deux équipes", () => {
    const s = initialState("transition");
    expect(s.terrain).toBe("complet");
    expect(s.scene.attaque).toHaveLength(5);
    expect(s.scene.defense).toHaveLength(5);
  });
  it("remise sur la touche : le passeur est hors du terrain avec la balle", () => {
    const s = initialState("transition", { transition: "remise_touche" });
    expect(posOf(s, "1")[0]).toBeLessThan(0);
    expect(holder(s)).toEqual(["1"]);
  });
  it("remise au fond : le passeur est derrière la ligne de fond", () => {
    const s = initialState("transition", { transition: "remise_fond" });
    expect(posOf(s, "1")[1]).toBeGreaterThan(188);
  });
  it("contre-attaque : 3 contre 2", () => {
    const s = initialState("transition", { transition: "contre_attaque" });
    expect(s.scene.defense).toHaveLength(2);
  });
  it("une scène fournie est copiée sans ses flèches", () => {
    const scene = { attaque: [{ id: "1", pos: [50, 56] as Pt, balle: true }, { id: "2", pos: [19, 42] as Pt }], defense: [{ id: "D1", pos: [50, 48] as Pt }], fleches: [{ type: "passe" as const, de: "1", vers: "2" }] };
    const s = initialState("attaque", { scene });
    expect((s.scene as { fleches?: unknown }).fleches).toBeUndefined();
    expect(posOf(s, "2")).toEqual([19, 42]);
    (s.scene.attaque[1].pos as Pt)[0] = 0;
    expect(scene.attaque[1].pos).toEqual([19, 42]);
  });
  it("choisir une attaque, une défense, une transition", () => {
    const s = initialState("attaque");
    const t = choisirAttaque(s, "3out");
    expect(posOf(t, "4")).toEqual(resolve("bloc_g"));
    const d = choisirDefense(t, "zone_2_3");
    expect(d.systeme).toBe("zone_2_3");
    expect(posOf(d, "D1")[1]).toBeGreaterThanOrEqual(40);
    expect(posOf(d, "D1")[1]).toBeLessThanOrEqual(52);
    const tr = choisirTransition(initialState("transition"), "contre_attaque");
    expect(tr.scene.defense).toHaveLength(2);
  });
});

describe("appliquerTrait", () => {
  it("passe : la balle change de joueur, personne ne bouge", () => {
    const s = initialState("attaque");
    const one = posOf(s, "1"), two = posOf(s, "2");
    const n = appliquerTrait(s, line(one, two), "passe", "attaque");
    expect(holder(n)).toEqual(["2"]);
    expect(posOf(n, "1")).toEqual(one);
    expect(posOf(n, "2")).toEqual(two);
    expect(n.fleches).toEqual([{ type: "passe", de: "1", vers: "2" }]);
  });
  it("passe : il faut avoir le ballon", () => {
    const s = initialState("attaque");
    const n = appliquerTrait(s, line(posOf(s, "2"), posOf(s, "1")), "passe", "attaque");
    expect(n.message).toBe("Le passeur doit avoir le ballon.");
    expect(holder(n)).toEqual(["1"]);
  });
  it("passe : elle doit finir sur un joueur", () => {
    const s = initialState("attaque");
    const n = appliquerTrait(s, line(posOf(s, "1"), [50, 80]), "passe", "attaque");
    expect(n.message).toBe("Termine la passe sur un joueur.");
    expect(holder(n)).toEqual(["1"]);
  });
  it("trait qui ne part pas d'un joueur : message", () => {
    const s = initialState("attaque");
    const n = appliquerTrait(s, line([50, 85], [50, 70]), "coupe", "attaque");
    expect(n.message).toBe("Commence le trait sur un joueur.");
    expect(n.fleches).toHaveLength(0);
  });
  it("dribble : le porteur finit à l'arrivée avec la balle", () => {
    const s = initialState("attaque");
    const n = appliquerTrait(s, line(posOf(s, "1"), [50, 30]), "dribble", "attaque");
    expect(posOf(n, "1")[1]).toBeCloseTo(30, 0);
    expect(holder(n)).toEqual(["1"]);
    expect(n.fleches[0].type).toBe("dribble");
  });
  it("dribble par un joueur sans ballon : devient une coupe avec un message", () => {
    const s = initialState("attaque");
    const n = appliquerTrait(s, line(posOf(s, "2"), [30, 20]), "dribble", "attaque");
    expect(n.fleches[0].type).toBe("coupe");
    expect(n.message).toContain("coupe");
    expect(holder(n)).toEqual(["1"]);
  });
  it("coupe : le joueur se retrouve au bout du trait", () => {
    const s = initialState("attaque");
    const n = appliquerTrait(s, line(posOf(s, "2"), [30, 20]), "coupe", "attaque");
    expect(dist(posOf(n, "2"), [30, 20])).toBeLessThan(1);
    expect(n.dernier).toBe("2");
  });
  it("la flèche de coupe part de l'ancienne place et s'arrête avant le rond", () => {
    const s = initialState("attaque");
    const from = posOf(s, "2");
    const n = appliquerTrait(s, line(from, [30, 20]), "coupe", "attaque");
    const f = n.fleches[0];
    expect(f.de).toEqual([from[0], from[1]]);
    expect(dist(f.vers as Pt, [30, 20])).toBeGreaterThan(3);
  });
  it("deux flèches du même joueur : les deux restent", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [30, 40]), "coupe", "attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [34, 17]), "coupe", "attaque");
    expect(s.fleches).toHaveLength(2);
    expect(dist(posOf(s, "2"), [34, 17])).toBeLessThan(1);
  });
  it("flèche d'un autre joueur : la précédente disparaît", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [30, 40]), "coupe", "attaque");
    s = appliquerTrait(s, line(posOf(s, "3"), [70, 30]), "coupe", "attaque");
    expect(s.fleches).toHaveLength(1);
    expect(s.dernier).toBe("3");
  });
  it("écran : le poseur va au bout du trait et le défenseur proche est bloqué", () => {
    let s = initialState("attaque");
    const target = posOf(s, "D1");
    s = appliquerTrait(s, line(posOf(s, "4"), [target[0] + 3, target[1] - 3]), "ecran", "attaque");
    expect(s.bloques).toContain("D1");
    expect(s.fleches[0].type).toBe("ecran");
  });
  it("écran : le défenseur bloqué ne suit pas le joueur écranté, un joueur libre est suivi", () => {
    let s = initialState("attaque");
    s = choisirAttaque(s, "jeu_place");
    const d2Avant = posOf(s, "D2");
    // le 4 pose un écran sur le défenseur du 2, puis le 2 coupe : D2 est retenu
    const n1 = appliquerTrait(s, line(posOf(s, "4"), [d2Avant[0], d2Avant[1] - 4]), "ecran", "attaque");
    expect(n1.bloques).toContain("D2");
    const n2 = appliquerTrait(n1, line(posOf(n1, "2"), [20, 18]), "coupe", "attaque");
    // la coupe du 2 suit l'écran : D2 reste bloqué et ne suit pas
    expect(n2.bloques).toContain("D2");
    expect(dist(posOf(n2, "D2"), [20, 18])).toBeGreaterThan(dist(posOf(n2, "2"), [20, 18]) + 5);
  });
  it("mode attaque : la défense suit sans flèche", () => {
    let s = initialState("attaque");
    const avant = posOf(s, "D2");
    s = appliquerTrait(s, line(posOf(s, "2"), [19, 20]), "coupe", "attaque");
    expect(s.auto).toEqual([]);
    expect(dist(posOf(s, "D2"), avant)).toBeGreaterThan(5);
  });
  it("mode défense : la défense bouge et ses déplacements sont expliqués par des flèches", () => {
    let s = initialState("defense");
    expect(s.auto).toEqual([]);
    s = appliquerTrait(s, line(posOf(s, "1"), posOf(s, "2")), "passe", "attaque");
    expect(holder(s)).toEqual(["2"]);
    s = appliquerTrait(s, line(posOf(s, "2"), [90, 20]), "coupe", "attaque");
    expect(s.auto.length).toBeGreaterThan(0);
    expect(s.auto.every((f) => f.type === "coupe")).toBe(true);
    expect(versScene(s).fleches!.length).toBe(s.fleches.length + s.auto.length);
  });
  it("mode transition : les deux camps se dessinent, un défenseur dessiné va où on le trace", () => {
    let s = initialState("transition");
    s = appliquerTrait(s, line(posOf(s, "D2"), [30, 80]), "coupe", "defense");
    expect(dist(posOf(s, "D2"), [30, 80])).toBeLessThan(1);
  });
  it("remise : le passeur hors terrain passe à un joueur", () => {
    let s = initialState("transition", { transition: "remise_touche" });
    s = appliquerTrait(s, line(posOf(s, "1"), posOf(s, "2")), "passe", "attaque");
    expect(holder(s)).toEqual(["2"]);
  });
  it("les positions restent dans le terrain", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [400, -300]), "coupe", "attaque");
    const p = posOf(s, "2");
    expect(p[0]).toBeLessThanOrEqual(108);
    expect(p[1]).toBeGreaterThanOrEqual(-8);
  });
  it("ne modifie jamais l'état d'origine", () => {
    const s = initialState("attaque");
    const copie = JSON.stringify(s);
    appliquerTrait(s, line(posOf(s, "2"), [30, 20]), "coupe", "attaque");
    expect(JSON.stringify(s)).toBe(copie);
  });
});

describe("reconnaissance du geste libre", () => {
  const s = initialState("attaque");
  it("trait droit vers un coéquipier : passe", () => {
    expect(reconnaitre(line(posOf(s, "1"), posOf(s, "2")), s.scene, "attaque")).toEqual({ type: "passe" });
  });
  it("porteur du ballon : tout déplacement est un drive (droit ou brouillon)", () => {
    expect(reconnaitre(line(posOf(s, "1"), [50, 30]), s.scene, "attaque")).toEqual({ type: "dribble" });
    const [x, y] = posOf(s, "1");
    const brouillon: [number, number][] = [[x, y], [x + 4, y - 3], [x - 2, y - 7], [x + 5, y - 11], [x, y - 16]];
    expect(reconnaitre(brouillon, s.scene, "attaque")).toEqual({ type: "dribble" });
  });
  it("trait droit vers le vide : coupe", () => {
    expect(reconnaitre(line(posOf(s, "2"), [30, 20]), s.scene, "attaque")).toEqual({ type: "coupe" });
  });
  it("zigzag : dribble", () => {
    const a = posOf(s, "1"), pts: Pt[] = [];
    for (let i = 0; i <= 20; i++) pts.push([a[0] + (i % 2 ? 2.5 : -2.5), a[1] - i * 1.4]);
    expect(reconnaitre(pts, s.scene, "attaque")).toEqual({ type: "dribble" });
  });
  it("trait terminé par un T : écran", () => {
    const a = posOf(s, "4");
    const body = line(a, [a[0] + 20, a[1] - 20], 12);
    const end = body[body.length - 1];
    const tail = line(end, [end[0] + 5, end[1] + 5], 3);
    expect(reconnaitre([...body, ...tail.slice(1)], s.scene, "attaque")).toEqual({ type: "ecran" });
  });
  it("gribouillis : pas reconnu", () => {
    const a = posOf(s, "2"), pts: Pt[] = [];
    for (let i = 0; i < 24; i++) pts.push([a[0] + Math.cos(i * 0.9) * 8, a[1] + Math.sin(i * 0.9) * 8]);
    expect(reconnaitre(pts, s.scene, "attaque")).toBeNull();
  });
  it("trait qui ne part pas d'un joueur : pas reconnu", () => {
    expect(reconnaitre(line([50, 85], [50, 60]), s.scene, "attaque")).toBeNull();
  });
  it("trait trop court : pas reconnu", () => {
    expect(reconnaitre(line(posOf(s, "2"), [posOf(s, "2")[0] + 2, posOf(s, "2")[1]], 4), s.scene, "attaque")).toBeNull();
  });
  it("outil libre : un geste reconnu devient une flèche", () => {
    const n = appliquerTrait(s, line(posOf(s, "1"), posOf(s, "3")), "libre", "attaque");
    expect(n.fleches[0].type).toBe("passe");
    expect(holder(n)).toEqual(["3"]);
  });
  it("outil libre : un geste inconnu reste une annotation", () => {
    const a = posOf(s, "2"), pts: Pt[] = [];
    for (let i = 0; i < 24; i++) pts.push([a[0] + Math.cos(i * 0.9) * 8, a[1] + Math.sin(i * 0.9) * 8]);
    const n = appliquerTrait(s, pts, "libre", "attaque");
    expect(n.annotations).toHaveLength(1);
    expect(n.fleches).toHaveLength(0);
    expect(holder(n)).toEqual(["1"]);
  });
});

describe("utilitaires", () => {
  it("effacerTraits garde les positions", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [30, 20]), "coupe", "attaque");
    const e = effacerTraits(s);
    expect(e.fleches).toEqual([]);
    expect(e.dernier).toBeNull();
    expect(dist(posOf(e, "2"), [30, 20])).toBeLessThan(1);
  });
  it("historique : on revient en arrière, 30 états au plus", () => {
    let h: DrawState[] = [];
    const s = initialState("attaque");
    for (let i = 0; i < 40; i++) h = pousser(h, s);
    expect(h).toHaveLength(30);
    const r = retour(h);
    expect(r.etat).toBe(s);
    expect(r.historique).toHaveLength(29);
    expect(retour([]).etat).toBeNull();
  });
});

describe("coupe en courbe (curl) après un écran", () => {
  it("la flèche suit la courbe tracée (plusieurs points intermédiaires)", () => {
    const s = initialState("attaque");
    const [x, y] = posOf(s, "2");
    const arc: [number, number][] = [];
    for (let i = 0; i <= 20; i++) { const a = (i / 20) * Math.PI; arc.push([x - 14 * Math.sin(a), y - 30 * (i / 20)]); }
    const n = appliquerTrait(s, arc, "coupe", "attaque");
    expect((n.fleches[0].via ?? []).length).toBeGreaterThanOrEqual(3);
  });
  it("écran puis coupe d'un autre joueur : l'écran reste et le défenseur du coupeur reste bloqué", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "4"), posOf(s, "2")), "ecran", "attaque");
    expect(s.fleches).toHaveLength(1);
    const garde = s.scene.defense.find((d) => d.id === "D2")!;
    const avant = [...resolve(garde.pos)];
    s = appliquerTrait(s, line(posOf(s, "2"), [20, 20]), "coupe", "attaque");
    expect(s.fleches.map((f) => f.type)).toEqual(["ecran", "coupe"]);
    expect(s.bloques.length).toBe(1);
    const apres = s.scene.defense.find((d) => d.id === s.bloques[0])!;
    expect(apres).toBeTruthy();
    expect(Math.hypot(resolve(apres.pos)[0] - avant[0], resolve(apres.pos)[1] - avant[1])).toBeLessThan(25);
  });
});

describe("la défense revient sur son joueur", () => {
  it("après écran + coupe, le trait suivant libère le défenseur qui rejoint son joueur", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "4"), posOf(s, "2")), "ecran", "attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [20, 20]), "coupe", "attaque");
    const bloque = s.bloques[0];
    expect(bloque).toBeTruthy();
    const apres = appliquerTrait(s, line(posOf(s, "2"), [30, 40]), "coupe", "attaque");
    expect(apres.bloques).toEqual([]);
    expect(dist(posOf(apres, bloque), posOf(apres, "2"))).toBeLessThan(dist(posOf(s, bloque), posOf(apres, "2")));
  });
});

describe("rattrapage progressif de la défense", () => {
  it("un défenseur en retard revient petit à petit quand l'attaquant ne bouge plus", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [90, 20]), "coupe", "attaque");
    const e1 = dist(posOf(s, "D2"), posOf(s, "2"));
    expect(e1).toBeGreaterThan(3); // il est en retard
    s = appliquerTrait(s, line(posOf(s, "5"), posOf(s, "5").map((v, i) => v + (i ? 2 : -2)) as Pt), "coupe", "attaque");
    const e2 = dist(posOf(s, "D2"), posOf(s, "2"));
    expect(e2).toBeLessThan(e1);
  });
});

describe("tir", () => {
  it("trait droit du porteur vers le panier (dessin libre) : tir, le tireur ne bouge pas", () => {
    const s = initialState("attaque");
    const p = posOf(s, "1");
    const n = appliquerTrait(s, line(p, [50, 14]), "libre", "attaque");
    expect(n.fleches).toHaveLength(1);
    expect(n.fleches[0].type).toBe("tir");
    expect(posOf(n, "1")).toEqual(p);
    expect(holder(n)).toEqual(["1"]);
  });
  it("outil tir : seul le porteur tire", () => {
    const s = initialState("attaque");
    const n = appliquerTrait(s, line(posOf(s, "2"), [50, 14]), "tir", "attaque");
    expect(n.fleches).toHaveLength(0);
    expect(n.message).toContain("porteur");
  });
  it("coupe d'un joueur sans ballon vers le panier reste une coupe", () => {
    const s = initialState("attaque");
    expect(reconnaitre(line(posOf(s, "2"), [50, 14]), s.scene, "attaque")).toEqual({ type: "coupe" });
  });
});

describe("tir effacé et switch", () => {
  it("le tir disparaît dès qu'on trace autre chose (flèche ou annotation)", () => {
    const s = initialState("attaque");
    const t = appliquerTrait(s, line(posOf(s, "1"), [50, 14]), "libre", "attaque");
    expect(t.fleches.map((f) => f.type)).toEqual(["tir"]);
    const c = appliquerTrait(t, line(posOf(t, "2"), [30, 20]), "coupe", "attaque");
    expect(c.fleches.map((f) => f.type)).toEqual(["coupe"]);
    const gribouillis: [number, number][] = [[10, 80], [14, 70], [8, 60], [16, 52], [9, 44]];
    const a = appliquerTrait(t, gribouillis, "libre", "attaque");
    expect(a.fleches.some((f) => f.type === "tir")).toBe(false);
  });
  it("après un écran puis une coupe, les défenseurs switchent (individuelle) et celui qui court est en retard", () => {
    let s = initialState("defense", { systeme: "individuelle" });
    const d2 = posOf(s, "D2");
    s = appliquerTrait(s, line(posOf(s, "4"), [d2[0], d2[1] - 5]), "ecran", "attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [20, 20]), "coupe", "attaque");
    expect(s.echanges.length).toBe(1);
    expect(versScene(s).etiquettes?.[0].texte).toContain("SWITCH");
    const coureur = s.echanges[0][0];
    expect(s.lents).toEqual([coureur]);
  });
  it("pas de switch contre une zone", () => {
    let s = initialState("defense", { systeme: "zone_2_3" });
    const d2 = posOf(s, "D2");
    s = appliquerTrait(s, line(posOf(s, "4"), [d2[0], d2[1] - 5]), "ecran", "attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [20, 20]), "coupe", "attaque");
    expect(s.echanges).toEqual([]);
  });
});

describe("lisibilité", () => {
  it("jamais plus de 2 flèches d'attaque à l'écran", () => {
    let s = initialState("attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [30, 40]), "coupe", "attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [34, 30]), "coupe", "attaque");
    s = appliquerTrait(s, line(posOf(s, "2"), [38, 20]), "coupe", "attaque");
    expect(s.fleches.length).toBeLessThanOrEqual(2);
  });
});

describe("défense : tout déplacement a sa flèche (mode défense)", () => {
  it("même un petit déplacement d'un défenseur est expliqué", () => {
    let s = initialState("defense", { systeme: "individuelle" });
    const avant = s.scene.defense.map((u) => resolve(u.pos));
    s = appliquerTrait(s, line(posOf(s, "2"), [posOf(s, "2")[0] + 6, posOf(s, "2")[1] - 4]), "coupe", "attaque");
    const bougeA = s.scene.defense.filter((u, i) => dist(resolve(u.pos), avant[i]) >= 1.5).length;
    expect(bougeA).toBeGreaterThan(0);
    expect(s.auto.length).toBe(bougeA);
  });
});

describe("transition : la défense revient", () => {
  it("un défenseur arrête le porteur, un autre protège le panier, les défenseurs se rapprochent", () => {
    let s = initialState("transition", { transition: "contre_attaque" });
    const avantD = s.scene.defense.map((u) => [...resolve(u.pos)] as Pt);
    s = appliquerTrait(s, line(posOf(s, "1"), [50, 70]), "dribble", "attaque");
    const porteur = posOf(s, "1");
    const proche = Math.min(...s.scene.defense.map((u) => dist(resolve(u.pos), porteur)));
    expect(proche).toBeLessThan(dist(avantD[0], porteur));
    expect(s.auto.length).toBeGreaterThan(0);
    // en infériorité (2 défenseurs pour 5), un défenseur garde le panier
    const gardien = Math.min(...s.scene.defense.map((u) => resolve(u.pos)[1]));
    expect(gardien).toBeLessThan(avantD.reduce((m, p) => Math.min(m, p[1]), 999) + 1);
  });
  it("les attaquants dessinés dans l'autre camp ne déclenchent rien", () => {
    let s = initialState("transition", { transition: "cinq_contre_cinq" });
    const avant = s.scene.defense.map((u) => [...resolve(u.pos)]);
    s = appliquerTrait(s, line(posOf(s, "D1"), [40, 60]), "coupe", "defense");
    const d2 = s.scene.defense.find((u) => u.id === "D2")!;
    expect(resolve(d2.pos)).toEqual(avant[1]);
  });
});

describe("transition : 3 contre 2, 4 contre 3 et presse tout terrain", () => {
  it("3 contre 2 et 4 contre 3 : bon nombre de joueurs, un défenseur stoppe le porteur", () => {
    for (const [id, na, nd] of [["trois_contre_deux", 3, 2], ["quatre_contre_trois", 4, 3]] as const) {
      let s = initialState("transition", { transition: id });
      expect(s.scene.attaque).toHaveLength(na);
      expect(s.scene.defense).toHaveLength(nd);
      s = appliquerTrait(s, line(posOf(s, "1"), [50, 62]), "dribble", "attaque");
      const proche = Math.min(...s.scene.defense.map((u) => dist(resolve(u.pos), posOf(s, "1"))));
      expect(proche).toBeLessThan(14);
      // un défenseur reste devant le panier (en infériorité)
      expect(Math.min(...s.scene.defense.map((u) => resolve(u.pos)[1]))).toBeLessThan(30);
    }
  });
  it("presse : 5 contre 5, la défense harcèle la balle, piège sur la touche et ferme les passes", () => {
    let s = initialState("transition", { transition: "presse" });
    expect(s.presse).toBe(true);
    expect(s.scene.defense).toHaveLength(5);
    // passe de la remise vers le 2 près de la touche : piège (deux défenseurs près du porteur)
    s = appliquerTrait(s, line(posOf(s, "1"), posOf(s, "2")), "passe", "attaque");
    const porteur = posOf(s, "2");
    const pres = s.scene.defense.filter((u) => dist(resolve(u.pos), porteur) < 16);
    expect(pres.length).toBeGreaterThanOrEqual(2);
    expect(s.auto.length).toBeGreaterThan(0);
    // le dernier défenseur reste en sécurité plus loin que les autres
    expect(s.scene.defense.every((u) => resolve(u.pos)[1] >= 14)).toBe(true);
  });
  it("choisirTransition « presse » active la presse, pas les autres", () => {
    expect(choisirTransition(initialState("transition"), "presse").presse).toBe(true);
    expect(choisirTransition(initialState("transition"), "contre_attaque").presse).toBeUndefined();
  });
});

describe("transition : 2 contre 1", () => {
  it("un seul défenseur recule entre les deux attaquants puis ferme sur le porteur proche", () => {
    let s = initialState("transition", { transition: "deux_contre_un" });
    expect(s.scene.attaque).toHaveLength(2);
    expect(s.scene.defense).toHaveLength(1);
    s = appliquerTrait(s, line(posOf(s, "1"), [46, 70]), "dribble", "attaque");
    const d = posOf(s, "D1");
    expect(d[1]).toBeGreaterThan(18);
    expect(d[1]).toBeLessThan(70);
    expect(s.auto.length).toBeGreaterThan(0);
  });
});
