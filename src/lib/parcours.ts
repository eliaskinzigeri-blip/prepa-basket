// Progression des leçons de lecture (sur cet appareil) et composition des séances.
import { ATTAQUE, DEFENSE, LECONS, type Lecon, type Lecture } from "./lectures";
import type { Niveau } from "./sim";

/** Étape 1 : le joueur à lire est entouré. Étape 2 : plus d'aide. Étape 3 : presque à vitesse réelle, temps limité. */
export type Etape = 1 | 2 | 3;
export interface Suivi { etape: Etape; derniers: boolean[]; vu: number; acquise?: boolean }
export type Parcours = Record<string, Suivi>;
export type Action = { type: "moi"; lecon: Lecon; lecture: Lecture; miroir: boolean; graine: number } | { type: "equipe"; graine: number };
export type Mode = "mixte" | "moi" | "equipe" | "defense" | { lecon: string };

/** « Toute l'équipe » : la défense monte palier par palier (réflexes, vitesse), et le ralenti pendant que tu dessines diminue. */
export const PALIERS: { niveau: Niveau; ralenti: number; serre: number }[] = [
  { niveau: "debutant", ralenti: 0.3, serre: 0 }, { niveau: "debutant", ralenti: 0.35, serre: 0.2 }, { niveau: "intermediaire", ralenti: 0.4, serre: 0.35 }, { niveau: "intermediaire", ralenti: 0.5, serre: 0.5 },
  { niveau: "pro", ralenti: 0.6, serre: 0.65 }, { niveau: "pro", ralenti: 0.75, serre: 0.82 }, { niveau: "pro", ralenti: 1, serre: 1 },
];
/** Qualité de tir demandée pour qu'une possession compte comme réussie : 65 au premier palier, 80 au dernier. */
export const exige = (serre: number) => Math.round(65 + 15 * serre);
export interface SuiviEquipe { palier: number; derniers: boolean[] }
const KEY_EQUIPE = "pb-equipe";
const DEPART: Record<Niveau, number> = { debutant: 0, intermediaire: 2, pro: 4 };
export function lireEquipe(depart: Niveau): SuiviEquipe {
  try { const v = JSON.parse(localStorage.getItem(KEY_EQUIPE) ?? "null"); if (v && PALIERS[v.palier] && Array.isArray(v.derniers)) return v; } catch { /* rien d'enregistré */ }
  return { palier: DEPART[depart] ?? 0, derniers: [] };
}
export function ecrireEquipe(s: SuiviEquipe) { try { localStorage.setItem(KEY_EQUIPE, JSON.stringify(s)); } catch { /* sans gravité */ } }
/** Sur les 5 dernières possessions : 4 réussies, palier suivant ; 1 ou moins, palier d'avant. */
export function apresEquipe(s: SuiviEquipe, ok: boolean): SuiviEquipe {
  const derniers = [...s.derniers, ok].slice(-FENETRE), bons = derniers.filter(Boolean).length;
  if (derniers.length === FENETRE && bons >= 4 && s.palier < PALIERS.length - 1) return { palier: s.palier + 1, derniers: [] };
  if (derniers.length === FENETRE && bons <= 1 && s.palier > 0) return { palier: s.palier - 1, derniers: [] };
  return { palier: s.palier, derniers };
}

const KEY = "pb-lectures", FENETRE = 5;
export const vide = (): Suivi => ({ etape: 1, derniers: [], vu: 0 });
export function lire(): Parcours { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } }
export function ecrire(p: Parcours) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* stockage refusé : la séance marche quand même */ } }

/** 4 bonnes lectures sur les 5 dernières : étape suivante ; à l'étape 3, la leçon est acquise. */
export function apres(s: Suivi | undefined, ok: boolean): Suivi {
  const a = s ?? vide(), derniers = [...a.derniers, ok].slice(-FENETRE), passe = derniers.length === FENETRE && derniers.filter(Boolean).length >= 4;
  if (!passe) return { ...a, derniers, vu: a.vu + 1 };
  return a.etape === 3 ? { ...a, derniers, vu: a.vu + 1, acquise: true } : { etape: (a.etape + 1) as Etape, derniers: [], vu: a.vu + 1 };
}

export const niveauEtape = (e: Etape): Niveau => (e === 1 ? "debutant" : e === 2 ? "intermediaire" : "pro");
const graine = (rng: () => number) => 1 + Math.floor(rng() * 2147483000);
/** Une situation d'une leçon ; `eviter` : le comportement qu'on vient de voir, pour ne pas répondre par habitude. */
export function situation(l: Lecon, rng: () => number, eviter?: string): Action {
  const c = l.lectures.filter((v) => v.id !== eviter || l.lectures.length === 1), pool = eviter && rng() < 0.3 ? l.lectures : c;
  return { type: "moi", lecon: l, lecture: pool[Math.floor(rng() * pool.length)], miroir: rng() < 0.5, graine: graine(rng) };
}
/** La séance. Mixte : une fois toi seul, une fois toute l'équipe. Les leçons les moins avancées d'abord, trois au plus par séance. */
export function composer(mode: Mode, p: Parcours, rng: () => number = Math.random): Action[] {
  const equipe = (): Action => ({ type: "equipe", graine: graine(rng) });
  if (mode === "equipe") return Array.from({ length: 6 }, equipe);
  const rang = (l: Lecon) => { const s = p[l.id]; return s ? (s.acquise ? 5 : 0) + s.etape - (s.vu ? 0.5 : 0) + s.derniers.filter((x) => !x).length * -0.2 : 1; };
  // Au plus une leçon jamais vue par séance : on consolide avant d'ajouter
  const camp = mode === "defense" ? DEFENSE : ATTAQUE;
  const tri = [...camp].map((l, i) => ({ l, r: rang(l) + i * 0.01 })).sort((a, b) => a.r - b.r).map((x) => x.l);
  const connues = tri.filter((l) => p[l.id]?.vu), neuves = camp.filter((l) => !p[l.id]?.vu);
  const choisies = typeof mode === "object" ? LECONS.filter((l) => l.id === mode.lecon) : [...connues.slice(0, neuves.length ? 2 : 3), ...neuves.slice(0, connues.length ? 1 : 2)];
  const n = mode === "mixte" ? 5 : mode === "defense" ? 10 : 8, out: Action[] = [], dernier: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    const l = choisies[i % choisies.length], a = situation(l, rng, dernier[l.id]);
    if (a.type === "moi") dernier[l.id] = a.lecture.id;
    out.push(a);
    if (mode === "mixte") out.push(equipe());
  }
  return out;
}
