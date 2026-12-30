import { expect, it } from "vitest";
import { avancer, lancerTir, meilleureOccasion, momentRate, note, nouveauJeu, passer, suivre, tracer } from "./sim";
import { PALIERS, exige } from "./parcours";

/** Joueur automatique moyen : bouge un peu au hasard, voit une occasion, réagit avec un délai humain. */
function reussite(k: number, n: number) {
  const p = PALIERS[k]; let ok = 0;
  for (let s = 1; s <= n; s++) {
    let g = s * 7919 + 3; const r = () => { g = (g * 16807) % 2147483647; return g / 2147483647; };
    const j = nouveauJeu(p.niveau, r, "2", undefined, p.serre);
    let prochain = 0, vu = { id: "", t: 0 };
    while (!j.fin && j.t < 60) {
      avancer(j, 1 / 60, r);
      if (!j.porteur || j.fin) continue;
      const b = meilleureOccasion(j);
      if (b && b.ev >= 0.95 - Math.max(0, j.t - 6) * 0.05) {
        if (vu.id !== b.id) vu = { id: b.id, t: j.t };
        else if (j.t - vu.t > 0.65 + 0.5 * p.ralenti) { if (b.id === j.porteur) lancerTir(j); else passer(j, b.id); vu = { id: "", t: 0 }; }
        continue;
      }
      vu = { id: "", t: 0 };
      if (j.t > prochain) {
        prochain = j.t + 0.5 + 0.5 * p.ralenti;
        const a = j.att[Math.floor(r() * j.att.length)], h = j.att.find((q) => q.id === j.porteur)!;
        if (r() < 0.3 && a.id !== h.id) tracer(j, a.id, [a.pos, h.pos]); else suivre(j, a.id, [[20 + r() * 60, 14 + r() * 48]]);
      }
    }
    if (j.fin && note(j.fin) >= exige(p.serre) && !momentRate(j)) ok++;
  }
  return ok / n;
}
it("chaque étage de paliers est vraiment plus dur, et le dernier reste jouable", () => {
  const [bas, milieu, haut] = [0, 3, 6].map((k) => reussite(k, 90));
  expect(bas).toBeGreaterThan(milieu + 0.08);
  expect(milieu).toBeGreaterThan(haut + 0.08);
  expect(haut).toBeGreaterThan(0.12);
}, 30000);
