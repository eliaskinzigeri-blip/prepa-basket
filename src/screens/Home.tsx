import { samePath, useActiveWorkout } from "../lib/activeWorkout";
import { useLight, useReadiness } from "../state/readiness";
import { ReadyDot } from "../components/Readiness";
import { VfcCard } from "./Sleep";
import { SessionLauncher } from "../components/SessionLauncher";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp, latest, useProgression } from "../state/app";
import { Icon } from "../components/Icon";
import { BottomNav, Delta, IconButton, Notice, Sheet, Stat } from "../components/ui";
import { supabase } from "../lib/supabase";
import { addDays, dayLabel, DAYS_SHORT, mondayOf, nowMin, num, parse, range, today, weekday } from "../lib/format";
import { GAMES, test as testDef } from "../data/catalog";
import { exercisesFor } from "../lib/exercises";
import { isPartial, PLACE_LABEL, startPath } from "../lib/nav";
import { WARMUP_MIN } from "../lib/program";
import { forecast, goalTitle, monthsLabel, testsFor } from "../lib/goals";
import type { CalEvent } from "../lib/types";

const SESSION_TYPES = new Set(["workout", "basket", "test"]);

export function Home() {
  const { profile, events, measurements, error, syncing } = useApp();
  const nav = useNavigate();
  const [sessionDays, setSessionDays] = useState<Set<string>>(new Set());
  const [picker, setPicker] = useState(false);
  const [notifAsked, setNotifAsked] = useState(typeof Notification === "undefined" || Notification.permission !== "default");
  const t = today();

  useEffect(() => {
    supabase.from("sessions").select("started_at").gte("started_at", addDays(t, -90)).then(({ data }) => {
      setSessionDays(new Set((data ?? []).map((s) => s.started_at.slice(0, 10))));
    });
  }, [t]);

  // Séance du jour : la prochaine séance prévue aujourd'hui, sinon la prochaine à venir.
  const hero = useMemo(() => {
    const upcoming = events.filter((e) => SESSION_TYPES.has(e.type) && e.status === "planned" && e.date >= t)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.start_min ?? 0) - (b.start_min ?? 0));
    return upcoming.find((e) => e.date === t && (e.end_min ?? 1440) > nowMin()) ?? upcoming.find((e) => e.date === t) ?? upcoming[0] ?? null;
  }, [events, t]);
  const nextMatch = events.filter((e) => e.type === "match" && e.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];

  // Série de jours actifs : jour avec une séance faite, ou repos prévu ; aujourd'hui ne casse pas la série.
  const streak = useMemo(() => {
    const active = (d: string) => sessionDays.has(d) || events.some((e) => e.date === d && (e.status === "done" || e.type === "rest"));
    let n = 0;
    let d = active(t) ? t : addDays(t, -1);
    while (active(d) && n < 365) { n++; d = addDays(d, -1); }
    return n;
  }, [events, sessionDays, t]);

  const weight = latest(measurements, "weight");
  const lastTest = measurements.filter((m) => ["vertical", "broad", "sprint10", "sprint20", "agility"].includes(m.kind)).sort((a, b) => b.measured_at.localeCompare(a.measured_at))[0];
  const testInfo = lastTest ? testDef(lastTest.kind) : null;
  const testPrev = lastTest ? latest(measurements, lastTest.kind).prev : null;
  const mon = mondayOf(t);
  const shootWeek = avg(measurements.filter((m) => m.kind === "shoot_pct" && m.measured_at.slice(0, 10) >= mon).map((m) => m.value));
  const shootPrev = avg(measurements.filter((m) => m.kind === "shoot_pct" && m.measured_at.slice(0, 10) >= addDays(mon, -7) && m.measured_at.slice(0, 10) < mon).map((m) => m.value));

  const lastHeight = measurements.filter((m) => m.kind === "height").map((m) => m.measured_at.slice(0, 10)).sort().at(-1);
  const growthDue = Boolean(profile?.birth_date) && (!lastHeight || lastHeight < addDays(t, -30));
  if (!profile) return null;
  return (
    <main className="pb-page screen">
      <div className="hdr">
        <Link to="/profil" className="pb-greet" style={{ color: "inherit", textDecoration: "none" }}>
          <div className="pb-avatar">{(profile.first_name ?? "?")[0]?.toUpperCase()}</div>
          <div><b>Salut {profile.first_name}</b><small>{streak > 1 ? `${streak} jours actifs de suite` : "Prêt à bosser ?"}</small></div>
        </Link>
        <span className="sp" />
        <IconButton icon="bell" label={notifAsked ? "Rappels activés" : "Activer les rappels de séance"} dot={!notifAsked}
          onClick={() => { if (typeof Notification !== "undefined") Notification.requestPermission().then(() => setNotifAsked(true)); }} />
      </div>

      {syncing ? <div style={{ marginTop: 12 }}><Notice>{syncing}</Notice></div> : null}
      {error ? <div style={{ marginTop: 12 }}><Notice tone="error">{error}</Notice></div> : null}

      {hero ? <HeroCard e={hero} onStart={() => nav(startPath(hero))} /> : (
        <div className="pb-glass empty" style={{ marginTop: 16 }}>
          <b>Aucune séance prévue</b>
          <p className="pb-muted" style={{ margin: 0, fontSize: 15 }}>Ton programme se refait depuis le Profil.</p>
        </div>
      )}
      <SessionLauncher />

      {nextMatch ? (
        <Link to={`/evenement/${nextMatch.id}`} className="pb-glass pb-row" style={{ marginTop: 16, padding: 10, color: "inherit", textDecoration: "none" }}>
          <div className="pb-tile" style={{ background: "var(--cat-match)", color: "var(--bg-950)" }}>
            <span style={{ fontSize: 14, lineHeight: "14px" }}>{DAYS_SHORT[weekday(nextMatch.date)]}</span>
            <b className="pb-num" style={{ fontSize: 26, lineHeight: "24px", fontWeight: 850 }}>{parse(nextMatch.date).getDate()}</b>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}><h4>Match {nextMatch.title}</h4><p>{range(nextMatch.start_min, null)}, {nextMatch.payload.home ? "à domicile" : "à l'extérieur"}</p></div>
          <Icon name="right" size="sm" className="pb-muted" />
        </Link>
      ) : null}

      <h2 className="s" style={{ margin: "28px 0 10px" }}>S'entraîner maintenant</h2>
      <div className="pb-glass">
        <button className="pb-li" onClick={() => setPicker(true)}><Icon name="ball" style={{ color: "var(--cat-basket)" }} /><div className="t">Dribble<small>Jeux filmés par la caméra</small></div><Icon name="right" size="sm" className="pb-muted" /></button>
        <Link className="pb-li" to="/shoot"><Icon name="hoop" style={{ color: "var(--cat-basket)" }} /><div className="t">Tir<small>{profile.has_hoop ? "À ton panier, chaque tir est analysé" : "Sur un terrain, chaque tir est analysé"}</small></div><Icon name="right" size="sm" className="pb-muted" /></Link>
        <Link className="pb-li" to="/lecture-jeu"><Icon name="target" style={{ color: "var(--cat-club)" }} /><div className="t">Lecture de jeu<small>Lis la défense, trouve le joueur libre</small></div><Icon name="right" size="sm" className="pb-muted" /></Link>
        <Link className="pb-li" to="/shoot/historique"><Icon name="play" className="pb-muted" /><div className="t">Revoir mes tirs<small>Analyses et vidéos de tes sessions</small></div><Icon name="right" size="sm" className="pb-muted" /></Link>
      </div>

      <VfcCard />

      <h2 className="s" style={{ margin: "28px 0 10px" }}>Où tu en es</h2>
      <div className="grid3">
        <Link to="/mesures" style={{ color: "inherit", textDecoration: "none" }}>
          <Stat k="Poids" v={num(weight.value ?? profile.weight_kg, 1)} unit="kg" delta={<Delta diff={weight.prev != null && weight.value != null ? weight.value - weight.prev : null} digits={1} better="higher" />} style={{ height: "100%" }} />
        </Link>
        <Stat k={testInfo ? testInfo.name.split(" ")[0] : "Dernier test"} v={lastTest ? num(lastTest.value, testInfo?.digits ?? 0) : "—"} unit={testInfo?.unit}
          delta={<Delta diff={lastTest && testPrev != null ? lastTest.value - testPrev : null} digits={testInfo?.digits ?? 0} better={testInfo?.better} />} />
        <Stat k="Tirs réussis" v={shootWeek != null ? num(shootWeek) : "—"} unit={shootWeek != null ? "%" : undefined}
          delta={<Delta diff={shootWeek != null && shootPrev != null ? shootWeek - shootPrev : null} />} />
      </div>
      <GoalsCard />
      <div className="pb-glass" style={{ marginTop: 10 }}>
        <Link className="pb-li" to="/pesee"><Icon name="scale" className="pb-muted" /><div className="t">Me peser avec ma balance</div><Icon name="right" size="sm" className="pb-muted" /></Link>
        {growthDue ? <Link className="pb-li" to="/croissance"><Icon name="chart" className="pb-muted" /><div className="t">Mesurer ma taille<small>{profile.growth_phase === "pic" ? "Tu es en pic de croissance : suis-le chaque mois" : "Une fois par mois, pour suivre ta croissance"}</small></div><Icon name="right" size="sm" className="pb-muted" /></Link> : null}
      </div>

      {picker ? (
        <Sheet title="Jeu de dribble" onClose={() => setPicker(false)}>
          <div className="pb-glass" style={{ padding: "4px 0" }}>
            {GAMES.filter((g) => g.mode === "dribble").map((g) => (
              <button key={g.id} className="pb-li" onClick={() => nav(`/dribble/${g.id}`)}>
                <Icon name="ball" style={{ color: "var(--cat-basket)" }} />
                <div className="t">{g.name}<small>{g.desc}</small></div>
                <Icon name="right" size="sm" className="pb-muted" />
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
      <BottomNav />
    </main>
  );
}

function avg(list: number[]) {
  return list.length ? list.reduce((a, b) => a + Number(b), 0) / list.length : null;
}

function HeroCard({ e, onStart }: { e: CalEvent; onStart: () => void }) {
  const { profile, goals, session } = useApp();
  const active = useActiveWorkout(session?.user.id);
  const running = active && samePath(active, `/seance/${e.id}`);
  const prog = useProgression();
  const light = useLight(e);
  const ready = useReadiness(e.date);
  const t = today();
  const minutes = (e.end_min ?? 0) - (e.start_min ?? 0);
  let contenu = "";
  if (e.type === "workout") {
    const list = exercisesFor(e.payload.template ?? "haut", e.location, profile!, minutes - WARMUP_MIN, e.id, { ...prog, deload: e.payload.deload || light });
    contenu = `${list.length} exercices, ${list.reduce((n, x) => n + x.sets, 0)} séries`;
  } else if (e.type === "basket") {
    contenu = e.payload.mode === "shoot" ? "50 tirs, objectif 45 %" : `${(e.payload.games ?? []).length} jeux de dribble`;
  } else {
    const tests = testsFor(goals);
    contenu = tests.length ? tests.map((x) => x.label).join(", ") : "Sprint, détente, agilité";
  }
  const couleur = e.type === "workout" ? "var(--cat-workout)" : e.type === "basket" ? "var(--cat-basket)" : "var(--cat-match)";
  return (
    <section className="peint" style={{ marginTop: 16, "--c": couleur } as React.CSSProperties} aria-label="Prochaine séance">
      <svg className="lignes" viewBox="0 0 100 94" aria-hidden="true">
        <path d="M34 0V39H66V0M38 39A12 12 0 0 0 62 39M38 39A12 12 0 0 1 62 39M6 0V19.4A45 45 0 0 0 94 19.4V0M42 10A8 8 0 0 0 58 10M44 6H56" />
      </svg>
      <div className="row between">
        <span className="quand">{e.date === t ? "Aujourd'hui" : dayLabel(e.date)}</span>
        {e.date === t && ready.level && SESSION_TYPES.has(e.type) ? <Link to={`/evenement/${e.id}`} aria-label="Forme du jour"><ReadyDot level={ready.level} /></Link> : null}
      </div>
      <div className="heure">{range(e.start_min, null) || "Libre"}</div>
      <div className="titre">{e.title}</div>
      <div className="infos">{contenu}<br />{minutes > 0 ? `${minutes} min` : ""}{PLACE_LABEL[e.location ?? ""] ? `, ${PLACE_LABEL[e.location ?? ""].toLowerCase()}` : ""}{light ? ", allégée ce matin" : ""}{isPartial(e) ? ", déjà commencée" : ""}</div>
      <div className="row" style={{ gap: 8 }}>
        <button className="pb-btn primary lg" onClick={onStart}><Icon name="play" size="sm" />{running ? "Reprendre" : "Commencer"}</button>
        <Link to={`/evenement/${e.id}`} className="pb-btn lg">Voir</Link>
      </div>
    </section>
  );
}

/** Objectifs : délai estimé des deux premiers, ou invitation à en fixer. */
function GoalsCard() {
  const { goals, measurements, profile } = useApp();
  if (!profile) return null;
  if (!goals.length) {
    return (
      <Link to="/objectifs" className="pb-glass pb-li" style={{ marginTop: 10, borderRadius: "var(--radius-lg)" }}>
        <Icon name="trophy" style={{ color: "var(--heat)" }} />
        <div className="t">Fixe tes objectifs<small>Dunker, 40 % à 3 points, un bon cardio… et en combien de temps</small></div>
        <Icon name="right" size="sm" className="pb-muted" />
      </Link>
    );
  }
  return (
    <Link to="/objectifs" className="pb-glass" style={{ marginTop: 10, display: "block", color: "inherit", textDecoration: "none" }} aria-label="Mes objectifs">
      {goals.slice(0, 2).map((g) => {
        const f = forecast(g, measurements, profile);
        return (
          <div key={g.id} className="pb-li">
            <Icon name={f.reached ? "check" : "trophy"} style={{ color: f.reached ? "var(--success)" : "var(--heat)" }} />
            <div className="t">{goalTitle(g)}<small>{f.reached ? "Atteint" : f.months == null ? "Test de départ à passer" : monthsLabel(f.months)}</small></div>
          </div>
        );
      })}
      <div className="pb-li" style={{ minHeight: 44 }}><div className="t" style={{ color: "var(--primary-bright)", fontSize: 15 }}>{goals.length > 2 ? `Voir les ${goals.length} objectifs` : "Voir mes objectifs"}</div><Icon name="right" size="sm" className="pb-muted" /></div>
    </Link>
  );
}
