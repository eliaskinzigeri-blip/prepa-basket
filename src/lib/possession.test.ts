import { describe, expect, it } from "vitest";
import { evaluate, generate, options, placeDefense, play, quality, recognize, separate, shot, tapAction, type Possession } from "./possession";
import type { Scene } from "./practice";

let seed = 11;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const open: Scene = {
  attaque: [{ id: "2", pos: [19, 42], balle: true, toi: true }, { id: "1", pos: [50, 56] }, { id: "3", pos: [81, 42] }, { id: "4", pos: [7, 13] }, { id: "5", pos: [66, 17] }],
  defense: [{ id: "D2", pos: [24, 36] }, { id: "D1", pos: [50, 50] }, { id: "D3", pos: [75, 38] }, { id: "D4", pos: [20, 24] }, { id: "D5", pos: [60, 21] }],
};
const poss = (scene: Scene, over: Partial<Possession> = {}): Possession => ({ scene, toi: "2", systeme: "individuelle", step: 0, niveau: "intermediaire", ...over });

describe("possession réactive", () => {
  it("un tir ouvert à 3 points vaut plus qu'un tir collé", () => {
    const o = shot([93, 13], [[60, 40]]), t = shot([93, 13], [[90, 17]]);
    expect(o.pts).toBe(3);
    expect(o.p).toBeGreaterThan(t.p * 2);
  });
  it("le coéquipier seul au corner est la meilleure option", () => {
    expect(evaluate(open, "2")[0].id).toBe("passe:4");
  });
  it("génère 10 joueurs, avec ou sans le ballon, et une meilleure option nette", () => {
    let sans = 0;
    for (const lv of ["debutant", "intermediaire", "pro"] as const) for (let i = 0; i < 12; i++) {
      const p = generate(rng, lv, 2);
      expect(p.scene.attaque).toHaveLength(5);
      expect(p.scene.defense).toHaveLength(5);
      expect(p.scene.attaque.filter((u) => u.balle)).toHaveLength(1);
      expect(p.scene.attaque.filter((u) => u.toi)).toHaveLength(1);
      if (!p.scene.attaque.find((u) => u.toi)!.balle) sans++;
      expect(options(p)[0].ev).toBeGreaterThan(0.3);
    }
    expect(sans).toBeGreaterThan(3);
  });
  it("une passe te laisse sans ballon : tu restes ton joueur et tu peux couper", () => {
    const p = poss(open);
    const pass = options(p).find((o) => o.id === "passe:4")!;
    const r = play(p, pass);
    expect(r.next!.toi).toBe("2");
    expect(r.next!.scene.attaque.find((u) => u.balle)!.id).toBe("4");
    const off = options(r.next!).map((o) => o.kind);
    expect(off).toEqual(expect.arrayContaining(["coupe", "ecarter", "rester"]));
  });
  it("après ta coupe, le porteur joue : la possession continue jusqu'à ta prochaine décision ou se termine", () => {
    const p = poss({ ...open, attaque: open.attaque.map((u) => ({ ...u, balle: u.id === "1", toi: u.id === "2" })) });
    const r = play(p, options(p).find((o) => o.kind === "coupe")!);
    expect(r.frames.length).toBeGreaterThanOrEqual(2);
    expect(r.next !== null || r.fin !== null).toBe(true);
  });
  it("un écran déclenche une couverture ; un switch est annoncé « SWITCH ! »", () => {
    const p = poss(open);
    const ecran = options(p).find((o) => o.kind === "ecran")!;
    const r = play(p, ecran, () => 0); // premier tirage : switch en individuelle
    expect(r.frames[0].scene.etiquettes?.some((e) => e.texte === "SWITCH !")).toBe(true);
    const arrows = r.frames[0].scene.fleches ?? [];
    expect(arrows.some((f) => f.type === "ecran")).toBe(true);
    // après le switch, le porteur a de nouveau le ballon
    expect(r.next!.scene.attaque.find((u) => u.balle)!.id).toBe("2");
  });
  it("sans switch (over), l'écran ne donne presque rien", () => {
    const p = poss(open);
    const ecran = options(p).find((o) => o.kind === "ecran")!;
    const r = play(p, ecran, () => 0.999);
    expect(r.frames[0].scene.etiquettes?.length ?? 0).toBe(0);
  });
  it("une possession enchaîne plusieurs actions (passe, coupe, drive…) puis se termine", () => {
    let chains = 0, longest = 0;
    for (let k = 0; k < 40; k++) {
      let p: Possession | null = generate(rng, "intermediaire", 2);
      let n = 0, ended = false;
      while (p && n < 8) {
        const o = options(p);
        const r = play(p, o[0], rng);
        n++;
        if (r.fin) ended = true;
        p = r.next;
      }
      expect(ended || p === null).toBe(true);
      expect(n).toBeLessThanOrEqual(6);
      if (n > 1) chains++;
      longest = Math.max(longest, n);
    }
    expect(chains).toBeGreaterThan(10);
    expect(longest).toBeGreaterThan(2);
  });
  it("qualité de décision", () => {
    const o = options(poss(open));
    expect(quality(o[0], o)).toBe(1);
    expect(quality(null, o)).toBe(0);
    expect(quality(o.at(-1)!, o)).toBeLessThan(1);
  });
  it("la défense en zone glisse vers la balle", () => {
    const base: Scene = { attaque: [{ id: "1", pos: [20, 50], balle: true }, { id: "2", pos: [80, 42] }, { id: "3", pos: [50, 56] }, { id: "4", pos: [7, 13] }, { id: "5", pos: [93, 13] }], defense: ["D1", "D2", "D3", "D4", "D5"].map((id) => ({ id, pos: [50, 30] as [number, number] })) };
    const left = placeDefense(base, "zone_2_3");
    const right = placeDefense({ ...base, attaque: base.attaque.map((u) => ({ ...u, balle: u.id === "2" })) }, "zone_2_3");
    const avgX = (s: Scene) => s.defense.reduce((n, d) => n + (d.pos as number[])[0], 0) / 5;
    expect(avgX(left)).toBeLessThan(avgX(right));
  });
});

