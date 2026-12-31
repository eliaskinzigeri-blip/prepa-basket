// L'app apprend de tes corrections : aliment retiré, remplacé, grammes modifiés. Tout est recalculé à partir des scans
// enregistrés (rien de caché) : supprimer un scan supprime ce qu'il a appris.
import { cle, enAliment, estGras } from "./aliments";
import { rescale, type Food, type Per100 } from "./nutrition";

/** Aliment d'un scan : `origine` = nom donné par l'IA, absent si tu l'as ajouté toi-même. */
export type FoodSuivi = Food & { origine?: string; /** Grammes donnés par l'IA, avant tout ajustement. */ brut?: number; /** Ce que l'app a changé toute seule. */ auto?: string; retire?: boolean };
export interface Scan { prediction: Food[]; corrige: FoodSuivi[]; pese?: boolean }

export interface Souvenir {
  nom: string; vu: number; retire: number;
  /** Remplacements : clé du nouvel aliment → combien de fois, et sa fiche. */
  remplace: Record<string, { n: number; nom: string; per100?: Per100 }>;
  /** Somme des ln(corrigé / prédit) et son poids : une valeur pesée compte double. */
  ln: number; poids: number;
}
export type Memoire = Record<string, Souvenir>;

const borne = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export function apprendre(scans: Scan[]): Memoire {
  const m: Memoire = {};
  for (const s of scans) {
    const faits = new Set<string>();
    for (const p of s.prediction ?? []) {
      const k = cle(p.name);
      if (!k || faits.has(k) || estGras(p)) continue; // la matière grasse de cuisson a sa propre question
      faits.add(k);
      const v = (m[k] ??= { nom: p.name, vu: 0, retire: 0, remplace: {}, ln: 0, poids: 0 });
      v.vu++;
      const c = (s.corrige ?? []).find((f) => f.origine != null && cle(f.origine) === k);
      if (!c) { v.retire++; continue; }
      if (cle(c.name) !== k) {
        const r = (v.remplace[cle(c.name)] ??= { n: 0, nom: c.name, per100: c.per100 });
        r.n++; r.per100 = c.per100 ?? r.per100;
      } else if (p.quantity && c.quantity && p.unit === c.unit) {
        // Grammes laissés tels quels : ça compte aussi (l'IA avait bon), mais moins qu'une vraie correction
        const w = s.pese ? 2 : Math.abs(c.quantity / p.quantity - 1) < 0.02 ? 0.5 : 1;
        v.ln += w * Math.log(borne(c.quantity / p.quantity, 0.25, 4)); v.poids += w;
      }
    }
  }
  return m;
}

/** Facteur appris sur les grammes : prudent au début (une seule correction ne fait que la moitié du chemin), entre × 0,5 et × 2. */
export const facteur = (v: Souvenir | undefined) => (v?.poids ? borne(Math.exp(v.ln / (v.poids + 1)), 0.5, 2) : 1);
const meilleur = (v: Souvenir) => Object.values(v.remplace).sort((a, b) => b.n - a.n)[0];

/** Applique ce qui est appris à une nouvelle prédiction. Rien de définitif : chaque changement est affiché et annulable. */
export function ajuster(foods: Food[], m: Memoire): FoodSuivi[] {
  return foods.map((f): FoodSuivi => {
    const base: FoodSuivi = { ...f, origine: f.name, brut: f.quantity }, v = m[cle(f.name)];
    if (!v) return base;
    // Il faut au moins deux fois, et la majorité des cas, pour agir tout seul
    if (v.retire >= 2 && v.retire / v.vu > 0.6) return { ...base, retire: true, auto: `Tu l'as retiré ${v.retire} fois sur ${v.vu}` };
    const r = meilleur(v);
    if (r && r.n >= 2 && r.n / v.vu > 0.6 && r.per100 && f.quantity) {
      const p = r.per100;
      return { ...enAliment({ nom: r.nom, kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g }, f.quantity, f.unit), hidden: f.hidden, origine: f.name, brut: f.quantity, auto: `Tu as remplacé « ${f.name} » ${r.n} fois` };
    }
    const k = facteur(v);
    if (f.quantity && Math.abs(k - 1) >= 0.05) return { ...base, ...rescale(f, Math.round(f.quantity * k)), auto: `${Math.round(f.quantity)} → ${Math.round(f.quantity * k)} ${f.unit === "ml" ? "ml" : "g"} d'après tes corrections` };
    return base;
  });
}

/** Phrases données à l'IA avec la photo (jamais les grammes : ils sont déjà corrigés après coup). */
export function habitudes(m: Memoire): string[] {
  const l: { n: number; t: string }[] = [];
  for (const v of Object.values(m)) {
    if (v.retire && v.retire / v.vu >= 0.5) l.push({ n: v.retire, t: `« ${v.nom} » n'y était pas ${v.retire} fois sur ${v.vu} : ne l'ajoute que si tu le vois nettement` });
    for (const r of Object.values(v.remplace)) l.push({ n: r.n, t: `ce qui ressemblait à « ${v.nom} » était « ${r.nom} » (${r.n} fois)` });
  }
  return l.sort((a, b) => b.n - a.n).slice(0, 12).map((x) => x.t);
}
