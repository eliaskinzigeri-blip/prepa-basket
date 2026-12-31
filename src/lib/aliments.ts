// Table CIQUAL 2025 (Anses, CC BY 4.0) : vraies valeurs pour 100 g, pour remplacer ou ajouter un aliment.
import type { Food } from "./nutrition";

export interface Aliment { nom: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number }
type Ligne = [string, number, number, number, number];
let table: Promise<Aliment[]> | null = null;
/** Chargée seulement à la première recherche. */
export const chargerTable = () => (table ??= import("../data/ciqual.json").then((m) => (m.default as unknown as Ligne[]).map(([nom, kcal, protein_g, carbs_g, fat_g]) => ({ nom, kcal, protein_g, carbs_g, fat_g }))).catch((e) => { table = null; throw e; }));

export const sansAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe");
const PETITS = new Set(["de", "du", "des", "la", "le", "les", "a", "au", "aux", "et", "en", "un", "une", "d", "l", "avec"]);
/** Mots utiles, sans accents ni pluriel : « Pâtes cuites » et « pâte cuite » se valent. */
export const motsDe = (s: string) => sansAccents(s).replace(/\([^)]*\)/g, " ").split(/[^a-z0-9]+/).filter((m) => m.length > 1 && !PETITS.has(m)).map((m) => (m.length > 3 ? m.replace(/[sx]$/, "") : m));
/** Clé d'un aliment pour la mémoire de l'app. */
export const cle = (nom: string) => [...new Set(motsDe(nom))].sort().join(" ");

/** Recherche : tous les mots doivent être là (le dernier peut être un début de mot) ; les noms courts et cuits d'abord. */
export function chercher(l: Aliment[], q: string, max = 12): Aliment[] {
  const mots = motsDe(q);
  if (!mots.length) return [];
  const out: { a: Aliment; s: number }[] = [];
  for (const a of l) {
    const m = motsDe(a.nom);
    if (!mots.every((x, i) => m.some((y) => y === x || ((i === mots.length - 1 || x.length > 3) && y.startsWith(x))))) continue;
    const premier = m.indexOf(m.find((y) => y.startsWith(mots[0]))!);
    out.push({ a, s: premier * 6 + m.length * 1.5 - (/cuit|bouilli|r[oô]ti|grill/i.test(a.nom) ? 2 : 0) + (/\bcrue?s?\b|d[ée]shydrat|poudre|b[ée]b[ée]|aliment moyen/i.test(a.nom) && !/cru|poudre/i.test(q) ? 5 : 0) });
  }
  return out.sort((x, y) => x.s - y.s || x.a.nom.localeCompare(y.a.nom)).slice(0, max).map((x) => x.a);
}

const r1 = (x: number) => Math.round(x * 10) / 10;
export function enAliment(a: Aliment, grammes: number, unit = "g"): Food {
  const k = grammes / 100;
  return { name: a.nom, quantity: Math.round(grammes), unit, per100: { kcal: a.kcal, protein_g: a.protein_g, carbs_g: a.carbs_g, fat_g: a.fat_g }, calories: Math.round(a.kcal * k), protein_g: r1(a.protein_g * k), carbs_g: r1(a.carbs_g * k), fat_g: r1(a.fat_g * k) };
}

/** Matière grasse de cuisson : une réponse simple devient des grammes. */
export type Huile = "non" | "peu" | "normal" | "beaucoup" | "inconnu";
export const HUILES: { id: Huile; label: string; g: number }[] = [
  { id: "non", label: "Non", g: 0 }, { id: "peu", label: "Un filet (5 g)", g: 5 }, { id: "normal", label: "1 cuillère à soupe (10 g)", g: 10 }, { id: "beaucoup", label: "2 cuillères (20 g)", g: 20 }, { id: "inconnu", label: "Je ne sais pas", g: 0 },
];
const GRAS = /^(huile|beurre|margarine|mati[eè]re grasse|saindoux|graisse)\b/i;
export const estGras = (f: Pick<Food, "name">) => GRAS.test(f.name.trim());
const HUILE: Aliment = { nom: "Huile ou beurre de cuisson", kcal: 860, protein_g: 0.2, carbs_g: 0.2, fat_g: 95 };
/** Ta réponse remplace ce que l'IA avait supposé (« je ne sais pas » la laisse décider). */
export function avecHuile(foods: Food[], h: Huile): Food[] {
  if (h === "inconnu") return foods;
  const g = HUILES.find((x) => x.id === h)!.g, reste = foods.filter((f) => !estGras(f));
  return g ? [...reste, enAliment(HUILE, g)] : reste;
}
