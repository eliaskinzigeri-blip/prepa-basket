// Pont NoteFlow → Prépa Basket (déployé dans le projet Supabase de NoteFlow).
// Prépa Basket profite de ce que NoteFlow a déjà, sans rien recopier :
// - l'IA : la demande passe par « noteflow-ai », la clé GEMINI_API_KEY reste dans les secrets de NoteFlow ;
// - PRONOTE : la connexion déjà enregistrée dans NoteFlow (mot de passe chiffré, appareil « NoteFlow » reconnu),
//   lue par l'API NoteFlow avec le même jeton à usage unique que les relevés de notes.
// - les notifications : le Firebase de NoteFlow (compte de service FIREBASE_SERVICE_ACCOUNT) envoie les rappels de
//   Prépa Basket à ses propres appareils ; la demande est signée par la fonction « push » de Prépa Basket (ECDSA P-256,
//   clé publique lue dans Prépa Basket), aucun secret n'est partagé.
// Seul le compte Prépa Basket de Naël y a accès, relié à son compte NoteFlow.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const PREPA_URL = "https://emlwxdeugtzmbhlixgbb.supabase.co";
const PREPA_KEY = "sb_publishable_ww0baVHEdD3kCG84x7sbJg_RU8DCeov"; // clé publique par conception
// Compte Prépa Basket → compte NoteFlow
const LINKS: Record<string, string> = { "35317032-515a-480e-87a4-6dae2aa6f448": "3811e351-d91e-4ec2-8e09-c1f8a9a551d1" };
const API = "https://noteflow-silk-kappa.vercel.app";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// ---------- notifications de Prépa Basket ----------
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
let pubKey: CryptoKey | null = null;
let bearer: { token: string; exp: number } | null = null;

async function prepaKey(): Promise<CryptoKey | null> {
  if (pubKey) return pubKey;
  const res = await fetch(`${PREPA_URL}/rest/v1/push_signing_key?select=public_jwk&id=eq.1`, { headers: { apikey: PREPA_KEY } }).catch(() => null);
  const jwk = res?.ok ? (await res.json().catch(() => []))?.[0]?.public_jwk : null;
  if (!jwk) return null;
  pubKey = await crypto.subtle.importKey("jwk", { ...jwk, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  return pubKey;
}

async function accessToken(sa: { client_email: string; private_key: string }): Promise<string> {
  if (bearer && bearer.exp > Date.now() + 60_000) return bearer.token;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  })}`;
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(sig)}` }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("OAuth Google refusé");
  bearer = { token: data.access_token, exp: Date.now() + 3500_000 };
  return data.access_token;
}

async function prepaPush(req: Request): Promise<Response> {
  const ts = Number(req.headers.get("x-prepa-ts"));
  const raw = await req.text();
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 120_000) return json({ error: "Demande expirée." }, 401);
  const key = await prepaKey();
  const sig = Uint8Array.from(atob(req.headers.get("x-prepa-sig") ?? ""), (c) => c.charCodeAt(0));
  const ok = key && await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, new TextEncoder().encode(`${ts}.${raw}`)).catch(() => false);
  if (!ok) return json({ error: "Signature invalide." }, 401);
  const body = JSON.parse(raw);
  if (body.action === "wake") return await wakeTimes(body);
  const sa = JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT") ?? "null");
  if (!sa) return json({ error: "Firebase n'est pas configuré dans NoteFlow." }, 503);
  const token = await accessToken(sa);
  const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);
  let sent = 0;
  const invalid: string[] = [];
  for (const m of (Array.isArray(body.messages) ? body.messages : []).slice(0, 200)) {
    // Liens vers Prépa Basket seulement
    const url = clip(m.data?.url, 200);
    const data = { title: clip(m.data?.title, 80), body: clip(m.data?.body, 240), url: url.startsWith("/") ? url : "/", tag: clip(m.data?.tag, 60) };
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { token: clip(m.token, 4096), data, webpush: { headers: { Urgency: "high", TTL: "3600" } } } }),
    });
    if (res.ok) { sent++; continue; }
    const err = await res.text();
    console.error(`FCM Prépa Basket ${res.status} : ${err.slice(0, 200)}`);
    if (/UNREGISTERED|not a valid FCM registration token/i.test(err)) invalid.push(m.token);
  }
  return json({ sent, invalid });
}

const PARIS = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const nextDay = (d: string) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };

/** Heures de la routine NoteFlow d'un jour (heure de Paris, en minutes) : lever (première étape entre 4 h et 11 h),
 *  coucher (étape « Coucher » du soir) et lever du lendemain. */
