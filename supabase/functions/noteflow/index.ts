// Connecteur NoteFlow : NoteFlow (emploi du temps Pronote + routine) envoie les 14 prochains jours avec le jeton
// personnel du joueur (en-tête x-noteflow-token). La fonction :
// 1. remplace les créneaux datés « NoteFlow » (cours, trajets, repas, rappels) : le programme les préfère au
//    créneau « Cours » de la semaine type ce jour-là ;
// 2. prof absent (cours annulé) : avance la prochaine séance juste après le retour à la maison ce jour-là ;
// 3. renvoie les séances à venir, que NoteFlow affiche en rappels (lien vers la séance, mode focus).
// Jours protégés (body.frozen : [{start, end, label}], bornes comprises) : aucun créneau remplacé et aucune séance
// avancée ces jours-là ; les périodes sont gardées dans profiles.frozen_ranges pour que le programme n'y touche plus non plus.
// Elle garde aussi la clé du focus NoteFlow : une séance terminée arrête le focus qu'elle lançait (déclencheur
// « noteflow_session_done » de la base, migration 20261103090000).
// action « injury » (« Signaler une absence » de NoteFlow) : blessure sur les bras et/ou les jambes à partir de `from`
// jusqu'à une date ; gardée dans profiles.injuries (le programme n'y place plus de séance qui sollicite la zone) et
// appliquée tout de suite aux séances prévues : retirées, ou passées en « Jambes · sans les bras » / haut du corps.
// actions « add » et « delete » (« Planifier une plage » de NoteFlow) : ajoute une vraie séance (blessures appliquées,
// source « manual » pour que le programme ne la replace pas) ou retire une séance prévue.
// action « move » (assistant vocal Jarvis, via la fonction « noteflow-jarvis » de NoteFlow) : déplace une séance prévue
// à une autre date ou heure, même durée ; elle passe en « manual » pour que le programme ne la replace pas.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.46.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-noteflow-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const SITE = "https://prepa-basket.vercel.app";
const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LABEL = "NoteFlow";
const SESSION_TYPES = ["workout", "basket", "test", "match"];
const FOCUS_KEY = /^[\w-]{20,64}$/;
// Séances lourdes pour les jambes (mêmes modèles que l'app) : jamais avancées un jour de club ou de match, ni la veille d'un match
const HEAVY = new Set(["detente", "muscle", "vitesse", "explosivite", "force", "appuis", "endurance"]);
const isHeavy = (e: { type: string; payload?: Record<string, unknown> | null }) =>
  e.type === "test" || (e.type === "workout" && (!!e.payload?.heavy || HEAVY.has(String(e.payload?.template ?? ""))));
type Range = { start: string; end: string; label?: string };
const cleanRanges = (raw: unknown, today: string): Range[] =>
  (Array.isArray(raw) ? raw : []).slice(0, 12)
    .filter((r: Range) => DATE.test(r?.start) && DATE.test(r?.end) && r.end >= r.start && r.end >= today)
    .map((r: Range) => ({ start: r.start, end: r.end, label: clean(r.label) }));
const addDay = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const weekdayOf = (d: string) => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7; // lundi = 0

