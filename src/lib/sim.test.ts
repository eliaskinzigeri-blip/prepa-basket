import { describe, expect, it } from "vitest";
import { CORPS, DEPARTS, PANIER, avancer, espace, longueur, meilleureOccasion, note, nouveauJeu, tir, toucher, tracer, verdict, viser, type Jeu } from "./sim";
import { dist, type Pt } from "./scene";

const graine = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const idx = (t: string) => DEPARTS.findIndex((d) => d.titre.startsWith(t));
const jeu = (t: string, seed = 3, toi = "2") => nouveauJeu("intermediaire", graine(seed), toi, idx(t));
const att = (j: Jeu, id: string) => j.att.find((a) => a.id === id)!;
const garde = (j: Jeu, id: string) => j.def.find((d) => d.cible === id)!;
const joue = (j: Jeu, s: number, rng = () => 0.99, vu?: (j: Jeu) => void) => { for (let t = 0; t < s; t += 1 / 60) { avancer(j, 1 / 60, rng); vu?.(j); } };
const droit = (a: Pt, b: Pt, n = 12): Pt[] => Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);

describe("tracés de la vidéo : aucun n'est refusé", () => {
  it("un coéquipier sans ballon coupe là où on l'envoie (le 1 vers la raquette)", () => {
    const j = jeu("5 contre 5"); const autre = j.porteur === "1" ? "3" : "1";
    const but: Pt = [45, 30];
    expect(tracer(j, autre, droit(att(j, autre).pos, but))).toBe("course");
    joue(j, 2.5);
    expect(dist(att(j, autre).pos, but)).toBeLessThan(7);
  });
  it("un joueur suit exactement la courbe dessinée (ligne de fond jusqu'au coin opposé)", () => {
    const j = jeu("Un joueur"); j.def = [];
    const a = att(j, "5"), arc: Pt[] = Array.from({ length: 21 }, (_, i) => { const k = i / 20; return [a.pos[0] + (88 - a.pos[0]) * k, a.pos[1] - Math.sin(k * Math.PI) * 9]; });
    a.pos = arc[0]; j.att.filter((x) => x.id !== "5").forEach((x, i) => { x.pos = [10 + i * 25, 80]; });
    tracer(j, "5", arc);
    let ecart = 0;
    joue(j, 4, undefined, () => { ecart = Math.max(ecart, Math.min(...arc.slice(1).map((p, i) => { const q = arc[i]; const l = dist(p, q) || 1; const k = Math.max(0, Math.min(1, ((a.pos[0] - q[0]) * (p[0] - q[0]) + (a.pos[1] - q[1]) * (p[1] - q[1])) / (l * l))); return dist(a.pos, [q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k]); }))); });
    expect(ecart).toBeLessThan(0.6);
    expect(dist(a.pos, arc[20])).toBeLessThan(1);
  });
  it("le porteur dribble vers le coin, et le ballon reste avec lui", () => {
    const j = jeu("5 contre 5"); const h = att(j, j.porteur!); const id = h.id;
    const but: Pt = [h.pos[0] < 50 ? 25 : 75, 68];
    j.att.filter((a) => a.id !== id).forEach((a) => { if (dist(a.pos, but) < 12) a.pos = [50, 85]; });
    expect(tracer(j, id, droit(h.pos, but))).toBe("dribble");
    joue(j, 2.5);
    expect(j.porteur).toBe(id);
    expect(dist(j.ballon, h.pos)).toBeLessThan(0.1);
    expect(dist(h.pos, but)).toBeLessThan(6);
  });
  it("vers un coéquipier : passe ; jusqu'au cercle : tir ; appui sur le porteur : tir", () => {
    const j = jeu("5 contre 5"); const id = j.porteur!, r = j.att.find((a) => a.id !== id)!;
    expect(tracer(j, id, droit(att(j, id).pos, [r.pos[0] + 5, r.pos[1] - 4]))).toBe("passe");
    const k = jeu("5 contre 5"); expect(tracer(k, k.porteur!, droit(att(k, k.porteur!).pos, [52, 13]))).toBe("tir");
    const l = jeu("5 contre 5"); expect(toucher(l, att(l, l.porteur!).pos)).toBe("tir");
  });
  it("un doigt posé à côté vise quand même le joueur le plus proche", () => {
    const j = jeu("5 contre 5"), a = att(j, "4");
    expect(viser(j, [a.pos[0] + 6, a.pos[1] + 5])).toBe("4");
  });
  it("une action dessinée pour le receveur pendant la passe se joue à la réception", () => {
    const j = jeu("5 contre 5"); const id = j.porteur!, r = j.att.find((a) => a.id !== id)!;
    j.def = []; toucher(j, r.pos);
    expect(tracer(j, r.id, droit(r.pos, [50, 30]))).toBe("attente");
    joue(j, 3);
    expect(j.porteur).toBe(r.id);
    expect(dist(r.pos, [50, 30])).toBeLessThan(7);
  });
});

