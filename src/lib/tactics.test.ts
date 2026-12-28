import { describe, expect, it } from "vitest";
import { mergeSchemas, sanitizeSchemas } from "./tactics";

const good = { titre: "Attaque", phase: "attaque", explication: "x", scene: {
  attaque: [{ id: "1", pos: "sommet", balle: true }, { id: "2", pos: [81, 42] }, { id: "3", pos: "inconnue" }],
  defense: [{ id: "1", pos: "cercle" }],
  fleches: [{ type: "passe", de: "1", vers: "2" }, { type: "saut", de: "1", vers: "2" }, { type: "coupe", de: "2", vers: "nulle part" }],
  etiquettes: [{ pos: "aile_d", texte: "  Écran  " }, { pos: 5, texte: "x" }] } };

describe("schémas tactiques", () => {
  it("garde le valide et jette le reste", () => {
    const [s] = sanitizeSchemas([good, { titre: "vide" }, "n'importe quoi"]);
    expect(s.scene.attaque.map((u) => u.id)).toEqual(["1", "2"]);
    expect(s.scene.defense[0].id).toBe("D1");
    expect(s.scene.fleches).toHaveLength(1);
    expect(s.scene.etiquettes).toEqual([{ pos: "aile_d", texte: "Écran" }]);
  });
  it("tolère n'importe quelle entrée", () => {
    expect(sanitizeSchemas(null)).toEqual([]);
    expect(sanitizeSchemas({})).toEqual([]);
    expect(sanitizeSchemas([{ scene: { attaque: "x" } }])).toEqual([]);
  });
  it("remplace les schémas de même phase", () => {
    const [a] = sanitizeSchemas([good]);
    const d = { ...a, phase: "defense" as const, titre: "Défense" };
    const merged = mergeSchemas([a, d], [{ ...a, titre: "Neuf" }]);
    expect(merged.map((s) => s.titre)).toEqual(["Neuf", "Défense"]);
    expect(mergeSchemas([a], [])).toEqual([a]);
  });
});

import { attackPlaysFor, buildStrategyScreens, detectSysteme } from "./tactics";
describe("buildStrategyScreens", () => {
  const sc = (phase: "attaque" | "defense", titre: string) => ({ titre, phase, explication: "expl", scene: { attaque: [{ id: "1", pos: "sommet" as const, balle: true }], defense: [], fleches: [], etiquettes: [] } });
  it("un écran par partie ; l'application dessine l'attaque et la défense", () => {
    const txt = "**Idée de jeu en une phrase**\nCourir.\n**Attaque de base** (placement)\nLes 5 écartés.\n**Défense de base**\nHomme à homme.\n**À ne pas faire**\nRien.";
    const s = buildStrategyScreens(txt, [sc("attaque", "A1"), sc("defense", "D1")]);
    expect(s[0].title).toBe("Idée de jeu en une phrase");
    expect(s[s.length - 1].title).toBe("À ne pas faire");
    const att = s.filter((x) => x.schema?.phase === "attaque"), def = s.filter((x) => x.schema?.phase === "defense");
    expect(att.length).toBeGreaterThanOrEqual(4);
    expect(def.length).toBe(4);
    expect(def[0].schema?.systeme).toBe("individuelle");
    expect(def[0].scene?.equipe).toBe("defense");
  });
  it("contre une zone adverse : jeu contre zone ; avec écran : écran", () => {
    expect(attackPlaysFor("Les 5 écartés.", "Ils jouent en zone 2-1-2.")[0].titre).toContain("zone");
    expect(attackPlaysFor("Le 4 pose un écran pour le 1.", "").map((x) => x.titre).join()).toContain("écran");
    expect(detectSysteme("zone 2-1-2")).toBe("zone_2_1_2");
  });
  it("texte sans titres : un seul écran", () => { expect(buildStrategyScreens("Juste du texte", []).length).toBe(1); });
});

