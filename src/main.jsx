import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'

/* ══════════════════════════════════════════════════════════════════════════
 *  LES VISITES (18/10/2026) — combien de monde lit le site, et d'où
 *
 *  Le site n'a ni compte ni base de données : jusqu'ici on ne savait RIEN des
 *  visiteurs. Ce composant envoie une vue anonyme à Vercel à chaque page
 *  (et à chaque changement de page du routeur), ce qui donne :
 *
 *      · les vues par page        · les visiteurs uniques
 *      · les visiteurs « en direct »  · le pays, l'appareil, le référent
 *
 *  ⚠ IL FAUT L'ACTIVER UNE FOIS DANS VERCEL, sinon l'envoi reste sans effet :
 *      vercel.com → projet bahja-turf → onglet Analytics → Enable
 *
 *  ⚠ AUCUN NOM, AUCUN COOKIE D'IDENTITÉ : Vercel compte des visites, pas des
 *    personnes (mesure agrégée et sans cookie). Rien n'est envoyé au site.
 * ══════════════════════════════════════════════════════════════════════════ */
import { Analytics } from '@vercel/analytics/react'

/* ── L'ORDRE COMPTE (18/10/2026) ────────────────────────────────────────────
 * ① Bootstrap 5 : la grille, les utilitaires, les composants.
 * ② les icônes (bi bi-trophy…).
 * ③ NOTRE thème néon, chargé EN DERNIER : il redessine le fond sombre, les
 *    cartes de verre, les halos, et il a le dernier mot sur les classes que
 *    Bootstrap définit aussi (.container, .card, .btn, .badge, .nav).
 *    Inverser ① et ③ rendrait les pages blanches — ne pas le faire.
 */
import 'bootstrap/dist/css/bootstrap.min.css'
import 'bootstrap-icons/font/bootstrap-icons.css'
import './index.css'
/* la mise en page téléphone — après le thème, elle n'a que le dernier mot sur
 * les largeurs, jamais sur les couleurs (voir src/mobile.css). */
import './mobile.css'

/* ══════════════════════════════════════════════════════════════════════════
 * LA GARDE D'URGENCE — un plantage ne doit JAMAIS laisser une page blanche
 *
 * Le 17/10/2026 la page /quinte a jeté :
 *
 *   Uncaught NotFoundError: Failed to execute 'insertBefore' on 'Node':
 *   The node before which the new node is to be inserted is not a child
 *   of this node.
 *       at commitPlacement → commitMutationEffectsOnFiber → …
 *   The above error occurred in the <b> component
 *
 * Ce que ce message veut dire, exactement :
 *
 *   – React a mis à jour le DOM à partir de son arbre virtuel ;
 *   – le VRAI DOM ne correspondait plus à cet arbre ;
 *   – la cause n'est donc PAS dans le code de la page : c'est le DOM qui a
 *     été modifié SOUS React. Les trois causes connues, dans l'ordre :
 *      ① la traduction automatique du navigateur (Google Translate réécrit
 *        les nœuds de texte — la page est en français, l'auteur lit l'arabe) ;
 *      ② une extension qui touche au DOM ;
 *      ③ un rechargement du serveur Vite en pleine mise à jour (HMR : les
 *        dépendances sont ré-optimisées, le hash `?v=…` change, la page se
 *        recharge au milieu d'un commit).
 *
 *   – React a alors CHERCHÉ une garde d'erreur (c'est le `logCapturedError`
 *     visible dans la console). Il n'en a trouvé aucune, donc il a démonté
 *     TOUT l'arbre : écran vide, sans un mot.
 *
 * Cette garde ne cache rien et ne corrige aucune donnée : elle transforme
 * l'écran vide en un message lisible + un bouton. L'archive, les tickets et
 * les fichiers sur le disque ne sont pas touchés — c'est de l'affichage pur.
 * ══════════════════════════════════════════════════════════════════════════ */

class Garde extends React.Component {
  constructor(props) {
    super(props)
    this.state = { erreur: null, info: null }
  }

  static getDerivedStateFromError(erreur) {
    return { erreur }
  }

  componentDidCatch(erreur, info) {
    this.setState({ info })
    /* ⚠ trace de diagnostic uniquement — jamais affichée comme une donnée.
     *   Le message d'écran reste sobre ; le détail va dans la console. */
    console.error('[Garde] plantage de rendu :', erreur, info)
  }

  render() {
    const e = this.state.erreur
    if (!e) return this.props.children

    let langue = 'fr'
    try { langue = localStorage.getItem('bahja-lang') || 'fr' } catch {}
    const ar = langue === 'ar'
    const message = String((e && e.message) || e)
    const condamne =
      /insertBefore|removeChild|appendChild|not a child of this node/i.test(message)

    return (
      <div dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'fr'} style={{
        fontFamily: 'system-ui, -apple-system, sans-serif',
        maxWidth: 760, margin: '40px auto', padding: 24,
        border: '2px solid #b91c1c', borderRadius: 12,
        background: '#fef2f2', color: '#7f1d1d', lineHeight: 1.6,
      }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>{ar ? '⚠ خطأ في العرض — توقفت الصفحة' : '⚠ Erreur d’affichage — la page s’est arrêtée'}</h1>

        <p style={{ margin: '0 0 12px', fontSize: 14 }}>
          {ar ? 'تعذر على React تحديث الشاشة. البيانات محفوظة.' : 'React n’a pas pu mettre l’écran à jour. Aucune donnée n’est perdue.'}
        </p>

        {condamne && (
          <p style={{ margin: '0 0 12px', fontSize: 14, background: '#fff', border: '1px solid #fecaca', borderRadius: 8, padding: 10 }}>
            {ar
              ? 'السبب الأرجح: المتصفح عدّل الصفحة. أعد التحميل، واقطع الترجمة التلقائية على هذا الموقع.'
              : <><b>Cause la plus probable :</b> le navigateur a modifié la page sous React (traduction automatique). Recharge la page ; si ça revient, coupe la traduction sur ce site.</>}
          </p>
        )}

        <pre style={{
          background: '#fff', border: '1px solid #fecaca', borderRadius: 8, padding: 10,
          fontSize: 12, overflow: 'auto', whiteSpace: 'pre-wrap', margin: '0 0 14px',
        }}>{message}</pre>

        <button
          onClick={() => window.location.reload()}
          style={{
            padding: '10px 22px', borderRadius: 8, border: 'none', background: '#b91c1c',
            color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer',
          }}
        >
          {ar ? 'إعادة تحميل الصفحة' : 'Recharger la page'}
        </button>
      </div>
    )
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <Garde>
    <App />
    <Analytics />
  </Garde>,
)
