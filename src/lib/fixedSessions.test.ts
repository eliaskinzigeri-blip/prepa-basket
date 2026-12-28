import { describe, expect, it } from "vitest";
import { exercisesFor, FIXED_SESSIONS, alternatives } from "./exercises";

const profile = { home_equipment: ["halteres"] } as never;

describe("séances de convalescence du poignet droit", () => {
  it("abdos : la routine choisie, doses comprises", () => {
    const list = exercisesFor("abdos", "maison", profile, 30);
    expect(list.every((e) => !!e.photo)).toBe(true);
    expect(list.map((e) => `${e.name} ${e.sets}×${e.reps}`)).toEqual([
      "Dead bug 3×10", "Reverse crunch 2×10", "Battements de jambes (allongé) 2×12", "Pont fessier 3×12",
    ]);
  });
  it("jambes + bras gauche : tous les exercices existent, rien dans les mains pour les jambes", () => {
    const list = exercisesFor("jambes_gauche", "maison", profile, 60);
    expect(list).toHaveLength(FIXED_SESSIONS.jambes_gauche.length);
    expect(list.length).toBeLessThanOrEqual(8);
    expect(list.some((e) => /pont|gainage|abdo/i.test(e.name + e.pattern))).toBe(false);  // aucun abdo dans cette séance
    expect(list.every((e) => !!e.photo)).toBe(true);  // une vraie photo pour chaque exercice
    const legs = list.filter((e) => !["bras_gauche", "avant_bras"].includes(e.pattern));
    expect(legs.every((e) => e.equipment.length === 0)).toBe(true);
    expect(list.filter((e) => e.equipment.includes("halteres")).every((e) => /gauche/.test(e.name))).toBe(true);
  });
  it("remplacement dans la même famille", () => {
    const [curl] = exercisesFor("jambes_gauche", "maison", profile, 60).filter((e) => e.id === "PB_Hammer_Left");
    expect(alternatives(curl, "maison", profile, "jambes_gauche").every((e) => e.pattern === "bras_gauche")).toBe(true);
  });
});