describe("mouvements naturels", () => {
  it("personne ne se téléporte, et personne ne se superpose, sur 200 possessions jouées au hasard", () => {
    const rng = graine(9); let vmax = 0, chevauche = 0, n = 0;
    for (let k = 0; k < 200; k++) {
      const j = nouveauJeu((["debutant", "intermediaire", "pro"] as const)[k % 3], rng, "2");
      for (let c = 0; c < 6 && !j.fin; c++) {
        const a = j.att[Math.floor(rng() * j.att.length)];
        tracer(j, a.id, droit(a.pos, [10 + rng() * 80, 18 + rng() * 55]));
        let avant = [...j.att, ...j.def].map((p) => [...p.pos] as Pt);
        joue(j, 0.9, rng, () => {
          const ici = [...j.att, ...j.def].map((p) => [...p.pos] as Pt);
          ici.forEach((p, i) => { vmax = Math.max(vmax, dist(p, avant[i]) * 60); }); avant = ici;
          for (const d of j.def) for (const e of [...j.att, ...j.def]) if (e !== d) { n++; if (dist(d.pos, e.pos) < CORPS * 0.75) chevauche++; }
          for (const p of ici) { expect(Number.isFinite(p[0])).toBe(true); }
        });
      }
    }
    expect(chevauche / n).toBeLessThan(0.004);
    expect(vmax).toBeLessThan(400); // un contact peut pousser, jamais un saut à travers le terrain (≤ 6,6 unités par image)
  });
  it("la défense réagit après l'attaque, pas en même temps", () => {
    const j = jeu("5 contre 5"); joue(j, 1);
    const id = j.porteur!, a = att(j, id), d = garde(j, id), d0 = [...d.pos] as Pt, a0 = [...a.pos] as Pt;
    tracer(j, id, droit(a.pos, [a.pos[0] < 50 ? 40 : 60, 70])); joue(j, 0.25);
    expect(dist(a.pos, a0)).toBeGreaterThan(1.5);
    expect(dist(d.pos, d0)).toBeLessThan(0.6);
  });
  it("sans action, la défense se stabilise (pas de tremblement)", () => {
    for (let i = 0; i < DEPARTS.length; i++) {
      const j = nouveauJeu("intermediaire", graine(4), "2", i); j.reste = 99; joue(j, 3);
      const p0 = j.def.map((d) => [...d.pos] as Pt); joue(j, 1);
      expect(Math.max(...j.def.map((d, k) => dist(d.pos, p0[k]))), DEPARTS[i].titre).toBeLessThan(1);
    }
  });
});

