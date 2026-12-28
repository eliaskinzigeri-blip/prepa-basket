import { describe, expect, it } from "vitest";
import { adaptation, ageAt, maturityOffset, phaseOf, targetHeight, velocity } from "./growth";

describe("croissance", () => {
  it("calcule la vitesse de croissance en cm/an", () => {
    const pts = [{ at: "2026-01-01", cm: 160 }, { at: "2026-04-01", cm: 162 }, { at: "2026-07-01", cm: 164 }];
    const v = velocity(pts, "2026-07-02")!;
    expect(v).toBeGreaterThan(7.5);
    expect(v).toBeLessThan(8.5);
  });
  it("ne donne pas de vitesse sur moins de 6 semaines", () => {
    expect(velocity([{ at: "2026-07-01", cm: 160 }, { at: "2026-07-20", cm: 161 }], "2026-07-21")).toBeNull();
  });
  it("décalage de maturité (Moore 2015)", () => {
    expect(maturityOffset(13, 80)).toBeCloseTo(-8.128741 + 0.0070346 * 13 * 80, 1);
    expect(maturityOffset(13, 80)).toBeLessThan(0);
  });
  it("stades", () => {
    expect(phaseOf({ age: 13, offset: -2 })).toBe("avant");
    expect(phaseOf({ age: 14, offset: 0.3 })).toBe("pic");
    expect(phaseOf({ age: 16, offset: 1.6 })).toBe("apres");
    expect(phaseOf({ age: 13, velocity: 9 })).toBe("pic");
    expect(phaseOf({ age: 13 })).toBeNull();
  });
  it("taille cible parentale", () => {
    expect(targetHeight(180, 168)).toEqual({ cm: 181, low: 172, high: 190 });
    expect(targetHeight(180, null)).toBeNull();
  });
  it("adaptation du programme", () => {
    expect(adaptation("pic").maxHeavy).toBe(1);
    expect(adaptation("apres").maxHeavy).toBe(2);
  });
  it("âge décimal", () => { expect(ageAt("2013-01-01", "2026-01-01")).toBeCloseTo(13, 1); });
});
