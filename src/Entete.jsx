import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { useAcces, aDroit, deconnecter } from './lib/acces.js'
import { useLang, LangToggle } from './lib/langue.jsx'

/* ══════════════════════════════════════════════════════════════════════════
 *  src/Entete.jsx — LE BANDEAU COMMUN (18/10/2026)
 * ══════════════════════════════════════════════════════════════════════════ */

const LIENS = [
  { cle: 'analyse', to: '/', libelleKey: 'nav_analyse', libelle: 'Analyse course', icone: 'bi-clipboard2-pulse' },
  /* QUINTÉ masquée (redirigée vers le GÉNÉRATEUR dans App.jsx) — pas de lien nav. */
  /* ANALYSE BAHJA — la page DNA COURSE, son propre onglet. */
  { cle: 'dna', to: '/dna', libelleKey: 'nav_dna', libelle: 'ANALYSE BAHJA', icone: 'bi-cpu' },
  /* GENERATEUR QUINTE BAHJA TURF — son propre onglet, sa propre lumière. */
  { cle: 'generateur', droit: 'analyse', to: '/generateur-bahja-turf', libelleKey: 'nav_generateur', libelle: 'GENERATEUR QUINTE BAHJA TURF', icone: 'bi-magic' },
  { cle: 'generateur-coursses', droit: 'analyse', to: '/generateur-coursses', libelleKey: 'nav_generateur_coursses', libelle: 'GÉNÉRATEUR COURSES', icone: 'bi-graph-up-arrow' },
  { cle: 'presse', to: '/presse', libelleKey: 'nav_presse', libelle: 'Presse', icone: 'bi-newspaper' },
  { cle: 'lives', to: '/lives', libelleKey: 'nav_lives', libelle: 'Lives', icone: 'bi-broadcast' },
  { cle: 'resultats', to: '/resultats', libelleKey: 'nav_resultats', libelle: 'Resultats', icone: 'bi-list-ol' },
]

export default function Entete({ page }) {
  const acces = useAcces()
  const { t } = useLang()
  const [menu, setMenu] = useState(false)
  useEffect(() => { setMenu(false) }, [page])
  useEffect(() => {
    const f = () => setMenu(false)
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  /* ON NE MONTRE QUE CE QUI S'OUVRE. */
  const connecte = acces.pret && acces.connecte
  const liens = LIENS
    .filter((l) => !l.dev || import.meta.env.DEV)
    .filter((l) => !connecte || aDroit(acces.pages, l.droit || l.cle))

  return (
    <>
    <header className="entete">
      <div className="entete-in">

        <Link to="/" className="entete-logo" title={t('nav_analyse')}>
          <img src="/logo-bahja-turf.jpg" alt="Bahja TURF" onError={(e) => { e.currentTarget.style.display = 'none' }} />
        </Link>

        <nav className={'entete-nav' + (menu ? ' ouvert' : '')}>
          {liens.map((l) => (
            <Link
              key={l.cle}
              to={l.to}
              className={`entete-lien p-${l.cle}${page === l.cle ? ' actif' : ''}`}
              aria-current={page === l.cle ? 'page' : undefined}
              onClick={() => setMenu(false)}
            >
              <i className={`bi ${l.icone}`} aria-hidden="true" />
              <span>{t(l.libelleKey) || l.libelle}</span>
            </Link>
          ))}
        </nav>

        {/* qui est connecté — et de quoi sortir */}
        <div className="entete-droite" style={{ display: 'flex', alignItems: 'center', gap: 9, marginLeft: 6 }}>
          <LangToggle />
          {connecte && (
          <>
            <span className="entete-nom" title={acces.abonnement && acces.abonnement.fin
              ? 'abonnement jusqu\'au ' + acces.abonnement.fin.split('-').reverse().join('/')
              : 'abonnement sans limite'}
              style={{ fontSize: 12, color: '#a9b6c9', whiteSpace: 'nowrap' }}>
              <i className="bi bi-person-circle" /> {acces.nom}
            </span>
            <button
              className="entete-sortie"
              onClick={async () => { await deconnecter(); window.location.href = '/' }}
              title={t('nav_deconnexion')}
              style={{ padding: '5px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 11.5, fontWeight: 700, color: '#e2e8f0', background: 'rgba(148,163,184,.14)', border: '1px solid rgba(148,163,184,.3)' }}>
              <i className="bi bi-box-arrow-right" /> <span>{t('nav_deconnexion')}</span>
            </button>
          </>
          )}
          <button
            className="entete-burger"
            onClick={() => setMenu((v) => !v)}
            aria-expanded={menu}
            aria-label="Menu"
            title="Menu"
          >
            <i className={'bi ' + (menu ? 'bi-x-lg' : 'bi-list')} />
          </button>
        </div>

      </div>
    </header>

    {/* LA BIENVENUE */}
    <div className="banniere-bienvenue">
      <img src="/bienvenue-bahja-turf.jpg" alt="Bienvenue sur Bahja TURF - Etudes - Analyses - Pronostics" />
    </div>
    </>
  )
}
