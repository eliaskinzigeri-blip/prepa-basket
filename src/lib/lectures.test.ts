import { describe, expect, it } from "vitest";
import { LECONS, avancerLecon, choix, creer, decider, memeDecision, reconnaitre, texteMiroir, type Decision, type Lecon, type Lecture } from "./lectures";
import { PANIER, type Niveau } from "./sim";
import { dist, type Pt } from "./scene";

const graine = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const DT = 1 / 60;
const jusqua = (l: Lecon, v: Lecture, n: Niveau, s: number, retard = 0) => {
  const r = graine(s * 77 + 5), j = creer(l, v, n, r);
  while (j.t < l.moment + retard) avancerLecon(l, j, DT, r);
  return { j, r };
};
function jouer(l: Lecon, v: Lecture, d: Decision, n: Niveau, s: number, retard: number) {
  const { j, r } = jusqua(l, v, n, s, retard);
  decider(l, j, d);
  let k = 0;
  for (; k < 480 && !(j.fin && !j.vol); k++) avancerLecon(l, j, DT, r);
  return { j, dure: k * DT };
}
const nom = (d: Decision) => d.type + ("a" in d ? d.a : "");

describe("leçons de lecture de jeu", () => {
  for (const l of LECONS) for (const v of l.lectures) it(`${l.id}/${v.id} : la bonne lecture rapporte nettement plus que toutes les autres`, () => {
    const lignes: string[] = [];
    let ok = true;
    for (const n of ["debutant", "intermediaire", "pro"] as Niveau[]) for (const retard of [0, 0.35]) {
      const notes = choix(l, jusqua(l, v, n, 1).j).map((d) => {
        let ev = 0;
        for (let s = 1; s <= 10; s++) { const { j } = jouer(l, v, d, n, s, retard); expect(j.fin, `${l.id}/${v.id} ${nom(d)} ne se termine pas`).toBeTruthy(); ev += j.fin!.ev / 10; }
        return { d, ev };
      }).sort((a, b) => b.ev - a.ev);
      const bon = notes.find((x) => memeDecision(x.d, v.bon))!, autre = Math.max(...notes.filter((x) => x !== bon).map((x) => x.ev));
      const juste = bon.ev >= autre + 0.1;
      ok &&= juste;
      lignes.push(`${juste ? "ok " : "NON"} ${n} +${retard}: ${notes.map((x) => `${x === bon ? "*" : ""}${nom(x.d)} ${x.ev.toFixed(2)}`).join("  ")}`);
    }
    expect(ok, `${l.id}/${v.id}\n${lignes.join("\n")}`).toBe(true);
  });

  it("l'indice se voit : d'un comportement à l'autre, le défenseur à regarder n'est pas au même endroit", () => {
    for (const l of LECONS) for (const a of l.lectures) for (const b of l.lectures) if (a !== b) {
      const pa = jusqua(l, a, "intermediaire", 3).j.def, pb = jusqua(l, b, "intermediaire", 3).j.def;
      const ecart = Math.max(...pa.map((d, i) => dist(d.pos, pb[i].pos)));
      expect(ecart, `${l.id} ${a.id}/${b.id}`).toBeGreaterThan(9);
    }
  });
});

describe("reconnaître le geste", () => {
  const l = LECONS.find((x) => x.id === "aide")!, { j } = jusqua(l, l.lectures[0], "debutant", 2);
  const moi = j.att.find((a) => a.id === "2")!.pos, lui = j.att.find((a) => a.id === "3")!.pos;
  const ligne = (a: Pt, b: Pt): Pt[] => Array.from({ length: 12 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 11, a[1] + ((b[1] - a[1]) * i) / 11]);
  it("trait vers un coéquipier, même imprécis ou parti d'à côté : passe", () => {
    expect(reconnaitre(l, j, ligne([moi[0] + 6, moi[1] + 5], [lui[0] - 7, lui[1] + 6]))).toEqual({ type: "passe", a: "3" });
  });
  it("trait vers le panier : drive, qui finit au panier", () => {
    const d = reconnaitre(l, j, ligne(moi, [PANIER[0] + 5, PANIER[1] + 9]))!;
    expect(d.type).toBe("drive");
    expect(dist((d as { pts: Pt[] }).pts.at(-1)!, PANIER)).toBeLessThan(8);
  });
  it("appui sur soi : tir ; sur un coéquipier : passe ; dans le vide : rien", () => {
    expect(reconnaitre(l, j, [moi])).toEqual({ type: "tir" });
    expect(reconnaitre(l, j, [lui])).toEqual({ type: "passe", a: "3" });
    expect(reconnaitre(l, j, [[50, 85]])).toBeNull();
  });
  it("sans le ballon : trait vers le panier = coupe, appui sur soi = demander la balle", () => {
    const p = LECONS.find((x) => x.id === "porte")!, k = jusqua(p, p.lectures[0], "debutant", 2).j, ici = k.att.find((a) => a.id === "2")!.pos;
    expect(reconnaitre(p, k, ligne(ici, [44, 18]))!.type).toBe("coupe");
    expect(reconnaitre(p, k, [ici])).toEqual({ type: "rester" });
  });
});

it("textes en miroir", () => {
  expect(texteMiroir("part à gauche, passe à droite", true)).toBe("part à droite, passe à gauche");
  expect(texteMiroir("à gauche", false)).toBe("à gauche");
});
