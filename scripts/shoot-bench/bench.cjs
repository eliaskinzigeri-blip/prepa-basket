// Banc d'essai du Shoot : rejoue le vrai code de suivi et de comptage sur les 17 tirs réels, et donne un score.
// Prérequis : python prep.py <dossier> (images extraites du revoir, la ligne de l'app y est effacée).
// usage : node bench.cjs <dossier> [rayon du cercle en px, 25 = les 36 px par défaut de l'app] [--debug]
//   --multi        : comptage du shoot à plusieurs (un compteur par ballon), sur la même vidéo à un ballon
//   --deux=<s>     : deux ballons en même temps — le joueur du 1er clip est incrusté dans le 2e, décalé de <s> secondes
const fs = require("fs"), path = require("path");
const app = path.join(__dirname, "../..");
const esb = require(require.resolve("esbuild", { paths: [app] }));
const dir = process.argv[2];
const R = +process.argv[3] || 25;
const DEBUG = process.argv.includes("--debug");
const deuxArg = process.argv.find((a) => a.startsWith("--deux="));
const DEUX = deuxArg ? +deuxArg.slice(7) : null;
const MULTI = !process.argv.includes("--solo") && (process.argv.includes("--multi") || DEUX != null);
const bundle = (f, o) => { const js = path.join(dir, o); esb.buildSync({ entryPoints: [path.join(app, f)], outfile: js, bundle: true, format: "cjs", platform: "node", logLevel: "error" }); delete require.cache[js]; return require(js); };
const { MotionBall } = bundle("src/vision/motionBall.ts", "m_b.cjs");
const { ShotTracker } = bundle("src/vision/shot.ts", "s_b.cjs");
const { MultiShot } = bundle("src/vision/multiShot.ts", "ms_b.cjs");
const W = 598, H = 344, FS = W * H * 4, fd = fs.openSync(path.join(dir, "d.rgba"), "r"), N = (fs.fstatSync(fd).size / FS) | 0;
const SW = 299, SH = 172;
const A = 1503; // images du premier clip
const RIM = { x: 230, y: 110, r: R };

// Résultat vérifié à l'image près. Les tirs 1, 7 et 11 ne sont pas des tirs : aucun événement n'est attendu.
const EXPECTED_A = [["tir 2", 14.8, false], ["tir 3", 19.3, true], ["tir 4", 25.2, false], ["tir 5", 31.6, true], ["tir 6", 36.6, true]];
const EXPECTED_B = [
  ["tir 8", 1.6, false], ["tir 9", 9.0, false], ["tir 10", 14.8, false], ["tir 12", 27.4, false], ["tir 13", 36.2, false],
  ["tir 13 (2e)", 39.9, true], ["tir 14", 45.6, false], ["tir 15", 52.2, false], ["tir 16", 56.0, false], ["tir 17", 61.9, false],
];
const EXPECTED = DEUX == null
  ? [...EXPECTED_A.map(([n, t, m]) => [n, "A", t, m]), ...EXPECTED_B.map(([n, t, m]) => [n, "B", t, m])]
  : [...EXPECTED_B.map(([n, t, m]) => [n, "B", t, m]), ...EXPECTED_A.map(([n, t, m]) => [n + " (2e ballon)", "B", t + DEUX, m])].filter((e) => e[2] < (N - A) / 30 - 1).sort((a, b) => a[2] - b[2]);
const clipTime = (n) => (n < A ? ["A", n / 30] : ["B", (n - A) / 30]);

