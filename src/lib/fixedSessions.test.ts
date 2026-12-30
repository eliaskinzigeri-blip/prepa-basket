import { describe, expect, it } from "vitest";
import { exercisesFor, FIXED_SESSIONS, alternatives, etapeConvalescence } from "./exercises";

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
    expect(list).toHaveLength(FIXED_SESSIONS.jambes_gauche[0].length);
    expect(list.length).toBeLessThanOrEqual(9);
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
  const a = (template: string, n: number) => exercisesFor(template, "maison", profile, 45, "", { stage: 1, step: 0, age: 13, faites: { [template]: n } });
  it("ça monte toutes les 6 séances validées, jamais avant", () => {
    expect([0, 5, 5.5, 6, 11, 12, 40].map((n) => etapeConvalescence(n).etape)).toEqual([0, 0, 0, 1, 1, 2, 2]);
    expect(etapeConvalescence(0).reste).toBe(6); expect(etapeConvalescence(5.5).reste).toBe(1); expect(etapeConvalescence(12).reste).toBeNull();
    for (const t of Object.keys(FIXED_SESSIONS)) {
      const reps = [0, 6, 12].map((n) => a(t, n).reduce((x, e) => x + e.sets * e.reps!, 0));
      expect(reps[1], t).toBeGreaterThan(reps[0] * 0.95);
      expect(reps[2], t).toBeLessThan(reps[0] * 1.45); // pas de bond
    }
  });
  it("à chaque étape : tout existe, avec photo, rien pour la main droite, poignet gauche dans les deux sens, moins de 45 min", () => {
    for (const t of Object.keys(FIXED_SESSIONS)) for (const [k, n] of [0, 6, 12].entries()) {
      const l = a(t, n);
      expect(l, `${t} ${k}`).toHaveLength(FIXED_SESSIONS[t][k].length);
      expect(l.every((e) => !!e.photo)).toBe(true);
      expect(l.filter((e) => e.equipment.includes("halteres")).every((e) => /gauche/.test(e.name))).toBe(true);
      expect(l.some((e) => /planche|pompe|rameur|saut/i.test(e.name))).toBe(false);
      const min = l.reduce((x, e) => x + e.sets * (e.reps! * (e.consigne?.includes("3 s") ? 4.5 : 2.5) * (e.side ? 2 : 1) + e.rest), 0) / 60;
      expect(min, `${t} ${k} : ${min.toFixed(0)} min`).toBeLessThan(45);
    }
    expect(a("jambes_gauche", 0).filter((e) => e.pattern === "avant_bras").map((e) => e.id)).toEqual(expect.arrayContaining(["PB_Wrist_Curl_Left", "PB_Wrist_Ext_Left"]));
  });
});
