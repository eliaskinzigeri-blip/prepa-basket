// Suivi de croissance d'un ado : vitesse de croissance, stade par rapport au pic de croissance (PHV) et taille adulte probable.
// Sources : Moore et al. 2015 (Med Sci Sports Exerc) — décalage de maturité = −8,128741 + 0,0070346 × (âge × taille assise), garçons,
// version simplifiée de Mirwald 2002 ; stades « avant / autour / après le pic » à ±1 an du pic (LTAD, Balyi) ;
// taille cible parentale : (père + mère + 13) / 2, ± 8,5 cm pour un garçon (Tanner). Ce sont des estimations, pas un avis médical.
export type GrowthPhase = "avant" | "pic" | "apres";
export interface HeightPoint { at: string; cm: number }

const DAY = 86400000;
const t = (d: string) => Date.parse(d.slice(0, 10) + "T12:00:00Z");
export const ageAt = (birth: string, at: string) => (t(at) - t(birth)) / (365.25 * DAY);

/** Vitesse de croissance (cm/an) : pente de la droite des moindres carrés sur les 7 derniers mois, au moins 6 semaines d'écart. */
export function velocity(points: HeightPoint[], asOf: string): number | null {
  const pts = points.filter((p) => t(p.at) <= t(asOf) && t(asOf) - t(p.at) <= 215 * DAY).sort((a, b) => t(a.at) - t(b.at));
  if (pts.length < 2 || t(pts[pts.length - 1].at) - t(pts[0].at) < 42 * DAY) return null;
  const xs = pts.map((p) => (t(p.at) - t(pts[0].at)) / (365.25 * DAY));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = pts.reduce((a, p) => a + p.cm, 0) / pts.length;
  const num = xs.reduce((a, x, i) => a + (x - mx) * (pts[i].cm - my), 0), den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return den > 0 ? Math.round((num / den) * 10) / 10 : null;
}

/** Années avant (−) ou après (+) le pic de croissance. Demande la taille assise. */
export const maturityOffset = (age: number, sittingCm: number) => Math.round((-8.128741 + 0.0070346 * age * sittingCm) * 10) / 10;

/** Stade de croissance : décalage de maturité si on a la taille assise, sinon vitesse de croissance. */
export function phaseOf(o: { age: number; offset?: number | null; velocity?: number | null }): GrowthPhase | null {
  if (o.velocity != null && o.velocity >= 8) return "pic";
  if (o.offset != null) return o.offset < -1 ? "avant" : o.offset <= 1 ? "pic" : "apres";
  if (o.velocity != null) {
    if (o.velocity >= 7) return "pic";
    if (o.age >= 15.5 && o.velocity < 4) return "apres";
    if (o.age < 12 && o.velocity < 6) return "avant";
  }
  return null;
}

export function targetHeight(father?: number | null, mother?: number | null): { cm: number; low: number; high: number } | null {
  if (!father || !mother) return null;
  const cm = Math.round((father + mother + 13) / 2);
  return { cm, low: cm - 9, high: cm + 9 };
}

/** Ce que le stade change dans le programme et l'assiette. */
export function adaptation(phase: GrowthPhase | null) {
  if (phase === "pic") return { maxHeavy: 1, kcal: 150, proteinPerKg: 0.2 };
  return { maxHeavy: 2, kcal: 0, proteinPerKg: 0 };
}

export const PHASE_INFO: Record<GrowthPhase, { title: string; text: string; tips: string[] }> = {
  avant: {
    title: "Avant le pic de croissance",
    text: "Tu grandis à un rythme régulier. C'est la bonne période pour la coordination, le dribble, les appuis et la technique de tir : le système nerveux apprend vite.",
    tips: ["Priorité à la technique et à la vitesse de geste", "Renfo au poids du corps, charges légères", "Les sauts et sprints courts sont bons pour toi"],
  },
  pic: {
    title: "Pic de croissance en cours",
    text: "Tes os poussent plus vite que tes muscles et tes tendons. Ta coordination peut baisser un moment, ta détente aussi : c'est normal et temporaire. Les genoux et les talons sont fragiles.",
    tips: ["Une seule séance lourde de jambes par semaine (l'app l'applique)", "Peu de réceptions de sauts répétées, pas de charges maximales", "Plus de calories et de protéines : l'app ajoute environ 150 kcal", "Douleur sous la rotule ou au talon : repos et en parler à un adulte ou à un médecin du sport", "Dormir 9 à 10 h : c'est la nuit que tu grandis"],
  },
  apres: {
    title: "Après le pic de croissance",
    text: "Tu continues à grandir plus doucement et tu prends de la force vite. C'est la fenêtre idéale pour la musculation et la puissance.",
    tips: ["Monte les charges progressivement", "Travail de force et de détente à fond", "Garde le gainage et la mobilité"],
  },
};
