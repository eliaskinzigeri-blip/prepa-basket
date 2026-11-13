// Contrôle sur une vidéo qui n'a pas servi au réglage : les 7 tirs du revoir de 16 h 42.
// usage : python holdout_prep.py <dossier> puis node holdout.cjs <dossier> [rayon du cercle en px, 27 = les 36 px par défaut]
const fs = require("fs"), path = require("path");
const app = path.join(__dirname, "../..");
const esb = require(require.resolve("esbuild", { paths: [app] }));
const dir = process.argv[2];
const R = +process.argv[3] || 27;
const bundle = (f, o) => { const js = path.join(dir, o); esb.buildSync({ entryPoints: [path.join(app, f)], outfile: js, bundle: true, format: "cjs", platform: "node", logLevel: "error" }); delete require.cache[js]; return require(js); };
const { MotionBall } = bundle("src/vision/motionBall.ts", "m_b.cjs");
const { ShotTracker } = bundle("src/vision/shot.ts", "s_b.cjs");
const W = 640, H = 296, FS = W * H * 4, fd = fs.openSync(path.join(dir, "h.rgba"), "r"), N = (fs.fstatSync(fd).size / FS) | 0;
const SW = 320, SH = 148;
const RIM = { x: 290, y: 84, r: R };
const m = new MotionBall();
m.setRim(RIM.x / W, RIM.y / H, RIM.r / W);
const tr = new ShotTracker(RIM, (2 * RIM.r) / 0.45, 3.05, W, H);
const b = Buffer.alloc(FS), o = new Uint8ClampedArray(SW * SH * 4);
for (let n = 0; n < N; n++) {
  fs.readSync(fd, b, 0, FS, n * FS);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    let r = 0, g = 0, bl = 0;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = ((y * 2 + v) * W + x * 2 + u) * 4; r += b[i]; g += b[i + 1]; bl += b[i + 2]; }
    const p = (y * SW + x) * 4; o[p] = r / 4; o[p + 1] = g / 4; o[p + 2] = bl / 4; o[p + 3] = 255;
  }
  const t = n * 16.67;
  const h = m.push({ width: SW, height: SH, data: o }, t);
  const s = tr.push(h ? { t, x: h.x * 2, y: h.y * 2, r: h.r * 2 } : null, { spot: "libre", releaseMs: null, jumpCm: null, elbow: null, net: m.net, t });
  if (s) console.log((n / 30).toFixed(1) + " s", s.made ? "RÉUSSI" : "raté");
}
