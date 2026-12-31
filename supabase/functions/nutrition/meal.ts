// IA du scan de repas, partagée par la fonction « nutrition » et le banc d'essai : appel des modèles, consigne, lecture de la réponse.
export type Json = Record<string, any>;
export type Moteur = "qwen" | "llama" | "gemini" | "noteflow";
export interface Reponse { r: Json; moteur: Moteur; modele: string }

// ---------- IA ----------
const env = (k: string): string | undefined => (globalThis as Json).Deno?.env.get(k);
const GEMINI_MODELS = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"];
// Groq (API compatible OpenAI) : clé GROQ_API_KEY dans les secrets de la fonction. Modèles avec vision pour les photos.
const groqModels = () => (env("GROQ_MODELS") ?? "qwen/qwen3.8-27b,meta-llama/llama-4-scout-17b-16e-instruct").split(",");
const moteurDe = (modele: string): Moteur => (/qwen/i.test(modele) ? "qwen" : /llama/i.test(modele) ? "llama" : "gemini");

/** Attente avant un nouvel essai : ce que demande Groq (Retry-After), entre 1 et 8 s ; null si c'est plus long (inutile d'attendre). */
export function attente(retryAfter: string | null): number | null {
  const s = Number(retryAfter);
  if (!retryAfter || !Number.isFinite(s)) return 1500;
  return s > 8 ? null : Math.max(1000, s * 1000);
}

/** Surchargé (429, 5xx) ou muet : un nouvel essai après une courte attente, puis le modèle suivant (chaque modèle a sa propre limite). */
export async function groq(key: string, system: string, parts: Json[], modeles = groqModels(), pause = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<Reponse> {
  if (parts.some((p) => p.inlineData && !String(p.inlineData.mimeType).startsWith("image/"))) throw new Error("Cette IA lit les photos, pas les PDF.");
  const content: Json[] = [];
  for (const p of parts) {
    if (p.text) content.push({ type: "text", text: p.text });
    else if (p.inlineData) content.push({ type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } });
  }
  let last = "Service IA indisponible";
  for (const model of modeles) {
    for (let essai = 0; essai < 2; essai++) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model, temperature: 0.2, response_format: { type: "json_object" },
          messages: [{ role: "system", content: `${system}\nRéponds uniquement par un objet JSON valide.` }, { role: "user", content }],
        }),
        signal: AbortSignal.timeout(45000),
      }).catch(() => null);
      if (res && (res.status === 401 || res.status === 403)) throw new Error("NO_AI_KEY");
      if (!res || res.status === 429 || res.status >= 500) {
        last = res?.status === 429 ? "Trop de demandes à l'IA, réessaie dans une minute." : "L'IA est surchargée, réessaie dans une minute.";
        const ms = attente(res?.headers.get("retry-after") ?? null);
        if (essai || ms == null || !res) break; // modèle suivant
        await pause(ms);
        continue;
      }
      if (!res.ok) { const body = (await res.text().catch(() => "")).slice(0, 200); console.error("groq", model, res.status, body); last = `Groq ${model} ${res.status} ${body}`; break; }
      const data = await res.json();
      const r = parseJson(data.choices?.[0]?.message?.content ?? "");
      if (r) return { r, moteur: moteurDe(model), modele: model };
      last = "Réponse illisible de l'IA"; // un nouvel essai suffit souvent
    }
  }
  throw new Error(last);
}

const HEDGE_MS = 10000;

/** Groq d'abord (le plus rapide) ; s'il échoue ou ne répond pas en 10 s, Gemini part en parallèle et la première réponse réussie gagne.
 *  `seul` : un seul moteur, sans secours (comparaisons). */
