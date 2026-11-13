// Connecteur FFBB (US16) : recherche de club, équipes engagées, import des matchs.
// La FFBB n'a pas d'API officielle : on passe par l'API publique tierce ffbb-data-client
// (ffbb-api.desimone.fr). Si elle ne répond pas, l'app propose l'ajout manuel (plan B).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.46.1";

const API = "https://ffbb-api.desimone.fr/api/v1";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Json = Record<string, any>;

async function get(path: string, timeoutMs = 9000): Promise<any> {
  const res = await fetch(API + path, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`FFBB ${res.status}`);
  return res.json();
}

async function search(q: string): Promise<Json[]> {
  return get(`/search?query=${encodeURIComponent(q)}`);
}

function hitsOf(results: Json[], index: string): Json[] {
  return results.find((r) => r.index_uid === index)?.hits ?? [];
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

// Libellé lisible d'une équipe : « U17 M · Régionale masculine U17 »
function teamLabel(r: Json): string {
  const c = r.competition_id ?? {};
  const cat = c.categorie?.libelle ?? "";
  const sexe = c.sexe === "Féminin" ? "F" : c.sexe === "Masculin" ? "M" : "";
  return [`${cat} ${sexe}`.trim(), c.nom].filter(Boolean).join(" · ");
}

// Libellé d'un engagement : « U15 M · Départementale masculine U15 - Division 2 »
function engagementLabel(e: Json): string {
  const sexe = e.sexe === "Féminin" ? "F" : e.sexe === "Masculin" ? "M" : "";
  return [`${e.categorie?.libelle ?? ""} ${sexe}`.trim(), e.id_competition?.nom ?? e.nom].filter(Boolean).join(" · ");
}

async function teams(clubId: string, clubName: string) {
  // Les routes détaillées de l'API (/club/:id/teams) expirent souvent : la liste complète
  // des équipes engagées est dans l'index de recherche « engagements ».
  const results = await search(clubName);
  const code = hitsOf(results, "ffbbserver_organismes").find((o) => String(o.id) === clubId)?.code;
  const map = new Map<string, { id: string; label: string; order: number }>();
  for (const e of hitsOf(results, "ffbbserver_engagements")) {
    if (code ? e.code_club !== code : e.nom_organisme !== clubName) continue;
    map.set(String(e.id), { id: String(e.id), label: engagementLabel(e), order: e.categorie?.ordre ?? 0 });
  }
  // Complément : équipes vues dans les prochains matchs.
  for (const r of hitsOf(results, "ffbbserver_rencontres")) {
    for (const side of [1, 2]) {
      if (String(r[`id_organisme_equipe${side}`]?.id) !== clubId) continue;
      const id = String(r[`id_engagement_equipe${side}`]?.id ?? "");
      if (id && !map.has(id)) map.set(id, { id, label: teamLabel(r), order: 0 });
    }
  }
  // Seniors d'abord, puis des plus grands aux plus jeunes ; doublons de libellé numérotés.
  const list = [...map.values()].sort((a, b) => b.order - a.order || a.label.localeCompare(b.label, "fr"));
  const seen = new Map<string, number>();
  return list.map(({ id, label }) => {
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    return { id, label: n > 1 ? `${label} (équipe ${n})` : label };
  });
}

// ---------- Matchs d'une équipe ----------
// La recherche par nom de club ne renvoie qu'une poignée de rencontres : on lit le calendrier complet du club
// (/club/:id/matches), où chaque équipe porte un nom (« U15 M2 ») qui reste le même d'une phase à l'autre.
async function clubMatches(clubId: string): Promise<Json[]> {
  const d = await get(`/club/${encodeURIComponent(clubId)}/matches?limit=500`, 25000);
  return Array.isArray(d.matches) ? d.matches : [];
}

/** Nom de l'équipe dans le club (« U15 M2 ») à partir de l'engagement choisi à l'inscription. */
async function teamNameOf(clubId: string, team: { id: string; label?: string }, all: Json[]): Promise<string | null> {
  try { // La poule de l'engagement, puis le nom d'équipe des matchs de cette poule
    const t = await get(`/club/${encodeURIComponent(clubId)}/teams`, 12000);
    const poule = (t.teams ?? []).find((x: Json) => String(x.engagement_id) === String(team.id))?.poule_id;
    const hit = poule && all.find((m) => String(m.pouleId) === String(poule));
    if (hit) return hit.team;
  } catch { /* route lente : on se rabat sur le nom de la compétition */ }
  const label = String(team.label ?? "");
  const n = Number(/\(équipe (\d+)\)$/.exec(label)?.[1] ?? 1);
  const comp = label.split(" · ").slice(1).join(" · ").replace(/ \(équipe \d+\)$/, "");
  const names = [...new Set(all.filter((m) => m.competition === comp).map((m) => String(m.team)))].sort();
  return names[n - 1] ?? names[0] ?? null;
}

function toMatch(m: Json) {
  const [h, mi] = String(m.time ?? "").split(":").map(Number);
  const start = Number.isFinite(h) && Number.isFinite(mi) ? h * 60 + mi : null;
  return {
    external_id: String(m.ffbbMatchId),
    date: String(m.dateISO),
    start_min: start || null,
    end_min: start ? Math.min(start + 105, 1440) : null,
    opponent: String(m.opponent ?? "Adversaire"),
    home: !!m.isHome,
    venue: m.location ? String(m.location).split(",")[0] : null,
    address: m.location ? String(m.location) : null,
    competition: m.competition ?? null,
    journee: m.round ?? null,
    // scoreLocal : toujours le score de notre équipe
    score: m.scoreLocal != null && m.scoreOpponent != null ? { us: Number(m.scoreLocal), them: Number(m.scoreOpponent) } : {},
  };
}

async function matches(clubId: string, team: { id: string; label?: string }) {
  const all = await clubMatches(clubId);
  const name = await teamNameOf(clubId, team, all);
  if (!name) return [];
  return all
    .filter((m) => m.team === name && /^\d{4}-\d{2}-\d{2}$/.test(String(m.dateISO)))
    // « Adversaire Inconnu » sans score : journée d'exemption, pas un match
    .filter((m) => !(/adversaire inconnu/i.test(String(m.opponent)) && m.scoreLocal == null))
    .map(toMatch)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start_min ?? 0) - (b.start_min ?? 0));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json();
    if (body.action === "clubs") {
      const q = String(body.q ?? "").trim();
      if (q.length < 2) return json({ clubs: [] });
      const clubs = hitsOf(await search(q), "ffbbserver_organismes").slice(0, 15).map((o) => ({
        id: String(o.id),
        name: o.nom,
        city: o.cartographie?.ville ?? o.commune?.libelle ?? "",
      }));
      return json({ clubs });
    }
    if (body.action === "teams") {
      return json({ teams: await teams(String(body.clubId), String(body.clubName)) });
    }
    if (body.action === "preview") {
      const list = await matches(String(body.clubId), { id: String(body.teamId), label: body.teamLabel ? String(body.teamLabel) : undefined });
      return json({ matches: list });
    }
    if (body.action === "sync") {
      const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: req.headers.get("Authorization")! } },
      });
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return json({ error: "Non connecté" }, 401);
      const { data: p } = await supabase.from("profiles").select("ffbb_club, ffbb_team").eq("id", user.id).single();
      if (!p?.ffbb_club || !p?.ffbb_team) return json({ imported: 0 });
      const club = p.ffbb_club as Json, team = p.ffbb_team as Json;
      const list = await matches(String(club.id), { id: String(team.id), label: team.label });
      const rows = [];
      for (const m of list) {
        const score = m.score;
        rows.push({
          user_id: user.id, date: m.date, start_min: m.start_min, end_min: m.end_min, type: "match",
          title: `vs ${m.opponent}`, location: m.venue, source: "ffbb", external_id: m.external_id,
          payload: { opponent: m.opponent, home: m.home, venue: m.venue, address: m.address, competition: m.competition, team: team.label, ...score },
        });
      }
      if (rows.length) {
        const { error } = await supabase.from("events").upsert(rows, { onConflict: "user_id,source,external_id" });
        if (error) throw error;
      }
      await supabase.from("profiles").update({ ffbb_synced_at: new Date().toISOString() }).eq("id", user.id);
      return json({ imported: rows.length });
    }
    return json({ error: "Action inconnue" }, 400);
  } catch (e) {
    return json({ error: "Le service FFBB ne répond pas. Réessaie plus tard ou ajoute ton match à la main.", detail: String(e) }, 502);
  }
});
