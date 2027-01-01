// deno run -A --node-modules-dir=none qwen.ts test|reglage [n] [v1] : v1 = première consigne, sinon celle de l'app. À lancer à côté de img/ et de jeton.
import type { Vaisselle } from "../../supabase/functions/nutrition/meal.ts";
const V1 = Deno.args.includes("v1"), { food, mealSystem, parseJson, totals } = await import(new URL(V1 ? "./meal-v1.ts" : "../../supabase/functions/nutrition/meal.ts", import.meta.url).href);
const jeton = Deno.readTextFileSync("jeton").trim(), ids: number[] = JSON.parse(Deno.readTextFileSync("lot.json"))[Deno.args[0]].slice(0, Number(Deno.args[1]) || 99);
const A = "Le mangeur est un garçon de 13 ans, basketteur, en pleine croissance. Adapte les portions et les repères à sa taille et à son poids.";
const V: Vaisselle[] = [{ type: "assiette", nom: "assiette blanche", diametre: 27.5, fond: 17, profondeur: 2 }];
const F = `qwen-${Deno.args[0]}${V1 ? "" : "-v2"}.jsonl`, faits = new Set((() => { try { return Deno.readTextFileSync(F).trim().split("\n").map((l) => { const x = JSON.parse(l); return x.dish + x.mode; }); } catch { return []; } })());
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
for (const d of ids) for (const mode of Deno.env.get("MODES")?.split(",") ?? ["seul", "vaisselle"]) {
  if (faits.has(d + mode)) continue;
  const b = Deno.readFileSync(`img/${d}.jpg`); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  const content = [{ type: "text", text: "Analyse ce repas en photo." }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + btoa(s) } }];
  let surcharges = 0;
  for (let e = 0; e < 8; e++) {
    const r = await fetch("https://emlwxdeugtzmbhlixgbb.supabase.co/functions/v1/banc-repas", { method: "POST", headers: { "x-banc": jeton, "content-type": "application/json" }, body: JSON.stringify({ system: mealSystem(A, mode === "vaisselle" ? V : []) + "\nRéponds uniquement par un objet JSON valide.", content }) }).then((x) => x.json()).catch((x) => ({ erreur: String(x) }));
    if (r.status === 200) { const j = parseJson(r.texte ?? ""); const foods = ((j?.foods ?? []) as any[]).map(food).filter(Boolean) as any[];
      Deno.writeTextFileSync(F, JSON.stringify({ dish: d, mode, ms: r.ms, surcharges, foods, total: totals(foods), reperes: j?.reperes, usage: r.usage?.total_tokens }) + "\n", { append: true });
      console.log(d, mode, r.ms, totals(foods).calories, foods.reduce((n, f) => n + (f.quantity ?? 0), 0) + "g", JSON.stringify(r.limites)); break; }
    if (/per day/.test(r.erreur ?? "")) { console.log("Quota Groq du jour épuisé : relancer demain, le test reprendra où il en est."); Deno.exit(3); }
    surcharges++; const w = Math.min(60, Number(r.limites?.["retry-after"] ?? 15)); console.log(d, mode, "essai", r.status, (r.erreur ?? "").slice(0, 160), w); await pause(w * 1000 + 500);
  }
}
