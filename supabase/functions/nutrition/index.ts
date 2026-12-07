// Nutrition : scan IA d'un plat, ingrédients du frigo, idées de repas (repris de l'app health-snap-macros)
// et menu de la cantine lu sur PRONOTE (le collège le publie chaque semaine en PDF dans « Informations & sondages »).
// IA : Groq (clé GROQ_API_KEY) avec Gemini (GEMINI_API_KEY) en secours parallèle après 10 s, sinon Gemini par le pont « prepa-bridge » de NoteFlow (sa clé reste dans les secrets de NoteFlow), ou avec une clé
// GEMINI_API_KEY propre à Prépa Basket si elle est un jour ajoutée. PRONOTE : la connexion déjà faite dans NoteFlow,
// par le même pont ; à défaut, un jeton pawnote (jamais le mot de passe).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.46.1";
import {
  AccountKind, SecurityError, createSessionHandle, finishLoginManually, loginCredentials, loginToken, news,
  securityCheckPIN, securitySave, securitySource,
} from "npm:pawnote@1.6.2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
type Json = Record<string, any>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Le connecteur PRONOTE n'est ouvert qu'à ces comptes (le collège de Naël).
const PRONOTE_USERS = (Deno.env.get("PRONOTE_USERS") ?? "35317032-515a-480e-87a4-6dae2aa6f448").split(",");
const PRONOTE_URL = Deno.env.get("PRONOTE_URL") ?? "https://0593196d.index-education.net/pronote/eleve.html";

// ---------- pont NoteFlow ----------
const BRIDGE = "https://ieagkscoaoutrvsgihat.supabase.co/functions/v1/prepa-bridge";
let userAuth = ""; // jeton de l'utilisateur de cette requête, transmis au pont qui le vérifie

async function bridge(body: Json, timeout = 60000): Promise<{ status: number; data: Json }> {
  const res = await fetch(BRIDGE, {
    method: "POST", headers: { Authorization: userAuth, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  }).catch(() => null);
  if (!res) return { status: 504, data: { error: "NoteFlow ne répond pas." } };
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

/** IA de NoteFlow : le texte devient la consigne, les images et PDF des fichiers joints. */
async function geminiViaNoteFlow(system: string, parts: Json[]): Promise<Json> {
  const prompt = parts.filter((p) => p.text).map((p) => p.text).join("\n\n");
  const files = parts.filter((p) => p.inlineData).map((p) => ({ mime: p.inlineData.mimeType, data: p.inlineData.data }));
  const { status, data } = await bridge({ action: "ai", system, prompt, files }, 130000);
  if (status === 401 || status === 403) throw new Error("NO_AI_KEY");
  if (status !== 200) throw new Error(data.error ?? "Service IA indisponible");
  const r = data.result;
  if (r && typeof r === "object" && !Array.isArray(r)) return r;
  throw new Error("Réponse illisible de l'IA");
}

// ---------- IA ----------
const MODELS = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"];

// Groq (API compatible OpenAI) : clé GROQ_API_KEY dans les secrets de la fonction. Modèle avec vision pour les photos.
const GROQ_MODELS = (Deno.env.get("GROQ_MODELS") ?? "qwen/qwen3.8-27b,meta-llama/llama-4-scout-17b-16e-instruct").split(",");

async function groq(key: string, system: string, parts: Json[]): Promise<Json> {
  if (parts.some((p) => p.inlineData && !String(p.inlineData.mimeType).startsWith("image/"))) throw new Error("Cette IA lit les photos, pas les PDF.");
  const content: Json[] = [];
  for (const p of parts) {
    if (p.text) content.push({ type: "text", text: p.text });
    else if (p.inlineData) content.push({ type: "image_url", image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } });
  }
  let last = "Service IA indisponible";
  for (const model of GROQ_MODELS) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model, temperature: 0.2, response_format: { type: "json_object" },
        messages: [{ role: "system", content: `${system}\nRéponds uniquement par un objet JSON valide.` }, { role: "user", content }],
      }),
      signal: AbortSignal.timeout(45000),
    }).catch(() => null);
    if (!res) continue;
    if (res.status === 429) throw new Error("Trop de demandes à l'IA, réessaie dans une minute.");
    if (res.status === 401 || res.status === 403) throw new Error("NO_AI_KEY");
    if (!res.ok) { const body = (await res.text().catch(() => "")).slice(0, 200); console.error("groq", model, res.status, body); last = `Groq ${model} ${res.status} ${body}`; continue; }
    const data = await res.json();
    const parsed = parseJson(data.choices?.[0]?.message?.content ?? "");
    if (parsed) return parsed;
    last = "Réponse illisible de l'IA";
  }
  throw new Error(last);
}

