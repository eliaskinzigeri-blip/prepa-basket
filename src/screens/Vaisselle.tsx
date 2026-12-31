// « Ma vaisselle » : tailles mesurées à la règle, pour donner une vraie échelle aux photos de repas.
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { BackButton, Chip, Notice, Sheet, Spinner } from "../components/ui";
import { useApp } from "../state/app";
import { supabase } from "../lib/supabase";
import { fileToDataUrl } from "../lib/nutrition";
import { envoyerPhoto, nombreScans, oublierScans } from "../lib/scans";
import { chargerVaisselle, enregistrerPiece, resume, supprimerPiece, verifier, type Piece, type PieceForm, type TypePiece } from "../lib/vaisselle";

const TYPES: { id: TypePiece; un: string; plusieurs: string }[] = [
  { id: "assiette", un: "Assiette", plusieurs: "Assiettes" }, { id: "bol", un: "Bol", plusieurs: "Bols" }, { id: "couvert", un: "Couvert", plusieurs: "Couverts" },
];
const vide = (type: TypePiece): PieceForm => ({ type, nom: "", diametre: null, fond: null, profondeur: null, contenance: null, longueur: null, photo: null });

export default function Vaisselle() {
  const [pieces, setPieces] = useState<Piece[] | null>(null);
  const [form, setForm] = useState<{ id?: string; f: PieceForm } | null>(null);
  const [scans, setScans] = useState(0);
  const [oubli, setOubli] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { setPieces(await chargerVaisselle()); setScans(await nombreScans()); }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <main className="pb-page screen no-nav" style={{ paddingBottom: 48 }}>
      <div className="hdr"><BackButton to="/nutrition/scan" /></div>
      <h1 className="t" style={{ margin: "18px 0 6px" }}>Ma vaisselle</h1>
      <p className="lead">Mesure-la une seule fois avec une règle. L'app s'en sert pour connaître la vraie taille de ce qu'il y a dans ton assiette.</p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!pieces ? <Spinner /> : TYPES.map((t) => {
        const l = pieces.filter((p) => p.type === t.id);
        return (
          <section key={t.id} style={{ marginTop: 24 }}>
            <h2 className="s" style={{ marginBottom: 8 }}>{t.plusieurs}</h2>
            <div className="pb-glass">
              {l.map((p) => <button key={p.id} className="pb-li" onClick={() => setForm({ id: p.id, f: { ...p } })}><Photo chemin={p.photo} /><div className="t">{p.nom}<small>{resume(p)}</small></div><Icon name="edit" size="sm" className="pb-muted" /></button>)}
              <button className="pb-li" onClick={() => setForm({ f: vide(t.id) })}><Icon name="plus" className="pb-muted" /><div className="t">Ajouter {t.id === "assiette" ? "une assiette" : t.id === "bol" ? "un bol" : "un couvert"}</div></button>
            </div>
          </section>
        );
      })}
      {scans ? (
        <section style={{ marginTop: 32 }}>
          <h2 className="s" style={{ marginBottom: 6 }}>Ce que l'app a appris</h2>
          <p className="pb-muted" style={{ margin: "0 0 12px", fontSize: 15, lineHeight: "21px" }}>{scans} repas gardé{scans > 1 ? "s" : ""} avec leur photo et tes corrections. Toi seul peux les voir.</p>
          <button className="pb-btn danger" onClick={() => setOubli(true)}>Tout oublier</button>
        </section>
      ) : null}
      {form ? <Formulaire depart={form} onClose={() => setForm(null)} onFait={() => { setForm(null); void load(); }} /> : null}
      {oubli ? (
        <Sheet title="Tout oublier ?" onClose={() => setOubli(false)}>
          <p style={{ marginTop: 0 }}>Les photos de repas et tes corrections seront supprimées. Tes repas déjà notés et tes calories restent.</p>
          <button className="pb-btn lg danger block" onClick={() => void oublierScans().then(load, (e) => setError((e as Error).message)).finally(() => setOubli(false))}>Supprimer {scans} scan{scans > 1 ? "s" : ""}</button>
        </Sheet>
      ) : null}
    </main>
  );
}

function Photo({ chemin }: { chemin: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (chemin) void supabase.storage.from("repas").createSignedUrl(chemin, 3600).then(({ data }) => setUrl(data?.signedUrl ?? null)); }, [chemin]);
  return url ? <img src={url} alt="" width={48} height={48} style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 10, flex: "none" }} /> : null;
}

