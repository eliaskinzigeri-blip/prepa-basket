// Rappels par notification, lancés toutes les 15 minutes par pg_cron.
// Les messages partent par le Firebase de NoteFlow : le pont « prepa-bridge » (projet NoteFlow) garde la clé du
// compte de service. Chaque demande est signée (ECDSA P-256) ; la clé privée est générée ici et ne quitte jamais
// app_secrets, la clé publique est lisible dans push_signing_key pour que le pont la vérifie.
// Heure du réveil : la première étape du matin de la routine NoteFlow (demandée au pont) ; sans routine ce jour-là
// (week-end, vacances), l'heure de lever habituelle des jours libres du journal de sommeil, sinon 10 h 30.
// Rappels : VFC du matin ou « note ta nuit », séance dans 30 min avec la forme du jour,
// heure de coucher la veille des jours de cours, match. Chaque rappel n'est envoyé qu'une fois (push_log).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.46.1";

type Json = Record<string, any>;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const BRIDGE = "https://ieagkscoaoutrvsgihat.supabase.co/functions/v1/prepa-bridge";
// Appelée aussi par l'app (test, heures de la routine) : en-têtes CORS
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Vacances scolaires (même table que src/data/catalog.ts)
const HOLIDAYS: Record<string, [string, string][]> = {
  A: [["2026-10-17", "2026-11-02"], ["2026-12-19", "2027-01-04"], ["2027-02-13", "2027-03-01"], ["2027-04-10", "2027-04-26"], ["2027-05-07", "2027-05-08"], ["2027-07-03", "2027-09-01"]],
  B: [["2026-10-17", "2026-11-02"], ["2026-12-19", "2027-01-04"], ["2027-02-20", "2027-03-08"], ["2027-04-17", "2027-05-03"], ["2027-05-07", "2027-05-08"], ["2027-07-03", "2027-09-01"]],
  C: [["2026-10-17", "2026-11-02"], ["2026-12-19", "2027-01-04"], ["2027-02-06", "2027-02-22"], ["2027-04-03", "2027-04-19"], ["2027-05-07", "2027-05-08"], ["2027-07-03", "2027-09-01"]],
};
const HEAVY = new Set(["detente", "muscle", "vitesse", "explosivite", "force", "appuis", "endurance"]);