const HEDGE_MS = 10000;

/** IA : Groq d'abord (le plus rapide) ; s'il échoue ou ne répond pas en 10 s, Gemini part en parallèle et la première réponse réussie gagne. */
async function gemini(system: string, parts: Json[]): Promise<Json> {
  const groqKey = Deno.env.get("GROQ_API_KEY"), geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (!groqKey && !geminiKey) return await geminiViaNoteFlow(system, parts);
  if (!geminiKey) return await groq(groqKey!, system, parts);
  if (!groqKey) return await geminiDirect(geminiKey, system, parts);
  const viaGroq = () => groq(groqKey, system, parts);
  const viaGemini = () => geminiDirect(geminiKey, system, parts);
  const [first, second] = [viaGroq, viaGemini];
  return await new Promise<Json>((resolve, reject) => {
    const errors: unknown[] = [];
    let launched = false, settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ok = (r: Json) => { if (!settled) { settled = true; clearTimeout(timer); resolve(r); } };
    const ko = (e: unknown) => {
      errors.push(e);
      launchSecond(); // Groq a échoué avant les 10 s : Gemini part tout de suite
      if (errors.length >= 2 && !settled) { settled = true; clearTimeout(timer); reject(new Error(errors.map((e) => (e as Error)?.message ?? String(e)).join(" | "))); }
    };
    const launchSecond = () => { if (!launched) { launched = true; second().then(ok, ko); } };
    first().then(ok, ko);
    timer = setTimeout(launchSecond, HEDGE_MS);
  });
}

async function geminiDirect(key: string, system: string, parts: Json[]): Promise<Json> {
  let last = "Service IA indisponible";
  for (const model of MODELS) {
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
    if (res.status === 429) throw new Error("Trop de demandes à l'IA, réessaie dans une minute.");
    if (!res.ok) { const body = (await res.text().catch(() => "")).slice(0, 200); console.error("gemini", model, res.status, body); last = `Gemini ${model} ${res.status} ${body}`; continue; }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p: Json) => p.text ?? "").join("") ?? "";
    const parsed = parseJson(text);
    if (parsed) return parsed;
    last = "Réponse illisible de l'IA";
  }
  throw new Error(last);
}

function parseJson(raw: string): Json | null {
  const s = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "");
  try { return JSON.parse(s); } catch { /* on cherche l'objet */ }
  const m = s.match(/\{[\s\S]*\}/);
  try { return m ? JSON.parse(m[0]) : null; } catch { return null; }
}

/** data:image/jpeg;base64,… → partie Gemini. */
function imagePart(dataUrl: string): Json | null {
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(dataUrl ?? "");
  return m ? { inlineData: { mimeType: m[1], data: m[2] } } : null;
}

/** Phrase de profil du mangeur, d'après son profil réel (âge, poids, taille). */
function athleteOf(p: Json | null): string {
  const age = p?.birth_date ? Math.floor((Date.now() - Date.parse(p.birth_date)) / 31557600000) : null;
  const bits = [Number(p?.weight_kg) > 0 ? `environ ${Math.round(Number(p.weight_kg))} kg` : "", Number(p?.height_cm) > 0 ? `${Math.round(Number(p.height_cm))} cm` : ""].filter(Boolean);
  return `Le mangeur est un garçon${age && age > 8 && age < 25 ? ` de ${age} ans` : " adolescent"}, basketteur, en pleine croissance${bits.length ? ` (${bits.join(", ")})` : ""}. Adapte les portions et les repères à sa taille et à son poids.`;
}