describe("logique de basket", () => {
  it("un tir du milieu du terrain ne vaut rien, un panier seul vaut le plus", () => {
    expect(tir([50, 78], []).ev).toBeLessThan(0.2);
    expect(tir([50, 14], []).ev).toBeGreaterThan(1.1);
    expect(tir([17, 44], []).points).toBe(3);
    expect(tir([17, 44], [[20, 41]]).ev).toBeLessThan(tir([17, 44], []).ev * 0.6);
  });
  it("un défenseur dans le dos gêne moins qu'un défenseur de face", () => {
    expect(espace([50, 40], [[50, 48]])).toBeGreaterThan(espace([50, 40], [[50, 32]]));
  });
  it("à 2 contre 1, fixer puis passer donne un panier facile", () => {
    const j = jeu("2 contre 1"), id = j.porteur!, a = att(j, id), b = j.att.find((x) => x.id !== id)!;
    tracer(j, id, droit(a.pos, [a.pos[0] < b.pos[0] ? 40 : 60, 26])); tracer(j, b.id, droit(b.pos, [a.pos[0] < b.pos[0] ? 62 : 38, 18]));
    joue(j, 1.6); toucher(j, b.pos); joue(j, 0.5);
    expect(j.porteur).toBe(b.id);
    toucher(j, b.pos); expect(j.fin!.type).toBe("tir");
    expect(note(j.fin!)).toBeGreaterThan(75);
  });
  it("un écran libère le porteur : meilleure occasion qu'avec le même dribble sans écran", () => {
    let avec = 0, sans = 0, switchs = 0;
    for (let s = 1; s <= 30; s++) {
      const essai = (ecran: boolean) => {
        const j = jeu("Pick", s), rng = graine(s + 50); joue(j, 0.6, rng);
        const a = att(j, "1"), grand = j.att.find((x) => x.id !== "1" && x.pos[0] > 50 && x.pos[1] > 30)!, d = garde(j, "1");
        if (ecran) tracer(j, grand.id, droit(grand.pos, [d.pos[0] + 6.8, d.pos[1] + 1.5]));
        joue(j, 1.3, rng);
        tracer(j, "1", [a.pos, [a.pos[0] + 10, a.pos[1] - 2], [a.pos[0] + 17, a.pos[1] - 12], [a.pos[0] + 12, a.pos[1] - 30]]);
        let e = 0, n = 0;
        joue(j, 2, rng, () => { if (++n === 60 && ecran) tracer(j, grand.id, droit(grand.pos, [55, 18])); /* il roule vers le panier */ e = Math.max(e, meilleureOccasion(j)?.ev ?? 0); if (j.annonces.some((x) => x.texte === "SWITCH !")) switchs++; });
        return e;
      };
      avec += essai(true) / 30; sans += essai(false) / 30;
    }
    expect(avec).toBeGreaterThan(sans + 0.08);
    expect(switchs).toBeGreaterThan(0);
  });
  it("le verdict nomme le coéquipier mieux placé seulement s'il l'était", () => {
    const j = jeu("5 contre 5"); const id = j.porteur!, libre = j.att.find((a) => a.id !== id && a.id === "4")!;
    j.def.forEach((d, i) => { d.pos = i === 0 ? [att(j, id).pos[0], att(j, id).pos[1] - 5] : [50 + i, 84]; });
    libre.pos = [50, 16];
    toucher(j, att(j, id).pos);
    expect(j.fin!.mieux?.id).toBe("4");
    expect(verdict(j.fin!).texte).toContain("Le 4 était mieux placé : près du panier");
  });
  it("une passe à travers un défenseur est coupée", () => {
    const j = jeu("5 contre 5"), id = j.porteur!, r = j.att.find((a) => a.id !== id)!;
    j.def[0].pos = [(att(j, id).pos[0] + r.pos[0]) / 2, (att(j, id).pos[1] + r.pos[1]) / 2];
    toucher(j, r.pos); joue(j, 0.8, () => 0);
    expect(j.fin?.type).toBe("interception");
  });
  it("chaque départ est jouable et aucun joueur n'est posté au milieu du terrain sans raison", () => {
    for (let i = 0; i < DEPARTS.length; i++) for (let s = 1; s < 8; s++) {
      const j = nouveauJeu("intermediaire", graine(s), "2", i);
      expect(j.porteur).not.toBeNull();
      if (!DEPARTS[i].def) for (const a of j.att) expect(dist(a.pos, PANIER), DEPARTS[i].titre).toBeLessThan(58);
      expect(meilleureOccasion(j)).not.toBeNull();
    }
    expect(longueur([[0, 0], [3, 4]])).toBe(5);
  });
});

