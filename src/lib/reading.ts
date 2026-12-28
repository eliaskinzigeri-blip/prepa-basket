// Lecture de jeu : entraînement aux décisions sur terrain. Chaque situation (terrain + question) vient des exercices des leçons ;
// la répétition espacée (boîtes de Leitner) ramène les erreurs au bon moment, et le niveau monte quand les réponses sont justes.
import type { Exercise } from "./practice";

export type ReadingLevel = "debutant" | "intermediaire" | "pro";
export const LEVEL_ORDER: ReadingLevel[] = ["debutant", "intermediaire", "pro"];
export const LEVEL_LABEL: Record<ReadingLevel, string> = { debutant: "Débutant", intermediaire: "Intermédiaire", pro: "Pro" };

export interface Situation {
  key: string; lessonId: string; level: ReadingLevel; theme: string; title: string; ex: Exercise;
  /** Numéro du joueur « toi » sur le terrain (1 meneur … 5 pivot) et ce que la leçon change pour ton poste. */
  toi: number | null; poste: string | null;
}
/** Ce qui personnalise les séances : poste et objectifs du joueur. */
export interface Profile4Reading { position: string | null; priorities: string[] }

export const POSITION_NUMBER: Record<string, number> = { meneur: 1, arriere: 2, ailier: 3, ailier_fort: 4, pivot: 5 };
const SHOOTER = ["Écrans sans ballon", "Contre les zones", "Coupes et mouvement"];
const DEFENDER = ["Défense", "Aide et rotations", "Systèmes défensifs et contre-mesures"];
const RUNNER = ["Transition", "Situations"];
const BY_PRIORITY: Record<string, string[]> = { shoot_ext: SHOOTER, mi_distance: SHOOTER, lancers: SHOOTER, defense: DEFENDER, vitesse: RUNNER, detente: RUNNER, finition: RUNNER };
const BY_POSITION: Record<string, string[]> = {
  meneur: ["Écrans sur le porteur", "Gestion de match", "Transition"], arriere: ["Écrans sur le porteur", "Écrans sans ballon", "Gestion de match"],
  ailier: ["Coupes et mouvement", "Transition"], ailier_fort: ["Écrans sur le porteur", "Aide et rotations"], pivot: ["Écrans sur le porteur", "Aide et rotations", "Systèmes offensifs"],
};

/** Poids d'une situation pour ce joueur : son poste (le « toi » de la scène), puis les thèmes de ses objectifs. */
export function affinity(s: Situation, me?: Profile4Reading): number {
  if (!me) return 1;
  let w = 1;
  const n = me.position ? POSITION_NUMBER[me.position] : undefined;
  if (n && s.toi != null) w *= s.toi === n ? 2.2 : Math.abs(s.toi - n) === 1 ? 1.2 : 0.6;
  if (me.priorities.some((p) => BY_PRIORITY[p]?.includes(s.theme))) w *= 1.6;
  if (me.position && BY_POSITION[me.position]?.includes(s.theme)) w *= 1.3;
  return w;
}
export interface Progress { ex_key: string; box: number; seen: number; correct: number; last_at: string; best_ms: number | null; last_ms: number | null }
export interface Answer { key: string; ok: boolean; ms: number | null }

/** Jours avant de revoir une situation selon sa boîte (0 = tout de suite, puis 1, 3, 7, 14 jours). */
export const INTERVAL_DAYS = [0, 1, 3, 7, 14];
export const MAX_BOX = INTERVAL_DAYS.length - 1;
const DAY = 86400000;

export const nextBox = (box: number, ok: boolean) => (ok ? Math.min(MAX_BOX, box + 1) : 0);
export const isDue = (p: Progress, now: number) => Date.parse(p.last_at) + INTERVAL_DAYS[Math.min(p.box, MAX_BOX)] * DAY <= now;

/** Niveau de départ d'après le niveau de jeu du joueur. */
export function startLevel(level: string | null | undefined): ReadingLevel {
  return level === "national" ? "pro" : level === "regional" ? "intermediaire" : "debutant";
}

const accuracy = (ps: Progress[]) => {
  const seen = ps.reduce((n, p) => n + p.seen, 0);
  return { seen, pct: seen ? ps.reduce((n, p) => n + p.correct, 0) / seen : 0 };
};

/** Niveau du moment : on monte d'un cran quand le niveau d'en dessous est maîtrisé (au moins 15 réponses, 75 % de réussite). */
export function currentLevel(start: ReadingLevel, progress: Progress[], bank: Situation[]): ReadingLevel {
  const byKey = new Map(bank.map((s) => [s.key, s]));
  let idx = LEVEL_ORDER.indexOf(start);
  while (idx < LEVEL_ORDER.length - 1) {
    const here = accuracy(progress.filter((p) => byKey.get(p.ex_key)?.level === LEVEL_ORDER[idx]));
    if (here.seen >= 15 && here.pct >= 0.75) idx++; else break;
  }
  return LEVEL_ORDER[idx];
}