// Consigne du scan, d'après la recherche du 10/11/2026 (rapport « Reconnaître et peser un plat en photo ») :
// - sur une photo seule, les LLM se trompent d'environ 25 à 35 % sur les calories et sous-estiment les grosses
//   portions (ACETADA 2025, Fridolfsson 2025) ;
// - le poids est le levier principal : avec les vrais grammes, l'erreur est à peu près divisée par deux (ODU 2025).
//   L'IA donne donc pour chaque aliment des GRAMMES et ses valeurs POUR 100 g (CIQUAL) ; les macros = grammes × valeurs,
//   et le joueur peut corriger les grammes ;
// - le contexte (heure du repas, lieu) réduit l'erreur (ACETADA) ; décomposer le plat et ajouter l'huile, le beurre
//   et les sauces cachés améliore les grammes (Open-KNEAD 2026) ; les assiettes et couverts servent d'échelle.
const mealSystem = (ATHLETE: string) => `Tu es diététicien et tu estimes ce que contient un repas en photo (et/ou décrit), aliment par aliment.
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
2. Prends une échelle : assiette plate standard ≈ 26 cm de diamètre, assiette creuse ≈ 22 cm, plateau de cantine ≈ 46 × 32 cm,
   fourchette ≈ 19 cm, cuillère à soupe ≈ 15 ml, verre ≈ 20 cl, pot de yaourt 125 g, tranche de pain de mie ≈ 25 g, baguette entière ≈ 250 g.
   S'il y a plusieurs photos du plat, ce sont des angles du MÊME repas : utilise la vue de biais pour l'épaisseur, ne compte rien deux fois.
3. Estime la surface et l'épaisseur de chaque aliment, donc son volume, puis son poids avec sa densité (aliment cuit, tel que servi).
   COMPTE les unités (nombre de nuggets, de tranches, de morceaux, de pâtes en tas…) au lieu de deviner une masse globale, puis multiplie
   par les repères ci-dessous. Vu de dessus, une photo aplatit les épaisseurs : un tas de riz, de pâtes ou de purée est plus épais qu'il ne paraît.
   Les modèles sous-estiment souvent les grosses assiettes : vérifie que le poids est cohérent avec une assiette d'ado affamé.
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
   CONTRÔLE : un plat complet pour un ado de cet âge pèse en général 350-600 g (plus s'il est grand et lourd) de solide. Si ta somme est sous 250 g pour une assiette bien remplie,
   tu sous-estimes : revois chaque aliment à la hausse. Les liquides sont en ml.
4. Pour chaque aliment, donne ses valeurs pour 100 g telles que dans la table CIQUAL de l'ANSES (aliment cuit si cuit).
   Ne calcule pas les totaux, ils sont calculés à partir des grammes.

Réponds STRICTEMENT en JSON :
{"reperes":"une phrase : l'échelle utilisée et ce que tu as compté (ex. « assiette 26 cm, 8 nuggets, 1 louche de riz »)","dish":"nom du plat en français","confidence":"low|medium|high","portion_estimate":"poids total et repère, ex. « environ 450 g, assiette bien remplie »",
 "foods":[{"name":"aliment précis (ex. « pâtes cuites », « huile d'olive »)","grams":<poids en g, ou ml pour une boisson>,"unit":"g|ml",
   "per100":{"kcal":<n>,"protein_g":<n>,"carbs_g":<n>,"fat_g":<n>},"hidden":<true si invisible mais probable>}],
 "notes":"une remarque courte et bienveillante : ce qui est incertain (ex. quantité d'huile) ou ce qui manque pour bien récupérer"}
confidence = high si les quantités sont données ou si tout est visible avec une échelle claire, low si l'assiette est coupée, floue ou cachée.
Si l'entrée ne montre pas de nourriture : {"error":"Aucun plat détecté sur la photo."}.`;

const n = (x: unknown) => { const v = Number(x); return Number.isFinite(v) && v >= 0 ? v : 0; };

