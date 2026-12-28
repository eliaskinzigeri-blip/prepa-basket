import { useMemo, useState, type FormEvent } from "react";
import { useApp } from "../state/app";
import { BackButton, Notice, Stat } from "../components/ui";
import { LineChart } from "../components/LineChart";
import { supabase } from "../lib/supabase";
import { regenerateProgram, updateProfile } from "../lib/data";
import { addDays, num, parse, today } from "../lib/format";
import { series } from "../lib/indicators";
import { PHASE_INFO, ageAt, maturityOffset, phaseOf, targetHeight, velocity, type GrowthPhase } from "../lib/growth";
import type { Profile } from "../lib/types";

const toNum = (s: string) => parseFloat(s.replace(",", "."));

/** Calcule tout le suivi à partir des mesures (testé dans lib/growth). */
export function useGrowth(profile: Profile | null, heights: { at: string; value: number }[], sitting: { at: string; value: number }[]) {
  return useMemo(() => {
    if (!profile?.birth_date) return null;
    const t = today();
    const pts = heights.map((h) => ({ at: h.at, cm: h.value }));
    const age = ageAt(profile.birth_date, t);
    const v = velocity(pts, t);
    const sit = sitting.at(-1);
    const offset = sit ? maturityOffset(ageAt(profile.birth_date, sit.at), sit.value) : null;
    const phase = phaseOf({ age, offset, velocity: v });
    return { age, velocity: v, offset, phase, target: targetHeight(profile.father_height_cm, profile.mother_height_cm) };
  }, [profile, heights, sitting]);
}

