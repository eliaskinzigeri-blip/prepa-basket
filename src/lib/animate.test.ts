import { describe, expect, it } from "vitest";
import { makeAnimation } from "./animate";
import type { Scene } from "./scene";

const a: Scene = { attaque: [{ id: "1", pos: [50, 56], balle: true }, { id: "2", pos: [20, 42] }], defense: [{ id: "D1", pos: [50, 48] }, { id: "D2", pos: [26, 38] }] };
const b: Scene = { attaque: [{ id: "1", pos: [50, 56] }, { id: "2", pos: [40, 20], balle: true }], defense: [{ id: "D1", pos: [50, 48] }, { id: "D2", pos: [38, 28] }] };

describe("animation", () => {
  it("les joueurs partent de leur place et arrivent à la nouvelle", () => {
    const an = makeAnimation(a, b);
    const s0 = an.at(0).scene, s1 = an.at(1).scene;
    expect(s0.attaque.find((u) => u.id === "2")!.pos).toEqual([20, 42]);
    const e = s1.attaque.find((u) => u.id === "2")!.pos as number[];
    expect(Math.hypot(e[0] - 40, e[1] - 20)).toBeLessThan(0.01);
  });
  it("la défense réagit avec un temps de retard", () => {
    const an = makeAnimation(a, b);
    const t = 0.1 / an.duration; // juste après le départ
    const att = an.at(t).scene.attaque.find((u) => u.id === "2")!.pos as number[];
    const def = an.at(t).scene.defense.find((u) => u.id === "D2")!.pos as number[];
    expect(Math.hypot(att[0] - 20, att[1] - 42)).toBeGreaterThan(0.2); // l'attaquant a déjà bougé
    expect(Math.hypot(def[0] - 26, def[1] - 38)).toBeLessThan(0.01);    // le défenseur n'a pas encore bougé
  });
  it("une coupe longue part en courbe, pas en ligne droite", () => {
    const an = makeAnimation(a, b);
    const mid = an.at(0.5).scene.attaque.find((u) => u.id === "2")!.pos as number[];
    // distance du point à la droite départ-arrivée
    const dx = 40 - 20, dy = 20 - 42, d = Math.abs(dy * (mid[0] - 20) - dx * (mid[1] - 42)) / Math.hypot(dx, dy);
    expect(d).toBeGreaterThan(1);
  });
  it("le ballon voyage en vol entre le passeur et le receveur", () => {
    const an = makeAnimation(a, b);
    const start = an.at(0).ball, flight = an.at(0.45).ball, end = an.at(1).ball;
    expect(Math.hypot(start[0] - 53.6, start[1] - 52.4)).toBeLessThan(0.5);
    expect(flight[0]).toBeLessThan(start[0]); // le ballon est parti vers le receveur
    expect(Math.hypot(end[0] - 43.6, end[1] - 16.4)).toBeLessThan(0.5);
  });
  it("sans changement de porteur, le ballon suit le joueur", () => {
    const an = makeAnimation({ ...a }, { ...a, attaque: a.attaque.map((u) => (u.id === "1" ? { ...u, pos: [60, 50] as [number, number] } : u)) });
    const end = an.at(1).ball;
    expect(Math.hypot(end[0] - 63.6, end[1] - 46.4)).toBeLessThan(0.5);
  });
});

describe("animation d'un tir", () => {
  it("le ballon quitte le tireur et arrive au panier", () => {
    const an = makeAnimation(a, a, [20, 42]);
    const s = an.at(0).ball, e = an.at(1).ball;
    expect(Math.hypot(s[0] - 23.6, s[1] - 38.4)).toBeLessThan(0.5);
    expect(Math.hypot(e[0] - 50, e[1] - 10)).toBeLessThan(0.5);
  });
});