type Span = { start: number; end: number; label?: string; canceled?: boolean };
type Day = { date: string; lessons?: Span[]; busy?: Span[]; freeFrom?: number | null };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const minutes = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 1440 ? Math.round(v) : null);
const clean = (s: unknown) => (typeof s === "string" ? s.slice(0, 60) : "");
const parisToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
const parisMinutes = () => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":");
  return Number(h) * 60 + Number(m);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST attendu" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const token = req.headers.get("x-noteflow-token") ?? "";
  if (!UUID.test(token)) return json({ error: "Jeton invalide" }, 401);
  const { data: p } = await db.from("profiles").select("id, latest_min, session_minutes, noteflow_focus_key, frozen_ranges, injuries").eq("noteflow_token", token).maybeSingle();
  if (!p) return json({ error: "Compte Prépa Basket introuvable pour ce jeton" }, 403);

  const today = parisToday();

  // NoteFlow « Signaler une absence » : blessure bras / jambes
  if (body.action === "injury") {
    const from = typeof body.from === "string" && DATE.test(body.from) ? (body.from < today ? today : body.from) : today;
    const label = clean(body.label) || "Blessure";
    const add = (Array.isArray(body.injuries) ? body.injuries : []).slice(0, 2)
      .filter((i: { zone?: string; until?: string }) => (i?.zone === "bras" || i?.zone === "jambes") && DATE.test(i?.until ?? "") && i.until! >= from)
      .map((i: { zone: "bras" | "jambes"; until: string }) => ({ zone: i.zone, from, until: i.until, label }));
    if (!add.length) return json({ error: "Aucune blessure valide." }, 400);
    type Inj = { zone: "bras" | "jambes"; from?: string; until: string; label?: string };
    const injuries: Inj[] = [...((p.injuries ?? []) as Inj[]).filter((i) => i.until >= today), ...add].slice(-8);
    const up = await db.from("profiles").update({ injuries }).eq("id", p.id);
    if (up.error) return json({ error: up.error.message }, 500);
    const out = (d: string, zone: "bras" | "jambes") => injuries.some((i) => i.zone === zone && d >= (i.from ?? "") && d <= i.until);
    const last = add.reduce((m: string, i: Inj) => (i.until > m ? i.until : m), from);
    const { data: evs } = await db.from("events").select("id, date, start_min, end_min, type, title, payload")
      .eq("user_id", p.id).eq("status", "planned").in("type", ["workout", "basket", "test"]).gte("date", from).lte("date", last);
    const LEGS = new Set(["muscle", "detente", "vitesse", "explosivite", "force", "appuis", "jambes"]);
    let removed = 0, changed = 0;
    for (const e of evs ?? []) {
      const arm = out(e.date, "bras"), legs = out(e.date, "jambes");
      if (!arm && !legs) continue;
      const tpl = String(e.payload?.template ?? "");
      let next: Record<string, unknown> | null = null;  // null : séance retirée
      if (arm && !legs && e.type === "workout" && LEGS.has(tpl)) {
        const { rower: _r, ...rest } = (e.payload ?? {}) as Record<string, unknown>;
        next = { title: "Jambes · sans les bras", end_min: e.start_min != null ? e.start_min + 60 : e.end_min,
          payload: { ...rest, template: "jambes", heavy: true, injury: "bras", noteflow: "injury" } };
      } else if (legs && !arm && e.type === "basket" && e.payload?.mode === "dribble") {
        continue;  // dribble sur place : les jambes ne travaillent presque pas
      } else if (legs && !arm && (e.type === "test" || (e.type === "workout" && (LEGS.has(tpl) || !!e.payload?.heavy)))) {
        next = { type: "workout", title: "Haut du corps (jambes au repos)",
          payload: { ...(e.payload ?? {}), template: "haut", heavy: false, injury: "jambes", noteflow: "injury" } };
      } else if (legs && !arm && e.type === "workout") {
        continue;  // haut du corps, gainage, récupération : faisables les jambes au repos
      }
      const r = next ? await db.from("events").update(next).eq("id", e.id) : await db.from("events").delete().eq("id", e.id);
      if (!r.error) next ? changed++ : removed++;
    }
    return json({ ok: true, removed, changed, injuries });
  }

  // Jarvis : déplacer une séance prévue (même durée)
  if (body.action === "move") {
    const id = String(body.id ?? "");
    const date = typeof body.date === "string" && DATE.test(body.date) ? body.date : null;
    const start = minutes(body.start);
    if (!UUID.test(id)) return json({ error: "Séance inconnue." }, 400);
    if (!date || start == null || start >= 1440) return json({ error: "Date ou heure invalide." }, 400);
    if (date < today || (date === today && start < parisMinutes() - 5)) return json({ error: "Cette heure est déjà passée." }, 400);
    const { data: e } = await db.from("events").select("id, date, start_min, end_min, type, title, status, payload")
      .eq("id", id).eq("user_id", p.id).maybeSingle();
    if (!e || e.status !== "planned") return json({ error: "Cette séance n'est plus prévue." }, 404);
    const length = e.start_min != null ? (e.end_min ?? e.start_min + p.session_minutes) - e.start_min : p.session_minutes;
    const end = Math.min(1440, start + Math.max(5, length));
    const up = await db.from("events").update({
      date, start_min: start, end_min: end, source: "manual",
      payload: { ...(e.payload ?? {}), noteflow: "jarvis", note: "Séance déplacée par Jarvis" },
    }).eq("id", id);
    if (up.error) return json({ error: up.error.message }, 500);
    return json({ ok: true, id, date, start, end, title: e.title, type: e.type, url: `${SITE}/evenement/${id}` });
  }

  // « Planifier une plage » de NoteFlow : ajouter une vraie séance (règles d'adaptation des blessures appliquées)
  if (body.action === "add") {
    const date = typeof body.date === "string" && DATE.test(body.date) ? body.date : null;
    const start = minutes(body.start), end = minutes(body.end);
    if (!date || start == null || end == null || end <= start) return json({ error: "Date ou heure invalide." }, 400);
    if (date < today) return json({ error: "Ce jour est déjà passé." }, 400);
    type Inj = { zone: "bras" | "jambes"; from?: string; until: string };
    const hurt = (zone: "bras" | "jambes") => ((p.injuries ?? []) as Inj[]).some((i) => i.zone === zone && date >= (i.from ?? "") && date <= i.until);
    const arm = hurt("bras"), legs = hurt("jambes");
    if (arm && legs) return json({ error: "Bras et jambes au repos ce jour-là : pas de séance." }, 409);
    const { data: clash } = await db.from("events").select("id").eq("user_id", p.id).eq("date", date).eq("status", "planned")
      .in("type", SESSION_TYPES).lt("start_min", end).gt("end_min", start).limit(1);
    if (clash?.length) return json({ error: "Une séance est déjà prévue à cette heure." }, 409);
    const ROTATE = ["explosivite", "force", "appuis", "detente"];
    const pick = ROTATE[Math.abs([...date].reduce((h, c) => h * 31 + c.charCodeAt(0), 7)) % ROTATE.length];
    const tpl = arm ? "jambes" : legs ? "haut" : (typeof body.template === "string" && HEAVY.has(body.template) ? body.template : pick);
    const TITLE: Record<string, string> = { explosivite: "Workout explosivité", force: "Force & prévention", appuis: "Appuis & défense",
      detente: "Détente · dunk", jambes: "Jambes · sans les bras", haut: "Haut du corps (jambes au repos)" };
    const range = typeof body.range === "string" ? body.range.slice(0, 40) : undefined;
    const ins = await db.from("events").insert({
      user_id: p.id, date, start_min: start, end_min: arm ? Math.min(end, start + 60) : end, type: "workout", title: TITLE[tpl],
      location: "maison", source: "manual", status: "planned",
      payload: { template: tpl, heavy: tpl !== "haut", noteflow: "range", ...(range ? { range } : {}), ...(arm ? { injury: "bras" } : legs ? { injury: "jambes" } : {}) },
    }).select("id, title").single();
    if (ins.error) return json({ error: ins.error.message }, 500);
    return json({ ok: true, id: ins.data.id, title: ins.data.title, url: `${SITE}/evenement/${ins.data.id}` });
  }

  // « Planifier une plage » de NoteFlow : retirer une séance prévue (moins de sport, jour sans sport, séance supprimée)
  if (body.action === "delete") {
    const id = String(body.id ?? "");
    if (!UUID.test(id)) return json({ error: "Séance inconnue." }, 400);
    const del = await db.from("events").delete().eq("id", id).eq("user_id", p.id).eq("status", "planned").select("id");
    if (del.error) return json({ error: del.error.message }, 500);
    return json({ ok: true, removed: del.data?.length ?? 0 });
  }

  // Jours protégés : ceux reçus de NoteFlow (liste complète à chaque envoi), sinon ceux déjà gardés
  const frozen: Range[] = Array.isArray(body.frozen) ? cleanRanges(body.frozen, today) : cleanRanges(p.frozen_ranges, today);
  const isFrozen = (d: string) => frozen.some((r) => d >= r.start && d <= r.end);
  const days: Day[] = (Array.isArray(body.days) ? body.days : []).filter((d: Day) => DATE.test(d?.date) && d.date >= today && !isFrozen(d.date)).slice(0, 21);

  // 1. Créneaux datés NoteFlow : on remplace ceux des jours reçus
  if (days.length) {
    const dates = days.map((d) => d.date);
    const del = await db.from("schedule_slots").delete().eq("user_id", p.id).like("label", `${LABEL}%`).in("on_date", dates);
    if (del.error) return json({ error: del.error.message }, 500);
    const rows = days.flatMap((d) => [
      ...(d.lessons ?? []).filter((l) => !l.canceled).map((l) => ({ kind: "class", label: `${LABEL} · ${clean(l.label) || "Cours"}`, start: minutes(l.start), end: minutes(l.end), date: d.date })),
      ...(d.busy ?? []).map((b) => ({ kind: "blocked", label: `${LABEL} · ${clean(b.label) || "Occupé"}`, start: minutes(b.start), end: minutes(b.end), date: d.date })),
    ]).filter((r) => r.start != null && r.end != null && r.end > r.start)
      .map((r) => ({ user_id: p.id, kind: r.kind, week: "*", weekday: null, on_date: r.date, start_min: r.start, end_min: r.end, label: r.label }));
    if (rows.length) {
      const ins = await db.from("schedule_slots").insert(rows.slice(0, 400));
      if (ins.error) return json({ error: ins.error.message }, 500);
    }
  }

  // 2. Prof absent : la prochaine séance (dans les 7 jours) est avancée juste après les cours ce jour-là
  const moved: { date: string; start: number; title: string }[] = [];
  const horizon = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
  const { data: upcoming } = await db.from("events").select("id, date, start_min, end_min, type, title, source, status, payload")
    .eq("user_id", p.id).gte("date", today).lte("date", horizon).order("date").order("start_min");
  const events = upcoming ?? [];
  const { data: clubSlots } = await db.from("schedule_slots").select("weekday, on_date").eq("user_id", p.id).eq("kind", "club");
  // Jour chargé : entraînement club (semaine type ou trajet « Basket » de NoteFlow), match ce jour-là ou le lendemain
  const loaded = (d: Day) => (clubSlots ?? []).some((c) => c.on_date ? c.on_date === d.date : c.weekday === weekdayOf(d.date))
    || (d.busy ?? []).some((b) => /basket|entra[iî]nement|club/i.test(b.label ?? ""))
    || events.some((e) => e.type === "match" && (e.date === d.date || e.date === addDay(d.date, 1)));
  for (const d of days) {
    const free = minutes(d.freeFrom);
    if (free == null || !(d.lessons ?? []).some((l) => l.canceled)) continue;
    const start = Math.ceil(Math.max(free + 15, d.date === today ? parisMinutes() : 0) / 15) * 15;  // le temps de poser son sac, jamais dans le passé
    // Déjà avancée ce jour-là : on ne la reprend que si l'élève est finalement libre plus tôt (trajet recalculé, autre absence)
    // Séance déplacée à la main dans Prépa Basket (payload.pinned) : NoteFlow n'y touche plus
    const already = events.find((e) => e.date === d.date && e.payload?.noteflow === "absence");
    if (already && (already.payload?.pinned || already.status !== "planned" || already.start_min == null || start >= already.start_min)) continue;
    const next = already ?? events.find((e) => e.type === "workout" && e.status === "planned" && e.source === "program" && e.date >= d.date && e.start_min != null
      && !e.payload?.pinned && !isFrozen(e.date) && !(isHeavy(e) && loaded(d)));  // une séance d'un jour protégé n'est jamais avancée
    if (!next) continue;
    const length = (next.end_min ?? next.start_min + p.session_minutes) - next.start_min;
    const end = start + length;
    if (end > (p.latest_min ?? 21 * 60)) continue;
    // Pas par-dessus un match, un entraînement club ou un autre créneau occupé ce jour-là
    const others = events.filter((e) => e.date === d.date && e.id !== next.id && e.start_min != null && e.type !== "rest");
    const clash = others.some((e) => e.start_min < end && (e.end_min ?? e.start_min + 90) > start)
      || (d.busy ?? []).some((b) => b.start < end && b.end > start);
    if (clash) continue;
    const up = await db.from("events").update({
      date: d.date, start_min: start, end_min: end, source: "manual",
      payload: { ...next.payload, noteflow: "absence", note: "Prof absent : séance avancée juste après les cours (NoteFlow)" },
    }).eq("id", next.id);
    if (!up.error) {
      Object.assign(next, { date: d.date, start_min: start, end_min: end, payload: { ...next.payload, noteflow: "absence" } });
      moved.push({ date: d.date, start, title: next.title });
    }
  }

  const focusKey = typeof body.focusKey === "string" && FOCUS_KEY.test(body.focusKey) ? body.focusKey : null;
  await db.from("profiles").update({
    noteflow_synced_at: new Date().toISOString(),
    ...(Array.isArray(body.frozen) ? { frozen_ranges: frozen } : {}),
    ...(focusKey && focusKey !== p.noteflow_focus_key ? { noteflow_focus_key: focusKey } : {}),
  }).eq("id", p.id);

  // 3. Séances à venir pour NoteFlow (rappels avec lien et mode focus)
  const to = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
  const { data: sessions } = await db.from("events").select("id, date, start_min, end_min, type, title, payload")
    .eq("user_id", p.id).eq("status", "planned").in("type", SESSION_TYPES).gte("date", today).lte("date", to)
    .not("start_min", "is", null).order("date").order("start_min").limit(60);
  return json({
    ok: true, moved,
    sessions: (sessions ?? []).map((e) => ({
      id: e.id, date: e.date, start: e.start_min, end: e.end_min ?? e.start_min + p.session_minutes, type: e.type, title: e.title,
      url: `${SITE}/evenement/${e.id}`,
      // Séance adaptée par une absence (blessure) ou déjà lancée : NoteFlow ne lance pas de focus avant
      adapted: !!(e.payload?.injury || e.payload?.noteflow === "injury"), started: !!e.payload?.startedAt,
      // Séance placée par « Planifier une plage » de NoteFlow
      range: typeof e.payload?.range === "string" ? e.payload.range : undefined,
    })),
  });
});
