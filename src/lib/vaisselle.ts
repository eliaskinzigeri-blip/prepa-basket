// « Ma vaisselle » : tailles mesurées à la règle, utilisées comme échelle pendant l'analyse d'une photo.
import { supabase } from "./supabase";

export type TypePiece = "assiette" | "bol" | "couvert";
export interface Piece {
  id: string; type: TypePiece; nom: string;
  diametre: number | null; fond: number | null; profondeur: number | null; contenance: number | null; longueur: number | null; photo: string | null;
}
export type PieceForm = Omit<Piece, "id">;
const nb = (x: unknown) => (x == null ? null : Number(x));

export async function chargerVaisselle(): Promise<Piece[]> {
  const { data } = await supabase.from("vaisselle").select("*").order("type").order("created_at");
  return ((data ?? []) as Piece[]).map((p) => ({ ...p, diametre: nb(p.diametre), fond: nb(p.fond), profondeur: nb(p.profondeur), contenance: nb(p.contenance), longueur: nb(p.longueur) }));
}

/** Erreur de saisie, ou null. Les limites attrapent surtout les mm tapés à la place des cm. */
export function verifier(p: PieceForm): string | null {
  if (!p.nom.trim()) return "Donne-lui un nom, par exemple « Assiette blanche ».";
  if (p.type === "couvert") return p.longueur && p.longueur >= 8 && p.longueur <= 35 ? null : "Un couvert fait entre 8 et 35 cm de long.";
  const max = p.type === "assiette" ? 40 : 35;
  if (!p.diametre || p.diametre < 6 || p.diametre > max) return `Le diamètre doit être en centimètres, entre 6 et ${max}.`;
  if (p.fond && p.fond >= p.diametre) return "Le fond est plus petit que le bord : vérifie les deux mesures.";
  if (p.profondeur && p.profondeur > 20) return "La profondeur doit être en centimètres (20 au maximum).";
  if (p.contenance && (p.contenance < 50 || p.contenance > 3000)) return "La contenance doit être en millilitres, entre 50 et 3 000.";
  return null;
}

/** Contenance calculée (tronc de cône) quand on n'a pas mesuré : en ml. */
export function contenanceDe(p: Pick<Piece, "diametre" | "fond" | "profondeur" | "contenance">): number | null {
  if (p.contenance) return p.contenance;
  if (!p.diametre || !p.profondeur) return null;
  const R = p.diametre / 2, r = (p.fond ?? p.diametre * 0.65) / 2;
  return Math.round((Math.PI * p.profondeur * (R * R + R * r + r * r)) / 3);
}
export const resume = (p: Piece) => {
  const c = (x: number) => String(x).replace(".", ",");
  if (p.type === "couvert") return `${c(p.longueur!)} cm`;
  return [`${c(p.diametre!)} cm`, p.fond ? `fond ${c(p.fond)} cm` : "", p.profondeur ? `${c(p.profondeur)} cm de profondeur` : "", p.contenance ? `${c(p.contenance)} ml` : ""].filter(Boolean).join(", ");
};

export async function enregistrerPiece(p: PieceForm, id?: string): Promise<void> {
  const { error } = id ? await supabase.from("vaisselle").update(p).eq("id", id) : await supabase.from("vaisselle").insert(p);
  if (error) throw new Error("La vaisselle n'a pas pu être enregistrée. Vérifie ta connexion.");
}
export async function supprimerPiece(p: Piece): Promise<void> {
  const { error } = await supabase.from("vaisselle").delete().eq("id", p.id);
  if (error) throw new Error("Suppression impossible. Vérifie ta connexion.");
  if (p.photo) await supabase.storage.from("repas").remove([p.photo]);
}
