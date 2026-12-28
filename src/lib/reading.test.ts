import { describe, expect, it } from "vitest";
import { currentLevel, isDue, nextBox, pickSession, startLevel, summarize, weakThemes, type Progress, type Situation } from "./reading";

const sit = (key: string, level: Situation["level"], lessonId = key.split("#")[0], theme = "T"): Situation =>
  ({ key, lessonId, level, theme, title: lessonId, ex: { type: "choix", consigne: "?", explication: "", options: ["a", "b"], bonne: 0 } as never });
const bank: Situation[] = [
  ...Array.from({ length: 20 }, (_, i) => sit(`d${i}#0`, "debutant")),
  ...Array.from({ length: 20 }, (_, i) => sit(`i${i}#0`, "intermediaire")),
  ...Array.from({ length: 20 }, (_, i) => sit(`p${i}#0`, "pro")),
];
const prog = (key: string, box: number, daysAgo: number, seen = 1, correct = 1): Progress =>
  ({ ex_key: key, box, seen, correct, last_at: new Date(Date.now() - daysAgo * 86400000).toISOString(), best_ms: null, last_ms: null });
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe("lecture de jeu", () => {
  it("une erreur retourne en boîte 0, une réussite monte d'une boîte", () => {
    expect(nextBox(2, false)).toBe(0);
    expect(nextBox(2, true)).toBe(3);
    expect(nextBox(4, true)).toBe(4);
  });
  it("à revoir selon la boîte", () => {
    expect(isDue(prog("a", 0, 0.001), Date.now())).toBe(true);
    expect(isDue(prog("a", 2, 2), Date.now())).toBe(false);
    expect(isDue(prog("a", 2, 4), Date.now())).toBe(true);
  });
  it("niveau de départ selon le niveau de jeu", () => {
    expect(startLevel("regional")).toBe("intermediaire");
    expect(startLevel("loisir")).toBe("debutant");
    expect(startLevel("national")).toBe("pro");
  });
  it("monte de niveau quand le niveau en dessous est maîtrisé", () => {
    const good = Array.from({ length: 16 }, (_, i) => prog(`d${i}#0`, 2, 1));
    expect(currentLevel("debutant", good, bank)).toBe("intermediaire");
    const bad = Array.from({ length: 16 }, (_, i) => prog(`d${i}#0`, 0, 1, 1, i % 2));
    expect(currentLevel("debutant", bad, bank)).toBe("debutant");
  });
  it("une séance de 10 situations sans doublon, avec les erreurs à revoir d'abord", () => {
    const p = [prog("d3#0", 0, 1, 1, 0), prog("d5#0", 0, 2, 1, 0)];
    const s = pickSession(bank, p, "debutant", Date.now(), rng);
    expect(s).toHaveLength(10);
    expect(new Set(s.map((x) => x.key)).size).toBe(10);
    expect(s.map((x) => x.key)).toContain("d3#0");
    expect(s.map((x) => x.key)).toContain("d5#0");
    expect(s.some((x) => x.level === "intermediaire")).toBe(true);
  });
  it("résumé de séance", () => {
    const r = summarize([{ key: "a", ok: true, ms: 3000 }, { key: "b", ok: false, ms: 9000 }, { key: "c", ok: true, ms: 5000 }]);
    expect(r.pct).toBe(67);
    expect(r.medianMs).toBe(5000);
  });
  it("thèmes faibles", () => {
    const b = [sit("d1#0", "debutant", "d1", "Écrans"), sit("d2#0", "debutant", "d2", "Défense")];
    const p = [prog("d1#0", 0, 1, 5, 1), prog("d2#0", 3, 1, 5, 5)];
    expect(weakThemes(b, p, 1)[0]).toEqual({ theme: "Écrans", pct: 20 });
  });
});
