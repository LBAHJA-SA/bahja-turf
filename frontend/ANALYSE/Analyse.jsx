import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import Entete from '../../src/Entete.jsx'
import ParisListe from '../../src/Paris.jsx'
import Drapeau from '../../src/Drapeau.jsx'
import { heureCourseGMT } from '../../src/temps.js'
import {
  partantsDeCourse, carriereCheval, identiteCheval, statsCheval, terrainSimple,
} from '../../backend/ANALYSE/parisTurf.js'
import { chargerEtudesTf } from '../../backend/ANALYSE/turfFrance.js'
import { programmePmu, paysLisible } from '../../backend/ANALYSE/programme.js'
import { parisDuJour, parisDe } from '../../backend/ANALYSE/paris.js'
import { useAcces } from '../../src/lib/acces.js'
import { useLang, localeDe } from '../../src/lib/langue.jsx'

/* ═══════════════════════════════════════════════════════════════════════════
 * frontend/ANALYSE/Analyse.jsx — TOUTES LES COURSES, TOUS LES CHEVAUX.
 *
 * ① LE PROGRAMME DU JOUR   LE PROGRAMME PMU — celui des sites de référence :
 *                          les réunions R1, R2, R3… dans l'ordre, chacune avec
 *                          son hippodrome, son pays, toutes ses courses (heure,
 *                          discipline, distance, partants, arrivée, conditions).
 *                          Les courses de chaque réunion sont enrichies par la
 *                          source de chevaux quand elle connaît l'hippodrome.
 * ② LES PARTANTS D'UNE COURSE
 *                          numéro, cheval, sexe/âge, poids, VH, corde,
 *                          artifices (œillères / attache-langue / fer),
 *                          jockey, entraîneur, cote, rang.
 * ③ LA CARRIÈRE D'UN CHEVAL — l'écran de référence, celui de l'app :
 *      en-tête  « par <père> et <mère> », entraîneur, jockey, SA · POIDS · VH,
 *               la musique, « N j » depuis la dernière course, les artifices
 *      filtres  hippodrome · ≈distance · terrain · discipline · type · œillères
 *      totaux   courses · victoires · places (sur la liste filtrée)
 *      cartes   date (jour/mois/année) · hippodrome · discipline · distance ·
 *               terrain · type · jockey · poids · VH · fer, la place « 3e/14 »
 *               et le commentaire de la course.
 *
 * ⚠ AUCUNE donnée n'est inventée : ce qui manque s'affiche « — ».
 * ⚠ LA SOURCE n'est jamais nommée à l'écran.
 * ⚠ Chargements PARESSEUX : 1 appel pour le programme, 1 par course ouverte,
 *   3 par cheval ouvert. Les 148 courses du jour ne sont jamais tirées d'un coup.
 * ═══════════════════════════════════════════════════════════════════════════ */

/* ══ LE THÈME DE LA PAGE — cyan sur nuit (18/10/2026) ══════════════════════
 *  La page a SA couleur : le cyan. Le fond est transparent — c'est le fond
 *  néon de src/index.css qui passe dessous (nuit + halos).
 *  `accentSombre` reste SOMBRE : il sert de fond aux en-têtes de tableau
 *  (texte blanc par-dessus). Partout où il servait de COULEUR DE TEXTE, on
 *  utilise `accent` ou `accentTexte` (clair), sinon le texte disparaît.
 * ═════════════════════════════════════════════════════════════════════════ */
const SK = {
  accent: '#22d3ee', accentSombre: '#0b3b4d', accentClair: 'rgba(34,211,238,.14)',
  accentTexte: '#67e8f9',
  entete: 'linear-gradient(120deg,#06131f 0%,#0b3b4d 55%,#0e7490 100%)',
  fiche: 'linear-gradient(120deg,#061019 0%,#0b3b4d 70%,#0e7490 100%)',
  fond: 'transparent',
  bord: 'rgba(34,211,238,.35)', carte: 'rgba(12,20,37,.72)', ligne: 'rgba(125,205,255,.16)', alt: 'rgba(255,255,255,.035)',
  texte: '#e7f1ff', doux: '#a4b8d6', muet: '#6d82a2',
  police: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'ui-monospace, Consolas, monospace',
}
const VERT = '#34d399', ROUGE = '#fb7185', AMBRE = '#fbbf24'

const p2 = (x) => String(x).padStart(2, '0')

/** Aujourd'hui à PARIS (pas à l'heure de la machine). */
function jourParis() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
/* ⭐ L'HEURE D'UNE COURSE SE CALCULE DANS LA PAGE, EN GMT (18/10/2026) :
   `heureDe` a besoin de la DATE affichée (elle porte l'heure d'été), elle est
   donc définie dans le composant — voir `src/temps.js`. */
const D2 = (iso) => (iso ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(iso)) : '—')
const DLc = (d) => {
  if (!d) return '—'
  const t = new Date(d + 'T12:00:00')
  return isNaN(t) ? d : new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(t)
}

/** Pour la pastille de date des cartes : { j: '27', m: 'sept', a: '2025' }. */
function dateBloc(iso) {
  if (!iso) return { j: '—', m: '', a: '' }
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: 'short', year: 'numeric' }).formatToParts(new Date(iso))
  const g = (t) => (parts.find((x) => x.type === t) || {}).value || ''
  return { j: g('day'), m: g('month').replace('.', ''), a: g('year') }
}

/** 260.07 s → « 4'20''07 ». */
function chrono(s) {
  if (s == null || !Number.isFinite(Number(s))) return '—'
  const v = Number(s)
  const m = Math.floor(v / 60)
  const r = v - m * 60
  const sec = Math.floor(r)
  const cc = Math.round((r - sec) * 100)
  return `${m}'${p2(sec)}''${p2(cc)}`
}
const gains = (x) => (x == null ? '—' : new Intl.NumberFormat('fr-FR').format(x) + ' €')
const rang = (x) => (x == null ? '—' : x === 1 ? '1er' : `${x}e`)

function arriveeNums(a) {
  if (!a || !Array.isArray(a)) return []
  return a.map((x) => (typeof x === 'number' ? x : x && (x.number ?? x.saddle ?? x.numPmu ?? x.horseNumber))).filter((x) => x != null)
}

const jourDe = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))

/** Combien de jours depuis la dernière course JOUÉE — celle du jour ne compte pas. */
function joursDepuis(carriere, quand) {
  const refIso = quand || new Date().toISOString()
  const refJour = jourDe(refIso)
  const courue = carriere.find((l) => l.rang != null && l.date && jourDe(l.date) < refJour)
  if (!courue) return null
  const j = Math.round((new Date(refIso).getTime() - new Date(courue.date).getTime()) / 86400000)
  return Number.isFinite(j) && j >= 0 ? j : null
}

/* ═══════════════════════════════════ LA PAGE ═══════════════════════════════ */

