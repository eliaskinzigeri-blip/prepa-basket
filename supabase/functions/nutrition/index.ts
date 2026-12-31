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
import { analyser, ia, imagePart, type Json } from "./meal.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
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

/** Réponse de l'IA seule (idées de repas, frigo) : Groq, puis Gemini en secours. */
const gemini = async (system: string, parts: Json[]): Promise<Json> => (await ia(system, parts, geminiViaNoteFlow)).r;

/** Phrase de profil du mangeur, d'après son profil réel (âge, poids, taille). */
function athleteOf(p: Json | null): string {
  const age = p?.birth_date ? Math.floor((Date.now() - Date.parse(p.birth_date)) / 31557600000) : null;
  const bits = [Number(p?.weight_kg) > 0 ? `environ ${Math.round(Number(p.weight_kg))} kg` : "", Number(p?.height_cm) > 0 ? `${Math.round(Number(p.height_cm))} cm` : ""].filter(Boolean);
  return `Le mangeur est un garçon${age && age > 8 && age < 25 ? ` de ${age} ans` : " adolescent"}, basketteur, en pleine croissance${bits.length ? ` (${bits.join(", ")})` : ""}. Adapte les portions et les repères à sa taille et à son poids.`;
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
      case "analyze_meal": { const { status, body } = await analyser(b, await athlete(), { sansCle: geminiViaNoteFlow }); return json(body, status); }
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
