import { describe, expect, it } from "vitest";
import { evaluate, generate, placeDefense, play, quality, shot, type Possession } from "./possession";
import type { Scene } from "./practice";

let seed = 11;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe("possession réactive", () => {
  it("un tir ouvert à 3 points vaut plus qu'un tir collé", () => {
    const open = shot([93, 13], [[60, 40]]);
    const tight = shot([93, 13], [[90, 17]]);
    expect(open.pts).toBe(3);
    expect(open.p).toBeGreaterThan(tight.p * 2);
  });
  it("le coéquipier seul au corner est la meilleure option", () => {
    const sc: Scene = {
      attaque: [{ id: "2", pos: [19, 42], balle: true, toi: true }, { id: "1", pos: [50, 56] }, { id: "3", pos: [81, 42] }, { id: "4", pos: [7, 13] }, { id: "5", pos: [66, 17] }],
      defense: [{ id: "D2", pos: [24, 36] }, { id: "D1", pos: [50, 50] }, { id: "D3", pos: [75, 38] }, { id: "D4", pos: [20, 24] }, { id: "D5", pos: [60, 21] }],
    };
    const o = evaluate(sc, "2");
    expect(o[0].id).toBe("passe:4");
    expect(o.at(-1)!.kind === "reset" || o.at(-1)!.ev < o[0].ev).toBe(true);
  });
  it("génère 10 joueurs et une meilleure option qui se détache", () => {
    for (const lv of ["debutant", "intermediaire", "pro"] as const) {
      const p = generate(rng, lv, 2);
      expect(p.scene.attaque).toHaveLength(5);
      expect(p.scene.defense).toHaveLength(5);
      expect(p.scene.attaque.filter((u) => u.balle)).toHaveLength(1);
      expect(evaluate(p.scene, p.toi)[0].ev).toBeGreaterThan(0.3);
    }
  });
  it("une passe donne le ballon au receveur, la défense se replace et la possession continue", () => {
    const p = generate(rng, "intermediaire", 2);
    const pass = evaluate(p.scene, p.toi).find((o) => o.kind === "passe")!;
    const r = play(p, pass);
    expect(r.after.attaque.find((u) => u.balle)!.id).toBe(pass.target);
    expect(r.next?.toi).toBe(pass.target);
    expect(r.next!.step).toBe(1);
    const moved = r.after.defense.some((d, i) => Math.hypot(...[0, 1].map((k) => (d.pos as number[])[k] - (p.scene.defense[i].pos as number[])[k])) > 0.5);
    expect(moved).toBe(true);
  });
  it("une possession s'arrête après la 3e décision", () => {
    const p: Possession = { ...generate(rng, "debutant", 2), step: 2 };
    expect(play(p, evaluate(p.scene, p.toi).find((o) => o.kind === "passe")!).next).toBeNull();
  });
  it("qualité de décision", () => {
    const o = evaluate(generate(rng, "debutant", 2).scene, "2");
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
