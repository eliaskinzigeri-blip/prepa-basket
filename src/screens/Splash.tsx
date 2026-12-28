import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Notice } from "../components/ui";

export function Splash({ welcome, error, onRetry }: { welcome?: boolean; error?: string; onRetry?: () => void }) {
  return (
    <main className="pb-page screen no-nav" style={{ display: "grid", alignContent: "center", justifyItems: "center", textAlign: "center", gap: 18 }}>
      <svg viewBox="0 0 100 60" aria-hidden="true" style={{ position: "absolute", top: 0, left: "50%", width: 560, marginLeft: -280, fill: "none", stroke: "var(--bg-700)", strokeWidth: 1.2 }}><path d="M34 0V39H66V0M38 39A12 12 0 0 0 62 39M38 39A12 12 0 0 1 62 39M6 0V19.4A45 45 0 0 0 94 19.4V0M42 10A8 8 0 0 0 58 10M44 6H56" /></svg>
      <div style={{ width: 96, height: 96, borderRadius: 24, display: "grid", placeItems: "center", background: "var(--ballon)", color: "var(--bg-950)", position: "relative" }}>
        <Icon name="ball" size="lg" style={{ width: 46, height: 46 }} />
      </div>
      <h1 style={{ margin: 0, font: "850 54px/52px var(--font-display)", position: "relative" }}>Prépa Basket</h1>
      {welcome ? (
        <>
          <p className="lead" style={{ maxWidth: 300 }}>Ton programme physique et basket, placé dans ta semaine et mesuré par la caméra.</p>
          <div className="bottom-action" style={{ flexDirection: "column" }}>
            <Link className="pb-btn primary lg block" to="/inscription">Créer mon compte</Link>
            <Link className="pb-btn lg block" to="/connexion">J'ai déjà un compte</Link>
          </div>
        </>
      ) : error ? (
        <div className="col" style={{ width: "100%", maxWidth: 360 }}>
          <Notice tone="error">{error}</Notice>
          {onRetry ? <button className="pb-btn primary lg" onClick={onRetry}>Réessayer</button> : null}
        </div>
      ) : (
        <span className="spinner" role="status" aria-label="Chargement" />
      )}
    </main>
  );
}
