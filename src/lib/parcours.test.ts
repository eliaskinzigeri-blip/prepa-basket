import { expect, it } from "vitest";
import { PALIERS, apres, apresEquipe, composer, type Parcours, type SuiviEquipe } from "./parcours";
const rng = (s = 9) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
it("séance mixte : toi, l'équipe, toi, l'équipe…", () => {
  const a = composer("mixte", {}, rng());
  expect(a.map((x) => x.type)).toEqual(Array.from({ length: 10 }, (_, i) => (i % 2 ? "equipe" : "moi")));
});
it("les réponses changent : jamais le même comportement tout le long d'une leçon", () => {
  for (let s = 1; s < 40; s++) expect(new Set(composer({ lecon: "retard" }, {}, rng(s)).map((x) => x.type === "moi" && x.lecture.id)).size).toBe(2);
});
it("une seule leçon nouvelle à la fois quand on en connaît déjà", () => {
  const p: Parcours = { "deux-un": { etape: 1, derniers: [true], vu: 1 }, retard: { etape: 2, derniers: [], vu: 6 } };
  const ids = new Set(composer("moi", p, rng()).map((x) => x.type === "moi" && x.lecon.id));
  expect(ids).toEqual(new Set(["deux-un", "retard", "aide"]));
});
it("4 sur 5 fait monter d'une étape, puis la leçon est acquise", () => {
  let s = undefined as ReturnType<typeof apres> | undefined;
  for (const ok of [true, false, true, true, true]) s = apres(s, ok);
  expect(s).toMatchObject({ etape: 2, derniers: [], vu: 5 });
  for (let i = 0; i < 10; i++) s = apres(s, true);
  expect(s).toMatchObject({ etape: 3, acquise: true });
});
it("mode défense : que des leçons de défense", () => {
  const a = composer("defense", {}, rng());
  expect(a).toHaveLength(10);
  expect(a.every((x) => x.type === "moi" && x.lecon.camp === "defense")).toBe(true);
  expect(composer("moi", {}, rng()).every((x) => x.type === "moi" && !x.lecon.camp)).toBe(true);
});
it("toute l'équipe : la défense monte après 4 sur 5, redescend si rien ne passe, et s'arrête aux bornes", () => {
  const suite = (s: SuiviEquipe, l: boolean[]) => l.reduce(apresEquipe, s);
  expect(suite({ palier: 2, derniers: [] }, [true, true, false, true, true])).toEqual({ palier: 3, derniers: [] });
  expect(suite({ palier: 2, derniers: [] }, [false, false, true, false, false])).toEqual({ palier: 1, derniers: [] });
  expect(suite({ palier: 2, derniers: [] }, [true, false, true, false, true]).palier).toBe(2);
  expect(suite({ palier: 0, derniers: [] }, Array(60).fill(true)).palier).toBe(PALIERS.length - 1);
  expect(suite({ palier: 3, derniers: [] }, Array(60).fill(false)).palier).toBe(0);
});