export default function Growth() {
  const { profile, measurements, setProfile, reload } = useApp();
  const [height, setHeight] = useState("");
  const [sit, setSit] = useState("");
  const [father, setFather] = useState(profile?.father_height_cm ? String(profile.father_height_cm) : "");
  const [mother, setMother] = useState(profile?.mother_height_cm ? String(profile.mother_height_cm) : "");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const heights = series(measurements, "height");
  const sittings = series(measurements, "sitting_height");
  const g = useGrowth(profile, heights, sittings);
  const from = addDays(today(), -400);
  const pts = heights.filter((p) => p.at >= from).slice(-14).map((p) => ({ label: `${parse(p.at).getDate()}/${parse(p.at).getMonth() + 1}`, value: p.value }));
  const lastH = heights.at(-1)?.value ?? profile?.height_cm ?? null;
  const daysSince = heights.length ? Math.round((Date.parse(today()) - Date.parse(heights.at(-1)!.at)) / 86400000) : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    const h = height ? toNum(height) : null, s = sit ? toNum(sit) : null, f = father ? toNum(father) : null, m = mother ? toNum(mother) : null;
    if ((h != null && !(h >= 100 && h <= 230)) || (s != null && !(s >= 50 && s <= 130)) || (f != null && !(f >= 140 && f <= 230)) || (m != null && !(m >= 130 && m <= 220)))
      return setMsg({ tone: "error", text: "Vérifie tes chiffres : taille entre 100 et 230 cm, taille assise entre 50 et 130 cm." });
    if (h != null && s != null && s >= h) return setMsg({ tone: "error", text: "La taille assise doit être plus petite que la taille debout." });
    const rows = [h != null ? { kind: "height", value: h, source: "manual" } : null, s != null ? { kind: "sitting_height", value: s, source: "manual" } : null].filter(Boolean);
    if (rows.length) {
      const { error } = await supabase.from("measurements").insert(rows);
      if (error) return setMsg({ tone: "error", text: "L'enregistrement a échoué. Réessaie." });
    }
    // Recalcule le stade avec les nouvelles mesures
    const hs = h != null ? [...heights, { at: today(), value: h }] : heights;
    const ss = s != null ? [...sittings, { at: today(), value: s }] : sittings;
    const next0 = { ...profile, father_height_cm: f ?? profile.father_height_cm, mother_height_cm: m ?? profile.mother_height_cm } as Profile;
    const age = ageAt(profile.birth_date!, today());
    const v = velocity(hs.map((x) => ({ at: x.at, cm: x.value })), today());
    const sl = ss.at(-1);
    const phase: GrowthPhase | null = phaseOf({ age, velocity: v, offset: sl ? maturityOffset(ageAt(profile.birth_date!, sl.at), sl.value) : null });
    const patch = { father_height_cm: next0.father_height_cm, mother_height_cm: next0.mother_height_cm, growth_phase: phase, ...(h != null ? { height_cm: Math.round(h) } : {}) };
    await updateProfile(patch);
    const next = { ...profile, ...patch } as Profile;
    setProfile(next);
    // Le stade change la charge : le programme se refait à partir de demain.
    if (phase !== profile.growth_phase) await regenerateProgram(next, addDays(today(), 1)).catch(() => undefined);
    await reload();
    setHeight(""); setSit("");
    setMsg({ tone: "ok", text: phase !== profile.growth_phase ? "Enregistré. Ton programme est adapté à ton stade de croissance." : "Enregistré." });
  }

  const info = g?.phase ? PHASE_INFO[g.phase] : null;
  return (
    <main className="pb-page screen no-nav">
      <div className="hdr"><BackButton /><h1 className="t" style={{ fontSize: 26 }}>Croissance</h1></div>
      {!profile?.birth_date ? <div style={{ marginTop: 14 }}><Notice>Renseigne ta date de naissance dans Profil › Profil joueur pour activer le suivi.</Notice></div> : (<>
        {daysSince != null && daysSince > 30 ? <div style={{ marginTop: 14 }}><Notice>Dernière mesure il y a {daysSince} jours : mesure-toi de nouveau (même moment de la journée, pieds nus, dos au mur).</Notice></div> : null}
        <div className={`pb-glass ${g?.phase === "pic" ? "acc-basket" : "acc-primary"}`} style={{ marginTop: 14, padding: 16 }}>
          <span className="lbl">Ton stade</span>
          <h2 className="s" style={{ margin: "6px 0 8px" }}>{info ? info.title : "Pas assez de mesures"}</h2>
          <p className="pb-muted" style={{ margin: 0, fontSize: 15 }}>{info ? info.text : "Mesure ta taille deux fois à 6 semaines d'écart, et ta taille assise une fois, pour savoir où tu en es."}</p>
        </div>
        <div className="grid2 fill-last" style={{ marginTop: 12 }}>
          <Stat k="Taille" v={lastH != null ? num(lastH, 1) : "—"} unit="cm" />
          <Stat k="Vitesse" v={g?.velocity != null ? num(g.velocity, 1) : "—"} unit="cm/an" />
          <Stat k="Âge" v={g ? num(g.age, 1) : "—"} unit="ans" />
          <Stat k="Pic de croissance" v={g?.offset != null ? (g.offset < 0 ? `dans ${num(-g.offset, 1)}` : `il y a ${num(g.offset, 1)}`) : "—"} unit={g?.offset != null ? "an" : undefined} />
        </div>
        {g?.target ? (
          <div className="pb-glass acc-club" style={{ marginTop: 12, padding: 14 }}>
            <span className="lbl">Taille adulte probable</span>
            <div className="v" style={{ font: "600 28px var(--font-display)", marginTop: 4 }}>{g.target.cm} cm <small className="pb-muted" style={{ font: "500 14px var(--font-sans)" }}>entre {g.target.low} et {g.target.high}</small></div>
            {lastH ? <p className="pb-muted" style={{ margin: "8px 0 0", fontSize: 14 }}>Tu as atteint environ {Math.round((lastH / g.target.cm) * 100)} % de cette taille. Estimation d'après la taille de tes parents : c'est une moyenne, pas une promesse.</p> : null}
          </div>
        ) : null}
        <div className="pb-glass acc-club" style={{ marginTop: 12, padding: 14 }}>
          <h3 className="s" style={{ fontSize: 16 }}>Ta taille · 13 mois</h3>
          <LineChart points={pts} unit="cm" digits={1} ariaLabel="Taille" />
        </div>
        {info ? (
          <div className="pb-glass acc-success" style={{ marginTop: 12, padding: "12px 16px" }}>
            <span className="lbl">Ce que ça change pour toi</span>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18, display: "grid", gap: 6, fontSize: 15 }}>{info.tips.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
        ) : null}
        <form className="pb-glass acc-primary" style={{ marginTop: 12, padding: 14, display: "grid", gap: 12 }} onSubmit={save}>
          <label className="lbl">Nouvelle mesure</label>
          <div className="grid2">
            <div><span className="pb-muted" style={{ fontSize: 13 }}>Taille debout</span><div className="input-unit"><input className="input" inputMode="decimal" aria-label="Taille debout" value={height} onChange={(e) => setHeight(e.target.value)} placeholder="168,5" /><span>cm</span></div></div>
            <div><span className="pb-muted" style={{ fontSize: 13 }}>Taille assise</span><div className="input-unit"><input className="input" inputMode="decimal" aria-label="Taille assise" value={sit} onChange={(e) => setSit(e.target.value)} placeholder="84" /><span>cm</span></div></div>
          </div>
          <p className="pb-muted" style={{ margin: 0, fontSize: 13 }}>Taille assise : assis sur le sol, dos contre le mur, genoux pliés, mesure du sol à la tête. Elle sert à situer ton pic de croissance.</p>
          <label className="lbl">Taille de tes parents (une seule fois)</label>
          <div className="grid2">
            <div><span className="pb-muted" style={{ fontSize: 13 }}>Père</span><div className="input-unit"><input className="input" inputMode="decimal" aria-label="Taille du père" value={father} onChange={(e) => setFather(e.target.value)} placeholder="180" /><span>cm</span></div></div>
            <div><span className="pb-muted" style={{ fontSize: 13 }}>Mère</span><div className="input-unit"><input className="input" inputMode="decimal" aria-label="Taille de la mère" value={mother} onChange={(e) => setMother(e.target.value)} placeholder="168" /><span>cm</span></div></div>
          </div>
          <button className="pb-btn primary lg block">Enregistrer</button>
          {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        </form>
        <p className="pb-subtle" style={{ fontSize: 13, marginTop: 14 }}>Estimations d'après Moore 2015 (pic de croissance) et la taille cible parentale (Tanner). Ce n'est pas un avis médical : en cas de douleur persistante, consulte un médecin.</p>
      </>)}
    </main>
  );
}