async function routineTimes(nf: string, day: string): Promise<{ wake?: number; bed?: number; nextWake?: number }> {
  const next = nextDay(day);
  const { data } = await db.from("noteflow_nav_alerts").select("at, title").eq("user_id", nf).eq("kind", "routine")
    .gte("at", `${day}T00:00:00+02:00`).lte("at", `${next}T12:00:00+01:00`).order("at").limit(80);
  const out: { wake?: number; bed?: number; nextWake?: number } = {};
  for (const r of data ?? []) {
    const p = Object.fromEntries(PARIS.formatToParts(new Date(r.at)).map((x) => [x.type, x.value]));
    const d = `${p.year}-${p.month}-${p.day}`, min = Number(p.hour) * 60 + Number(p.minute);
    const morning = min >= 240 && min <= 660;
    if (d === day && morning && out.wake == null) out.wake = min;
    if (d === day && /coucher/i.test(r.title ?? "") && min >= 18 * 60) out.bed = min;
    if (d === next && morning && out.nextWake == null) out.nextWake = min;
  }
  return out;
}

/** Lever du jour pour plusieurs comptes (rappel du matin). */
async function wakeTimes(body: { day?: string; users?: string[] }): Promise<Response> {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(body.day ?? "") ? body.day! : new Date().toISOString().slice(0, 10);
  const out: Record<string, number> = {};
  for (const prepaId of (body.users ?? []).slice(0, 50)) {
    const nf = LINKS[prepaId];
    if (!nf) continue;
    const t = await routineTimes(nf, day);
    if (t.wake != null) out[prepaId] = t.wake;
  }
  return json({ day, wake: out });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  if (req.headers.get("x-prepa-sig")) return await prepaPush(req);
  // Jeton d'un utilisateur de Prépa Basket, vérifié par l'authentification de Prépa Basket
  const who = await fetch(`${PREPA_URL}/auth/v1/user`, {
    headers: { apikey: PREPA_KEY, Authorization: req.headers.get("Authorization") ?? "" },
  }).catch(() => null);
  const prepaId = who?.ok ? (await who.json().catch(() => ({})))?.id : null;
  if (!prepaId) return json({ error: "Connexion requise." }, 401);
  const userId = LINKS[prepaId];
  if (!userId) return json({ error: "Ce compte n'est pas relié à NoteFlow." }, 403);
  const body = await req.json().catch(() => ({}));

  // Même limite que les élèves de NoteFlow : le quota Gemini est partagé
  const allowed = async (max: number) => {
    const { data, error } = await db.rpc("noteflow_ai_allow", { p_user: userId, p_max: max, p_window: "1 hour" });
    return error ? true : data !== false;
  };

  if (body.action === "ai") {
    if (!(await allowed(100))) return json({ error: "Trop de demandes à l'IA. Réessaie dans un moment." }, 429);
    const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/noteflow-ai`, {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "json", system: String(body.system ?? ""), prompt: String(body.prompt ?? ""),
        files: Array.isArray(body.files) ? body.files.slice(0, 4) : [], effort: "low",
      }),
    });
    return new Response(await res.text(), { status: res.status, headers: { "Content-Type": "application/json" } });
  }

  const { data: a } = await db.from("noteflow_pronote_accounts")
    .select("url, username, password_enc, client_identifier").eq("user_id", userId).maybeSingle();
  if (body.action === "status") return json({ linked: !!a });
  // Coucher du soir et lever du lendemain prévus par la routine (écran Sommeil de Prépa Basket)
  if (body.action === "routine_times") {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(body.day ?? "") ? body.day : new Date().toISOString().slice(0, 10);
    return json({ day, ...(await routineTimes(userId, day)) });
  }
  if (body.action === "menu") {
    if (!a) return json({ error: "PRONOTE n'est pas connecté dans NoteFlow.", needLink: true }, 409);
    const { data: n, error } = await db.from("noteflow_cron_nonces").insert({ user_id: userId }).select("nonce").single();
    if (error) return json({ error: "NoteFlow ne répond pas." }, 502);
    const res = await fetch(`${API}/api/internal/menu`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nonce: n.nonce, userId, account: a, known: Array.isArray(body.known) ? body.known.slice(0, 50) : [] }),
      signal: AbortSignal.timeout(55_000),
    }).catch(() => null);
    if (!res) return json({ error: "NoteFlow met trop de temps à répondre." }, 504);
    if (res.status === 404 || res.status === 405) return json({ error: "La lecture des menus n'est pas encore en ligne sur NoteFlow.", unavailable: true }, 501);
    const r = await res.json().catch(() => ({}));
    if (!res.ok) return json({ error: r.error || r.detail || `NoteFlow : erreur ${res.status}` }, 502);
    if (r.clientIdentifier && r.clientIdentifier !== a.client_identifier) {
      await db.from("noteflow_pronote_accounts").update({ client_identifier: r.clientIdentifier }).eq("user_id", userId);
    }
    return json({ items: r.items ?? [] });
  }
  return json({ error: "Action inconnue" }, 400);
});
