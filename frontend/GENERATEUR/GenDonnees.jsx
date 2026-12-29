/* ══════════════════════════════════════════════════════════════════════════
 * frontend/GENERATEUR/GenDonnees.jsx — ARCHIVE + STATISTIQUES
 * (21/11/2026) — translation des deux onglets utiles de la page QUINTE vers
 * le GÉNÉRATEUR, SANS rien changer au job ni aux données.
 *
 * ⚠ LECTURE SEULE : ce composant ne écrit RIEN. Les tickets existants
 *   (rec.ticket) sont affichés tels quels — jamais modifiés. Les nouveaux
 *   tickets du générateur (rec.genTicket) s'afficheront à part dès que le
 *   job les écrira (étape suivante).
 * ⚠ Les statistiques sont calculées exactement comme dans QUINTE :
 *   computeStats(records) + buildGrid (mêmes positions P).
 * ════════════════════════════════════════════════════════════════════════ */
import { useEffect, useMemo, useState } from 'react'
import { fetchArchiveDb } from './synthese.js'
import { computeStats, buildGrid, ticketValide, ticketArchive8, statsParDiscipline, ticketArchive53 } from '../../src/lib/quinte.js'

const OR = {
  bord: 'rgba(218,165,32,.4)',
  carte: 'linear-gradient(160deg, #1d1608 0%, #120d04 100%)',
  accent: '#ffd700',
  good: '#34d399', meh: '#fbbf24', bad: '#fb7185',
  texte: '#f7ead1', muted: '#a89468', bronzeTxt: '#d8b86a',
}

/* Même normalisation de discipline que la page Quinté (§ Stats). */
const normDisc = (d) => {
  const s = String(d || '').toLowerCase().trim()
  if (s.startsWith('plat')) return 'plat'
  if (s.startsWith('attel') || s.startsWith('trot')) return 'attelé'
  if (s.startsWith('mont')) return 'monté'
  if (s.startsWith('haie')) return 'haies'
  if (s.startsWith('steeple')) return 'steeple'
  return s || 'autre'
}
const DISCIPLINES = ['all', 'plat', 'attelé', 'monté', 'haies', 'steeple', 'autostart']
const DISC_LABEL = { all: 'Tout', plat: 'Plat', attelé: 'Attelé', monté: 'Monté', haies: 'Haies', steeple: 'Steeple', autostart: 'Autostart' }

