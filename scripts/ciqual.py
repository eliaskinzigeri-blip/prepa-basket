"""Table CIQUAL 2025 (Anses, CC BY 4.0, doi:10.5281/zenodo.17550133) → src/data/ciqual.json : [nom, kcal, protéines, glucides, lipides] pour 100 g.
Usage : python3 scripts/ciqual.py alim_2025_11_03.xml "Table Ciqual 2025_ENG_2025_11_03.xlsx" """
import json, re, sys
import openpyxl

noms = {}
for bloc in re.findall(r"<ALIM>.*?</ALIM>", open(sys.argv[1], encoding="utf-8", errors="replace").read(), re.S):
    c, n = re.search(r"<alim_code>\s*(\d+)", bloc), re.search(r"<alim_nom_fr>(.*?)</alim_nom_fr>", bloc, re.S)
    if c and n: noms[int(c[1])] = n[1].strip().replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&").replace("&apos;", "'")
f = openpyxl.load_workbook(sys.argv[2], read_only=True)
ws = max(f.worksheets, key=lambda w: w.max_column or 0)
lignes = ws.iter_rows(values_only=True)
for tete in lignes:
    if any(str(x) == "alim_code" for x in tete): break
t = [" ".join(str(x or "").split()) for x in tete]
col = lambda *m: next(i for i, x in enumerate(t) if all(k in x.lower() for k in m))
C, K, P, G, L = t.index("alim_code"), col("energy", "regulation", "kcal"), col("protein (g"), col("carbohydrate"), col("fat (g")
def val(x):
    s = str(x or "").replace(",", ".").replace("<", "").strip()
    if s in ("traces",): return 0.0
    try: return round(float(s), 1)
    except ValueError: return None
out = []
for r in lignes:
    if r[C] is None or int(r[C]) not in noms: continue
    k, p, g, l = (val(r[i]) for i in (K, P, G, L))
    if None in (p, g, l): continue
    if k is None: k = round(4 * p + 4 * g + 9 * l, 1)
    out.append([noms[int(r[C])], round(k), p, g, l])
out.sort(key=lambda x: x[0].lower())
json.dump(out, open("src/data/ciqual.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "aliments")