const m = new MotionBall();
m.setRim(RIM.x / W, RIM.y / H, RIM.r / W);
const tr = new ShotTracker(RIM, (2 * RIM.r) / 0.45, 3.05, W, H);
const multi = new MultiShot(RIM, (2 * RIM.r) / 0.45, 3.05, W, H);
if (DEBUG) {
  const orig = tr.netMoved.bind(tr);
  tr.netMoved = (from) => {
    const v = tr.netLog.filter((n) => n.t >= from + 400 && n.t <= from + 700).map((n) => n.v).sort((a, b) => a - b);
    console.log("   filet : médiane", (v[v.length >> 1] ?? 0).toFixed(3), "max", (v.at(-1) ?? 0).toFixed(3), "part>0,08", (v.filter((x) => x >= 0.08).length / (v.length || 1)).toFixed(2));
    return orig(from);
  };
}
const b = Buffer.alloc(FS), b2 = Buffer.alloc(FS), o = new Uint8ClampedArray(SW * SH * 4);
// --deux : on n'incruste du 1er clip que ses objets ronds en mouvement (ballon, mains), vus par son propre suivi,
// et la zone du filet quand c'est lui qui bouge le plus : le décor et la lumière restent ceux du 2e clip.
const half = (src, dst) => {
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    let r = 0, g = 0, bl = 0;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = ((y * 2 + v) * W + x * 2 + u) * 4; r += src[i]; g += src[i + 1]; bl += src[i + 2]; }
    const q = (y * SW + x) * 4; dst[q] = r / 4; dst[q + 1] = g / 4; dst[q + 2] = bl / 4; dst[q + 3] = 255;
  }
};
const mA = new MotionBall(), mB = new MotionBall();
for (const k of [mA, mB]) k.setRim(RIM.x / W, RIM.y / H, RIM.r / W);
const oA = new Uint8ClampedArray(SW * SH * 4), oB = new Uint8ClampedArray(SW * SH * 4);
let pasted = 0;
const events = [];
for (let n = DEUX != null ? A : 0; n < N; n++) {
  fs.readSync(fd, b, 0, FS, n * FS);
  if (DEUX != null) {
    const i = n - A - Math.round(DEUX * 30);
    const tt = n * 16.67;
    half(b, oB); mB.push({ width: SW, height: SH, data: oB }, tt);
    if (i >= 300 && i < 1350) { // partie stable du 1er clip : avant 10 s et après 45 s, la caméra bougeait
      fs.readSync(fd, b2, 0, FS, i * FS);
      half(b2, oA); mA.push({ width: SW, height: SH, data: oA }, tt);
      const disks = mA.live.map((k) => ({ x: k.x * 2, y: k.y * 2, r: Math.max(6, k.r * 2 * 1.8) }));
      if (disks.length) pasted++;
      for (const d of disks) {
        for (let y = Math.max(0, Math.floor(d.y - d.r)); y <= Math.min(H - 1, Math.ceil(d.y + d.r)); y++)
          for (let x = Math.max(0, Math.floor(d.x - d.r)); x <= Math.min(W - 1, Math.ceil(d.x + d.r)); x++) {
            if ((x - d.x) ** 2 + (y - d.y) ** 2 > d.r * d.r) continue;
            const q = (y * W + x) * 4; b[q] = b2[q]; b[q + 1] = b2[q + 1]; b[q + 2] = b2[q + 2];
          }
      }
      // filet : celui du clip où il bouge le plus (un panier du 1er clip doit faire bouger le filet du montage)
      if (mA.net > mB.net) {
        for (let y = Math.round(RIM.y - RIM.r * 0.4); y <= Math.round(RIM.y + RIM.r * 1.6); y++)
          for (let x = Math.round(RIM.x - RIM.r * 1.2); x <= Math.round(RIM.x + RIM.r * 1.2); x++) {
            const q = (y * W + x) * 4; b[q] = b2[q]; b[q + 1] = b2[q + 1]; b[q + 2] = b2[q + 2];
          }
      }
    }
  }
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    let r = 0, g = 0, bl = 0;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = ((y * 2 + v) * W + x * 2 + u) * 4; r += b[i]; g += b[i + 1]; bl += b[i + 2]; }
    const p = (y * SW + x) * 4; o[p] = r / 4; o[p + 1] = g / 4; o[p + 2] = bl / 4; o[p + 3] = 255;
  }
  const t = n * 16.67; // le revoir est au ralenti ×0,5
  const h = m.push({ width: SW, height: SH, data: o }, t);
  const ctx = { spot: "libre", releaseMs: null, jumpCm: null, elbow: null, net: m.net, t };
  const found = MULTI
    ? multi.push(t, h ? { x: h.x * 2, y: h.y * 2, r: h.r * 2 } : null, m.live.map((k) => ({ id: k.id, x: k.x * 2, y: k.y * 2, r: k.r * 2 })), ctx)
    : [tr.push(h ? { t, x: h.x * 2, y: h.y * 2, r: h.r * 2 } : null, ctx)].filter(Boolean);
  for (const s of found) {
    const [clip, ct] = clipTime(n);
    events.push({ clip, t: ct, made: s.made });
    if (DEBUG) console.log(clip + ct.toFixed(1), s.made ? "RÉUSSI" : "raté", "départ vu :", s.measured, "lâcher", Math.round(s.releasePt.x), Math.round(s.releasePt.y), "pts", s.path.length, "haut", s.apex, "angle", s.angle, "v", s.speed, "durée", Math.round(s.t1 - s.t0 - 1800), "fin", s.path.at(-1).map((v, i) => Math.round(v * (i ? 344 : 598))), "min y", Math.round(Math.min(...s.path.map((q) => q[1])) * 344), "dx", Math.round((s.path.at(-1)[0] - s.path[0][0]) * 598));
  }
}
// on associe chaque tir attendu à l'événement le plus proche dans le même clip
let ok = 0;
const used = new Set();
for (const [name, clip, t, made] of EXPECTED) {
  let best = null, bd = 2.4;
  events.forEach((e, i) => { if (!used.has(i) && e.clip === clip && Math.abs(e.t - t) < bd) { bd = Math.abs(e.t - t); best = i; } });
  if (best == null) { console.log("MANQUÉ ", name, "attendu", made ? "réussi" : "raté", "vers", clip + t.toFixed(1)); continue; }
  used.add(best);
  const good = events[best].made === made;
  if (good) ok++;
  console.log(good ? "ok     " : "FAUX   ", name, "attendu", made ? "réussi" : "raté", "| app :", events[best].made ? "réussi" : "raté", "à", clip + events[best].t.toFixed(1));
}
const extra = events.filter((_, i) => !used.has(i));
for (const e of extra) console.log("EN TROP", e.clip + e.t.toFixed(1), e.made ? "réussi" : "raté");
// 15 vrais tirs + 3 faux à ignorer (tirs 1, 7, 11) ; à deux ballons : tous les vrais tirs, et rien en trop
const fakes = DEUX != null ? 0 : 3;
const total = EXPECTED.length + fakes;
const score = DEUX != null ? Math.max(0, ok - extra.length) : ok + Math.max(0, 3 - extra.length);
console.log(`SCORE${MULTI ? (DEUX != null ? ` deux ballons (décalage ${DEUX} s)` : " à plusieurs") : ""} ${score}/${total} = ${Math.round((score / total) * 100)} %`);