export default function Analyse() {
  const { t } = useLang()
  const acces = useAcces()
  const [date, setDate] = useState(jourParis())
  /* ⭐ L'HEURE D'UNE COURSE, EN GMT (18/10/2026) : le programme publie l'heure
     de PARIS (« 15:15 ») → on affiche « 13:15 GMT ». Un instant (date ISO) est
     lu tel quel, en UTC. `date` porte l'heure d'été — voir `src/temps.js`. */
  const heureDe = (c) => heureCourseGMT(date, (c && (c.heureTf || c.heure)) || '')
  const [prog, setProg] = useState([])
  const [refPmu, setRefPmu] = useState(false)     // le programme PMU a-t-il répondu ?
  const [busyProg, setBusyProg] = useState(false)
  const [errProg, setErrProg] = useState('')

  const [tqqSeul, setTqqSeul] = useState(false)
  const [reunionOuverte, setReunionOuverte] = useState(null)

  const [course, setCourse] = useState(null)
  const [partants, setPartants] = useState([])
  const [busyPartants, setBusyPartants] = useState(false)
  const [errPartants, setErrPartants] = useState('')
  const [statsChevaux, setStatsChevaux] = useState({})   // musique + compteurs, par cheval

  const [partant, setPartant] = useState(null)   // le cheval ouvert → écran carrière

  const [outil, setOutil] = useState(null)       // { libelle, url } → la visionneuse

  /* les paris de chaque course du jour : « R1C3 » → [tierce, quarte, quinte] */
  const [paris, setParis] = useState({})

  useEffect(() => { document.title = 'Analyse course — Bahja TURF' }, [])

  /* ---------------------------------------------------- les pastilles des paris --- */
  useEffect(() => {
    let mort = false
    setParis({})
    parisDuJour(date)
      .then((p) => { if (!mort) setParis(p || {}) })
      .catch(() => { if (!mort) setParis({}) })
    return () => { mort = true }
  }, [date])

  /* ------------------------------------------------ ① le programme du jour --- */
  const chargerProgramme = useCallback(async (d) => {
    setBusyProg(true); setErrProg(''); setProg([]); setRefPmu(false)
    setCourse(null); setPartants([]); setPartant(null); setReunionOuverte(null)
    try {
      const p = await programmePmu(d)
      const m = (p && p.reunions) || []
      setProg(m); setRefPmu(!!(p && p.reference))
      if (!m.length) setErrProg('Aucune course publiée pour cette date.')
      else setReunionOuverte(m[0].id)
    } catch (e) {
      setErrProg('Programme indisponible — ' + (e && e.message ? e.message : e))
    }
    setBusyProg(false)
  }, [])

  useEffect(() => { chargerProgramme(date) }, [date, chargerProgramme])

  /* ------------------------------------------------- ② les partants --------- */
  const ouvrirCourse = useCallback(async (c) => {
    setCourse(c); setPartants([]); setPartant(null); setErrPartants(''); setBusyPartants(true); setStatsChevaux({})
    /* une course qui n'appartient qu'au programme PMU n'a pas de partants ici :
       elle garde son bloc d'études, et la page le dit en une ligne. */
    if (!c.id) { setBusyPartants(false); return }
    let liste = []
    try {
      liste = await partantsDeCourse(c.id, c)
      setPartants(liste)
    } catch (e) {
      setErrPartants('Partants indisponibles — ' + (e && e.message ? e.message : e))
    }
    setBusyPartants(false)

    /* La musique et les compteurs de CHAQUE cheval, en tâche de fond (6 à la fois). */
    /* 3 requêtes à la fois, une petite pause entre chaque : on ne veut pas
       ressembler à un robot. (Le cache fait le reste à la 2ᵉ visite.) */
    let i = 0
    const suivante = async () => {
      while (i < liste.length) {
        const p = liste[i++]
        try {
          const s = await statsCheval(p.horseId)
          setStatsChevaux((m) => ({ ...m, [p.horseId]: s }))
        } catch (e) { /* un cheval sans stats ne casse rien */ }
        await new Promise((res) => setTimeout(res, 150))
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, liste.length) }, suivante))
  }, [])

  const reunionsVues = useMemo(
    () => prog.map((m) => ({ ...m, courses: tqqSeul ? m.courses.filter((c) => c.isTQQ) : m.courses })).filter((m) => m.courses.length),
    [prog, tqqSeul],
  )
  const compteurs = useMemo(() => {
    let reunions = 0, courses = 0, tqq = null
    for (const m of reunionsVues) { reunions++; courses += m.courses.length; if (!tqq) tqq = m.courses.find((c) => c.isTQQ) || null }
    return { reunions, courses, tqq }
  }, [reunionsVues])

  /* les paris de la course ouverte (voir backend/ANALYSE/paris.js) */
  const parisCourse = parisDe(paris, course)

  const th = { padding: '6px 8px', fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase', color: '#fff', background: SK.accentSombre, whiteSpace: 'nowrap', textAlign: 'left' }
  const td = { padding: '5px 8px', fontSize: 12.5, borderBottom: '1px solid ' + SK.ligne, verticalAlign: 'middle' }

  return (
    <div dir="ltr" style={{ minHeight: '100vh', background: SK.fond, fontFamily: SK.police, color: SK.texte }}>

      <Entete page="analyse" />

      <div style={{ maxWidth: 1400, margin: '0 auto', padding: '14px 16px 48px' }}>

        {/* ── L'EN-TÊTE DE LA PAGE : le titre qui luit + les outils ───────── */}
        <div style={{
          display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14,
          padding: '12px 16px', borderRadius: 16,
          background: 'linear-gradient(120deg, rgba(34,211,238,.13), rgba(167,139,250,.09) 60%, rgba(255,255,255,.02))',
          border: '1px solid rgba(34,211,238,.28)',
          boxShadow: '0 0 34px rgba(34,211,238,.12), inset 0 1px 0 rgba(255,255,255,.07)',
        }}>
          <div>
            <span className="ruban"><i className="bi bi-clipboard2-pulse" /> Analyse course</span>
            <h1 className="titre-page" style={{ margin: '7px 0 0', fontSize: 21 }}>
              Toutes les courses · tous les chevaux
            </h1>
          </div>

          <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
              style={{ padding: '7px 11px', borderRadius: 10, border: '1px solid ' + SK.bord, fontFamily: SK.police }} />
            <span style={{ fontSize: 12, color: SK.doux }}>{DLc(date)}</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: SK.doux, cursor: 'pointer' }}>
              <input type="checkbox" checked={tqqSeul} onChange={(e) => setTqqSeul(e.target.checked)} />
              Quinté+ seulement
            </label>
            <span className="badge">
              <i className="bi bi-broadcast" />
              {busyProg ? 'chargement…' : `${compteurs.reunions} réunion(s) · ${compteurs.courses} course(s)`}
            </span>
            {compteurs.tqq && (
              <button onClick={() => { setTqqSeul(true); setReunionOuverte(compteurs.tqq.meetingId); ouvrirCourse(compteurs.tqq) }} style={btnPlein}>
                🎯 Le Quinté du jour
              </button>
            )}
          </div>
        </div>

        {errProg && <Bandeau texte={errProg} onReessayer={() => chargerProgramme(date)} />}

        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>

          {/* ── colonne gauche : LE PROGRAMME PMU ── */}
          <div className="ana-col-programme" style={{ flex: '0 0 340px', maxWidth: '100%', background: SK.carte, border: '1px solid ' + SK.bord, borderRadius: 14, overflow: 'hidden', maxHeight: '84vh', display: 'flex', flexDirection: 'column', boxShadow: '0 18px 44px rgba(0,0,0,.45), 0 0 30px rgba(34,211,238,.10)' }}>

            <div style={{ padding: '9px 12px', background: SK.entete, color: '#fff', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
              <b style={{ fontSize: 12.5, letterSpacing: 0.6 }} title={refPmu ? 'Le programme PMU du jour' : 'Liste de secours'}>{t('programme_titre')}</b>
              <span style={{ fontSize: 11, opacity: 0.92 }}>
                {busyProg ? '…' : `${compteurs.reunions} réunion${compteurs.reunions > 1 ? 's' : ''} · ${compteurs.courses} course${compteurs.courses > 1 ? 's' : ''}`}
              </span>
            </div>

            <div style={{ overflowY: 'auto', padding: 8 }}>
              {busyProg && <div style={{ padding: 12, fontSize: 13, color: SK.muet }}>{t('lecture_programme')}</div>}
              {!busyProg && !reunionsVues.length && <div style={{ padding: 12, fontSize: 13, color: SK.muet }}>{t('rien_afficher')}</div>}

              {reunionsVues.map((m) => {
                const ouverte = reunionOuverte === m.id
                const aLeQuinte = m.courses.some((c) => c.isTQQ)
                return (
                  <div key={m.id} style={{
                    marginBottom: 8, borderRadius: 11, overflow: 'hidden',
                    border: '1px solid ' + (ouverte ? SK.accent : SK.ligne),
                    background: ouverte ? 'rgba(34,211,238,.12)' : 'rgba(255,255,255,.03)',
                    boxShadow: ouverte ? '0 0 22px rgba(34,211,238,.22)' : 'none',
                    transition: 'box-shadow .15s, border-color .15s',
                  }}>
                    <button onClick={() => setReunionOuverte(ouverte ? null : m.id)}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 9, padding: '8px 9px', border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'left' }}>
                      <span style={{
                        flex: '0 0 auto', width: 32, height: 27, borderRadius: 8, display: 'grid', placeItems: 'center',
                        fontFamily: SK.mono, fontWeight: 900, fontSize: 12,
                        color: ouverte ? '#04121a' : SK.accentTexte,
                        background: ouverte ? 'linear-gradient(135deg,#22d3ee,#67e8f9)' : SK.accentClair,
                        boxShadow: ouverte ? '0 0 16px rgba(34,211,238,.55)' : 'none',
                      }}>{m.reunion ? 'R' + m.reunion : '–'}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          {/* le drapeau du pays — une VRAIE image : Windows ne
                              dessine pas les drapeaux emoji (🇨🇭 sort « CH ») */}
                          <Drapeau pays={m.pays} titre={paysLisible(m.pays) || 'France'} h={13} />
                          <span style={{ fontSize: 13.5, fontWeight: 800, color: SK.accentTexte, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.nom}</span>
                          {aLeQuinte && <span style={{ flex: '0 0 auto', fontSize: 9, fontWeight: 800, background: 'rgba(244,63,94,.16)', color: ROUGE, borderRadius: 4, padding: '1px 4px' }}>Q+</span>}
                          {m.chevaux === false && <span style={{ flex: '0 0 auto', fontSize: 9, fontWeight: 800, background: 'rgba(251,191,36,.16)', color: AMBRE, borderRadius: 4, padding: '1px 4px' }}>sans partants</span>}
                        </span>
                        <span style={{ display: 'block', fontSize: 10.5, color: SK.doux, marginTop: 1 }}>
                          {m.courses.length} course{m.courses.length > 1 ? 's' : ''}
                          {m.terrain ? ` · ${m.terrain}` : ''}
                          {m.depart ? ` · 1ʳᵉ à ${m.depart}` : ''}
                        </span>
                      </span>
                      {paysLisible(m.pays) && (
                        <span style={{ fontSize: 9.5, fontWeight: 700, color: SK.accentTexte, background: SK.accentClair, borderRadius: 6, padding: '2px 5px', whiteSpace: 'nowrap' }}>{paysLisible(m.pays)}</span>
                      )}
                      <span style={{ fontSize: 9, color: SK.muet, transform: ouverte ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>▶</span>
                    </button>

                    {ouverte && (
                      /* Une course = UNE LIGNE. La grille 3 colonnes était plus
                         compacte mais une case ne fait que ~105 px : les 7
                         pastilles du carnet n'y tenaient pas. Ici elles tiennent
                         sur une ligne, et le nom reste dans l'infobulle. */
                      <div style={{ padding: '0 8px 9px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {m.courses.map((c) => {
                          const sel = course && course.id === c.id && !partant
                          const pp = parisDe(paris, c)
                          return (
                            <button key={c.id || 'pmu-' + m.id + '-' + c.num} onClick={() => ouvrirCourse(c)} title={c.nom}
                              style={{
                                textAlign: 'left', cursor: 'pointer', padding: '5px 7px', borderRadius: 8,
                                display: 'flex', flexDirection: 'column', gap: 2,
                                background: sel ? 'rgba(34,211,238,.18)' : 'rgba(255,255,255,.03)',
                                border: '1px solid ' + (sel ? SK.accent : SK.ligne),
                                color: sel ? '#67e8f9' : SK.texte,
                              }}>
                              <span style={{ display: 'flex', alignItems: 'baseline', gap: 5, width: '100%' }}>
                                <b style={{ flex: '0 0 auto', fontFamily: SK.mono, fontSize: 11.5 }}>C{c.num}</b>
                                <span style={{ flex: '0 0 auto', fontSize: 10, fontFamily: SK.mono, color: sel ? 'rgba(34,211,238,.85)' : SK.muet }}>{heureDe(c)}</span>
                                <span style={{ flex: 1, minWidth: 0, fontSize: 9.5, color: sel ? 'rgba(34,211,238,.85)' : SK.muet, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {c.libelle}{c.distance ? ` · ${c.distance} m` : ''}
                                </span>
                                {/* le « Q+ » ne sert que si les paris n'ont pas pu être lus
                                    (la pastille rouge « Quinté+ » le dit alors mieux) */}
                                {!pp.length && c.isTQQ && <span style={{ flex: '0 0 auto', fontSize: 8.5, fontWeight: 800, background: sel ? 'rgba(255,255,255,.92)' : 'rgba(244,63,94,.16)', color: sel ? '#0b3b4d' : ROUGE, borderRadius: 3, padding: '0 3px' }}>Q+</span>}
                              </span>
                              {pp.length > 0 && <ParisListe paris={pp} mini />}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* ── colonne droite ── */}
          <div className="ana-col-detail" style={{ flex: '1 1 660px', minWidth: 0 }}>

            {/* ③ L'ÉCRAN CARRIÈRE — il remplace la course, comme dans l'app. */}
            {partant && course && (
              <EcranCarriere course={course} partant={partant} onRetour={() => setPartant(null)} />
            )}

            {!partant && !course && (
              <div style={{ background: SK.carte, border: '1px dashed ' + SK.bord, borderRadius: 12, padding: 26, textAlign: 'center', color: SK.muet, fontSize: 14 }}>
                Choisis une course à gauche pour voir ses partants — puis un cheval pour ouvrir sa <b>carrière complète</b>.
              </div>
            )}

            {!partant && course && (
              <div style={{ background: SK.carte, border: '1px solid ' + SK.bord, borderRadius: 12, overflow: 'hidden' }}>
                <div style={{ padding: '11px 14px', background: SK.entete, color: '#fff' }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 16 }}>{course.hippodrome}</b>
                    <span style={{ fontFamily: SK.mono, fontSize: 12.5 }}>{course.reunion ? `R${course.reunion}` : ''}C{course.num}</span>
                    <span style={{ fontFamily: SK.mono, fontSize: 12.5 }}>{heureDe(course)}</span>
                    {course.isTQQ && !parisCourse.length && <span style={{ fontSize: 10, fontWeight: 800, background: 'rgba(244,63,94,.22)', color: '#fda4af', border: '1px solid rgba(244,63,94,.55)', borderRadius: 5, padding: '2px 6px' }}>QUINTÉ+</span>}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 3 }}>{course.nom}</div>
                  {parisCourse.length > 0 && <ParisListe paris={parisCourse} style={{ marginTop: 7 }} />}
                  <div style={{ fontSize: 12, opacity: 0.92, marginTop: 2 }}>
                    {course.libelle} · {course.distance || '—'} m · {course.sens || '—'} · {course.terrain || course.surface || '—'}
                    {course.nbPartants ? ` · ${course.nbPartants} partants` : ''}{course.prix ? ` · ${gains(course.prix)}` : ''}
                  </div>
                  {arriveeNums(course.arrivee).length > 0 && (
                    <div style={{ fontSize: 12.5, fontWeight: 800, marginTop: 4, color: '#fbbf24' }}>Arrivée : {arriveeNums(course.arrivee).join(' · ')}</div>
                  )}
                  {course.conditions && <div style={{ fontSize: 11, opacity: 0.8, marginTop: 4, lineHeight: 1.4 }}>{course.conditions}</div>}
                </div>

                {busyPartants && <div style={{ padding: 16, fontSize: 13, color: SK.muet }}>{t('lecture_partants')}</div>}
                {errPartants && <div style={{ padding: 12 }}><Bandeau texte={errPartants} onReessayer={() => ouvrirCourse(course)} /></div>}
                {!busyPartants && !course.id && (
                  <div style={{ padding: '11px 14px', fontSize: 12.5, color: SK.doux, background: 'rgba(251,191,36,.10)', borderBottom: '1px solid rgba(251,191,36,.30)' }}>
                    Les <b>partants</b> de cette réunion ne sont pas disponibles — les <b>études de la course</b> restent ci-dessous.
                  </div>
                )}

                {!busyPartants && partants.length > 0 && (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                      <thead>
                        <tr>
                          <th style={th}>N°</th><th style={th}>Cheval</th><th style={th}>SA</th><th style={th}>Poids</th>
                          <th style={th}>VH</th><th style={th}>Artifices</th><th style={th}>Jockey</th><th style={th}>Entraîneur</th>
                          <th style={th}>Cote</th><th style={th}>Rang</th>
                        </tr>
                      </thead>
                      <tbody>
                        {partants.map((p) => (
                          <tr key={p.id} onClick={() => setPartant(p)}
                            style={{ background: p.nonPartant ? 'rgba(255,255,255,.02)' : 'rgba(255,255,255,.04)', cursor: 'pointer', opacity: p.nonPartant ? 0.55 : 1 }}>
                            <td style={{ ...td, fontFamily: SK.mono, fontWeight: 800 }}>{p.num}</td>
                            <td style={{ ...td, minWidth: 210 }}>
                              <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                                {p.casaque && <img src={p.casaque} alt="" width={20} height={20} style={{ borderRadius: 4, background: '#fff', border: '1px solid rgba(255,255,255,.25)' }} onError={(e) => { e.currentTarget.style.display = 'none' }} />}
                                <b style={{ fontSize: 13 }}>{p.nom}</b>
                                {p.nonPartant && <span style={{ fontSize: 9.5, fontWeight: 800, color: ROUGE }}>NP</span>}
                                {p.supplemente && <span style={{ fontSize: 9.5, fontWeight: 800, color: AMBRE }}>+</span>}
                                {p.jockeyChange && <span title="changement de jockey" style={{ fontSize: 9.5, fontWeight: 800, color: AMBRE }}>J↔</span>}
                              </div>
                              {(() => {
                                const s = statsChevaux[p.horseId]
                                if (!s) return <div style={{ fontSize: 10.5, color: SK.muet }}>…</div>
                                return (
                                  <div style={{ fontSize: 10.5, color: SK.doux, marginTop: 1 }} title="musique · courses · victoires · places">
                                    <span style={{ fontFamily: SK.mono }}>{s.musique || '—'}</span>
                                    <span style={{ color: SK.muet }}> · {s.nbCourses ?? '—'}c {s.nbVictoires ?? '—'}v {s.nbPlaces ?? '—'}p</span>
                                  </div>
                                )
                              })()}
                            </td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>{p.sexe}{p.age != null ? p.age : ''}</td>
                            <td style={{ ...td, fontFamily: SK.mono }}>{p.poids != null ? p.poids + ' kg' : '—'}</td>
                            <td style={{ ...td, fontFamily: SK.mono, fontWeight: 700, color: SK.accentTexte }}>{p.vh != null ? p.vh : '—'}</td>
                            <td style={{ ...td }}><Artifices p={p} /></td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>{p.jockey || '—'}</td>
                            <td style={{ ...td, whiteSpace: 'nowrap' }}>{p.entraineur || '—'}</td>
                            <td style={{ ...td, fontFamily: SK.mono, fontWeight: 700 }}>
                              {p.cote != null ? p.cote : '—'}
                              {p.cote != null && p.ouverture != null && Math.abs(p.ouverture - p.cote) >= 0.5 && (
                                <span style={{ fontSize: 10, color: p.cote < p.ouverture ? VERT : ROUGE, marginLeft: 4 }}>{p.cote < p.ouverture ? '▼' : '▲'}{p.ouverture}</span>
                              )}
                            </td>
                            <td style={{ ...td, fontWeight: 700, color: p.rang === 1 ? VERT : p.rang ? SK.texte : SK.muet }}>{rang(p.rang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div style={{ padding: '7px 12px', fontSize: 11, color: SK.muet }}>
                      Clique un cheval → sa <b>carrière complète</b>. VH = valeur handicap · Artifices = fer (D déferré), œillères, attache-langue.
                    </div>
                  </div>
                )}

                {/* ④ SOUS LA COURSE : Etudes · Analyses · Synthèse · Pronostics */}
                {acces.etudesFrance !== false && <BlocEtudes date={date} course={course} onOuvrir={setOutil} />}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* la visionneuse d'un outil : elle s'ouvre ICI, jamais dans un onglet */}
      {outil && <Visionneuse outil={outil} onFermer={() => setOutil(null)} />}
    </div>
  )
}

/* ═══════════════════════ ③ L'ÉCRAN « CARRIÈRE » DU CHEVAL ═════════════════════ */

function EcranCarriere({ course, partant, onRetour }) {
  const { t } = useLang()
  const [identite, setIdentite] = useState(null)
  const [stats, setStats] = useState(null)
  const [carriere, setCarriere] = useState([])
  const [busy, setBusy] = useState(true)
  const [erreur, setErreur] = useState('')
  const [sel, setSel] = useState(null)
  const [voirCom, setVoirCom] = useState(false)
  const [courseOuverte, setCourseOuverte] = useState(null)
  const [tentative, setTentative] = useState(0)

  useEffect(() => {
    let vivant = true
    setBusy(true); setErreur(''); setCarriere([]); setStats(null); setIdentite(null); setSel(null); setCourseOuverte(null)
    Promise.all([
      identiteCheval(partant.horseId).catch(() => null),
      statsCheval(partant.horseId).catch(() => null),
      carriereCheval(partant.horseId).catch(() => []),
    ]).then(([id, st, ca]) => {
      if (!vivant) return
      setIdentite(id); setStats(st); setCarriere(ca)
      if (!id && !st && !ca.length) setErreur('Carrière indisponible pour ce cheval.')
      setBusy(false)
    })
    return () => { vivant = false }
  }, [partant.horseId, tentative])

  /* ---- les valeurs présentes, pour n'offrir que des filtres utiles ---- */
  const valeurs = useMemo(() => {
    const compte = (cle) => {
      const m = new Map()
      for (const l of carriere) { const v = l[cle]; if (v) m.set(v, (m.get(v) || 0) + 1) }
      return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ v, n }))
    }
    return {
      hippodrome: compte('hippodrome'),
      terrain: compte('terrainFamille'),
      discipline: compte('libelle'),
      type: compte('categorieCourte'),
    }
  }, [carriere])

  /* ---- aucun filtre au départ : on montre TOUTE la carrière ---- */
  const VIDE = { hippodrome: [], terrain: [], discipline: [], type: [], distance: false, oeil: false }
  useEffect(() => { if (carriere.length) setSel(VIDE) }, [carriere]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Le raccourci « mêmes conditions que la course du jour ». */
  const conditionsDuJour = () => {
    const garde = (liste, v) => (v && liste.some((x) => x.v === v) ? [v] : [])
    setSel({
      hippodrome: garde(valeurs.hippodrome, course.hippodromePt || course.hippodrome),
      terrain: garde(valeurs.terrain, terrainSimple(course.terrain)),
      discipline: garde(valeurs.discipline, course.libelle),
      type: [],
      distance: !!course.distance,
      oeil: false,
    })
  }

  const lignes = useMemo(() => {
    if (!sel) return carriere
    return carriere.filter((l) => {
      if (sel.hippodrome.length && !sel.hippodrome.includes(l.hippodrome)) return false
      if (sel.distance && course.distance && Math.abs((l.distance || 0) - course.distance) > 400) return false
      if (sel.distance && !course.distance && !l.distance) return false
      if (sel.terrain.length && !sel.terrain.includes(l.terrainFamille)) return false
      if (sel.discipline.length && !sel.discipline.includes(l.libelle)) return false
      if (sel.type.length && !sel.type.includes(l.categorieCourte)) return false
      if (sel.oeil && !(l.oeilleres || l.blinkers)) return false
      return true
    })
  }, [carriere, sel, course])

  const totaux = useMemo(() => {
    const courues = lignes.filter((l) => l.rang != null && !l.nonPartant)
    return {
      courses: lignes.length,
      victoires: courues.filter((l) => l.rang === 1).length,
      places: courues.filter((l) => l.rang >= 2 && l.rang <= 3).length,
    }
  }, [lignes])

  const nbFiltres = sel ? (sel.hippodrome.length ? 1 : 0) + (sel.distance ? 1 : 0) + (sel.terrain.length ? 1 : 0) + (sel.discipline.length ? 1 : 0) + (sel.type.length ? 1 : 0) + (sel.oeil ? 1 : 0) : 0
  const jours = joursDepuis(carriere, course.heure)

  const basculer = (dim, v) => setSel((s) => {
    const cur = s[dim]
    return { ...s, [dim]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] }
  })

  return (
    <div style={{ background: SK.carte, border: '2px solid ' + SK.accent, borderRadius: 12, overflow: 'hidden' }}>

      {/* ── en-tête du cheval ── */}
      <div style={{ background: SK.fiche, color: '#fff', padding: '13px 15px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            {partant.casaque && (
              <img src={partant.casaque} alt="" width={54} height={54} style={{ borderRadius: 8, background: '#fff', padding: 3 }} onError={(e) => { e.currentTarget.style.display = 'none' }} />
            )}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontFamily: SK.mono, fontSize: 20, fontWeight: 800 }}>{partant.num}.</span>
                <span style={{ fontSize: 21, fontWeight: 800 }}>{partant.nom}</span>
                <Artifices p={partant} gros />
              </div>
              {identite && (identite.pere || identite.mere) && (
                <div style={{ fontSize: 12.5, opacity: 0.9, marginTop: 2 }}>par <b>{identite.pere || '—'}</b> et <b>{identite.mere || '—'}</b></div>
              )}
              <div style={{ fontSize: 12.5, marginTop: 3, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <span>Entraîneur <b>{(identite && identite.entraineur) || partant.entraineur || '—'}</b></span>
                <span>Jockey <b>{partant.jockey || '—'}</b></span>
              </div>
            </div>
          </div>
          <button onClick={onRetour} style={btnGhost}>← partants</button>
        </div>

        <div style={{ display: 'flex', gap: 26, marginTop: 10, fontFamily: SK.mono }}>
          <Colonne t="SA" v={`${partant.sexe || '?'}${partant.age != null ? partant.age : ''}`} />
          <Colonne t="Poids" v={partant.poids != null ? `${partant.poids}` : '—'} />
          <Colonne t="VH" v={partant.vh != null ? `${partant.vh}` : '—'} />
          <Colonne t="Corde" v={partant.corde != null ? `${partant.corde}` : '—'} />
        </div>

        <div style={{ marginTop: 7, fontSize: 14, fontWeight: 700, letterSpacing: 0.3 }}>
          {jours != null && <span style={{ fontWeight: 800 }}>{jours} j · </span>}
          <span style={{ fontFamily: SK.mono }}>{(stats && stats.musique) || '—'}</span>
        </div>
      </div>

      {busy && <div style={{ padding: 18, fontSize: 13, color: SK.muet }}>{t('lecture_carriere')}</div>}
      {erreur && <div style={{ padding: 12 }}><Bandeau texte={erreur} onReessayer={() => setTentative((n) => n + 1)} /></div>}

      {!busy && !erreur && courseOuverte && (
        <CoursePassee ligne={courseOuverte} cheval={partant} onRetour={() => setCourseOuverte(null)} />
      )}

      {!busy && !erreur && !courseOuverte && (
        <>
          {/* ── les filtres ── */}
          {sel && (
            <div style={{ padding: '12px 15px', borderBottom: '1px solid ' + SK.ligne, background: 'transparent' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 9, flexWrap: 'wrap' }}>
                <b style={{ fontSize: 17 }}>{t('filtre_carriere')}</b>
                {nbFiltres > 0 && <span style={{ background: ROUGE, color: '#fff', borderRadius: 999, fontSize: 11, fontWeight: 800, padding: '1px 7px' }}>{nbFiltres}</span>}
                <button onClick={conditionsDuJour} style={{ border: '1px solid ' + SK.accent, background: 'rgba(34,211,238,.10)', color: SK.accentTexte, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', borderRadius: 999, padding: '4px 11px' }}>
                  🎯 mêmes conditions que ce jour
                </button>
                {nbFiltres > 0 && (
                  <button onClick={() => setSel(VIDE)} style={{ marginLeft: 'auto', border: 0, background: 'transparent', color: SK.accent, fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}>
                    tout effacer
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                {course.distance != null && (
                  <Puce on={sel.distance} onClick={() => setSel((s) => ({ ...s, distance: !s.distance }))}>
                    ≈{course.distance}m
                  </Puce>
                )}
                {valeurs.hippodrome.slice(0, 8).map((x) => (
                  <Puce key={x.v} on={sel.hippodrome.includes(x.v)} onClick={() => basculer('hippodrome', x.v)}>{x.v}</Puce>
                ))}
                {valeurs.discipline.map((x) => (
                  <Puce key={x.v} on={sel.discipline.includes(x.v)} onClick={() => basculer('discipline', x.v)}>{x.v}</Puce>
                ))}
                {valeurs.terrain.map((x) => (
                  <Puce key={x.v} on={sel.terrain.includes(x.v)} onClick={() => basculer('terrain', x.v)}>{x.v}</Puce>
                ))}
                {valeurs.type.map((x) => (
                  <Puce key={x.v} on={sel.type.includes(x.v)} onClick={() => basculer('type', x.v)}>{x.v}</Puce>
                ))}
                <Puce on={sel.oeil} onClick={() => setSel((s) => ({ ...s, oeil: !s.oeil }))}>Œil</Puce>
              </div>
            </div>
          )}

          {/* ── les totaux ── */}
          <div style={{ display: 'flex', gap: 26, padding: '11px 15px', borderBottom: '1px solid ' + SK.ligne, fontSize: 15, fontWeight: 800 }}>
            <span>{totaux.courses} <span style={{ fontWeight: 600, color: SK.doux, fontSize: 13 }}>course{totaux.courses > 1 ? 's' : ''}</span></span>
            <span>{totaux.victoires} <span style={{ fontWeight: 600, color: SK.doux, fontSize: 13 }}>victoire{totaux.victoires > 1 ? 's' : ''}</span></span>
            <span style={{ color: ROUGE }}>{totaux.places} <span style={{ fontWeight: 600, color: SK.doux, fontSize: 13 }}>place{totaux.places > 1 ? 's' : ''}</span></span>
            {carriere.length > lignes.length && <span style={{ marginLeft: 'auto', fontWeight: 600, color: SK.muet, fontSize: 12.5 }}>{lignes.length} / {carriere.length} affichées</span>}
          </div>

          {/* ── la bascule des commentaires ── */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, padding: '8px 15px', borderBottom: '1px solid ' + SK.ligne }}>
            <span style={{ fontSize: 12.5, color: SK.doux, fontWeight: 600 }}>{t('afficher_commentaires')}</span>
            <button onClick={() => setVoirCom(!voirCom)} title="commentaires des courses"
              style={{ width: 44, height: 24, borderRadius: 999, border: 0, cursor: 'pointer', position: 'relative', background: voirCom ? SK.accent : 'rgba(255,255,255,.18)' }}>
              <span style={{ position: 'absolute', top: 3, left: voirCom ? 23 : 3, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
            </button>
          </div>

          {/* ── les cartes ── */}
          <div style={{ padding: '11px 15px 15px', background: 'rgba(255,255,255,.02)' }}>
            {!carriere.length && <div style={{ fontSize: 13, color: SK.muet }}>{t('carriere_non_publiee')}</div>}
            {carriere.length > 0 && !lignes.length && <div style={{ fontSize: 13, color: SK.muet }}>Aucune course ne correspond aux filtres — clique « tout effacer ».</div>}
            {lignes.map((l) => <CarteCarriere key={l.id} l={l} voirCom={voirCom} onOuvrir={setCourseOuverte} />)}
          </div>
        </>
      )}
    </div>
  )
}

/** Une course de la carrière — la carte de l'app. Un clic OUVRE la course. */
function CarteCarriere({ l, voirCom, onOuvrir }) {
  const d = dateBloc(l.date)
  const marques = l.fer || []
  return (
    <div onClick={() => onOuvrir(l)} title="Voir la course"
      style={{ display: 'flex', border: '1px solid ' + SK.ligne, borderRadius: 10, overflow: 'hidden', marginBottom: 9, background: l.rang === 1 ? 'rgba(52,211,153,.12)' : 'rgba(255,255,255,.03)', cursor: 'pointer' }}>
      <div style={{ width: 56, flex: '0 0 56px', background: '#0f172a', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '8px 2px' }}>
        <div style={{ fontSize: 21, fontWeight: 800, lineHeight: 1 }}>{d.j}</div>
        <div style={{ fontSize: 11.5, opacity: 0.9 }}>{d.m}</div>
        <div style={{ fontSize: 11.5, opacity: 0.8 }}>{d.a}</div>
      </div>

      <div style={{ flex: 1, minWidth: 0, padding: '8px 11px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
          <b style={{ fontSize: 16.5 }}>{l.hippodrome}{l.reunion ? <span style={{ fontSize: 11, color: SK.muet, fontWeight: 600 }}> · R{l.reunion}</span> : null}</b>
          <b style={{ fontSize: 15, whiteSpace: 'nowrap', color: l.rang === 1 ? VERT : SK.texte }}>
            {l.nonPartant ? 'NP' : rang(l.rang)}{l.nbPartants ? <span style={{ fontSize: 11.5, color: SK.muet }}>/{l.nbPartants}</span> : null}
          </b>
        </div>

        <div style={{ fontSize: 12.5, color: SK.doux, marginTop: 1 }}>
          {l.libelle} · {l.distance || '—'}m · {l.terrain || '—'}
          {l.categorieCourte ? ` · ${l.categorieCourte}` : ''}
        </div>

        <div style={{ fontSize: 12.5, color: SK.doux, marginTop: 1, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span>{l.jockey || '—'}</span>
          <span>· {l.poids != null ? `${l.poids} kg` : '—'}</span>
          <span>· VH{l.vh != null ? l.vh : '—'}</span>
          {marques.length > 0 && (
            <span title={l.ferTexte} style={{ fontFamily: SK.mono, fontWeight: 800, color: SK.accentTexte }}>
              {marques.map((m) => m.code).join(' ')}
            </span>
          )}
          {(l.oeilleres || l.blinkers) && <span title={l.blinkersLisible || 'Œillères'} style={{ color: SK.accentTexte }}>👓</span>}
          {l.langue && <span title="Attache-langue">👅</span>}
          {l.isTQQ && <span style={{ fontSize: 9.5, fontWeight: 800, background: 'rgba(244,63,94,.16)', color: ROUGE, borderRadius: 4, padding: '0 4px' }}>Q+</span>}
        </div>

        {voirCom && (
          <div style={{ fontSize: 11.5, color: SK.doux, fontStyle: 'italic', marginTop: 5, lineHeight: 1.45, borderTop: '1px dashed ' + SK.ligne, paddingTop: 5 }}>
            {l.course ? <b style={{ fontStyle: 'normal' }}>{l.course} — </b> : null}
            {l.commentaire || 'Pas de commentaire pour cette course.'}
            <span style={{ display: 'block', marginTop: 3, fontStyle: 'normal', color: SK.muet }}>
              Chrono {l.chrono != null ? chrono(l.chrono) : '—'}{l.redkm != null ? ` · ${chrono(l.redkm)}/km` : ''} · Gains {gains(l.gains)} · Cote {l.cote != null ? l.cote : '—'}
            </span>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, padding: '6px 9px' }}>
        <span title="voir la course" style={{ width: 38, height: 38, borderRadius: '50%', border: '2px solid ' + SK.accent, color: SK.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, background: 'rgba(255,255,255,.06)' }}>
          {l.replay ? '▶' : '›'}
        </span>
        <span style={{ fontSize: 10.5, color: SK.muet, fontFamily: SK.mono }}>{l.chrono != null ? chrono(l.chrono) : ''}</span>
      </div>
    </div>
  )
}

/* ═════════════ ④ LA COURSE PASSÉE — l'arrivée complète + le replay ═════════ */

const TH = { padding: '6px 8px', fontSize: 11, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase', color: '#fff', background: SK.accentSombre, whiteSpace: 'nowrap', textAlign: 'left' }
const TD = { padding: '5px 8px', fontSize: 12.5, borderBottom: '1px solid ' + SK.ligne, verticalAlign: 'middle' }

/** Une course du passé, telle qu'elle s'est courue : l'arrivée en entier. */
function CoursePassee({ ligne, cheval, onRetour }) {
  const [partants, setPartants] = useState([])
  const [busy, setBusy] = useState(true)
  const [erreur, setErreur] = useState('')
  const [tentative, setTentative] = useState(0)

  useEffect(() => {
    let vivant = true
    setBusy(true); setErreur(''); setPartants([])
    partantsDeCourse(ligne.courseId, { datetime: ligne.date })
      .then((p) => { if (!vivant) return; setPartants(p); setBusy(false) })
      .catch(() => { if (!vivant) return; setErreur("L'arrivée de cette course n'a pas pu être lue."); setBusy(false) })
    return () => { vivant = false }
  }, [ligne.courseId, ligne.date, tentative])

  const arrives = partants.filter((p) => p.rang != null && !p.nonPartant).sort((a, b) => a.rang - b.rang)
  const autres = partants.filter((p) => p.rang == null || p.nonPartant)
  const gagnant = arrives[0]

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 15px', borderBottom: '1px solid ' + SK.ligne, background: 'transparent', flexWrap: 'wrap' }}>
        <button onClick={onRetour} style={{ ...btnPlein, background: SK.accent }}>← carrière de {cheval.nom}</button>
        <span style={{ fontSize: 12.5, color: SK.doux, fontWeight: 600 }}>la course s'affiche ici — une autre carte remplace celle-ci</span>
      </div>

      {/* ── l'en-tête de la course ── */}
      <div style={{ padding: '12px 15px', background: SK.entete, color: '#fff' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 17 }}>{ligne.hippodrome}</b>
          <span style={{ fontFamily: SK.mono, fontSize: 12.5 }}>
            {ligne.reunion ? `R${ligne.reunion}` : ''}{ligne.numero != null ? `C${ligne.numero}` : ''}
          </span>
          <span style={{ fontFamily: SK.mono, fontSize: 12.5 }}>{D2(ligne.date)}</span>
          {ligne.isTQQ && <span style={{ fontSize: 10, fontWeight: 800, background: 'rgba(244,63,94,.22)', color: '#fda4af', border: '1px solid rgba(244,63,94,.55)', borderRadius: 5, padding: '2px 6px' }}>QUINTÉ+</span>}
        </div>
        <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 3 }}>{ligne.course || ligne.libelle}</div>
        <div style={{ fontSize: 12, opacity: 0.92, marginTop: 2 }}>
          {ligne.libelle} · {ligne.distance || '—'} m · {ligne.sens || '—'} · {ligne.terrain || ligne.surface || '—'}
          {ligne.categorieCourte ? ` · ${ligne.categorieCourte}` : ''}
          {ligne.nbPartants ? ` · ${ligne.nbPartants} partants` : ''}
          {ligne.montant ? ` · ${gains(ligne.montant)}` : ''}
        </div>
        {arrives.length > 0 && (
          <div style={{ fontSize: 12.5, fontWeight: 800, marginTop: 5, color: '#fbbf24' }}>
            Arrivée : {arrives.slice(0, 5).map((p) => p.num).join(' · ')}
            {gagnant && gagnant.chrono != null && <span style={{ fontWeight: 600, opacity: 0.9 }}> · {chrono(gagnant.chrono)}</span>}
          </div>
        )}
      </div>

      {ligne.replay && <LecteurReplay replay={ligne.replay} />}

      {busy && <div style={{ padding: 18, fontSize: 13, color: SK.muet }}>Lecture de la course…</div>}
      {erreur && <div style={{ padding: 12 }}><Bandeau texte={erreur} onReessayer={() => setTentative((n) => n + 1)} /></div>}

      {!busy && !erreur && (
        <div style={{ overflowX: 'auto', background: SK.carte }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th style={TH}>Place</th><th style={TH}>N°</th><th style={TH}>Cheval</th><th style={TH}>Jockey</th>
                <th style={TH}>Poids</th><th style={TH}>VH</th><th style={TH}>Corde</th><th style={TH}>Artifices</th>
                <th style={TH}>Cote</th><th style={TH}>Chrono</th><th style={TH}>Écart</th>
              </tr>
            </thead>
            <tbody>
              {[...arrives, ...autres].map((p) => (
                <LigneArrivee key={p.id} p={p} moi={!!(ligne.id && p.id === ligne.id)} />
              ))}
            </tbody>
          </table>
          {!partants.length && <div style={{ padding: 14, fontSize: 13, color: SK.muet }}>Aucun partant publié pour cette course.</div>}
          <div style={{ padding: '7px 12px', fontSize: 11, color: SK.muet }}>
            L'arrivée complète de la course — ta ligne est surlignée. Écart = distance au cheval de devant.
          </div>
        </div>
      )}
    </div>
  )
}

/** Une ligne de l'arrivée. */
function LigneArrivee({ p, moi }) {
  return (
    <tr style={{ background: moi ? 'rgba(34,211,238,.12)' : p.nonPartant ? 'rgba(255,255,255,.02)' : 'transparent', opacity: p.nonPartant ? 0.55 : 1 }}>
      <td style={{ ...TD, fontFamily: SK.mono, fontWeight: 800, color: p.rang === 1 ? VERT : p.rang ? SK.texte : SK.muet }}>{p.nonPartant ? 'NP' : rang(p.rang)}</td>
      <td style={{ ...TD, fontFamily: SK.mono, fontWeight: 800 }}>{p.num}</td>
      <td style={{ ...TD, minWidth: 190 }}>
        <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
          {p.casaque && <img src={p.casaque} alt="" width={18} height={18} style={{ borderRadius: 4, background: '#fff', border: '1px solid rgba(255,255,255,.25)' }} onError={(e) => { e.currentTarget.style.display = 'none' }} />}
          <b style={{ fontSize: 12.5 }}>{p.nom}</b>
          {moi && <span style={{ fontSize: 9.5, fontWeight: 800, background: SK.accent, color: '#04121a', borderRadius: 4, padding: '0 4px' }}>ici</span>}
        </div>
      </td>
      <td style={{ ...TD, whiteSpace: 'nowrap' }}>{p.jockey || '—'}</td>
      <td style={{ ...TD, fontFamily: SK.mono }}>{p.poids != null ? p.poids + ' kg' : '—'}</td>
      <td style={{ ...TD, fontFamily: SK.mono, fontWeight: 700, color: SK.accentTexte }}>{p.vh != null ? p.vh : '—'}</td>
      <td style={{ ...TD, fontFamily: SK.mono }}>{p.corde != null ? p.corde : '—'}</td>
      <td style={TD}><Artifices p={p} /></td>
      <td style={{ ...TD, fontFamily: SK.mono, fontWeight: 700 }}>{p.cote != null ? p.cote : '—'}</td>
      <td style={{ ...TD, fontFamily: SK.mono, color: SK.doux }}>{p.chrono != null ? chrono(p.chrono) : '—'}</td>
      <td style={{ ...TD, fontSize: 11.5, color: SK.doux }}>{p.marge || '—'}</td>
    </tr>
  )
}

/** Le replay, LU DANS LA PAGE.
 *
 *  `race.replay._videoLink` renvoie un 302 vers un flux HLS (m3u8) : Chrome ne
 *  le lit pas seul, et le CDN ne donne aucun en-tête CORS. Le relais réécrit
 *  donc la playlist (`/api/ptf?v=…`), et hls.js — chargé seulement quand une
 *  course avec vidéo est ouverte — fait le reste. */
function LecteurReplay({ replay }) {
  const ref = useRef(null)
  const [etat, setEtat] = useState('chargement')
  const [tentative, setTentative] = useState(0)

  useEffect(() => {
    const v = ref.current
    if (!v || !replay) return undefined
    const src = replay.id ? '/api/ptf?v=' + encodeURIComponent(replay.id) : replay.video
    let hls = null
    let vivant = true
    setEtat('chargement')

    /* Safari lit le HLS tout seul ; les autres ont besoin de hls.js. */
    if (!replay.id || v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = src
      setEtat('pret')
      return () => { vivant = false; v.removeAttribute('src'); v.load() }
    }
    import('hls.js').then(({ default: Hls }) => {
      if (!vivant) return
      if (!Hls.isSupported()) { setEtat('erreur'); return }
      hls = new Hls({ maxBufferLength: 20 })
      hls.on(Hls.Events.MANIFEST_PARSED, () => { if (vivant) setEtat('pret') })
      hls.on(Hls.Events.ERROR, (_e, d) => { if (vivant && d && d.fatal) setEtat('erreur') })
      hls.loadSource(src)
      hls.attachMedia(v)
    }).catch(() => { if (vivant) setEtat('erreur') })

    return () => { vivant = false; if (hls) hls.destroy() }
  }, [replay, tentative])

  return (
    <div style={{ padding: '12px 15px', background: '#0f172a' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, color: '#fff', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 14 }}>▶ Revoir la course</b>
        {replay.duree && <span style={{ fontSize: 12, opacity: 0.75, fontFamily: SK.mono }}>{replay.duree}</span>}
        {etat === 'erreur' && (
          <button onClick={() => setTentative((n) => n + 1)} style={{ ...btnPlein, background: ROUGE, marginLeft: 'auto' }}>↻ Réessayer</button>
        )}
      </div>
      <video ref={ref} controls playsInline preload="metadata" poster={replay.image || undefined}
        style={{ width: '100%', maxHeight: 430, borderRadius: 10, background: '#000', display: 'block' }} />
      {etat === 'erreur' && (
        <div style={{ color: '#fecaca', fontSize: 12, marginTop: 6 }}>
          La vidéo n'a pas pu être lue — clique « Réessayer ».
        </div>
      )}
      {etat === 'chargement' && (
        <div style={{ color: '#cbd5e1', fontSize: 12, marginTop: 6 }}>Mise en lecture…</div>
      )}
    </div>
  )
}

/** Les artifices : le fer (D/F/P), les œillères, l'attache-langue. */
function Artifices({ p, gros }) {
  const t = gros ? 14 : 12.5
  const marques = p.fer || []
  const rien = !marques.length && !p.oeilleres && !p.blinkers && !p.langue
  if (rien) return <span style={{ color: SK.muet, fontSize: t }}>—</span>
  return (
    <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center', fontSize: t }}>
      {marques.map((m) => <b key={m.pied} title={m.label} style={{ fontFamily: SK.mono, fontWeight: 800 }}>{m.code}</b>)}
      {(p.oeilleres || p.blinkers) && <span title={p.blinkersLisible || 'Œillères'}>👓</span>}
      {p.langue && <span title="Attache-langue">👅</span>}
    </span>
  )
}

function Colonne({ t, v }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, opacity: 0.75, letterSpacing: 0.6, textTransform: 'uppercase' }}>{t}</div>
      <div style={{ fontSize: 19, fontWeight: 800 }}>{v}</div>
    </div>
  )
}

function Puce({ on, children, onClick }) {
  return (
    <button onClick={onClick}
      style={{
        padding: '5px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
        border: '1.5px solid ' + (on ? SK.accent : 'rgba(255,255,255,.18)'), background: on ? 'rgba(34,211,238,.18)' : 'transparent',
        color: on ? '#67e8f9' : SK.doux, whiteSpace: 'nowrap',
      }}>{children}</button>
  )
}

/* ════════ ④ « Études, Analyses, Synthèse et Pronostics » — SOUS LA COURSE ════
 *
 * TOUT ce que la source publie pour une course : les tableaux (Top Cotes
 * Direct … La Synthèse), la Synthèse des %, le tableau Aptitude, les lignes de
 * pronostic, et les OUTILS — les pastilles de couleur et les boutons verts.
 *
 * ⚠ AUCUN nom de source n'est écrit à l'écran.
 * ⚠ Chargement PARESSEUX : 1 appel de programme par jour (le pays de chaque
 *   course) + 1 appel par course OUVERTE. Jamais toutes les courses d'un coup.
 * ⚠ Une course que la source ne couvre pas n'affiche RIEN (pas de bloc vide).
 * ⚠ Les outils s'ouvrent DANS la page (la visionneuse) : on n'envoie jamais
 *   l'utilisateur ailleurs.
 */

const LIGNES_TF = [
  ['Chevaux', 'top10chevaux'], ['Drivers', 'top10drivers'], ['Entraîneurs', 'top10entraineurs'],
  ['Top Cotes Direct', 'topCotesDirect'], ['Top Chevaux', 'topChevaux'], ['Top Palmarès', 'topPalmares'],
  ['Top Forme', 'topForme'], ['Top Classe', 'topClasse'], ['Top Jockeys', 'topJockeys'],
  ['Top Entraîneurs', 'topEntraineurs'], ['Aptitude 1er', 'aptitudeGagnant'], ['Aptitude placé', 'aptitudePlace'],
  ['Top Chronos', 'topChronos'], ['Top Position', 'topPosition'], ['Top Cordes', 'topCordes'],
  ['Écarts chevaux', 'ecartsChevaux'], ['Incontournables', 'incontournables'],
  ['Pour une place', 'pourUnePlace'], ['Outsiders', 'outiders'],
]

/** L'adresse d'un outil, servie SOUS notre origine (jamais celle de la source). */
function URLrelais(u) {
  try {
    const x = new URL(u)
    return '/api/tf?p=' + encodeURIComponent((x.pathname + x.search).replace(/^\/+/, '')) + '&base=1'
  } catch (e) { return u }
}

/** Le nom de la source ne doit JAMAIS apparaître à l'écran → « LBAHJA-TURF ». */
const habiller = (t) => String(t == null ? '' : t).replace(/turf[\s-]?france(\.com)?/gi, 'LBAHJA-TURF')

/** Une suite de numéros — les cases de la synthèse. */
function Chiffres({ liste, fort }) {
  const a = Array.isArray(liste) ? liste : []
  if (!a.length) return <span style={{ color: SK.muet }}>—</span>
  return (
    <span style={{ display: 'inline-flex', gap: 3, flexWrap: 'wrap' }}>
      {a.map((n, i) => (
        <b key={i} style={{
          fontFamily: SK.mono, fontSize: 12, fontWeight: 800, lineHeight: '17px', padding: '0 5px', borderRadius: 4,
          background: fort ? 'rgba(52,211,153,.18)' : 'rgba(255,255,255,.04)', border: '1px solid ' + (fort ? 'rgba(52,211,153,.55)' : 'rgba(125,205,255,.18)'),
          color: fort ? '#6ee7b7' : SK.texte,
        }}>{n}</b>
      ))}
    </span>
  )
}

function BlocEtudes({ date, course, onOuvrir }) {
  const [et, setEt] = useState(null)
  const [busy, setBusy] = useState(true)
  const [err, setErr] = useState('')
  const [tentative, setTentative] = useState(0)
  const [voirApt, setVoirApt] = useState(false)
  const [voirTous, setVoirTous] = useState(false)

  const rNum = course && course.reunion
  const cNum = course && course.num
  const hippo = course && course.hippodrome
  const nomC = course && course.nom
  const distC = course && course.distance

  const thA = { padding: '5px 7px', fontSize: 10.5, fontWeight: 800, letterSpacing: 0.3, textTransform: 'uppercase', color: '#fff', background: '#065f46', textAlign: 'left', whiteSpace: 'nowrap' }
  const tdA = { padding: '4px 7px', fontSize: 12, borderBottom: '1px solid ' + SK.ligne, verticalAlign: 'middle', whiteSpace: 'nowrap' }

  useEffect(() => {
    let vivant = true
    setBusy(true); setErr(''); setEt(null)
    chargerEtudesTf(date, { reunion: rNum, num: cNum, hippodrome: hippo, nom: nomC, distance: distC })
      .then((r) => { if (vivant) { setEt(r); setBusy(false) } })
      .catch((e) => { if (vivant) { setErr('Études et analyses indisponibles — ' + (e && e.message ? e.message : e)); setBusy(false) } })
    return () => { vivant = false }
  }, [date, rNum, cNum, hippo, nomC, distC, tentative])

  const tops = (et && et.tops) || {}
  const publiees = LIGNES_TF.filter(([, k]) => (tops[k] || []).length)
  const synth = tops.syntheseTf || []
  const pastilles = (et && et.outils && et.outils.pastilles) || []
  const boutons = (et && et.outils && et.outils.boutons) || []
  const vedettes = boutons.filter((b) => b.vedette)
  const autres = boutons.filter((b) => !b.vedette)
  const apt = (et && et.aptitudes) || []

  return (
    <div style={{ borderTop: '1px solid ' + SK.ligne, background: 'rgba(52,211,153,.03)' }}>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', background: 'rgba(52,211,153,.12)', borderBottom: '1px solid rgba(52,211,153,.30)' }}>
        <b style={{ fontSize: 14, color: '#6ee7b7' }}>Études, Analyses, Synthèse et Pronostics</b>
        {busy && <span style={{ fontSize: 11.5, color: SK.muet }}>chargement…</span>}
        {et && et.pays && <span style={{ fontSize: 11, color: SK.muet }}>{et.pays}</span>}
      </div>

      {err && <div style={{ padding: 12 }}><Bandeau texte={err} onReessayer={() => setTentative((n) => n + 1)} /></div>}

      {/* la source ne publie pas cette course : on le DIT en une ligne, plutôt
          que de laisser la place vide (l'utilisateur croirait à un oubli) */}
      {!busy && !err && !et && (
        <div style={{ padding: '10px 14px', fontSize: 12.5, color: SK.muet }}>
          Rien de publié pour cette course.
        </div>
      )}

      {et && (
        <div style={{ padding: '12px 14px' }}>

          {/* ── les tableaux + les pastilles de couleur, côte à côte comme la source ── */}
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>

            <div style={{ flex: '1 1 330px', minWidth: 0 }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', border: '1px solid rgba(52,211,153,.30)' }}>
                <tbody>
                  {publiees.map(([lbl, k]) => (
                    <tr key={k}>
                      <td style={{ padding: '4px 8px', fontSize: 12, fontWeight: 700, color: '#6ee7b7', background: 'rgba(52,211,153,.07)', border: '1px solid rgba(52,211,153,.20)', whiteSpace: 'nowrap' }}>{lbl}</td>
                      <td style={{ padding: '4px 8px', border: '1px solid rgba(52,211,153,.20)' }}><Chiffres liste={tops[k]} /></td>
                    </tr>
                  ))}
                  {synth.length > 0 && (
                    <tr>
                      <td style={{ padding: '5px 8px', fontSize: 12.5, fontWeight: 800, color: '#bbf7d0', background: 'rgba(52,211,153,.20)', border: '2px solid rgba(52,211,153,.60)', whiteSpace: 'nowrap' }}>La Synthèse</td>
                      <td style={{ padding: '5px 8px', background: 'rgba(52,211,153,.10)', border: '2px solid rgba(52,211,153,.60)' }}><Chiffres liste={synth} fort /></td>
                    </tr>
                  )}
                </tbody>
              </table>
              {et.synthesePct && (
                <div style={{ marginTop: 8, display: 'inline-block', border: '2px solid rgba(52,211,153,.60)', borderRadius: 8, padding: '6px 10px', fontSize: 12.5 }}>
                  <b style={{ color: '#6ee7b7' }}>Synthèse des % :</b> <Chiffres liste={et.synthesePct.split(/\D+/).filter(Boolean)} fort />
                </div>
              )}
            </div>

            {/* ── les outils : les pastilles, puis les boutons ── */}
            <div style={{ flex: '1 1 300px', minWidth: 0 }}>
              {pastilles.length > 0 && (
                <>
                  <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: SK.muet, marginBottom: 6 }}>
                    Analyse par mode · matrices
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
                    {pastilles.map((p, i) => (
                      <button key={i} title={habiller(p.titre)} onClick={() => onOuvrir({ libelle: habiller(p.nom), url: p.url })}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', padding: '5px 9px', borderRadius: 8, border: '1px solid ' + SK.ligne, background: 'rgba(255,255,255,.04)', fontFamily: SK.police }}>
                        <span style={{ width: 13, height: 13, borderRadius: 3, background: p.couleur, border: '1px solid rgba(0,0,0,.25)', display: 'inline-block' }} />
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: SK.doux }}>{habiller(p.nom)}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {vedettes.length > 0 && (
                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  {vedettes.map((b, i) => (
                    <button key={i} title={habiller(b.titre)} onClick={() => onOuvrir({ libelle: habiller(b.libelle).replace(/\.+$/, ''), url: b.url })}
                      style={{ cursor: 'pointer', padding: '7px 12px', borderRadius: 8, border: '2px solid rgba(52,211,153,.55)', background: 'rgba(52,211,153,.10)', color: '#6ee7b7', fontWeight: 800, fontSize: 12.5, fontFamily: SK.police }}>
                      {habiller(b.libelle).replace(/\.+$/, '')}
                    </button>
                  ))}
                </div>
              )}

              {autres.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <button onClick={() => setVoirTous((v) => !v)}
                    style={{ cursor: 'pointer', border: 0, background: 'transparent', color: SK.accent, fontWeight: 700, fontSize: 12, padding: 0 }}>
                    {voirTous ? '▾' : '▸'} {autres.length} autres études
                  </button>
                  {voirTous && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                      {autres.map((b, i) => (
                        <button key={i} title={habiller(b.titre)} onClick={() => onOuvrir({ libelle: habiller(b.libelle), url: b.url })}
                          style={{ cursor: 'pointer', padding: '5px 10px', borderRadius: 7, border: '1px solid ' + SK.bord, background: 'rgba(255,255,255,.04)', color: SK.accentTexte, fontWeight: 700, fontSize: 11.5 }}>
                          {habiller(b.libelle)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── le pronostic ── */}
          {et.pronos && et.pronos.length > 0 && (
            <div style={{ marginTop: 14, border: '1px solid rgba(52,211,153,.30)', borderRadius: 10, padding: '10px 12px', background: 'rgba(52,211,153,.06)' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#6ee7b7', marginBottom: 5 }}>Pronostic</div>
              {et.pronos.map((l, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: i ? 5 : 0 }}>
                  <span style={{ color: '#34d399' }}>►</span>
                  <Chiffres liste={String(l).split(/\D+/).filter(Boolean)} fort={i === 0} />
                </div>
              ))}
            </div>
          )}

          {/* ── le tableau Aptitude des partants ── */}
          {apt.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <button onClick={() => setVoirApt((v) => !v)}
                style={{ cursor: 'pointer', border: 0, background: 'transparent', color: SK.accent, fontWeight: 700, fontSize: 12, padding: 0 }}>
                {voirApt ? '▾' : '▸'} Aptitude des {apt.length} partants
              </button>
              {voirApt && (
                <div style={{ overflowX: 'auto', marginTop: 7 }}>
                  <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}>
                    <thead>
                      <tr>
                        {['N°', 'Cheval', 'Courses', 'Vict.', 'Placés', '%V', '%P', 'Apt. 1er', 'Apt. placé'].map((t) => (
                          <th key={t} style={thA}>{t}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {apt.map((a) => (
                        <tr key={a.num} style={{ background: a.num % 2 ? 'rgba(255,255,255,.03)' : 'transparent' }}>
                          <td style={{ ...tdA, fontFamily: SK.mono, fontWeight: 800 }}>{a.num}</td>
                          <td style={{ ...tdA, fontWeight: 600 }}>{a.cheval || '—'}</td>
                          <td style={{ ...tdA, fontFamily: SK.mono }}>{a.courses ?? '—'}</td>
                          <td style={{ ...tdA, fontFamily: SK.mono }}>{a.victoires}</td>
                          <td style={{ ...tdA, fontFamily: SK.mono }}>{a.places}</td>
                          <td style={{ ...tdA, fontFamily: SK.mono, color: SK.doux }}>{a.pctV ?? '—'}</td>
                          <td style={{ ...tdA, fontFamily: SK.mono, color: SK.doux }}>{a.pctP ?? '—'}</td>
                          <td style={{ ...tdA, fontFamily: SK.mono }}>{a.aptG || '—'}</td>
                          <td style={{ ...tdA, fontFamily: SK.mono }}>{a.aptP || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {!publiees.length && !synth.length && !pastilles.length && (
            <div style={{ fontSize: 12.5, color: SK.muet }}>Rien de publié pour cette course.</div>
          )}
        </div>
      )}
    </div>
  )
}

/** La visionneuse d'un outil : une fenêtre DANS la page, rien d'autre à ouvrir. */
function Visionneuse({ outil, onFermer }) {
  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape') onFermer() }
    window.addEventListener('keydown', echap)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', echap); document.body.style.overflow = '' }
  }, [onFermer])

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(2,6,23,.78)', display: 'flex', flexDirection: 'column', padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
        <b style={{ color: '#fff', fontSize: 15 }}>{outil.libelle}</b>
        <button onClick={onFermer} style={{ marginLeft: 'auto', cursor: 'pointer', padding: '6px 14px', borderRadius: 8, border: 0, fontWeight: 800, fontSize: 13, background: 'rgba(255,255,255,.04)', color: SK.accentTexte }}>
          ✕ Fermer
        </button>
      </div>
      <iframe src={URLrelais(outil.url)} title={outil.libelle}
        style={{ flex: '1 1 auto', width: '100%', minHeight: 0, border: 0, borderRadius: 10, background: '#fff' }} />
    </div>
  )
}

/* ------------------------------------------------------------- les styles --- */

const btnPlein = { padding: '8px 15px', borderRadius: 10, border: '1px solid rgba(255,255,255,.22)', cursor: 'pointer', fontWeight: 800, fontSize: 12.5, background: 'linear-gradient(135deg,#0891b2,#22d3ee)', color: '#04121a', boxShadow: '0 0 20px rgba(34,211,238,.35)' }
const btnGhost = { padding: '5px 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,.6)', cursor: 'pointer', background: 'transparent', color: '#fff', fontWeight: 700, fontSize: 12.5 }
/** Un bandeau d'erreur AVEC de quoi réessayer — jamais une page morte. */
function Bandeau({ texte, onReessayer }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', background: 'rgba(244,63,94,.10)', border: '1px solid ' + ROUGE, color: ROUGE, borderRadius: 8, padding: '9px 12px', fontSize: 13 }}>
      <span style={{ flex: '1 1 320px' }}>{texte}</span>
      {onReessayer && (
        <button onClick={onReessayer} style={{ padding: '5px 13px', borderRadius: 8, border: 0, cursor: 'pointer', fontWeight: 800, fontSize: 12.5, background: ROUGE, color: '#fff' }}>
          ↻ Réessayer
        </button>
      )}
    </div>
  )
}