describe("écrans demandés au doigt", () => {
  const pick = DEPARTS.findIndex((d) => d.titre === "Pick and roll");
  const essai = (graine: number, ecran: boolean, vise: "porteur" | "defenseur", decal: Pt) => {
    let s = graine * 131 + 7; const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const j = nouveauJeu("intermediaire", rng, "2", pick), h = j.att.find((a) => a.id === j.porteur)!, g = j.att.find((a) => a.id === "5")!, d = j.def.find((x) => x.cible === h.id)!;
    let ordre = null;
    if (ecran) { const b = vise === "porteur" ? h.pos : d.pos; ordre = tracer(j, "5", [[...g.pos] as Pt, [b[0] + decal[0], b[1] + decal[1]]]); }
    for (let k = 0; k < 110; k++) avancer(j, 1 / 60, rng);
    // Même course dans les deux cas : autour du défenseur par la gauche, vers le panier
    const pose = !!g.ecran?.pose, x = h.pos[0], y = h.pos[1];
    h.chemin = [[x - 13, y - 3], [x - 14, y - 12]];
    let e = 0; for (let k = 0; k < 78; k++) { avancer(j, 1 / 60, rng); if (k >= 54) e += espace(h.pos, j.def.map((q) => q.pos)) / 24; } // une fois l'écran passé
    return { ordre, pose, e };
  };
  it("un trait approximatif vers le porteur ou son défenseur pose toujours un écran", () => {
    for (let g = 1; g <= 12; g++) for (const v of ["porteur", "defenseur"] as const) for (const dec of [[0, 0], [5, 3], [-5, 2], [0, 6]] as Pt[]) {
      const r = essai(g, true, v, dec);
      expect(r.ordre).toBe("ecran"); expect(r.pose, `graine ${g} ${v} ${dec}`).toBe(true);
    }
  });
  it("l'écran sert à quelque chose : au moins 60 cm d'espace en plus pour le porteur", () => {
    let avec = 0, sans = 0;
    for (let g = 1; g <= 30; g++) { avec += essai(g, true, "defenseur", [-4, 0]).e / 30; sans += essai(g, false, "defenseur", [-4, 0]).e / 30; }
    expect(avec).toBeGreaterThan(sans + 4);
  });
});

it("un joueur contourne un coéquipier planté sur sa route au lieu de rester coincé", () => {
  for (const dx of [-3, -1, 0, 1, 3]) {
    const j = jeu("5 contre 5"), a = att(j, j.porteur === "4" ? "5" : "4"), b = j.att.find((x) => x.id !== a.id && x.id !== j.porteur)!;
    j.def.forEach((d, i) => { d.pos = [6 + i * 8, 88]; });
    a.pos = [50, 60]; b.pos = [50 + dx, 45]; b.chemin = [];
    a.chemin = [[50, 45], [50, 28]];
    joue(j, 1.6);
    expect(dist(a.pos, [50, 28]), `décalage ${dx}`).toBeLessThan(3);
  }
});

it("n'importe quel joueur, dans n'importe quelle situation à 5, arrive à poser l'écran demandé", () => {
  const rates: string[] = []; let n = 0;
  for (const [i, dep] of DEPARTS.entries()) if (dep.att.length === 5) for (let g = 1; g <= 6; g++) for (const dec of [[6, -4], [-6, 4], [0, 0]] as Pt[]) for (const id of ["1", "2", "3", "4", "5"]) {
    const rng = graine(g * 97), j = nouveauJeu("intermediaire", rng, "2", i), h = att(j, j.porteur!);
    if (id === h.id) continue;
    n++;
    const ordre = tracer(j, id, droit(att(j, id).pos, [h.pos[0] + dec[0], h.pos[1] + dec[1]]));
    joue(j, 3.2, rng); // le temps de traverser tout le terrain
    if (ordre !== "ecran" || !att(j, id).ecran?.pose) rates.push(`${dep.titre} g${g} ${id} ${dec} ${ordre} ${JSON.stringify(att(j, id).ecran)} ${att(j, id).pos.map(Math.round)} d ${j.def.find((d) => d.id === att(j, id).ecran?.sur)?.pos.map(Math.round)} h ${h.pos.map(Math.round)}`);
  }
  expect(rates.length, `${rates.length}/${n}\n${rates.slice(0, 14).join("\n")}`).toBe(0);
});