type Mesure = "diametre" | "fond" | "profondeur" | "contenance" | "longueur";
const MESURES: Record<TypePiece, { k: Mesure; label: string; aide: string; unite: string; facultatif?: boolean }[]> = {
  assiette: [
    { k: "diametre", label: "Diamètre du bord", aide: "D'un bord à l'autre, en passant par le milieu", unite: "cm" },
    { k: "fond", label: "Diamètre du fond", aide: "La partie plate au milieu", unite: "cm", facultatif: true },
    { k: "profondeur", label: "Profondeur", aide: "Pose la règle debout au milieu et lis à la hauteur du bord", unite: "cm", facultatif: true },
  ],
  bol: [
    { k: "diametre", label: "Diamètre du bord", aide: "D'un bord à l'autre, en passant par le milieu", unite: "cm" },
    { k: "fond", label: "Diamètre du fond", aide: "Mesure-le à l'intérieur", unite: "cm", facultatif: true },
    { k: "profondeur", label: "Profondeur", aide: "Règle debout au milieu, à la hauteur du bord", unite: "cm", facultatif: true },
    { k: "contenance", label: "Contenance", aide: "Remplis-le d'eau et mesure avec un verre doseur", unite: "ml", facultatif: true },
  ],
  couvert: [{ k: "longueur", label: "Longueur", aide: "D'un bout à l'autre", unite: "cm" }],
};

function Formulaire({ depart, onClose, onFait }: { depart: { id?: string; f: PieceForm }; onClose: () => void; onFait: () => void }) {
  const { session } = useApp();
  const [nom, setNom] = useState(depart.f.nom);
  const [txt, setTxt] = useState<Partial<Record<Mesure, string>>>(() => Object.fromEntries(MESURES[depart.f.type].map(({ k }) => [k, depart.f[k] == null ? "" : String(depart.f[k]).replace(".", ",")])));
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const type = TYPES.find((t) => t.id === depart.f.type)!;
  const nb = (s?: string) => { const v = Number((s ?? "").replace(",", ".").trim()); return s?.trim() && Number.isFinite(v) && v > 0 ? v : null; };
  async function enregistrer() {
    const f: PieceForm = { type: depart.f.type, nom: nom.trim(), diametre: nb(txt.diametre), fond: nb(txt.fond), profondeur: nb(txt.profondeur), contenance: nb(txt.contenance), longueur: nb(txt.longueur), photo: depart.f.photo };
    const err = verifier(f);
    if (err) return setError(err);
    setBusy(true); setError(null);
    try {
      if (photo && session) {
        const chemin = await envoyerPhoto(photo, session.user.id, "vaisselle");
        if (chemin) { if (f.photo) void supabase.storage.from("repas").remove([f.photo]); f.photo = chemin; }
      }
      await enregistrerPiece(f, depart.id); onFait();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title={depart.id ? depart.f.nom : `Nouve${type.id === "assiette" ? "lle assiette" : type.id === "bol" ? "au bol" : "au couvert"}`} onClose={onClose}>
      <div className="col" style={{ gap: 14 }}>
        {depart.f.type === "couvert" && !depart.id ? <div className="pb-chips chips-wrap">{["Fourchette", "Couteau", "Cuillère à soupe", "Petite cuillère"].map((n) => <Chip key={n} active={nom === n} onClick={() => setNom(n)}>{n}</Chip>)}</div> : null}
        <div><label className="lbl" htmlFor="nom">Nom</label><input id="nom" className="input" style={{ marginTop: 6 }} maxLength={40} value={nom} onChange={(e) => setNom(e.target.value)} placeholder={type.id === "assiette" ? "Assiette blanche" : type.id === "bol" ? "Bol du matin" : "Fourchette"} autoComplete="off" /></div>
        {MESURES[depart.f.type].map((m) => (
          <div key={m.k} className="row between" style={{ gap: 12 }}>
            <label htmlFor={m.k} style={{ flex: 1, minWidth: 0 }}><b>{m.label}</b>{m.facultatif ? <span className="pb-subtle"> (facultatif)</span> : null}<br /><span className="pb-muted" style={{ fontSize: 14, lineHeight: "18px" }}>{m.aide}</span></label>
            <span className="scan-qty"><input id={m.k} className="input pb-num" inputMode="decimal" style={{ width: 84 }} value={txt[m.k] ?? ""} onChange={(e) => setTxt((v) => ({ ...v, [m.k]: e.target.value }))} /><span className="pb-muted">{m.unite}</span></span>
          </div>
        ))}
        <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void fileToDataUrl(f, 1280, 0.85).then(setPhoto); }} />
        {photo ? <img src={photo} alt="Photo choisie" style={{ width: "100%", maxHeight: 200, objectFit: "cover", borderRadius: 12 }} /> : null}
        <button className="pb-btn" onClick={() => ref.current?.click()}><Icon name="camera" size="sm" />{photo || depart.f.photo ? "Changer la photo" : "Ajouter une photo"}</button>
        <p className="pb-subtle" style={{ margin: 0, fontSize: 14 }}>Pose la règle à la hauteur du bord, pas au fond : plus elle est loin de l'appareil, plus elle paraît petite.</p>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <button className="pb-btn primary lg block" disabled={busy} onClick={enregistrer}>Enregistrer</button>
        {depart.id ? <button className="pb-btn danger block" disabled={busy} onClick={() => void supprimerPiece({ ...depart.f, id: depart.id! }).then(onFait, (e) => setError((e as Error).message))}>Supprimer</button> : null}
      </div>
    </Sheet>
  );
}
