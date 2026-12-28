// Repas et aliments favoris : un appui pour les ajouter, sans photo ni IA.
import { supabase } from "./supabase";
import type { Food, MealRow, MealType } from "./nutrition";

export interface Favorite {
  id: string; kind: "meal" | "food"; name: string; meal_type: MealType | null; foods: Food[];
  calories: number; protein_g: number; carbs_g: number; fat_g: number; uses: number;
}

export async function loadFavorites(): Promise<Favorite[]> {
  const { data } = await supabase.from("favorites").select("*").order("uses", { ascending: false }).order("created_at", { ascending: false });
  return ((data ?? []) as Favorite[]).map((f) => ({ ...f, calories: Number(f.calories), protein_g: Number(f.protein_g), carbs_g: Number(f.carbs_g), fat_g: Number(f.fat_g), foods: f.foods ?? [] }));
}

export async function saveFavorite(f: Omit<Favorite, "id" | "uses">): Promise<void> {
  const { error } = await supabase.from("favorites").insert(f);
  if (error) throw new Error("Le favori n'a pas pu être enregistré. Vérifie ta connexion.");
}

export async function deleteFavorite(id: string): Promise<void> {
  await supabase.from("favorites").delete().eq("id", id);
}

/** Compte l'usage pour trier les plus utilisés en premier. */
export async function bumpFavorite(f: Favorite): Promise<void> {
  await supabase.from("favorites").update({ uses: f.uses + 1 }).eq("id", f.id);
}

/** Repas du jour à partir d'un favori. */
export function mealFromFavorite(f: Favorite, mealType: MealType): Omit<MealRow, "id" | "eaten_at"> {
  return { meal_type: f.meal_type ?? mealType, name: f.name, source: "manuel", foods: f.foods, calories: Math.round(f.calories), protein_g: f.protein_g, carbs_g: f.carbs_g, fat_g: f.fat_g };
}

/** Aliment favori seul (avec sa quantité habituelle). */
export function foodFavorite(food: Food): Omit<Favorite, "id" | "uses"> {
  return { kind: "food", name: food.name, meal_type: null, foods: [food], calories: food.calories, protein_g: food.protein_g, carbs_g: food.carbs_g, fat_g: food.fat_g };
}