describe("schémas à images", () => {
  const scene = (x: number) => ({ attaque: [{ id: "1", pos: [x, 56], balle: true }], defense: [{ id: "D1", pos: [x, 40] }], fleches: [{ type: "passe", de: "1", vers: [80, 40] }] });
  it("garde les images successives, la dernière devient la scène", () => {
    const r = sanitizeSchemas([{ titre: "T", phase: "attaque", explication: "e", etapes: [{ legende: "départ", scene: scene(30) }, { legende: "passe", scene: scene(50) }] }]);
    expect(r[0].etapes).toHaveLength(2);
    expect(r[0].scene.attaque[0].pos).toEqual([50, 56]);
    expect(r[0].etapes!.map((e) => e.legende)).toEqual(["départ", "passe"]);
  });
  it("jamais plus de 5 joueurs par équipe (10 sur le terrain)", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1), pos: [10 + i * 8, 50] }));
    const r = sanitizeSchemas([{ titre: "T", phase: "attaque", explication: "e", scene: { attaque: many, defense: many.map((m) => ({ ...m, id: `D${m.id}` })) } }]);
    expect(r[0].scene.attaque).toHaveLength(5);
    expect(r[0].scene.defense).toHaveLength(5);
  });
});

describe("advanceFrame", () => {
  it("déplace le joueur qui coupe et transmet la balle à chaque image", () => {
    const [sc] = sanitizeSchemas([{ titre: "t", phase: "attaque", explication: "", etapes: [
      { legende: "a", scene: { attaque: [{ id: "1", pos: [50, 60], balle: true }, { id: "2", pos: [20, 40] }], defense: [], fleches: [{ type: "passe", de: "1", vers: "2" }, { type: "coupe", de: "2", vers: [30, 15] }] } },
      { legende: "b", scene: { attaque: [{ id: "1", pos: [50, 60], balle: true }, { id: "2", pos: [20, 40] }], defense: [], fleches: [] } },
    ] }]);
    const f = sc.etapes![1].scene;
    expect(f.attaque.find((u) => u.id === "2")!.pos).toEqual([30, 15]);
    expect(f.attaque.find((u) => u.id === "2")!.balle).toBe(true);
    expect(f.attaque.find((u) => u.id === "1")!.balle).toBeUndefined();
  });
});

describe("défense installée", () => {
  it("ramène les défenseurs trop hauts près du panier et suit leurs flèches", () => {
    const [sc] = sanitizeSchemas([{ titre: "Zone 2-3", phase: "defense", explication: "", etapes: [
      { legende: "a", scene: { attaque: [{ id: "1", pos: "sommet", balle: true }], defense: [{ id: "D1", pos: "pointe_g" }, { id: "D2", pos: "pointe_d" }], fleches: [{ type: "coupe", de: "D1", vers: [20, 30] }] } },
      { legende: "b", scene: { attaque: [{ id: "1", pos: "sommet", balle: true }], defense: [{ id: "D1", pos: "pointe_g" }, { id: "D2", pos: "pointe_d" }], fleches: [] } },
    ] }]);
    expect(sc.etapes![0].scene.defense.every((u) => (u.pos as number[])[1] <= 52)).toBe(true);
    expect(sc.etapes![1].scene.defense.find((u) => u.id === "D1")!.pos).toEqual([20, 30]);
  });
});

describe("placeDefense", () => {
  const att = [{ id: "1", pos: "sommet", balle: true }, { id: "2", pos: "aile_g" }, { id: "3", pos: "aile_d" }];
  const mk = (systeme: string) => sanitizeSchemas([{ titre: "t", phase: "defense", systeme, etapes: [{ legende: "a", scene: { attaque: att, defense: [{ id: "D1", pos: "bas" }, { id: "D2", pos: "bas" }, { id: "D3", pos: "bas" }] } }] }])[0].etapes![0].scene;
  it("individuelle : chaque défenseur est entre son attaquant et le panier", () => {
    const sc = mk("individuelle");
    sc.defense.forEach((d, i) => {
      const a = [[50, 56], [19, 42], [81, 42]][i], p = d.pos as number[];
      expect(p[1]).toBeLessThan(a[1]);
      expect(Math.hypot(p[0] - a[0], p[1] - a[1])).toBeGreaterThan(5);
      expect(Math.hypot(p[0] - a[0], p[1] - a[1])).toBeLessThan(12);
    });
  });
  it("zone 2-3 : les deux du haut au niveau de la raquette", () => {
    const sc = mk("zone_2_3");
    const y0 = (sc.defense[0].pos as number[])[1];
    expect(y0).toBeGreaterThanOrEqual(40);
    expect(y0).toBeLessThanOrEqual(52);
  });
  it("pression : le défenseur du porteur le serre de près", () => {
    const sc = mk("pression");
    const p = sc.defense[0].pos as number[];
    expect(Math.hypot(p[0] - 50, p[1] - 56)).toBeLessThan(7);
  });
});