/** Aliment de l'IA → grammes + valeurs pour 100 g → calories et macros (cohérents avec les grammes). */
function food(f: Json): Json | null {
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

function totals(foods: Json[]) {
  const sum = (k: string) => Math.round(foods.reduce((s, f) => s + (Number(f[k]) || 0), 0) * 10) / 10;
  return { calories: Math.round(sum("calories")), protein_g: sum("protein_g"), carbs_g: sum("carbs_g"), fat_g: sum("fat_g") };
}

const PLACES: Record<string, string> = { cantine: "à la cantine du collège (France)", maison: "à la maison, fait maison (France)", dehors: "à l'extérieur (restaurant, snack, boulangerie)" };

async function analyzeMeal(b: Json, athlete: string) {
  // Jusqu'à 3 photos du même repas (ex. vue de dessus + vue de biais) ; « image » seule reste acceptée.
  const imgs = (Array.isArray(b.images) ? b.images : [b.image]).slice(0, 3).map(imagePart).filter(Boolean) as Json[];
  const desc = String(b.description ?? "").slice(0, 1500).trim();
  if (!imgs.length && desc.length < 3) return json({ error: "Prends une photo ou décris ton plat." }, 400);
  const what = imgs.length > 1 ? `ces ${imgs.length} images du MÊME repas (photos du plat, ou capture de la recette suivie)` : imgs.length ? "ce repas en photo" : `ce repas décrit : « ${desc} »`;
  const context = [
    b.meal ? `Repas : ${String(b.meal).slice(0, 40)}` : "",
    b.taken_at ? `Pris le ${String(b.taken_at).slice(0, 40)}` : "",
    PLACES[b.place] ? `Lieu : ${PLACES[b.place]}` : "",
    imgs.length && desc ? `Précisions du mangeur (recette ou quantités : à respecter exactement) : ${desc}` : "",
  ].filter(Boolean).join("\n");
  const parts: Json[] = [{ text: `Analyse ${what}.${context ? "\n" + context : ""}` }, ...imgs];
  const r = await gemini(mealSystem(athlete), parts);
  if (r.error) return json({ error: r.error }, 422);
  const foods = (Array.isArray(r.foods) ? r.foods : []).map(food).filter(Boolean) as Json[];
  if (!foods.length) return json({ error: "L'IA n'a reconnu aucun aliment. Reprends la photo avec l'assiette entière, bien éclairée." }, 422);
  return json({ dish: r.dish, confidence: r.confidence, portion_estimate: r.portion_estimate, notes: r.notes, foods, ...totals(foods) });
}

const FRIDGE_SYSTEM = `Tu es un assistant culinaire. À partir d'une photo d'un frigo ou d'un placard, ou d'un texte libre, liste les ingrédients alimentaires identifiables.
Réponds STRICTEMENT en JSON : {"ingredients":[{"name":"ingrédient en français","emoji":"un emoji"}]}
N'invente jamais un ingrédient non visible ou non mentionné. 20 au maximum.`;

async function analyzeFridge(b: Json) {
  const img = imagePart(b.image);
  const text = String(b.text ?? "").slice(0, 500).trim();
  if (!img && text.length < 2) return json({ error: "Prends une photo ou écris tes ingrédients." }, 400);
  const parts: Json[] = [{ text: img ? "Liste les aliments visibles." : `Structure cette liste : « ${text} »` }];
  if (img) parts.push(img);
  return json(await gemini(FRIDGE_SYSTEM, parts));
}

const MEAL_LABEL: Record<string, string> = { "petit-dej": "un petit-déjeuner", dejeuner: "un déjeuner", gouter: "un goûter", diner: "un dîner", collation: "une collation de récupération après l'entraînement" };
const DAY_LABEL: Record<string, string> = { repos: "jour de repos", entrainement: "jour d'entraînement", match: "jour de match" };

async function suggest(b: Json, ATHLETE: string) {
  const mealType = MEAL_LABEL[b.mealType] ? b.mealType : "diner";
  const count = Math.min(4, Math.max(1, Number(b.count) || 3));
  const t = b.target ?? {};
  const taste = b.taste === "sweet" ? "Les plats doivent être SUCRÉS." : b.taste === "savory" ? "Les plats doivent être SALÉS." : "Sucré ou salé, au choix.";
  const ingredients = (Array.isArray(b.ingredients) ? b.ingredients : []).map((i: unknown) => String(i).slice(0, 60)).slice(0, 30);
  const cantine = (Array.isArray(b.cantine) ? b.cantine : []).map((i: unknown) => String(i).slice(0, 80)).slice(0, 10);
  const system = `Tu es un nutritionniste du sport français, spécialiste des jeunes. Propose ${count} idée(s) de plat concrètes, réalistes, faisables par un collégien ou ses parents, pour ${MEAL_LABEL[mealType]}.
${ATHLETE} Aujourd'hui : ${DAY_LABEL[b.dayType] ?? "journée normale"}.
${taste}
Cible approximative pour ce repas : ~${Math.round(t.calories ?? 700)} kcal, ~${Math.round(t.protein_g ?? 25)} g de protéines, ~${Math.round(t.carbs_g ?? 90)} g de glucides.
${cantine.length ? `À midi, il a mangé à la cantine : ${cantine.join(", ")}. Varie : évite de reproposer les mêmes aliments, complète ce qui manquait.\n` : ""}${b.prefs ? `Préférences : ${String(b.prefs).slice(0, 300)}\n` : ""}${ingredients.length ? `Ingrédients disponibles (privilégie-les très fortement) : ${ingredients.join(", ")}\n` : ""}Aliments simples, pas de compléments alimentaires, pas de boisson énergétique.
Réponds STRICTEMENT en JSON :
{"suggestions":[{"dish":"nom","emoji":"emoji","ingredients":["ingrédient + quantité"],"have":["ingrédients fournis déjà présents"],"missing":["ingrédients manquants"],
"portion_estimate":"portion","calories":<kcal>,"protein_g":<g>,"carbs_g":<g>,"fat_g":<g>,"prep_min":<minutes>,"why":"1 phrase : pourquoi ce plat aide aujourd'hui","recipe":"3 à 5 étapes courtes séparées par ' · '"}]}
Ne mets jamais dans "have" un ingrédient non fourni.`;
  return json(await gemini(system, [{ text: "Propose-moi des plats maintenant." }]));
}

// ---------- PRONOTE ----------
type Link = { url: string; username: string; token: string; device_uuid: string };

async function connectPronote(admin: any, userId: string, b: Json) {
  const username = String(b.username ?? "").trim(), password = String(b.password ?? "");
  if (!username || !password) return json({ error: "Identifiant et mot de passe PRONOTE requis." }, 400);
  const deviceUUID = crypto.randomUUID();
  const session = createSessionHandle();
  let refresh;
  try {
    refresh = await loginCredentials(session, { url: PRONOTE_URL, kind: AccountKind.STUDENT, username, password, deviceUUID });
  } catch (e) {
    if (!(e instanceof SecurityError)) return json({ error: pronoteError(e) }, 400);
    const h = e.handle;
    if (h.shouldCustomPassword) return json({ error: "PRONOTE demande de changer ton mot de passe : fais-le d'abord sur PRONOTE." }, 400);
    const pin = String(b.pin ?? "").trim();
    if (h.shouldEnterPIN && !pin) return json({ needPin: true });
    try {
      if (h.shouldEnterPIN && !(await securityCheckPIN(session, pin))) return json({ needPin: true, error: "Code PIN incorrect." });
      if (h.shouldEnterSource) await securitySource(session, "Prepa Basket");
      await securitySave(session, h, { pin: pin || undefined, deviceName: "Prepa Basket" });
      refresh = await finishLoginManually(session, h.context.authentication, h.context.identity, h.context.initialUsername);
    } catch (e2) {
      return json({ error: pronoteError(e2) }, 400);
    }
  }
  await admin.from("pronote_links").upsert({
    user_id: userId, url: refresh.url, username: refresh.username,
    token: JSON.stringify({ token: refresh.token, nav: refresh.navigatorIdentifier }), device_uuid: deviceUUID, updated_at: new Date().toISOString(),
  });
  return json({ ok: true });
}

function pronoteError(e: unknown): string {
  const name = (e as Error)?.constructor?.name ?? "";
  if (name === "BadCredentialsError") return "Identifiant ou mot de passe PRONOTE incorrect.";
  if (name === "SuspendedIPError" || name === "RateLimitedError") return "PRONOTE bloque temporairement les connexions : réessaie plus tard.";
  return `PRONOTE ne répond pas (${(e as Error)?.message ?? "erreur"}).`;
}

/** Session ouverte avec le jeton enregistré ; le nouveau jeton remplace l'ancien (ils ne servent qu'une fois). */
async function openSession(admin: any, userId: string) {
  const { data: link } = await admin.from("pronote_links").select("*").eq("user_id", userId).maybeSingle() as { data: Link | null };
  if (!link) return null;
  const saved = JSON.parse(link.token);
  const session = createSessionHandle();
  const refresh = await loginToken(session, {
    url: link.url, kind: AccountKind.STUDENT, username: link.username, token: saved.token, deviceUUID: link.device_uuid, navigatorIdentifier: saved.nav,
  });
  await admin.from("pronote_links").update({
    token: JSON.stringify({ token: refresh.token, nav: refresh.navigatorIdentifier }), updated_at: new Date().toISOString(),
  }).eq("user_id", userId);
  return session;
}

const mondayOf = (d: string) => {
  const t = new Date(d + "T12:00:00Z");
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
};

const MENU_SYSTEM = `Tu lis le menu hebdomadaire d'une cantine de collège français (document PDF ou image : un tableau avec les jours en colonnes et les catégories en lignes : entrées, plat, accompagnements, produits laitiers, desserts).
Recopie fidèlement, sans rien inventer, en corrigeant seulement la casse (Majuscule au début). Les jours sans repas (ex. mercredi) sont absents.
Réponds STRICTEMENT en JSON :
{"week_start":"AAAA-MM-JJ (le lundi)","days":[{"date":"AAAA-MM-JJ","entree":["…"],"plat":["…"],"accompagnement":["…"],"laitage":["…"],"dessert":["…"]}]}`;

/** Lit le PDF du menu et l'enregistre ; renvoie la semaine trouvée. */
async function readMenu(admin: any, userId: string, title: string, file: { mime: string; data: string }) {
  const parsed = await gemini(MENU_SYSTEM, [{ text: `Titre du message : « ${title} ».` }, { inlineData: { mimeType: file.mime, data: file.data } }]);
  const days = Array.isArray(parsed.days) ? parsed.days.filter((d: Json) => /^\d{4}-\d{2}-\d{2}$/.test(d.date)) : [];
  if (!days.length) return null;
  const ws = mondayOf(days[0].date);
  await admin.from("school_menus").upsert({ user_id: userId, week_start: ws, days, source_title: title, fetched_at: new Date().toISOString() });
  return { ws, days };
}

/** Menu par la connexion PRONOTE de NoteFlow. null : NoteFlow ne peut pas (pas encore en ligne, pas relié). */
async function menuFromNoteFlow(admin: any, userId: string, week: string) {
  const { data: known } = await admin.from("school_menus").select("source_title").eq("user_id", userId);
  const { status, data } = await bridge({ action: "menu" });
  if (data.unavailable) return json({ week_start: week, days: [], error: "La lecture du menu par NoteFlow n'est pas encore en ligne." });
  if (status !== 200) return null;
  const done = new Set((known ?? []).map((k: Json) => k.source_title));
  for (const item of (data.items ?? []) as Json[]) {
    if (done.has(item.title) && item.title) continue;
    const file = item.files?.[0];
    if (!file) continue;
    const r = await readMenu(admin, userId, item.title, file);
    if (r?.ws === week) return json({ week_start: week, days: r.days, title: item.title });
  }
  const { data: saved } = await admin.from("school_menus").select("*").eq("user_id", userId).eq("week_start", week).maybeSingle();
  if (saved) return json({ week_start: week, days: saved.days, title: saved.source_title });
  return json({ week_start: week, days: [], error: "Pas encore de menu publié sur PRONOTE pour cette semaine." });
}

async function menu(admin: any, userId: string, date: string, force: boolean) {
  const week = mondayOf(date);
  if (!force) {
    const { data } = await admin.from("school_menus").select("*").eq("user_id", userId).eq("week_start", week).maybeSingle();
    if (data) return json({ week_start: week, days: data.days, title: data.source_title, cached: true });
  }
  const viaNoteFlow = await menuFromNoteFlow(admin, userId, week);
  if (viaNoteFlow) return viaNoteFlow;
  const session = await openSession(admin, userId).catch((e) => { throw new Error(pronoteError(e)); });
  if (!session) return json({ error: "PRONOTE n'est pas connecté.", needLink: true }, 409);
  const feed = await news(session);
  const items = feed.items
    .filter((i: Json) => /menu/i.test(i.title ?? "") && (i.attachments ?? []).some((a: Json) => /\.(pdf|jpe?g|png)$/i.test(a.name)))
    .sort((a: Json, b: Json) => +new Date(b.startDate ?? b.creationDate) - +new Date(a.startDate ?? a.creationDate));
  // Le menu de la semaine voulue est en général le plus récent publié au plus tard ce lundi-là (+ 3 jours de marge).
  const limit = +new Date(week + "T00:00:00Z") + 3 * 864e5;
  const ordered = [...items.filter((i: Json) => +new Date(i.startDate ?? i.creationDate) <= limit), ...items].slice(0, 3);
  for (const item of ordered) {
    const att = item.attachments.find((a: Json) => /\.(pdf|jpe?g|png)$/i.test(a.name));
    const file = await fetch(att.url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!file?.ok) continue;
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf.length > 15e6) continue;
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const mime = /\.pdf$/i.test(att.name) ? "application/pdf" : /\.png$/i.test(att.name) ? "image/png" : "image/jpeg";
    const r = await readMenu(admin, userId, item.title, { mime, data: btoa(bin) });
    if (r?.ws === week) return json({ week_start: week, days: r.days, title: item.title });
  }
  return json({ week_start: week, days: [], error: "Pas encore de menu publié sur PRONOTE pour cette semaine." });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: "Connecte-toi d'abord." }, 401);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const b = await req.json().catch(() => ({}));
  userAuth = auth;
  const athlete = async () => athleteOf((await admin.from("profiles").select("birth_date, height_cm, weight_kg").eq("id", user.id).maybeSingle()).data);

  try {
    switch (b.action) {
      case "analyze_meal": return await analyzeMeal(b, await athlete());
      case "analyze_fridge": return await analyzeFridge(b);
      case "suggest": return await suggest(b, await athlete());
    }
    if (!PRONOTE_USERS.includes(user.id)) return json({ error: "PRONOTE n'est pas disponible pour ce compte." }, 403);
    switch (b.action) {
      case "pronote_status": {
        const nf = await bridge({ action: "status" }, 15000);
        if (nf.status === 200 && nf.data.linked) return json({ allowed: true, linked: true, via: "noteflow" });
        const { data } = await admin.from("pronote_links").select("username, updated_at").eq("user_id", user.id).maybeSingle();
        return json({ allowed: true, linked: !!data, username: data?.username ?? null, updated_at: data?.updated_at ?? null });
      }
      case "pronote_connect": return await connectPronote(admin, user.id, b);
      case "pronote_disconnect":
        await admin.from("pronote_links").delete().eq("user_id", user.id);
        await admin.from("school_menus").delete().eq("user_id", user.id);
        return json({ ok: true });
      case "menu": return await menu(admin, user.id, /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : new Date().toISOString().slice(0, 10), !!b.force);
    }
    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    const msg = (e as Error).message;
    if (msg === "NO_AI_KEY") return json({ error: "L'IA n'est pas encore configurée (clé GROQ_API_KEY manquante).", noAiKey: true }, 503);
    return json({ error: msg }, 502);
  }
});