export async function ia(system: string, parts: Json[], sansCle?: (system: string, parts: Json[]) => Promise<Json>, seul?: "qwen"): Promise<Reponse> {
  const groqKey = env("GROQ_API_KEY"), geminiKey = env("GEMINI_API_KEY");
  if (seul) { if (!groqKey) throw new Error("NO_AI_KEY"); return await groq(groqKey, system, parts, groqModels().filter((m) => moteurDe(m) === seul)); }
  if (!groqKey && !geminiKey) { if (!sansCle) throw new Error("NO_AI_KEY"); return { r: await sansCle(system, parts), moteur: "noteflow", modele: "noteflow" }; }
  if (!geminiKey) return await groq(groqKey!, system, parts);
  if (!groqKey) return await geminiDirect(geminiKey, system, parts);
  return await new Promise<Reponse>((resolve, reject) => {
    const errors: unknown[] = [];
    let launched = false, settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ok = (r: Reponse) => { if (!settled) { settled = true; clearTimeout(timer); resolve(r); } };
    const ko = (e: unknown) => {
      errors.push(e);
      launchSecond(); // Groq a échoué avant les 10 s : Gemini part tout de suite
      if (errors.length >= 2 && !settled) { settled = true; clearTimeout(timer); reject(new Error(errors.map((e) => (e as Error)?.message ?? String(e)).join(" | "))); }
    };
    const launchSecond = () => { if (!launched) { launched = true; geminiDirect(geminiKey, system, parts).then(ok, ko); } };
    groq(groqKey, system, parts).then(ok, ko);
    timer = setTimeout(launchSecond, HEDGE_MS);
  });
}

async function geminiDirect(key: string, system: string, parts: Json[]): Promise<Reponse> {
  let last = "Service IA indisponible";
  for (const model of GEMINI_MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(45000),
    }).catch(() => null);
    if (!res) continue;
    if (res.status === 429) { last = "Trop de demandes à l'IA, réessaie dans une minute."; continue; } // chaque modèle a sa limite
    if (!res.ok) { const body = (await res.text().catch(() => "")).slice(0, 200); console.error("gemini", model, res.status, body); last = `Gemini ${model} ${res.status} ${body}`; continue; }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p: Json) => p.text ?? "").join("") ?? "";
    const parsed = parseJson(text);
    if (parsed) return { r: parsed, moteur: "gemini", modele: model };
    last = "Réponse illisible de l'IA";
  }
  throw new Error(last);
}

export function parseJson(raw: string): Json | null {
  const s = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "");
  try { return JSON.parse(s); } catch { /* on cherche l'objet */ }
  const m = s.match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

/** data:image/jpeg;base64,… → partie Gemini. */
export function imagePart(dataUrl: string): Json | null {
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(dataUrl ?? "");
  return m ? { inlineData: { mimeType: m[1], data: m[2] } } : null;
}

