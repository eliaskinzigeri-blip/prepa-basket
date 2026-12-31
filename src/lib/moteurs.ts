// Une seule porte d'entrée pour l'analyse d'une photo : photo + vaisselle → aliments, grammes, kcal, macros.
// Deux moteurs interchangeables : Qwen (serveur, Groq) et Calorie Lens (dans l'app iPhone, sans réseau).
import { nutrition, type Analysis, type Food } from "./nutrition";
import type { Piece } from "./vaisselle";

export interface Demande { images: string[]; description?: string; meal?: string; place?: string; taken_at?: string; vaisselle: Piece[]; habitudes: string[] }
export type Resultat = Analysis & { moteur?: string; ms?: number };
export interface Moteur { id: "qwen" | "calorie-lens"; nom: string; disponible: () => boolean; analyser: (d: Demande) => Promise<Resultat> }

export const NOM_MOTEUR: Record<string, string> = { qwen: "Qwen", llama: "Llama", gemini: "Gemini", noteflow: "Gemini", "calorie-lens": "Calorie Lens" };

export const qwen: Moteur = {
  id: "qwen", nom: "Qwen", disponible: () => navigator.onLine !== false,
  analyser: (d) => nutrition<Resultat>({ action: "analyze_meal", images: d.images.length ? d.images : undefined, description: d.description, meal: d.meal, place: d.place, taken_at: d.taken_at, vaisselle: d.vaisselle, habitudes: d.habitudes }),
};

/** Module natif de l'app iPhone (absent du site et des anciennes versions de l'app). */
interface Natif { analyser: (o: { image: string; vaisselle: Piece[] }) => Promise<{ dish?: string; foods: Food[]; ms?: number }> }
const natif = (): Natif | undefined => (window as unknown as { Capacitor?: { Plugins?: { CalorieLens?: Natif } } }).Capacitor?.Plugins?.CalorieLens;
export const calorieLens: Moteur = {
  id: "calorie-lens", nom: "Calorie Lens", disponible: () => !!natif(),
  analyser: async (d) => {
    const n = natif();
    if (!n || !d.images.length) throw new Error("Cette analyse demande une photo et l'app iPhone.");
    const r = await n.analyser({ image: d.images[0], vaisselle: d.vaisselle });
    if (!r.foods?.length) throw new Error("Aucun aliment reconnu.");
    const s = (k: "calories" | "protein_g" | "carbs_g" | "fat_g") => Math.round(r.foods.reduce((n, f) => n + (f[k] || 0), 0) * 10) / 10;
    return { dish: r.dish ?? "Mon repas", foods: r.foods, calories: Math.round(s("calories")), protein_g: s("protein_g"), carbs_g: s("carbs_g"), fat_g: s("fat_g"), moteur: "calorie-lens", ms: r.ms };
  },
};

/** Le moteur principal d'abord, l'autre en secours. L'erreur affichée est celle du principal. */
export async function analyserPhoto(d: Demande, moteurs: Moteur[] = [qwen, calorieLens]): Promise<Resultat> {
  let erreur: unknown = null;
  for (const m of moteurs) {
    if (!m.disponible()) continue;
    try { return await m.analyser(d); } catch (e) { erreur ??= e; }
  }
  throw erreur ?? new Error("Pas de connexion : réessaie quand tu auras du réseau.");
}