// ---------- dates (heure de Paris) ----------
function parisNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
const addDays = (d: string, n: number) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const weekday = (d: string) => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
const schoolDay = (d: string, zone: string | null) => weekday(d) < 5 && !(zone && HOLIDAYS[zone]?.some(([a, b]) => d >= a && d < b));
const clock = (m: number) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${Math.floor(x / 60)} h ${String(x % 60).padStart(2, "0")}`; };
const parisDay = (ts: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(ts));
const due = (target: number, now: number) => now >= target && now < target + 15; // passage toutes les 15 min

// ---------- forme du jour (même règles que src/lib/sleep.ts : zone normale 30 j ± 0,5 ET, tendance 7 j, forte baisse < −1 ET) ----------
function hrvStatus(points: { value: number; measured_at: string }[], day: string) {
  // Une valeur par jour (la première, celle du réveil), en ln(RMSSD)
  const days = new Map<string, number>();
  for (const p of points.filter((x) => x.value > 0).sort((a, b) => a.measured_at.localeCompare(b.measured_at))) {
    const d = parisDay(p.measured_at);
    if (!days.has(d)) days.set(d, Math.log(p.value));
  }
  const t = days.get(day);
  if (t == null) return null;
  const prior = [...days].filter(([d]) => d < day && d >= addDays(day, -30));
  const older = prior.filter(([d]) => d <= addDays(day, -7));
  const base = (older.length >= 14 ? older : prior).map(([, v]) => v);
  if (base.length < 7) return null;
  const m = base.reduce((a, b) => a + b, 0) / base.length;
  const sd = Math.max(0.03, Math.sqrt(base.reduce((n, x) => n + (x - m) ** 2, 0) / (base.length - 1)));
  const week = [...days].filter(([d]) => d <= day && d > addDays(day, -7)).map(([, v]) => v);
  const w = week.reduce((a, b) => a + b, 0) / week.length;
  return { drop: t < m - sd, trendLow: week.length >= 3 && w < m - 0.5 * sd };
}
function readiness(day: string, logs: Json[], hrv: Json[]): "vert" | "orange" | "rouge" | null {
  const night = logs.find((l) => l.date === day);
  const h = hrvStatus(hrv, day), hy = hrvStatus(hrv, addDays(day, -1));
  if (!night && !h) return null;
  const dur = night ? night.wake_min - night.bed_min : null;
  const poor = !!night && ((dur ?? 0) < 480 || (night.quality ?? 3) <= 2);
  if ((dur != null && dur < 390) || (h?.drop && (h.trendLow || hy?.drop || poor))) return "rouge";
  if ((dur != null && dur < 480) || (night && (night.quality ?? 3) <= 2) || h?.drop || h?.trendLow) return "orange";
  return "vert";
}

// ---------- signature ----------
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
async function signingKey(): Promise<CryptoKey> {
  const { data } = await db.from("app_secrets").select("value").eq("key", "push_ecdsa_private").maybeSingle();
  if (data) return await crypto.subtle.importKey("jwk", JSON.parse(data.value), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const priv = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
  await db.from("app_secrets").insert({ key: "push_ecdsa_private", value: JSON.stringify(priv) });
  await db.from("push_signing_key").upsert({ id: 1, public_jwk: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y } });
  return pair.privateKey;
}

/** Demande signée au pont NoteFlow. */
async function bridgeCall(payload: Json): Promise<{ status: number; r: Json }> {
  const body = JSON.stringify(payload);
  const ts = String(Date.now());
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await signingKey(), new TextEncoder().encode(`${ts}.${body}`));
  const res = await fetch(BRIDGE, { method: "POST", headers: { "Content-Type": "application/json", "x-prepa-ts": ts, "x-prepa-sig": b64(sig) }, body, signal: AbortSignal.timeout(25_000) }).catch(() => null);
  return { status: res?.status ?? 0, r: res ? await res.json().catch(() => ({})) : { error: "pont injoignable" } };
}

async function deliver(messages: { token: string; data: Record<string, string> }[]) {
  if (!messages.length) return { sent: 0 };
  const { status, r } = await bridgeCall({ action: "push", messages });
  const res = { status };
  // Jetons périmés (application supprimée, notifications coupées) : on les oublie
  if (Array.isArray(r.invalid) && r.invalid.length) await db.from("push_tokens").delete().in("token", r.invalid);
  return { status: res.status, ...r };
}

/** Rappels dus maintenant pour un joueur. */
function dueMessages(p: Json, day: string, now: number, events: Json[], logs: Json[], hrv: Json[], routineWake: number | undefined, freeLogs: Json[]) {
  const out: { kind: string; ref: string; title: string; body: string; url: string }[] = [];
  const planned = events.filter((e) => e.date === day && e.status === "planned");
  const sessions = planned.filter((e) => ["workout", "basket", "test"].includes(e.type) && e.start_min != null);
  const heavyToday = planned.find((e) => e.type === "test" || (e.type === "workout" && e.payload?.template !== "recup"));
  const school = schoolDay(day, p.vacation_zone);
  // Réveil : routine NoteFlow du jour, sinon lever habituel des jours libres (au moins 2 nuits notées), sinon défaut
  const freeWakes = freeLogs.map((l) => l.wake_min).sort((a, b) => a - b);
  const usualFree = freeWakes.length >= 2 ? freeWakes[Math.floor(freeWakes.length / 2)] : null;
  const wake = routineWake ?? (school ? p.wake_school_min ?? 420 : usualFree ?? 630);
  const loggedNight = logs.some((l) => l.date === day);
  const hrvToday = hrv.some((h) => parisDay(h.measured_at) === day);

  // Matin : VFC avant de se lever (chaque jour : la zone normale se construit avec une mesure par matin),
  // sinon « note ta nuit » 20 min après le réveil
  if (p.notif_morning !== false) {
    if (!hrvToday && due(wake, now)) {
      out.push({ kind: "morning", ref: day, title: "Avant de te lever : mesure ta VFC", body: heavyToday
        ? `3 min allongé avec ta ceinture cardio. « ${heavyToday.title} » s'adaptera à ta forme. Puis note ta nuit.`
        : "3 min allongé avec ta ceinture cardio, toujours dans la même position. Puis note ta nuit.", url: "/test/fc-repos?court=1" });
    } else if (!loggedNight && due(wake + 20, now)) {
      out.push({ kind: "morning", ref: day, title: "Bien dormi ?", body: "Note ta nuit en 10 secondes : heure du coucher, du lever, et une note.", url: "/" });
    }
  }

  // Séance dans 30 min, avec la forme du jour
  if (p.notif_session !== false) {
    const level = readiness(day, logs, hrv);
    for (const e of sessions) {
      if (!due(e.start_min - 30, now)) continue;
      const heavy = e.type === "test" || (e.type === "workout" && (e.payload?.heavy || HEAVY.has(e.payload?.template)));
      const adapt = e.type === "workout" || e.type === "test";
      const body = !adapt || !level ? `Échauffement inclus. Mets ta ceinture cardio pour enregistrer ta FC.`
        : level === "vert" ? "En forme : séance normale. Mets ta ceinture cardio."
        : level === "rouge" && heavy ? "Pas récupéré : ouvre l'app pour faire une récupération de 20 min à la place."
        : "Un peu fatigué : séance allégée, une série de moins et sans lest.";
      out.push({ kind: "session", ref: e.id, title: `Dans 30 min : ${e.title}`, body, url: `/evenement/${e.id}` });
    }
  }

  // Coucher : 30 min avant l'heure conseillée, la veille d'un jour de cours
  if (p.notif_bedtime !== false && schoolDay(addDays(day, 1), p.vacation_zone)) {
    const bed = (p.wake_school_min ?? 420) - 555 + 1440; // 9 h de sommeil + 15 min pour s'endormir, la veille
    if (due(bed - 30, now)) out.push({ kind: "bedtime", ref: day, title: `Au lit à ${clock(bed)}`, body: `Pour dormir 9 h avant ton réveil de ${clock(p.wake_school_min ?? 420)}. Pose les écrans maintenant.`, url: "/sommeil" });
  }

  // Match : 2 h avant
  if (p.notif_match !== false) {
    for (const m of planned.filter((e) => e.type === "match" && e.start_min != null)) {
      if (due(m.start_min - 120, now)) out.push({ kind: "match", ref: m.id, title: `Match à ${clock(m.start_min)}`, body: `${m.title}. Dernier vrai repas maintenant, et bois de l'eau régulièrement.`, url: `/evenement/${m.id}` });
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const input = await req.json().catch(() => ({}));
  const { day, min } = parisNow();
  // Coucher du soir et lever du lendemain prévus par la routine NoteFlow, pour l'app (jeton du joueur transmis au pont)
  if (input.routine) {
    const res = await fetch(BRIDGE, {
      method: "POST", headers: { Authorization: req.headers.get("Authorization") ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "routine_times", day: /^\d{4}-\d{2}-\d{2}$/.test(input.day ?? "") ? input.day : day }), signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    return json(res?.ok ? await res.json().catch(() => ({})) : { error: "NoteFlow ne répond pas." }, res?.ok ? 200 : 502);
  }
  // Test depuis le Profil : un message tout de suite sur les appareils du joueur connecté (et de lui seul)
  if (input.test) {
    const { data: { user } } = await db.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (!user) return json({ error: "Connecte-toi d'abord." }, 401);
    const { data: mine } = await db.from("push_tokens").select("token").eq("user_id", user.id);
    if (!mine?.length) return json({ error: "Aucun téléphone enregistré : active d'abord les notifications." }, 404);
    return json(await deliver(mine.map((t) => ({ token: t.token, data: { title: "Prépa Basket", body: "Les notifications marchent sur ce téléphone.", url: "/profil", tag: "test" } }))));
  }
  const { data: tokens } = await db.from("push_tokens").select("token, user_id");
  if (!tokens?.length) { await signingKey(); return json({ sent: 0, day, min }); }
  const users = [...new Set(tokens.map((t) => t.user_id))];

  const [{ data: profiles }, { data: events }, { data: logs }, { data: hrv }] = await Promise.all([
    db.from("profiles").select("id, wake_school_min, vacation_zone, notif_session, notif_match, notif_morning, notif_bedtime").in("id", users),
    db.from("events").select("id, user_id, date, start_min, type, title, status, payload").in("user_id", users).gte("date", addDays(day, -1)).lte("date", addDays(day, 1)),
    db.from("sleep_logs").select("user_id, date, bed_min, wake_min, quality").in("user_id", users).gte("date", addDays(day, -3)),
    db.from("measurements").select("user_id, value, measured_at").eq("kind", "hrv").in("user_id", users).gte("measured_at", addDays(day, -60)),
  ]);
  // Lever des jours libres sur 30 jours (médiane), et routine NoteFlow du jour (seulement le matin : inutile après 12 h)
  const { data: free } = await db.from("sleep_logs").select("user_id, wake_min").in("user_id", users).eq("free_day", true).gte("date", addDays(day, -30));
  const routine: Record<string, number> = min < 12 * 60 ? ((await bridgeCall({ action: "wake", day, users })).r.wake ?? {}) : {};
  const messages: { token: string; data: Record<string, string> }[] = [];
  for (const p of profiles ?? []) {
    const mine = (x: Json[] | null) => (x ?? []).filter((r) => r.user_id === p.id);
    for (const m of dueMessages(p, day, min, mine(events), mine(logs), mine(hrv).map((h) => ({ value: Number(h.value), measured_at: h.measured_at })), routine[p.id], mine(free))) {
      // Une seule fois par rappel : la clé primaire du journal refuse le doublon
      const { error } = await db.from("push_log").insert({ user_id: p.id, kind: m.kind, ref: m.ref });
      if (error) continue;
      for (const t of tokens.filter((x) => x.user_id === p.id)) messages.push({ token: t.token, data: { title: m.title, body: m.body, url: m.url, tag: `${m.kind}-${m.ref}` } });
    }
  }
  return json({ day, min, routineWakes: Object.keys(routine).length, ...(await deliver(messages)) });
});
