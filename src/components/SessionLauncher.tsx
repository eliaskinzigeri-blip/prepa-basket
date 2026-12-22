import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../state/app";
import { Icon, type IconName } from "./Icon";
import { Chip, Notice, Sheet } from "./ui";
import { GAMES, TEMPLATES, injuredOn } from "../data/catalog";
import { hasRower } from "../lib/rower/plans";
import { range, today } from "../lib/format";
import { PLACE_LABEL, startPath } from "../lib/nav";

// Lanceur de séance : n'importe quelle séance, tout de suite. On choisit le type (workout, dribble, shoot, tests,
// rameur), puis on lance. Une séance déjà prévue aujourd'hui : le bouton propose d'abord de la commencer maintenant.

const SESSION_TYPES = new Set(["workout", "basket", "test"]);
// Ordre d'affichage des workouts (tous les modèles du programme)
const WORKOUTS = ["muscle", "detente", "explosivite", "vitesse", "force", "appuis", "endurance", "haut", "jambes", "recup"];

type Choice =
  | { kind: "workout"; template: string }
  | { kind: "dribble"; game: string }
  | { kind: "shoot" }
  | { kind: "tests" }
  | { kind: "rameur" };

export function SessionLauncher() {
  const { profile, events } = useApp();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState(false);   // séance prévue, mais l'élève veut en choisir une autre
  const [choice, setChoice] = useState<Choice | null>(null);
  const [place, setPlace] = useState<string>(profile?.workout_locations?.[0] ?? "maison");
  const t = today();

  // Séance prévue aujourd'hui, pas encore faite
  const planned = useMemo(() => events.filter((e) => SESSION_TYPES.has(e.type) && e.status === "planned" && e.date === t)
    .sort((a, b) => (a.start_min ?? 0) - (b.start_min ?? 0))[0] ?? null, [events, t]);

  if (!profile) return null;
  const arm = injuredOn(profile, t, "bras"), legs = injuredOn(profile, t, "jambes");
  // Blessure : seulement les séances faisables (mêmes règles que le programme)
  const workoutOk = (tpl: string) => (arm && legs ? false : arm ? tpl === "jambes" || tpl === "jambes_gauche" || tpl === "abdos" : legs ? tpl === "haut" || tpl === "recup" : tpl !== "jambes");
  const ballOk = !arm;               // tir et dribble : le bras travaille
  const testsOk = !arm && !legs;
  const rowerOk = hasRower(profile) && !arm && !legs;
  const places = (profile.workout_locations?.length ? profile.workout_locations : ["maison"]).filter((p) => PLACE_LABEL[p]);

  const close = () => { setOpen(false); setOther(false); setChoice(null); };
  const launch = () => {
    if (!choice) return;
    const path = choice.kind === "workout" ? `/seance/libre?template=${choice.template}&lieu=${place}`
      : choice.kind === "dribble" ? `/dribble/${choice.game}`
        : choice.kind === "shoot" ? "/shoot"
          : choice.kind === "tests" ? "/tests" : "/rameur";
    close();
    nav(path);
  };
  const same = (c: Choice) => JSON.stringify(c) === JSON.stringify(choice);
  const row = (c: Choice, icon: IconName, title: string, sub: string, disabled = false) => (
    <button key={JSON.stringify(c)} className="pb-li" onClick={() => setChoice(c)} disabled={disabled} aria-pressed={same(c)}
      style={{ opacity: disabled ? 0.45 : 1, background: same(c) ? "rgba(140,123,255,.18)" : undefined }}>
      <div className="pb-tile" style={{ width: 44, height: 44, color: c.kind === "workout" ? "var(--cat-workout)" : "var(--cat-basket)" }}><Icon name={icon} size="sm" /></div>
      <div className="t">{title}<small>{sub}</small></div>
      {same(c) ? <Icon name="check" size="sm" style={{ color: "var(--primary-bright)" }} /> : null}
    </button>
  );

  return (
    <>
      <button className="pb-btn primary block" style={{ marginTop: 14, minHeight: 56, whiteSpace: "normal", textAlign: "center" }} onClick={() => setOpen(true)}>
        <Icon name="play" size="sm" />
        {planned ? "Une séance est déjà prévue aujourd’hui : veux-tu la commencer maintenant ?" : "Lancer une séance"}
      </button>

      {open ? (
        <Sheet title={planned && !other ? "Séance prévue aujourd’hui" : "Lancer une séance"} onClose={close}>
          {planned && !other ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="pb-glass" style={{ padding: 14 }}>
                <b style={{ display: "block", fontSize: 17 }}>{planned.title}</b>
                <span className="pb-muted" style={{ fontSize: 14 }}>Prévue {planned.start_min != null ? `à ${range(planned.start_min, planned.end_min)}` : "aujourd’hui"}{planned.location ? ` · ${PLACE_LABEL[planned.location] ?? planned.location}` : ""}</span>
              </div>
              <button className="pb-btn primary block" onClick={() => { close(); nav(startPath(planned)); }}><Icon name="play" size="sm" />La commencer maintenant</button>
              <button className="pb-btn block" onClick={() => setOther(true)}>Non, choisir une autre séance</button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: 8 }}>
              {arm || legs ? <Notice>{arm && legs ? "Bras et jambes au repos aujourd’hui : aucune séance possible." : arm ? "Bras au repos : seulement les jambes, sans les bras." : "Jambes au repos : haut du corps ou récupération."}</Notice> : null}
              <div className="lbl section" style={{ margin: 0 }}>Workout</div>
              <div className="pb-glass" style={{ padding: "4px 0" }}>
                {WORKOUTS.filter((k) => TEMPLATES[k] && (k !== "jambes" || arm)).map((k) =>
                  row({ kind: "workout", template: k }, "dumbbell", TEMPLATES[k].title, `${profile.session_minutes} min · échauffement inclus`, !workoutOk(k)))}
              </div>
              {choice?.kind !== "workout" || places.length < 2 ? null : (
                <div className="pb-chips chips-wrap" role="group" aria-label="Lieu de la séance">
                  {places.map((p) => <Chip key={p} active={place === p} onClick={() => setPlace(p)}>{PLACE_LABEL[p]}</Chip>)}
                </div>
              )}
              <div className="lbl section" style={{ margin: 0 }}>Basket</div>
              <div className="pb-glass" style={{ padding: "4px 0" }}>
                {row({ kind: "shoot" }, "hoop", "Session shoot", profile.has_hoop ? "Panier maison, analyse de chaque tir" : "Sur un terrain, analyse de chaque tir", !ballOk)}
                {GAMES.filter((g) => g.mode === "dribble").map((g) => row({ kind: "dribble", game: g.id }, "ball", g.name, `${g.minutes} min · ${g.desc}`, !ballOk))}
              </div>
              <div className="lbl section" style={{ margin: 0 }}>Autres</div>
              <div className="pb-glass" style={{ padding: "4px 0" }}>
                {row({ kind: "tests" }, "timer", "Tests athlétiques", "Détente, sprint, agilité", !testsOk)}
                {hasRower(profile) ? row({ kind: "rameur" }, "rower", "Rameur", "Séance au rameur connecté", !rowerOk) : null}
              </div>
              <div style={{ position: "sticky", bottom: 0, paddingTop: 6 }}>
                <button className="pb-btn primary block" onClick={launch} disabled={!choice}>
                  <Icon name="play" size="sm" />{choice ? "Lancer la séance" : "Choisis un type de séance"}
                </button>
              </div>
            </div>
          )}
        </Sheet>
      ) : null}
    </>
  );
}