export default function GenDonnees({ vue = 'archive' }) {
  const [db, setDb] = useState(null)
  const [chargement, setChargement] = useState(true)
  const [discipline, setDiscipline] = useState('all')   // identique
  const [hippodrome, setHippodrome] = useState('all')   // filtre hippodrome à Quinté
  const [toutLesP, setToutLesP] = useState(true)        // P1-P5 seulement
  const [departs, setDeparts] = useState(null)

  useEffect(() => {
    let vivant = true
    fetchArchiveDb().then((d) => { if (vivant) { setDb(d); setChargement(false) } })
      .catch(() => { if (vivant) setChargement(false) })
    /* departs.json pour le filtre AUTOSTART (comme dans Quinté). */
    fetch('/data/departs.json').then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (vivant) setDeparts(j?.courses || null) }).catch(() => {})
    return () => { vivant = false }
  }, [])

  /* Enregistrements valides : arrivée + synthèse + runners. Triés date desc. */
  const recsBrut = useMemo(() => {
    if (!db) return []
    return Object.values(db)
      /* ⚠ لا نشترط `arrivee` هنا : سباق اليوم (لم يُجرَ بعد) يجب أن يظهر
       *   في الأرشيف مع genTicket الخاص به. الإحصائيات وحدها تستخدم
       *   السباقات المكتملة (computeStats يتجاهل ما لا arrivee له). */
      .filter((e) => e && Array.isArray(e.synthese) && e.synthese.length
        && Array.isArray(e.runners) && e.runners.length)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  }, [db])

  /* Filtre discipline — exactement comme la page Quinté (statsDiscipline). */
  const typeTrot = (a) => {
    const c = departs
    if (!c) return null
    if (a.cle && c[a.cle]) return c[a.cle]
    if (a.courseId && c[a.courseId]) return c[a.courseId]
    const m = String(a.courseId || a.cle || '').match(/(\d{4}-\d{2}-\d{2})_R(\d+)_C(\d+)/)
    if (m) { const k = `${m[1]}_R${m[2]}_C${m[3]}`; if (c[k]) return c[k] }
    return null
  }
  const normHip = (a) => String(a?.hippodrome || a?.race?.hippodrome || '').trim().toUpperCase()
  const hippodromes = useMemo(() => {
    const m = new Map()
    for (const a of recsBrut) {
      const h = normHip(a)
      if (!h) continue
      m.set(h, (m.get(h) || 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n }))
  }, [recsBrut])
  const recs = useMemo(() => {
    let base = recsBrut
    if (discipline === 'autostart') {
      base = base.filter((a) => normDisc(a.discipline) === 'attel?' && typeTrot(a)?.depart === 'autostart')
    } else if (discipline !== 'all') {
      base = base.filter((a) => normDisc(a.discipline) === discipline)
    }
    if (hippodrome !== 'all') base = base.filter((a) => normHip(a) === hippodrome)
    return base
  }, [recsBrut, discipline, departs, hippodrome])

  const stats = useMemo(() => (recs.length ? computeStats(recs) : null), [recs])
  const statsByDiscipline = useMemo(() => statsParDiscipline(recsBrut), [recsBrut])
  const statsByHippo = useMemo(() => statsParHippodrome(recsBrut), [recsBrut])

  /* ⭐ 10/12/2026 — « TYPE DE COURSE » (demande du propriétaire).
   *  Une colonne lisible dans l'archive + le filtre déjà utilisé par les
   *  statistiques. L'Autostart n'est PAS une discipline : c'est un départ
   *  (attelé + `depart === 'autostart'` dans data/departs.json). On l'affiche
   *  comme un type à part, parce que c'est ainsi qu'on le joue. */
  const TYPE_COUL = { autostart: '#34d399', plat: '#60a5fa', 'attelé': OR.accent, 'monté': '#22d3ee', haies: '#a78bfa', steeple: '#fb923c' }
  const typeCourse = (a) => {
    const d = normDisc(a.discipline)
    if (d === 'attelé' && typeTrot(a)?.depart === 'autostart') return { label: 'Autostart', col: TYPE_COUL.autostart }
    const L = { plat: 'Plat', 'attelé': 'Attelé', 'monté': 'Monté', haies: 'Haies', steeple: 'Steeple' }
    return { label: L[d] || (a.discipline ? String(a.discipline) : '—'), col: TYPE_COUL[d] || OR.muted }
  }

  /* Bandeau de filtres — le même dans les deux onglets (archive et stats). */
  const filtres = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
      <span style={{ fontSize: 12, color: OR.muted, fontWeight: 700 }}>Type de course :</span>
      {DISCIPLINES.map((d) => {
        const actif = discipline === d
        const n = d === 'all' ? recsBrut.length
          : d === 'autostart' ? recsBrut.filter((a) => normDisc(a.discipline) === 'attelé' && typeTrot(a)?.depart === 'autostart').length
          : recsBrut.filter((a) => normDisc(a.discipline) === d).length
        return (
          <button key={d} type="button" onClick={() => setDiscipline(d)}
            title={`${n} course(s)`}
            style={{ padding: '3px 10px', borderRadius: 999, border: '1px solid ' + OR.bord, background: actif ? OR.accent : 'transparent', color: actif ? '#241a02' : OR.accent, cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
            {DISC_LABEL[d]} <span style={{ opacity: .65, fontWeight: 400 }}>{n}</span>
          </button>
        )
      })}
      <span style={{ fontSize: 12, color: OR.muted, fontWeight: 700, marginLeft: 8 }}>Hippodrome :</span>
      <select value={hippodrome} onChange={(e) => setHippodrome(e.target.value)}
        title="Filtrer par hippodrome"
        style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid ' + OR.bord, background: hippodrome !== 'all' ? OR.accent : '#1d1608', color: hippodrome !== 'all' ? '#241a02' : OR.accent, cursor: 'pointer', fontSize: 12, fontWeight: 700, maxWidth: 260 }}>
        <option value="all">Tous ({recsBrut.length})</option>
        {hippodromes.map((h) => (
          <option key={h.name} value={h.name}>{h.name} ({h.n})</option>
        ))}
      </select>
    </div>
  )

  if (chargement) return <div style={{ color: OR.muted, fontSize: 13, padding: 16 }}>Chargement de l’archive…</div>
  if (!recs.length) return (
    <div className="gen-donnees" style={{ minWidth: 0, maxWidth: '100%' }}>
      {filtres}
      <div style={{ color: OR.muted, fontSize: 13, padding: 16 }}>
        {recsBrut.length ? 'Aucune course pour ce filtre.' : 'Archive vide.'}
      </div>
    </div>
  )

  /* ─────────────────────────────── ARCHIVE ─────────────────────────────── */
  if (vue === 'archive') {
    const nb = recs.length
    const clos = recs.filter((a) => Array.isArray(a.ticket) && a.ticket.length)
    const withArr = recs.filter((a) => Array.isArray(a.arrivee) && a.arrivee.length)
    return (
      <div className="gen-donnees" style={{ minWidth: 0, maxWidth: '100%' }}>
        {filtres}
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 12 }}>
          <span style={{ fontSize: 12, color: OR.bronzeTxt }}>
            <b style={{ color: OR.accent }}>{nb}</b> courses · <b style={{ color: OR.accent }}>{clos.length}</b> avec ticket · <b style={{ color: OR.accent }}>{withArr.length}</b> avec arrivée
          </span>
          <span style={{ fontSize: 11, color: OR.muted }}>
            Tickets affichés à 8 chevaux (5 de P1-P8 + 3 de P9-P16, selon les statistiques du type de course) : identiques au « Ticket archivé · copie », sans jamais modifier l’archive ni exclure les Délaissés (suggestion seule).
          </span>
        </div>
        <div className="gen-table-scroll" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', maxWidth: '100%', borderRadius: 12, border: '1px solid ' + OR.bord, background: OR.carte }}>
          <table className="gen-archive-table" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 720, fontSize: 12 }}>
            <thead>
              <tr style={{ color: OR.accent, textAlign: 'left', borderBottom: '1px solid ' + OR.bord }}>
                {['Date', 'Hippodrome', 'Type de course', 'Ticket', 'Arrivée', 'Bilan', 'Type de gain'].map((h) => (
                  <th key={h} style={{ padding: '7px 9px', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {recs.map((a) => {
                const arr = a.arrivee || []
                /* ⭐ Un seul affichage : la tiquette du GÉNÉRATEUR (verte, 'G')
                 *   pour les courses qui en ont une ; l'ANCIENNE tiquette Quinté
                 *   (bronce, 'ex') pour toutes les autres. Rien ne disparaît. */
                const gt = Array.isArray(a.genTicket) ? a.genTicket : []
                /* ⭐ 26/12/2026 — MÊME ticket que « Ticket archivé · copie » :
                 * ticketArchive53 (5 P1-P8 + 3 P9-P16 par type de course).
                 * Les Délaissés ne sont jamais une exclusion automatique (§18.3) :
                 * les passer en `ignored` retirait 9 du 26/12 et faisait perdre
                 * le 5/5 (12·10·6·7·4·14·3·5 au lieu de …·9). */
                const oldT = ticketArchive53(a, statsByDiscipline, statsByHippo)
                const isGen = gt.length > 0
                const ticket = isGen ? gt : oldT
                const tSet = new Set(ticket)
                const bilan = arr.length ? arr.filter((n) => tSet.has(n)).length : null
                const top3 = arr.slice(0, 3).filter((n) => tSet.has(n)).length

                /* ⭐ « Type de gain » — feuille du propriétaire (règle définitive).
                 *   On compte les PREMIERS PLACÉS réellement présents dans le ticket :
                 *   ① les 3 premiers pas tous là → PERDU (peu importe le bilan) ;
                 *   ② 3 des 4 premiers (le 4e manque) → BONUS 3 ;
                 *   ③ les 4 premiers là, le 5e manque → BONUS 4 ;
                 *   ④ les 5 premiers là → ORDRE / DÉSORDRE.
                 *   Le bilan (x/5) ne décide PAS : c'est la présence des places
                 *   1-2-3-4-5 dans le ticket qui décide. */
                const typeGain = (() => {
                  if (!arr.length || !ticket.length) return { label: '—', col: OR.muted }
                  const top3 = arr.slice(0, 3), top4 = new Set(arr.slice(0, 4))
                  const base = (isGen && a.genCards?.u1?.laBase) ? a.genCards.u1.laBase.filter((n) => n != null) : ticket
                  const b4 = base.filter((n) => top4.has(n)).length
                  const n = base.length
                  /* ① الشرط الأساسي : أول 3 مراكز كلها موجودة في التذكرة. */
                  const tout3 = top3.every((x) => tSet.has(x))
                  const c4 = ticket.filter((x) => top4.has(x)).length   // عدد أول 4 موجودين
                  let cat
                  if (!tout3) {
                    cat = 'perdu'
                  } else if (isGen && a.genBilan) {
                    /* التذكرة الجديدة (8 خيول بلا X) : تصنيف الورقة من الـ job. */
                    cat = a.genBilan
                  } else {
                    /* التذاكر القديمة (ex) : التصنيف بعدّ المراكز 1-4 في التذكرة,
                     *   لا بعدّ الـ bilan. المركز 4 غائب → BONUS 3. */
                    cat = c4 >= 4 ? (bilan >= 5 ? 'gain' : 'bonus4')
                        : c4 === 3 ? 'bonus3'
                        : 'perdu'
                  }
                  const M = { gain: ['DÉSORDRE', OR.good], bonus4: ['BONUS 4', '#60a5fa'], bonus3: ['BONUS 3', '#a78bfa'], perdu: ['PERDU', OR.bad] }
                  if (!M[cat]) return { label: '—', col: OR.muted }
                  // ORDRE vs DÉSORDRE : uniquement pour le genTicket (base connue)
                  if (cat === 'gain' && isGen) {
                    const p1 = base.indexOf(arr[0]), p2 = base.indexOf(arr[1]), p3 = base.indexOf(arr[2])
                    if (p1 >= 0 && p2 > p1 && p3 > p2) return { label: 'ORDRE', col: OR.good }
                  }
                  return { label: M[cat][0], col: M[cat][1] }
                })()
                return (
                  <tr key={a.date} style={{ borderBottom: '1px solid rgba(218,165,32,.1)' }}>
                    <td style={{ padding: '6px 9px', fontFamily: 'monospace', color: OR.muted }}>{a.date}</td>
                    <td style={{ padding: '6px 9px', color: OR.texte, textTransform: 'capitalize' }}>{String(a.hippodrome || a.race?.hippodrome || '—').toLowerCase()}</td>
                    <td style={{ padding: '6px 9px', whiteSpace: 'nowrap', fontWeight: 700, color: typeCourse(a).col }}>{typeCourse(a).label}</td>
                    <td style={{ padding: '6px 9px', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, fontWeight: 700, color: isGen ? OR.good : OR.bronzeTxt, whiteSpace: 'nowrap' }}>
                      <span style={{ fontSize: 9, marginRight: 6, opacity: .8 }}>{isGen ? 'G' : 'ex'}</span>
                      {ticket.join(' · ') || '—'}
                    </td>
                    <td style={{ padding: '6px 9px', fontFamily: 'monospace', fontSize: 11, color: OR.bronzeTxt }}>{arr.join('-') || '—'}</td>
                    <td style={{ padding: '6px 9px', fontWeight: 800, color: bilan == null ? OR.muted : bilan === 5 ? OR.good : bilan > 0 ? OR.meh : OR.bad }} title={arr.length ? `top3 ${top3}/3` : undefined}>
                      {bilan == null ? '—' : bilan + '/5'}
                    </td>
                    <td style={{ padding: '6px 9px', fontWeight: 800, color: typeGain.col, whiteSpace: 'nowrap' }}>{typeGain.label}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  /* ───────────────────────────── STATISTIQUES ─────────────────────────── */
  const nb = stats?.nb || recs.length

  /* Bandeau récapitulatif Top3 / 1er manqué — comme dans Quinté. */
  const closes = recs.filter((a) => (a.arrivee || []).length > 0 && ticketValide(a).length > 0)
  const avec3 = closes.filter((a) => (a.arrivee || []).slice(0, 3).every((n) => ticketValide(a).includes(n))).length
  const sans1er = closes.filter((a) => !ticketValide(a).includes(a.arrivee[0])).length

  /* CombosP — reproduction exacte du composant de la page Quinté. */
  function CombosP({ titre, note, combos, nbCourses, vide, entete }) {
    /* Comme dans Quinté : les combos ne sont PAS filtrés par « P1-P5 ».
     * Ce filtre ne sert qu'à l'onglet Écarts (non transféré). */
    const liste = Array.isArray(combos) ? combos : []
    const nbP = liste.length && (liste[0].combo || liste[0].positions) ? (liste[0].combo || liste[0].positions).length : null
    const libelle = entete || (nbP ? `Combinaison (${nbP} P)` : 'Combinaison')
    return (
      <div style={{ border: '1px solid ' + OR.bord, background: OR.carte, padding: 14, marginTop: 16, borderRadius: 10 }}>
        <b style={{ fontSize: 13, color: OR.accent, letterSpacing: 1, textTransform: 'uppercase' }}>{titre}</b>
        <div style={{ fontSize: 11, color: '#64748b', marginTop: 4, marginBottom: 10 }}>
          {note}
          {liste.length > 0 && <span> · {liste.length} combinaison(s) distincte(s) sur {nbCourses} courses.</span>}
        </div>
        {liste.length > 0 ? (
          <div className="gen-table-scroll" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', maxWidth: '100%', maxHeight: 460, overflowY: 'auto' }}>
            <table className="gen-stats-table" style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 12, minWidth: 560, width: '100%', border: '1px solid ' + OR.bord, borderRadius: 8 }}>
              <thead>
                <tr style={{ background: 'linear-gradient(180deg,#3d2c06,#1d1608)', color: OR.accent }}>
                  <th style={{ padding: '5px 8px', fontSize: 12 }}>#</th>
                  <th style={{ padding: '5px 8px', fontSize: 12 }}>Date</th>
                  <th style={{ padding: '5px 8px', fontSize: 12 }}>{libelle}<br /><span style={{ fontWeight: 400, opacity: .75 }}>dans l'ordre d'arrivée — le 1er à gauche, en or</span></th>
                  <th style={{ padding: '5px 8px', fontSize: 12 }}>Occurrences<br /><span style={{ fontWeight: 400, opacity: .75 }}>n / {nbCourses} courses</span></th>
                  <th style={{ padding: '5px 8px', fontSize: 12 }}>Fréquence</th>
                </tr>
              </thead>
              <tbody>
                {liste.map((t, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid rgba(255,255,255,.07)', background: i % 2 ? 'rgba(255,215,0,.04)' : 'transparent' }}>
                    <td style={{ padding: '5px 8px', fontWeight: 700, verticalAlign: 'top' }}>{i + 1}</td>
                    <td style={{ padding: '5px 8px', fontSize: 10.5, color: '#7a8ea9', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                      {Array.isArray(t.dates) && t.dates.length ? t.dates.map((d, j) => <div key={j}>{d}</div>) : '—'}
                    </td>
                    <td style={{ padding: '5px 8px', verticalAlign: 'top' }}>
                      {(Array.isArray(t.arrivals) && t.arrivals.length ? t.arrivals : [t.combo || t.positions || []]).map((seq, j) => (
                        <div key={j} style={{ whiteSpace: 'nowrap', marginBottom: j < (t.dates?.length || 0) - 1 ? 4 : 0 }}>
                          {(seq || []).map((p, k) => (
                            <span key={k} style={{ fontWeight: k === 0 ? 800 : 600, color: k === 0 ? OR.accent : OR.texte }}>
                              P{p}{k < seq.length - 1 ? <span style={{ color: '#64748b', fontWeight: 400 }}> · </span> : null}
                            </span>
                          ))}
                        </div>
                      ))}
                    </td>
                    <td style={{ padding: '5px 8px', fontWeight: 700, whiteSpace: 'nowrap' }}>{t.count} / {nbCourses}</td>
                    <td style={{ padding: '5px 8px' }}>{nbCourses > 0 ? Math.round((t.count / nbCourses) * 100) + '%' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div style={{ fontSize: 12, color: '#7a8ea9' }}>{vide}</div>}
      </div>
    )
  }

  const cards = [
    ['winnerList', 'VAINQUEUR — POSITIONS P (LE 1ER UNIQUEMENT)', "La position P du vainqueur (le cheval arrivé premier) dans l'archive.", 'Position (P)', 'Pas encore de données vainqueur.'],
    ['coupleList', 'COUPÉ — COMBINAISONS DE POSITIONS P (LES 2 PREMIERS)', "Les combinaisons (1er · 2e) formées dans l'archive — comptées au désordre, affichées dans l'ordre d'arrivée (le 1er à gauche).", null, 'Pas encore de données Couplé.'],
    ['trioList', 'TRIO — COMBINAISONS DE POSITIONS P (LES 3 PREMIERS)', "Les combinaisons (1er · 2e · 3e) formées dans l'archive — comptées au désordre, affichées dans l'ordre d'arrivée (le 1er à gauche).", null, 'Pas encore de données Trio.'],
    ['quarteList', 'QUARTÉ — COMBINAISONS DE POSITIONS P (LES 4 PREMIERS)', "Les combinaisons (1er · 2e · 3e · 4e) formées dans l'archive — comptées au désordre, affichées dans l'ordre d'arrivée (le 1er à gauche).", null, 'Pas encore de données Quarté.'],
    ['quinteList', 'QUINTÉ — COMBINAISONS DE POSITIONS P (LES 5 PREMIERS)', "Les combinaisons (1er · 2e · 3e · 4e · 5e) formées dans l'archive — affichées dans l'ordre d'arrivée (le 1er à gauche).", null, 'Pas encore de données Quinté.'],
  ]

  return (
    <div className="gen-donnees" style={{ minWidth: 0, maxWidth: '100%' }}>
      {filtres}
      <div style={{ fontSize: 13, color: OR.bronzeTxt, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span><b style={{ color: OR.accent }}>{nb}</b> Quinté(s) valide(s) retenu(s) — qui gagne, qui place.</span>
        {closes.length > 0 && (
          <span style={{ fontWeight: 700 }}>
            Top3 : <span style={{ color: OR.good }}>{avec3}/{closes.length}</span>
            {' · '}1er manqué : <span style={{ color: sans1er ? OR.bad : OR.good }}>{sans1er}/{closes.length}</span>
          </span>
        )}
      </div>
      {cards.map(([key, titre, note, entete, vide]) => (
        <CombosP key={key} titre={titre} note={note} combos={stats?.[key] || []} nbCourses={nb} vide={vide} entete={entete} />
      ))}

      {/* Le podium vient de… */}
      {stats?.podiumBloc && (
        <div style={{ borderRadius: 10, border: '1px solid ' + OR.bord, background: OR.carte, padding: 12, marginTop: 16 }}>
          <b style={{ color: OR.accent, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' }}>LE PODIUM (1ER + 2E + 3E) VIENT DE…</b>
          <div style={{ marginTop: 8 }}>
            {stats.podiumBloc.map((b) => {
              const vals = (b.detail || []).map((d) => d.n)
              const mx = vals.length ? Math.max(...vals) : 0
              const coul = (v) => v === mx ? OR.good : v < 1 ? OR.bad : OR.meh
              return (
                <div key={b.id} style={{ marginBottom: 6 }}>
                  <span style={{ marginRight: 12, fontSize: 12 }}><b>{b.id}</b> : {b.n}/{nb} = {b.pct}%</span>
                  <span style={{ fontSize: 12 }}>
                    {(b.detail || []).map((d) => (
                      <span key={d.p} style={{ fontSize: 12, fontWeight: 800, padding: '1px 7px', borderRadius: 10, marginRight: 6, color: coul(d.n), background: 'rgba(255,215,0,.06)' }}>
                        P{d.p} : {d.n}/{nb}
                      </span>
                    ))}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
