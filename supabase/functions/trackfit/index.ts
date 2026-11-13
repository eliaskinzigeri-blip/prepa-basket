// Connecteur TrackFit (US10) : point d'entrée qui reçoit les nouvelles mesures.
// TrackFit (ou un relais Apple Santé / Health Connect) envoie un POST avec le jeton
// personnel du joueur ; la mesure arrive dans l'app en temps réel via Supabase Realtime.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.46.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-trackfit-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const FIELDS: Record<string, [string, number, number]> = {
  weight_kg: ["weight", 30, 250],
  fat_pct: ["fat_pct", 2, 70],
  muscle_kg: ["muscle_kg", 10, 150],
  rhr: ["rhr", 25, 140],
};
const UUID = /^[0-9a-f-]{36}$/i;

/** Accepte 72.4, "72,4", "72,4 kg" ou "12,4 %" (format des Raccourcis iPhone en français). */
function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = v.replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/** Date ISO, ou date française des Raccourcis (« 01/11/2026 17:42 »). */
function parseDate(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const fr = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2})[:h](\d{2}))?/);
  if (fr) {
    // Heure affichée par l iPhone = heure de Paris : on la convertit en UTC.
    const utc = Date.UTC(Number(fr[3]), Number(fr[2]) - 1, Number(fr[1]), Number(fr[4] ?? 12), Number(fr[5] ?? 0));
    if (isNaN(utc)) return null;
    const paris = new Date(new Date(utc).toLocaleString("en-US", { timeZone: "Europe/Paris" })).getTime();
    const offset = paris - new Date(new Date(utc).toLocaleString("en-US", { timeZone: "UTC" })).getTime();
    return new Date(utc - offset).toISOString();
  }
  const t = Date.parse(v);
  return isNaN(t) ? null : new Date(t).toISOString();
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  const token = req.headers.get("x-trackfit-token") ?? new URL(req.url).searchParams.get("token") ?? "";
  if (!UUID.test(token)) return json({ error: "Jeton invalide" }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: p } = await admin.from("profiles").select("id, trackfit_connected").eq("trackfit_token", token).maybeSingle();
  if (!p || !p.trackfit_connected) return json({ error: "TrackFit n'est pas connecté pour ce compte" }, 403);

  const body = await req.json().catch(() => ({}));
  const at = parseDate(body.measured_at) ?? new Date().toISOString();
  const candidates = Object.entries(FIELDS).flatMap(([key, [kind, min, max]]) => {
    let v = toNumber(body[key]);
    // Apple Santé renvoie parfois la masse grasse en fraction (0,124 au lieu de 12,4 %).
    if (kind === "fat_pct" && v != null && v > 0 && v < 1) v = Math.round(v * 1000) / 10;
    return v != null && v >= min && v <= max ? [{ user_id: p.id, kind, value: v, source: "trackfit", measured_at: at }] : [];
  });
  if (!candidates.length) return json({ error: "Aucune mesure valide (weight_kg, fat_pct, muscle_kg, rhr)" }, 400);

  // Le raccourci renvoie la dernière pesée à chaque fermeture de l'app : on ignore les doublons.
  const since = new Date(Date.parse(at) - 6 * 3600 * 1000).toISOString();
  const { data: recent } = await admin.from("measurements").select("kind, value, measured_at")
    .eq("user_id", p.id).eq("source", "trackfit").gte("measured_at", since);
  const rows = candidates.filter((c) => !(recent ?? []).some((r) => r.kind === c.kind && Number(r.value) === c.value &&
    (Date.parse(r.measured_at) === Date.parse(c.measured_at) || body.measured_at == null)));
  if (!rows.length) return json({ ok: true, saved: 0, note: "Déjà reçu" });

  const { error } = await admin.from("measurements").insert(rows);
  if (error) return json({ error: error.message }, 500);
  const weight = rows.find((r) => r.kind === "weight");
  await admin.from("profiles").update({
    trackfit_synced_at: new Date().toISOString(),
    ...(weight ? { weight_kg: weight.value } : {}),
  }).eq("id", p.id);
  return json({ ok: true, saved: rows.length });
});
