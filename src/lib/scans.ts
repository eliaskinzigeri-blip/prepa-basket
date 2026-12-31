// Scans enregistrés : photo, prédiction de l'IA et correction du joueur. Servent à l'apprentissage de l'app (et à un éventuel entraînement).
import { supabase } from "./supabase";
import type { Huile } from "./aliments";
import type { FoodSuivi, Scan } from "./apprentissage";
import type { Food } from "./nutrition";

export async function chargerScans(): Promise<Scan[]> {
  const { data } = await supabase.from("meal_scans").select("prediction, corrige, pese").order("created_at", { ascending: false }).limit(200);
  return (data ?? []) as Scan[];
}

/** Photo JPEG (data URL) → dossier privé du joueur ; null si elle n'a pas pu être envoyée. */
export async function envoyerPhoto(url: string, userId: string, prefixe: string): Promise<string | null> {
  if (!url.startsWith("data:image/jpeg")) return null;
  const blob = await (await fetch(url)).blob(), chemin = `${userId}/${prefixe}-${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from("repas").upload(chemin, blob, { contentType: "image/jpeg" });
  return error ? null : chemin;
}

export interface NouveauScan { photos: string[]; moteur?: string; place: string; vaisselle: unknown[]; plat: string; prediction: Food[]; corrige: FoodSuivi[]; huile: Huile | null; pese: boolean; mealId?: string }
/** N'empêche jamais d'enregistrer le repas : une photo non envoyée est simplement absente. */
export async function enregistrerScan(s: NouveauScan, userId: string): Promise<void> {
  const photos = (await Promise.all(s.photos.map((p) => envoyerPhoto(p, userId, "scan").catch(() => null)))).filter((p): p is string => !!p);
  await supabase.from("meal_scans").insert({ meal_id: s.mealId ?? null, photos, moteur: s.moteur ?? null, place: s.place, vaisselle: s.vaisselle, plat: s.plat, prediction: s.prediction, corrige: s.corrige.filter((f) => !f.retire), huile: s.huile, pese: s.pese });
}

/** Tout oublier : photos et corrections. */
export async function oublierScans(): Promise<void> {
  const { data } = await supabase.from("meal_scans").select("photos");
  const photos = ((data ?? []) as { photos: string[] }[]).flatMap((x) => x.photos ?? []);
  for (let i = 0; i < photos.length; i += 100) await supabase.storage.from("repas").remove(photos.slice(i, i + 100));
  const { error } = await supabase.from("meal_scans").delete().not("id", "is", null);
  if (error) throw new Error("Suppression impossible. Vérifie ta connexion.");
}
export async function nombreScans(): Promise<number> {
  const { count } = await supabase.from("meal_scans").select("id", { count: "exact", head: true });
  return count ?? 0;
}

/** Avant de supprimer le compte : toutes les photos du dossier (la base se vide toute seule, pas le stockage). */
export async function effacerPhotos(userId: string): Promise<void> {
  for (let tour = 0; tour < 50; tour++) {
    const { data, error } = await supabase.storage.from("repas").list(userId, { limit: 100 });
    if (error || !data?.length) return;
    const r = await supabase.storage.from("repas").remove(data.map((f) => `${userId}/${f.name}`));
    if (r.error) return;
  }
}