/** Séance de n situations : d'abord les situations à revoir, puis des nouvelles du niveau, une plus difficile, et on évite deux fois la même leçon d'affilée. */
export function pickSession(bank: Situation[], progress: Progress[], level: ReadingLevel, now: number, rng: () => number = Math.random, n = 10, me?: Profile4Reading): Situation[] {
  const prog = new Map(progress.map((p) => [p.ex_key, p]));
  const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  const chosen: Situation[] = [];
  const take = (list: Situation[], max: number) => { for (const s of list) { if (chosen.length >= n || max <= 0) break; if (!chosen.includes(s)) { chosen.push(s); max--; } } };

  const due = bank.filter((s) => { const p = prog.get(s.key); return p && isDue(p, now); })
    .sort((a, b) => prog.get(a.key)!.box - prog.get(b.key)!.box || Date.parse(prog.get(a.key)!.last_at) - Date.parse(prog.get(b.key)!.last_at));
  take(due, 5);
  // Tirage pondéré sans remise (Efraimidis-Spirakis) : les situations adaptées au joueur sortent plus souvent
  const weighted = (a: Situation[]) => a.map((s) => ({ s, k: -Math.log(Math.max(rng(), 1e-9)) / affinity(s, me) })).sort((x, y) => x.k - y.k).map((x) => x.s);
  const unseen = (lv: ReadingLevel) => weighted(bank.filter((s) => s.level === lv && !prog.has(s.key)));
  const harder = LEVEL_ORDER[LEVEL_ORDER.indexOf(level) + 1];
  if (harder) take(unseen(harder), 1);
  take(unseen(level), n - chosen.length);
  // Pas assez de nouvelles : on complète avec les situations les moins sues, puis avec les autres niveaux
  take(shuffle(bank.filter((s) => prog.has(s.key) && !isDue(prog.get(s.key)!, now))).sort((a, b) => prog.get(a.key)!.box - prog.get(b.key)!.box), n - chosen.length);
  take(shuffle(bank), n - chosen.length);

  // Entrelace : pas deux situations de la même leçon à la suite quand c'est possible
  const out: Situation[] = [];
  const rest = shuffle(chosen);
  while (rest.length) {
    const k = rest.findIndex((s) => s.lessonId !== out.at(-1)?.lessonId);
    out.push(...rest.splice(k < 0 ? 0 : k, 1));
  }
  return out;
}

export function summarize(answers: Answer[]) {
  const ms = answers.map((a) => a.ms).filter((m): m is number => m != null).sort((a, b) => a - b);
  const median = ms.length ? (ms.length % 2 ? ms[(ms.length - 1) / 2] : (ms[ms.length / 2 - 1] + ms[ms.length / 2]) / 2) : null;
  return { total: answers.length, ok: answers.filter((a) => a.ok).length, pct: answers.length ? Math.round((answers.filter((a) => a.ok).length / answers.length) * 100) : 0, medianMs: median };
}

/** Thèmes les moins bien réussis (au moins 3 réponses). */
export function weakThemes(bank: Situation[], progress: Progress[], count = 2): { theme: string; pct: number }[] {
  const byKey = new Map(bank.map((s) => [s.key, s]));
  const t = new Map<string, { seen: number; correct: number }>();
  for (const p of progress) {
    const s = byKey.get(p.ex_key);
    if (!s) continue;
    const c = t.get(s.theme) ?? { seen: 0, correct: 0 };
    c.seen += p.seen; c.correct += p.correct; t.set(s.theme, c);
  }
  return [...t].filter(([, c]) => c.seen >= 3).map(([theme, c]) => ({ theme, pct: Math.round((c.correct / c.seen) * 100) })).sort((a, b) => a.pct - b.pct).slice(0, count);
}

type Raw = Record<string, Exercise[]>;
const cache: Record<string, Promise<Situation[]>> = {};
/** Les situations sur terrain (choix avec terrain, joueur à choisir, déplacement à dessiner), chargées à la demande. */
export function loadSituations(position?: string | null): Promise<Situation[]> {
  const variant = position === "ailier_fort" ? "af" : "std";
  cache[variant] ??= (async () => {
    const files = await Promise.all([
      import("../data/lecture/pratique-debutant-1.json"), import("../data/lecture/pratique-debutant-2.json"),
      import("../data/lecture/pratique-intermediaire-1.json"), import("../data/lecture/pratique-intermediaire-2.json"),
      import("../data/lecture/pratique-pro-1.json"), import("../data/lecture/pratique-pro-2.json"),
    ]);
    const index = (await import("../data/lecture/index.json")).default as Record<string, { level: ReadingLevel; theme: string; title: string; postes?: Record<string, string> }>;
    const all: Raw = Object.assign({}, ...files.map((f) => f.default));
    // Ailier fort : exercices réécrits pour le n°4, qui remplacent ceux de la leçon
    if (variant === "af") {
      const af = await Promise.all([
        import("../data/lecture/af-pratique-debutant-1.json"), import("../data/lecture/af-pratique-debutant-2.json"),
        import("../data/lecture/af-pratique-intermediaire-1.json"), import("../data/lecture/af-pratique-intermediaire-2.json"),
        import("../data/lecture/af-pratique-pro-1.json"), import("../data/lecture/af-pratique-pro-2.json"),
      ]);
      Object.assign(all, ...af.map((f) => f.default));
    }
    const out: Situation[] = [];
    for (const [lessonId, list] of Object.entries(all)) {
      const meta = index[lessonId];
      if (!meta) continue;
      list.forEach((ex, i) => {
        if (ex.type === "choix" && !ex.scene) return;
        const scene = ex.scene;
        const me = scene ? [...scene.attaque, ...scene.defense].find((u) => u.toi) : undefined;
        const toi = me ? Number(/\d/.exec(me.id)?.[0]) || null : null;
        out.push({ key: `${lessonId}#${i}`, lessonId, level: meta.level, theme: meta.theme, title: meta.title, ex, toi, poste: (position && meta.postes?.[position]) || null });
      });
    }
    return out;
  })();
  return cache[variant];
}