/** Une pièce de vaisselle mesurée par le joueur (« Ma vaisselle »), en cm et ml. */
export interface Vaisselle { type: "assiette" | "bol" | "couvert"; nom: string; diametre?: number; fond?: number; profondeur?: number; contenance?: number; longueur?: number }
const cm = (x: unknown, max: number) => { const v = Number(x); return Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 10) / 10 : undefined; };
/** Vaisselle reçue de l'app : seulement des nombres plausibles et des noms courts (rien d'autre n'entre dans la consigne). */
export function lireVaisselle(x: unknown): Vaisselle[] {
  return (Array.isArray(x) ? x : []).slice(0, 6).flatMap((v: Json): Vaisselle[] => {
    if (!["assiette", "bol", "couvert"].includes(v?.type)) return [];
    const p: Vaisselle = { type: v.type, nom: String(v.nom ?? "").replace(/[\n`]/g, " ").slice(0, 40), diametre: cm(v.diametre, 60), fond: cm(v.fond, 60), profondeur: cm(v.profondeur, 30), contenance: cm(v.contenance, 5000), longueur: cm(v.longueur, 50) };
    return p.diametre || p.longueur ? [p] : [];
  });
}
const fr = (x: number) => String(x).replace(".", ",");
const decrire = (v: Vaisselle) => v.type === "couvert" ? `   - ${v.nom} : ${fr(v.longueur!)} cm de long`
  : `   - ${v.type} « ${v.nom} » : ${fr(v.diametre!)} cm de diamètre au bord extérieur${v.fond ? `, fond plat de ${fr(v.fond)} cm` : ""}${v.profondeur ? `, ${fr(v.profondeur)} cm de profondeur` : ""}${v.contenance ? `, contient ${fr(v.contenance)} ml à ras bord` : ""}`;

// Consigne du scan, d'après la recherche du 10/11/2026 (rapport « Reconnaître et peser un plat en photo ») :
// - sur une photo seule, les LLM se trompent d'environ 25 à 35 % sur les calories et sous-estiment les grosses
//   portions (ACETADA 2025, Fridolfsson 2025) ;
// - le poids est le levier principal : avec les vrais grammes, l'erreur est à peu près divisée par deux (ODU 2025).
//   L'IA donne donc pour chaque aliment des GRAMMES et ses valeurs POUR 100 g (CIQUAL) ; les macros = grammes × valeurs,
//   et le joueur peut corriger les grammes ;
// - le contexte (heure du repas, lieu) réduit l'erreur (ACETADA) ; décomposer le plat et ajouter l'huile, le beurre
//   et les sauces cachés améliore les grammes (Open-KNEAD 2026) ; les assiettes et couverts servent d'échelle.
export const mealSystem = (ATHLETE: string, vaisselle: Vaisselle[] = [], habitudes: string[] = []) => `Tu es diététicien et tu estimes ce que contient un repas en photo (et/ou décrit), aliment par aliment.
${ATHLETE}

Méthode, à suivre dans l'ordre (raisonne en silence, ne rends que le JSON) :
0. Si le mangeur donne une RECETTE ou des QUANTITÉS (g, ml, nombre d'œufs, cuillères, « toute la boîte »…), ce sont des faits mesurés,
   bien plus fiables que la photo : reprends CHAQUE ingrédient avec sa quantité exacte, tel qu'il a été pesé (cru : farine, lait, œufs…),
   avec ses valeurs CIQUAL pour 100 g de l'ingrédient cru. Ajoute seulement ce que la recette ne dit pas mais que la photo montre ou que
   la cuisson impose (matière grasse de la poêle, garniture en plus, couche de pâte à tartiner plus épaisse que prévu).
   Sauf s'il précise n'en avoir mangé qu'une partie, compte toute la recette. La photo ne sert alors qu'à vérifier, jamais à réduire.
   Une image peut être une capture d'écran de recette, de liste d'ingrédients ou d'étiquette nutritionnelle : lis-la, ses quantités
   font foi comme ci-dessus (ce n'est pas une photo du plat).
1. Identifie chaque aliment visible séparément (féculent, viande ou poisson, légumes, sauce, pain, laitage, dessert, boisson).
   Ajoute les ingrédients cachés probables : huile ou beurre de cuisson, sauce, fromage râpé, vinaigrette, sucre.
2. Prends une échelle : ${vaisselle.length ? `sa vaisselle a été MESURÉE à la règle, utilise ces tailles et rien d'autre pour l'échelle :
${vaisselle.map(decrire).join("\n")}
   Le bord extérieur visible fait exactement ce diamètre : déduis-en la taille en cm de chaque tas d'aliments, puis sa surface.
   La profondeur donne l'épaisseur : un aliment qui arrive au bord remplit la profondeur, un aliment étalé au fond fait 1 à 2 cm.
   Autres repères : plateau de cantine ≈ 46 × 32 cm,` : "assiette plate standard ≈ 26 cm de diamètre, assiette creuse ≈ 22 cm, plateau de cantine ≈ 46 × 32 cm,\n   fourchette ≈ 19 cm,"} cuillère à soupe ≈ 15 ml, verre ≈ 20 cl, pot de yaourt 125 g, tranche de pain de mie ≈ 25 g, baguette entière ≈ 250 g.
   S'il y a plusieurs photos du plat, ce sont des angles du MÊME repas : utilise la vue de biais pour l'épaisseur, ne compte rien deux fois.
3. Estime la surface et l'épaisseur de chaque aliment, donc son volume, puis son poids avec sa densité (aliment cuit, tel que servi).
   COMPTE les unités (nombre de nuggets, de tranches, de morceaux, de pâtes en tas…) au lieu de deviner une masse globale, puis multiplie
   par les repères ci-dessous. Vu de dessus, une photo aplatit les épaisseurs : un tas de riz, de pâtes ou de purée est plus épais qu'il ne paraît.
   Regarde quelle PART de l'assiette est couverte : une assiette pleine à ras bord pèse 500 g ou plus, une assiette à moitié vide 150 à 300 g,
   deux ou trois petits morceaux 30 à 100 g. Une petite quantité est normale (goûter, entrée, fin de repas) : ne la gonfle jamais.
   Ne sous-estime pas non plus une assiette vraiment remplie ou un gros morceau (demi-poulet, part de lasagnes, pavé de viande).
   REPÈRES (aliments cuits, tels que servis, en grammes) :
   - Féculents : pâtes, riz, semoule = 1 louche pleine ≈ 100 g ; assiette de cantine bien servie 200-300 g ; purée 1 louche ≈ 150 g ;
     pomme de terre moyenne ≈ 120 g ; frites petite barquette 100 g, moyenne 150 g ; pain : tranche de baguette 20 g, quart de baguette 60 g.
   - Viandes et poissons : steak haché 100-125 g ; blanc de poulet ou escalope 120-150 g ; cuisse de poulet ≈ 110 g de chair ; filet de poisson 120-150 g ;
     saucisse 70 g ; nugget 18-20 g ; tranche de jambon 40 g ; œuf entier 55 g, omelette de 2 œufs 130 g.
   - Légumes cuits : portion 150-200 g ; salade verte (bol) 60 g ; tomate 120 g ; carottes râpées (portion) 80 g.
   - Fruits : pomme, poire, orange 150-180 g ; banane pelée 120 g ; clémentine 70 g ; kiwi 75 g ; poignée de raisin 80 g ; compote (pot) 100 g.
   - Laitages : yaourt 125 g ; fromage blanc (pot) 100 g ; portion de fromage 30 g ; verre de lait 200 ml.
   - Plats : part de pizza (1/6 de 30 cm) 110 g, pizza entière 450-550 g ; burger complet 200-250 g ; kebab ou sandwich 250-300 g ;
     demi-baguette jambon-beurre 130 g ; lasagnes ou gratin, portion 300-350 g ; portion de soupe 250 ml.
   - Sucré et gras : carré de chocolat 6 g, tablette 100 g ; biscuit sec 8 g ; cuillère à café de pâte à tartiner 12 g ; bol de céréales 40 g (+ 150 ml de lait) ;
     huile ou beurre : cuillère à café 5 g, cuillère à soupe 10-12 g.
   Ces repères servent pour une portion ENTIÈRE : si le morceau visible est plus petit ou plus gros (compare-le à l'assiette), adapte.
   CONTRÔLE : la somme des poids doit correspondre à la part d'assiette couverte et à l'épaisseur. Corrige dans les deux sens. Les liquides sont en ml.
   La matière grasse cachée : seulement si l'aliment a été cuit dedans ; rien pour du pain, un fruit, des sushis, des céréales.
4. Pour chaque aliment, donne ses valeurs pour 100 g telles que dans la table CIQUAL de l'ANSES (aliment cuit si cuit).
   Ne calcule pas les totaux, ils sont calculés à partir des grammes.
${habitudes.length ? `
CE QUE LE MANGEUR A DÉJÀ CORRIGÉ sur ses repas précédents (à croire si la photo ne montre pas nettement le contraire) :
${habitudes.map((h) => `- ${h}`).join("\n")}
` : ""}
Réponds STRICTEMENT en JSON :
{"reperes":"une phrase : l'échelle utilisée et ce que tu as compté (ex. « assiette 26 cm, 8 nuggets, 1 louche de riz »)","dish":"nom du plat en français","confidence":"low|medium|high","portion_estimate":"poids total et repère, ex. « environ 450 g, assiette bien remplie »",
 "foods":[{"name":"aliment précis (ex. « pâtes cuites », « huile d'olive »)","grams":<poids en g, ou ml pour une boisson>,"unit":"g|ml",
   "per100":{"kcal":<n>,"protein_g":<n>,"carbs_g":<n>,"fat_g":<n>},"hidden":<true si invisible mais probable>}],
 "notes":"une remarque courte et bienveillante : ce qui est incertain (ex. quantité d'huile) ou ce qui manque pour bien récupérer"}
confidence = high si les quantités sont données ou si tout est visible avec une échelle claire, low si l'assiette est coupée, floue ou cachée.
Si l'entrée ne montre pas de nourriture : {"error":"Aucun plat détecté sur la photo."}.`;

const n = (x: unknown) => { const v = Number(x); return Number.isFinite(v) && v >= 0 ? v : 0; };

/** Aliment de l'IA → grammes + valeurs pour 100 g → calories et macros (cohérents avec les grammes). */
export function food(f: Json): Json | null {
  const name = String(f.name ?? "").trim();
  if (!name) return null;
  const grams = Math.round(n(f.grams ?? f.quantity));
  const p = f.per100 ?? {};
  if (grams > 0 && p && typeof p === "object" && n(p.kcal) > 0) {
    const per100 = { kcal: n(p.kcal), protein_g: n(p.protein_g), carbs_g: n(p.carbs_g), fat_g: n(p.fat_g) };
    const k = grams / 100, r = (x: number) => Math.round(x * k * 10) / 10;
    return { name, quantity: grams, unit: f.unit === "ml" ? "ml" : "g", per100, hidden: !!f.hidden,
      calories: Math.round(per100.kcal * k), protein_g: r(per100.protein_g), carbs_g: r(per100.carbs_g), fat_g: r(per100.fat_g) };
  }
  // Ancien format (macros directes)
  return { name, quantity: grams || undefined, unit: f.unit, calories: Math.round(n(f.calories)), protein_g: n(f.protein_g), carbs_g: n(f.carbs_g), fat_g: n(f.fat_g) };
}

export function totals(foods: Json[]) {
  const sum = (k: string) => Math.round(foods.reduce((s, f) => s + (Number(f[k]) || 0), 0) * 10) / 10;
  return { calories: Math.round(sum("calories")), protein_g: sum("protein_g"), carbs_g: sum("carbs_g"), fat_g: sum("fat_g") };
}

export const PLACES: Record<string, string> = { cantine: "à la cantine du collège (France)", maison: "à la maison, fait maison (France)", dehors: "à l'extérieur (restaurant, snack, boulangerie)" };


/** Analyse d'un repas : photos et/ou description, avec le contexte, la vaisselle mesurée et les corrections passées. */
export async function analyser(b: Json, athlete: string, opts: { sansCle?: (system: string, parts: Json[]) => Promise<Json>; seul?: "qwen" } = {}): Promise<{ status: number; body: Json }> {
  // Jusqu'à 3 photos du même repas (ex. vue de dessus + vue de biais) ; « image » seule reste acceptée.
  const imgs = (Array.isArray(b.images) ? b.images : [b.image]).slice(0, 3).map(imagePart).filter(Boolean) as Json[];
  const desc = String(b.description ?? "").slice(0, 1500).trim();
  if (!imgs.length && desc.length < 3) return { status: 400, body: { error: "Prends une photo ou décris ton plat." } };
  const what = imgs.length > 1 ? `ces ${imgs.length} images du MÊME repas (photos du plat, ou capture de la recette suivie)` : imgs.length ? "ce repas en photo" : `ce repas décrit : « ${desc} »`;
  const context = [
    b.meal ? `Repas : ${String(b.meal).slice(0, 40)}` : "",
    b.taken_at ? `Pris le ${String(b.taken_at).slice(0, 40)}` : "",
    PLACES[b.place] ? `Lieu : ${PLACES[b.place]}` : "",
    imgs.length && desc ? `Précisions du mangeur (recette ou quantités : à respecter exactement) : ${desc}` : "",
  ].filter(Boolean).join("\n");
  const parts: Json[] = [{ text: `Analyse ${what}.${context ? "\n" + context : ""}` }, ...imgs];
  const habitudes = (Array.isArray(b.habitudes) ? b.habitudes : []).slice(0, 20).map((h: unknown) => String(h).replace(/[\n`]/g, " ").slice(0, 160));
  const debut = Date.now();
  const { r, moteur, modele } = await ia(mealSystem(athlete, imgs.length ? lireVaisselle(b.vaisselle) : [], habitudes), parts, opts.sansCle, opts.seul);
  if (r.error) return { status: 422, body: { error: r.error, moteur } };
  const foods = (Array.isArray(r.foods) ? r.foods : []).map(food).filter(Boolean) as Json[];
  if (!foods.length) return { status: 422, body: { error: "L'IA n'a reconnu aucun aliment. Reprends la photo avec l'assiette entière, bien éclairée.", moteur } };
  return { status: 200, body: { dish: r.dish, confidence: r.confidence, portion_estimate: r.portion_estimate, notes: r.notes, foods, ...totals(foods), moteur, modele, ms: Date.now() - debut } };
}