describe("défense à une seule image", () => {
  it("ajoute l'image où la balle circule et la défense glisse", () => {
    const [sc] = sanitizeSchemas([{ titre: "Zone", phase: "defense", systeme: "zone_2_3", etapes: [
      { legende: "a", scene: { attaque: [{ id: "1", pos: "sommet", balle: true }, { id: "2", pos: "aile_g" }, { id: "3", pos: "aile_d" }], defense: [{ id: "D1", pos: "bas" }, { id: "D2", pos: "bas" }, { id: "D3", pos: "bas" }] } },
    ] }]);
    expect(sc.etapes).toHaveLength(2);
    expect(sc.etapes![1].scene.attaque.find((u) => u.balle)!.id).toBe("2");
    expect((sc.etapes![1].scene.defense[0].pos as number[])[0]).toBeLessThan((sc.etapes![0].scene.defense[0].pos as number[])[0]);
  });
});

describe("flèches décrites par un endroit", () => {
  it("retrouve le joueur qui se trouve à l'endroit de départ", () => {
    const [sc] = sanitizeSchemas([{ titre: "t", phase: "attaque", etapes: [
      { legende: "a", scene: { attaque: [{ id: "1", pos: "fond", balle: true }, { id: "2", pos: "coude_g" }], defense: [], fleches: [{ type: "coupe", de: "coude_g", vers: "bas" }, { type: "passe", de: "fond", vers: "bas" }] } },
      { legende: "b", scene: { attaque: [{ id: "1", pos: "fond", balle: true }, { id: "2", pos: "coude_g" }], defense: [] } },
    ] }]);
    const f = sc.etapes![1].scene.attaque;
    expect(f.find((u) => u.id === "2")!.pos).toEqual([50, 78]);
    expect(f.find((u) => u.id === "2")!.balle).toBe(true);
  });
});

describe("transition dessinée par l'application", () => {
  it("remplace le schéma de transition de l'IA par la contre-attaque en 3 couloirs", () => {
    const ia = [{ titre: "bizarre", phase: "transition", etapes: [{ legende: "x", scene: { attaque: [{ id: "1", pos: "cercle", balle: true }], defense: [] } }] }];
    expect(sanitizeSchemas(ia)).toHaveLength(0);
    const ecrans = buildStrategyScreens("**Attaque de base** : a\n**Transition** : b\n**À ne pas faire** : c", []);
    const t = ecrans.filter((e) => e.title.includes("ontre-attaque") || e.title === "Transition");
    expect(t.length).toBe(6);
    expect(t.every((e) => e.terrain === "complet")).toBe(true);
    expect(t.every((e) => e.scene && e.scene.attaque.length <= 5 && e.scene.defense.length <= 5)).toBe(true);
  });
});

import { transitionSchemasFor, TRANSITION_PANIER, TRANSITION_PRESSE, TRANSITION_REBOND } from "./tactics";
describe("transitions sur terrain complet", () => {
  it("choisit les schémas selon le texte", () => {
    expect(transitionSchemasFor("Après rebond défensif, on court.", "")).toEqual([TRANSITION_REBOND]);
    expect(transitionSchemasFor("Après un panier encaissé, remise rapide.", "")).toEqual([TRANSITION_PANIER]);
    expect(transitionSchemasFor("Après rebond ou après un panier encaissé.", "Ils pressent tout terrain.")).toEqual([TRANSITION_REBOND, TRANSITION_PANIER, TRANSITION_PRESSE]);
    expect(transitionSchemasFor("On court.", "Notre défense : pression tout terrain.")).toEqual([TRANSITION_REBOND]);
  });
  it("chaque image a 5 attaquants, au plus 5 défenseurs et le terrain complet", () => {
    for (const sc of [TRANSITION_REBOND, TRANSITION_PANIER, TRANSITION_PRESSE]) {
      expect(sc.terrain).toBe("complet");
      expect(sc.etapes!.length).toBeGreaterThanOrEqual(4);
      for (const e of sc.etapes!) { expect(e.scene.attaque).toHaveLength(5); expect(e.scene.defense.length).toBeLessThanOrEqual(5); }
    }
  });
});
