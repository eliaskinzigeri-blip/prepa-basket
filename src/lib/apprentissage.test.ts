// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { ajuster, apprendre, facteur, habitudes, type Scan } from "./apprentissage";
import { avecHuile, chargerTable, chercher, cle } from "./aliments";
import type { Food } from "./nutrition";

const f = (name: string, quantity = 100, kcal = 100): Food => ({ name, quantity, unit: "g", per100: { kcal, protein_g: 1, carbs_g: 10, fat_g: 1 }, calories: (kcal * quantity) / 100, protein_g: quantity / 100, carbs_g: quantity / 10, fat_g: quantity / 100 });
const garde = (p: Food, q = p.quantity) => ({ ...p, quantity: q, origine: p.name });

describe("aliment retiré", () => {
  const retire: Scan = { prediction: [f("Riz"), f("Fromage râpé", 20)], corrige: [garde(f("Riz"))] };
  it("une fois : on le signale à l'IA, sans rien enlever tout seul", () => {
    const m = apprendre([retire]);
    expect(ajuster([f("fromage rapé", 20)], m)[0].retire).toBeUndefined();
    expect(habitudes(m).join()).toContain("Fromage râpé");
  });
  it("deux fois : retiré d'office, mais affiché", () => expect(ajuster([f("Fromage râpé", 20)], apprendre([retire, retire]))[0]).toMatchObject({ retire: true, auto: "Tu l'as retiré 2 fois sur 2" }));
  it("remis assez souvent, il revient", () => {
    const remis: Scan = { prediction: [f("Fromage râpé", 20)], corrige: [garde(f("Fromage râpé", 20))] };
    expect(ajuster([f("Fromage râpé", 20)], apprendre([retire, retire, remis, remis]))[0].retire).toBeUndefined();
  });
});

describe("aliment remplacé", () => {
  const s: Scan = { prediction: [f("Riz blanc", 150)], corrige: [{ ...f("Semoule cuite", 150, 176), origine: "Riz blanc" }] };
  it("deux fois : remplacé avec les bonnes valeurs, et annulable", () => {
    expect(ajuster([f("Riz blanc", 200)], apprendre([s]))[0].name).toBe("Riz blanc");
    expect(ajuster([f("Riz blanc", 200)], apprendre([s, s]))[0]).toMatchObject({ name: "Semoule cuite", quantity: 200, calories: 352, origine: "Riz blanc" });
  });
  it("un remplacement n'est pas compté comme un retrait", () => expect(apprendre([s])["blanc riz"]).toMatchObject({ vu: 1, retire: 0 }));
});

describe("grammes", () => {
  const s = (q: number, pese = false): Scan => ({ prediction: [f("Pâtes cuites", 100)], corrige: [garde(f("Pâtes cuites"), q)], pese });
  it("s'approche de tes corrections, sans jamais les dépasser", () => {
    const k1 = facteur(apprendre([s(200)])["cuite pate"]), k4 = facteur(apprendre([s(200), s(200), s(200), s(200)])["cuite pate"]);
    expect(k1).toBeGreaterThan(1.3); expect(k1).toBeLessThan(1.5); expect(k4).toBeGreaterThan(k1); expect(k4).toBeLessThan(2);
  });
  it("une valeur pesée compte plus", () => expect(facteur(apprendre([s(200, true)])["cuite pate"])).toBeGreaterThan(facteur(apprendre([s(200)])["cuite pate"])));
  it("recalcule les calories", () => { const x = ajuster([f("pâte cuite", 100)], apprendre([s(200), s(200)]))[0]; expect(x.calories).toBe(x.quantity); expect(x.brut).toBe(100); });
  it("une erreur de frappe ne casse pas tout", () => expect(facteur(apprendre([s(9000)])["cuite pate"])).toBeLessThanOrEqual(2));
  it("si tu ne changes rien, l'app ne change rien", () => expect(ajuster([f("Pâtes cuites")], apprendre([s(100), s(100)]))[0].auto).toBeUndefined());
});

describe("table CIQUAL et huile", () => {
  it("trouve les aliments courants, cuits d'abord", async () => {
    const t = await chargerTable();
    expect(t.length).toBeGreaterThan(3000);
    for (const [q, r] of [["riz blanc", /riz blanc.*cuit/i], ["pates", /p[âa]tes?/i], ["huile olive", /huile d'olive/i], ["oeuf", /œuf|oeuf/i], ["steak hach", /steak hach|bœuf.*hach/i]] as const) expect(chercher(t, q).slice(0, 6).some((a) => r.test(a.nom)), q).toBe(true);
    expect(chercher(t, "xyzq")).toEqual([]);
  });
  it("même aliment malgré l'accent, le pluriel et l'ordre", () => expect(cle("Pâtes cuites (penne)")).toBe(cle("cuite pate")));
  it("la réponse sur l'huile remplace la supposition de l'IA", () => {
    const l = [f("Riz"), f("Huile d'olive", 8, 900)];
    expect(avecHuile(l, "non").map((x) => x.name)).toEqual(["Riz"]);
    expect(avecHuile(l, "beaucoup").at(-1)).toMatchObject({ quantity: 20, calories: 172 });
    expect(avecHuile(avecHuile(l, "peu"), "normal").filter((x) => /huile/i.test(x.name))).toHaveLength(1);
    expect(avecHuile(l, "inconnu")).toBe(l);
  });
});