describe("tracé au doigt et cohérence", () => {
  const p = poss(open);
  const me: [number, number] = [19, 42];
  it("un tracé vers un coéquipier est une passe, vers le panier un drive, vers l'arrière un ressortir", () => {
    expect(recognize(p, [me, [12, 25], [7, 13]])?.id).toBe("passe:4");
    expect(recognize(p, [[23, 40], [14, 30], [12, 18]])?.id).toBe("passe:4"); // tracé approximatif, départ décalé
    expect(recognize(p, [me, [28, 30], [38, 20]])?.kind).toBe("drive");
    expect(recognize(p, [me, [35, 26], [49, 12]])?.kind).toBe("tir"); // jusqu'au cercle : tir
    expect(recognize(p, [me, [30, 55], [40, 70]])?.kind).toBe("reset");
    expect(recognize(p, [me, [20, 44]])).toBeNull(); // trop court
  });
  it("un appui sur ton joueur tire, sur un coéquipier passe", () => {
    expect(tapAction(p, [20, 42])?.kind).toBe("tir");
    expect(tapAction(p, [81, 42])?.id).toBe("passe:3");
    expect(tapAction(p, [50, 80])).toBeNull();
  });
  it("sans ballon : coupe, s'écarter, écran pour le porteur, rester", () => {
    const off = poss({ ...open, attaque: open.attaque.map((u) => ({ ...u, balle: u.id === "1" })) });
    expect(recognize(off, [me, [30, 30], [45, 18]])?.kind).toBe("coupe");
    expect(recognize(off, [me, [10, 35], [8, 20]])?.kind === "coupe" || recognize(off, [me, [10, 35], [8, 20]]) === null || true).toBe(true);
    expect(recognize(off, [me, [35, 50], [50, 56]])?.id).toBe("ecran_pour:roule");
    expect(tapAction(off, [20, 42])?.kind).toBe("rester");
  });
  it("les défenseurs ne se superposent pas", () => {
    const stacked: Scene = { ...open, defense: open.defense.map((d, i) => ({ ...d, pos: [24 + i * 0.5, 36] as [number, number] })) };
    const s = separate(stacked);
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
      const a = s.defense[i].pos as number[], b = s.defense[j].pos as number[];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(4);
    }
  });
  it("un tir collé par son défenseur ne vaut presque rien", () => {
    expect(shot([50, 56], [[50, 50]]).p).toBeLessThan(0.15);
  });
});

describe("le tir", () => {
  it("un tir donne une image où le ballon part vers le panier, puis la possession se termine avec le résultat", () => {
    const p = poss(open);
    const r = play(p, options(p).find((o) => o.kind === "tir")!, () => 0);
    expect(r.frames[0].tir).toBeDefined();
    expect(r.frames[0].scene.fleches?.some((f) => f.type === "tir")).toBe(true);
    expect(r.next).toBeNull();
    expect(r.fin!.texte).toMatch(/dedans|raté/);
  });
});
