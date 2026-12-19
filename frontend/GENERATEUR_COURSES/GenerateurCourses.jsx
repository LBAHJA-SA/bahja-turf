import { useEffect, useMemo, useState } from 'react'
import Entete from '../../src/Entete.jsx'
import Programme from './Programme.jsx'
import { fetchMeetings, fetchRace } from './donnees.js'
import { oublier as oublierMaroc } from './morocco.js'
import { aujourdhui, fetchArchiveDb, normDiscipline } from './synthese.js'
import { genererMoteur, choisirPredictions, exclusionsParStats, attributionSlots } from './moteur.js'
import { statsParDiscipline, ordonnerParArrivee, ticketArrivee53 } from '../../src/lib/quinte.js'
import { useNow, raceStatus, statusChip } from '../../src/lib/raceStatus.jsx'
import './dna.css'

/* Générateur COURSES — page indépendante.
 * - sélection de course comme DNA (date + réunion + course)
 * - synthèse = ordre du marché (cote la plus basse = P1)
 * - moteur indépendant (copie locale), facile à supprimer.
 */

const BRONZE = {
  bord: 'rgba(218,165,32,.4)',
  bord2: 'rgba(218,165,32,.18)',
  fond: 'linear-gradient(150deg, rgba(42,32,10,.65) 0%, rgba(23,18,5,.92) 55%, rgba(10,8,3,.96) 100%)',
  carte: 'linear-gradient(160deg, #1d1608 0%, #120d04 100%)',
  accent: '#ffd700',
  accent2: '#f5c044',
  bronzeTxt: '#d8b86a',
  muted: '#a89468',
  texte: '#f7ead1',
}

const DISCIPLINES = ['ATTELÉ', 'PLAT', 'HAIE', 'STEEPLE', 'MONTÉ', 'AUTOSTART']

function jourLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function lendemainDe(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`)
  d.setDate(d.getDate() + 1)
  return jourLocal(d)
}
function hippoOf(reu) {
  return (reu && (reu.track_label || reu.track || reu.label || reu.name)) || ''
}

function ordreMarche(participants) {
  const valides = (participants || []).filter((p) => !p.nonPartant && Number.isFinite(Number(p.num)) && Number(p.num) > 0)
  const avecCote = valides
    .filter((p) => Number.isFinite(Number(p.cote)) && Number(p.cote) > 1)
    .sort((a, b) => Number(a.cote) - Number(b.cote) || Number(a.num) - Number(b.num))
  const sansCote = valides
    .filter((p) => !(Number.isFinite(Number(p.cote)) && Number(p.cote) > 1))
    .sort((a, b) => Number(a.num) - Number(b.num))
  const ordre = [
    ...avecCote.map((p) => ({ num: Number(p.num), presse: true, cote: Number(p.cote) })),
    ...sansCote.map((p) => ({ num: Number(p.num), presse: false, cote: null })),
  ]
  // dédoublon par numéro en conservant le premier (meilleur rang marché)
  const vu = new Set()
  const dedup = ordre.filter((o) => (vu.has(o.num) ? false : (vu.add(o.num), true)))
  return { ordre: dedup, synthese: dedup.map((o) => o.num), sansCote: sansCote.map((p) => Number(p.num)), nbAvecCote: avecCote.length }
}

export default function GenerateurCourses() {
  const [date, setDate] = useState(aujourdhui())
  const [meetings, setMeetings] = useState([])
  const [demain, setDemain] = useState(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [sel, setSel] = useState(null)
  const [raceData, setRaceData] = useState(null)

  const [data, setData] = useState(null) // {ordre, source, discipline, hippodrome, distance, courseLabel}
  const [ignores, setIgnores] = useState(() => new Set())
  const [discipline, setDiscipline] = useState(null)
  const [gen, setGen] = useState({})
  const [genBusy, setGenBusy] = useState(false)
  const [maquetteNote, setMaquetteNote] = useState('')
  const [nums, setNums] = useState({ b1: ['', '', '', '', ''], n1: [], n2: [], n3: [], n4: [], n5: [] })

  const [archiveDb, setArchiveDb] = useState(null)
  useEffect(() => { let v = true; fetchArchiveDb().then((db) => { if (v) setArchiveDb(db) }); return () => { v = false } }, [])

  const now = useNow()
  const TXT_NON_CHARGE = 'Course non chargée — choisissez une course avec cotes.'
  const TXT_CHARGEMENT = 'Chargement du programme…'
  const TXT_VIDE = 'Aucune cote de marché disponible pour cette course.'

  const charger = async (d = date) => {
    setLoading(true)
    setErr('')
    try {
      const r = await fetchMeetings(d)
      setMeetings(r.meetings || [])
    } catch (e) {
      setErr(e.message || 'Programme indisponible')
      setMeetings([])
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { charger(date) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // repli demain comme DNA
  useEffect(() => {
    if (!meetings.length) return undefined
    if (date !== jourLocal()) { setDemain(null); return undefined }
    const reste = meetings.some((m) => (m.courses || []).some((c) => c.time != null && c.time > Date.now()))
    if (reste) { setDemain(null); return undefined }
    const cible = lendemainDe(date)
    let vivant = true
    fetchMeetings(cible).then((d) => { if (vivant) setDemain({ date: cible, meetings: d.meetings || [] }) }).catch(() => {})
    return () => { vivant = false }
  }, [date, meetings])

  const marocPresent = meetings.some((m) => String(m.country || '').toUpperCase() === 'MA' || Number(m.num) >= 100)
  useEffect(() => {
    if (marocPresent || date !== jourLocal()) return undefined
    let vivant = true
    let timer = null
    const programmer = () => {
      const d = new Date()
      const prochain = new Date(d)
      prochain.setMinutes(0, 0, 0)
      prochain.setHours(d.getHours() + 1)
      const delai = Math.max(15000, prochain.getTime() - d.getTime())
      timer = setTimeout(async () => {
        if (!vivant) return
        oublierMaroc()
        await charger(date)
        if (vivant) programmer()
      }, delai)
    }
    programmer()
    return () => { vivant = false; if (timer) clearTimeout(timer) }
  }, [marocPresent, date])

  const allerDate = async (d) => {
    setDate(d)
    setSel(null)
    setRaceData(null)
    setData(null)
    setGen({})
    setIgnores(new Set())
    setMaquetteNote('')
    setNums({ b1: ['', '', '', '', ''], n1: [], n2: [], n3: [], n4: [], n5: [] })
    await charger(d)
  }

  const choisirDiscipline = (d) => setDiscipline(d)

  const pick = async (meeting, course) => {
    setSel({ date, rnum: meeting.num, cnum: course.num, meeting, course })
    setRaceData(null)
    setData(null)
    setGen({})
    setIgnores(new Set())
    setMaquetteNote('')
    setNums({ b1: ['', '', '', '', ''], n1: [], n2: [], n3: [], n4: [], n5: [] })
    setErr('')
    try {
      const rd = await fetchRace(date, meeting.num, course.num)
      setRaceData(rd)
      const { ordre, synthese, sansCote, nbAvecCote } = ordreMarche(rd.participants || [])
      if (!ordre.length) {
        setErr('Aucun partant disponible pour cette course.')
        return
      }
      const disc = normDiscipline(course.discipline || course.specialty || '')
      const hip = hippoOf(meeting)
      const dist = course.distance ?? rd?.course?.distance ?? null
      const courseLabel = `${meeting.num >= 100 ? 'MA' : 'R' + meeting.num}C${course.num}`
      setData({
        ordre,
        synthese,
        source: 'marché (cote la plus basse = P1)',
        discipline: disc !== 'AUTRE' ? disc : null,
        hippodrome: hip,
        distance: dist,
        courseLabel,
        nbAvecCote,
        sansCote,
      })
      // discipline par défaut = discipline de la course
      setDiscipline(disc && disc !== 'AUTRE' ? (disc === 'ATTELÉ' ? 'ATTELÉ' : disc) : null)
    } catch (e) {
      setErr(e.message || 'Course indisponible')
    }
  }

  const toggleIgnore = (n) => setIgnores((s) => { const next = new Set(s); if (next.has(n)) next.delete(n); else next.add(n); return next })
  const setDigit = (e, id, idx) => { const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 2); setNums((s) => ({ ...s, [id]: s[id].map((x, i) => (i === idx ? v : x)) })) }
  const supprimerDigit = (id, j) => setNums((s) => ({ ...s, [id]: s[id].map((x, i) => (i === j ? '' : x)) }))

  const statsByDiscipline = useMemo(() => statsParDiscipline(Object.values(archiveDb || {}).filter((e) => e && Array.isArray(e.synthese) && e.synthese.length)), [archiveDb])
  const hippodrome = data?.hippodrome || null
  const distanceCourse = data?.distance ?? null
  const cotesMap = useMemo(() => {
    if (!data?.ordre) return null
    const m = {}
    for (const o of data.ordre) if (Number.isFinite(Number(o.cote)) && o.cote > 1) m[o.num] = { cote: Number(o.cote) }
    return Object.keys(m).length ? m : null
  }, [data])

  const predictions = useMemo(() => (archiveDb && data?.ordre?.length ? choisirPredictions({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, db: archiveDb, departs: undefined, hippodrome, distance: distanceCourse, dateCourse: date, nonPartants: [...ignores], cotes: cotesMap }) : null), [archiveDb, data, discipline, hippodrome, distanceCourse, date, ignores, cotesMap])
  const exclusionsAuto = useMemo(() => (archiveDb && data?.ordre?.length ? exclusionsParStats({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, db: archiveDb, departs: undefined, hippodrome, distance: distanceCourse, dateCourse: date }) : { p1p6: [], p7p14: [] }), [archiveDb, data, discipline, hippodrome, distanceCourse, date])
  const exclusionsNums = useMemo(() => [...(exclusionsAuto.p1p6 || []), ...(exclusionsAuto.p7p14 || [])].map((x) => x.num), [exclusionsAuto])

  const LIGNES = [
    { id: 'b1', cible: 9 },
    { id: 'n1', cible: 5 }, { id: 'n2', cible: 5 }, { id: 'n3', cible: 5 }, { id: 'n4', cible: 5 }, { id: 'n5', cible: 5 },
  ]

  const lancerGeneration = async () => {
    setGenBusy(true)
    setMaquetteNote('')
    try {
      const db = archiveDb
      if (!db || !data?.ordre?.length) { setMaquetteNote(TXT_NON_CHARGE); return }
      const lignesCfg = Object.fromEntries(LIGNES.map(({ id, cible }) => [id, { typed: nums[id] || [], cible }]))
      const hip = data?.hippodrome || null
      const dist = data?.distance ?? null
      const cotesJour = cotesMap
      const exclusAuto = [...(exclusionsAuto.p1p6 || []), ...(exclusionsAuto.p7p14 || [])].map((x) => Number(x.num)).filter(Number.isFinite)
      const exclusSet = new Set([...ignores].map(Number))
      for (const n of exclusAuto) exclusSet.add(n)
      const pred = (data?.ordre?.length && db)
        ? choisirPredictions({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, db, departs: undefined, hippodrome: hip, distance: dist, dateCourse: date, nonPartants: [...new Set([...exclusSet])], cotes: cotesJour })
        : null
      const gagnants = [...new Set([pred?.gagnant1, pred?.gagnant2].filter((n) => Number.isFinite(n)))]
      const out = await genererMoteur({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, ignored: [...exclusSet], lignes: lignesCfg, db, diversify: ['n1', 'n2', 'n3', 'n4', 'n5'], departs: undefined, hippodrome: hip, distance: dist, cotes: cotesJour, gagnants, dateCourse: date, nonPartants: [] })
      const ticketExclSet = new Set(exclusSet)
      const synthNumsAll = (data?.ordre || []).map((x) => x.num)
      const discCourse = data?.discipline || discipline
      const outOrd = { ...out }
      if (Array.isArray(outOrd.b1)) outOrd.b1 = ticketArrivee53(synthNumsAll, statsByDiscipline, discCourse, 4, 3, ticketExclSet)
      const comboKeys = Object.keys(outOrd).filter((k) => /^n\d+$/.test(k) && Array.isArray(outOrd[k]))
      const manualIgnSet = new Set([...ignores].map(Number))
      const bandA = synthNumsAll.filter((n, i) => i < 8 && !manualIgnSet.has(Number(n)))
      const bandB = synthNumsAll.filter((n, i) => i >= 8 && i < 16 && !manualIgnSet.has(Number(n)))
      const rankA = ordonnerParArrivee(bandA, synthNumsAll, statsByDiscipline, discCourse)
      const rankB = ordonnerParArrivee(bandB, synthNumsAll, statsByDiscipline, discCourse)
      const pickCombo = (i) => {
        const a = [0, 1, 2].map((j, idx) => rankA[(i + j + (idx === 2 ? i % 2 : 0)) % Math.max(1, rankA.length)]).filter((n) => Number.isFinite(Number(n)))
        const b = [0, 1].map((j) => rankB[(i + j) % Math.max(1, rankB.length)]).filter((n) => Number.isFinite(Number(n)))
        const seen = new Set(); const combo = []
        for (const n of [...a, ...b]) { const v = Number(n); if (!seen.has(v)) { seen.add(v); combo.push(v) } }
        for (const n of [...rankA, ...rankB, ...synthNumsAll.filter((x) => !manualIgnSet.has(Number(x)))]) { if (combo.length >= 5) break; const v = Number(n); if (!seen.has(v)) { seen.add(v); combo.push(v) } }
        return ordonnerParArrivee(combo.slice(0, 5), synthNumsAll, statsByDiscipline, discCourse)
      }
      comboKeys.forEach((k, i) => { outOrd[k] = pickCombo(i) })
      setGen(outOrd)
      const noteG = gagnants.length === 2 ? ` · gagnants ${gagnants[0]}·${gagnants[1]}` : ''
      setMaquetteNote(`✓ Génération réussie · base : marché (cotes)${noteG}`)
    } catch (e) {
      console.error(e)
      setMaquetteNote('Échec — voir la console.')
    } finally {
      setGenBusy(false)
    }
  }

  const carnet = useMemo(() => {
    if (!data?.ordre?.length) return null
    const p1 = data.ordre[0].num
    const par = (x) => ((x % 2) + 2) % 2
    const pariteHaut = par(p1)
    const h = data.ordre.filter((c) => par(c.num) === pariteHaut)
    const b = data.ordre.filter((c) => par(c.num) !== pariteHaut)
    h.forEach((c, i) => { c.slot = 2 * i + 1 })
    b.forEach((c, i) => { c.slot = 2 * i + 2 })
    const colonnes = []
    for (let i = 0; i < Math.max(h.length, b.length); i++) colonnes.push({ haut: h[i] || null, bas: b[i] || null })
    return colonnes
  }, [data])

  const manquants = useMemo(() => (data?.ordre || []).filter((c) => !c.presse).map((c) => c.num), [data])

  return (
    <>
      <Entete page="generateur-coursses" />
      <main
        style={{
          minHeight: 'calc(100vh - 68px)',
          padding: 'clamp(16px, 3vw, 26px) 16px clamp(20px, 5vw, 48px)',
          color: BRONZE.texte,
          background: 'radial-gradient(900px 480px at 12% 0%, rgba(255,215,0,.07) 0%, transparent 55%), #0a0803',
        }}
      >
        <div style={{ display: 'grid', gap: 16, width: '100%' }}>

          {/* Sélection de la course (comme DNA) */}
          <section style={{ padding: 'clamp(12px,2vw,16px)', borderRadius: 18, border: '1px solid ' + BRONZE.bord, background: 'linear-gradient(165deg, rgba(28,22,10,.6) 0%, rgba(13,10,4,.85) 100%)' }}>
            <div style={{ marginBottom: 10, fontSize: 13, fontWeight: 900, letterSpacing: '.18em', color: BRONZE.accent, fontFamily: 'Georgia, "Times New Roman", serif' }}>
              GÉNÉRATEUR COURSES — ORDRE DU MARCHÉ
            </div>
            <Programme
              date={date}
              setDate={setDate}
              meetings={meetings}
              loading={loading}
              onCharger={() => charger(date)}
              sel={sel}
              onPick={pick}
              demain={demain}
              onAllerDate={allerDate}
            />
            {sel && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: BRONZE.bronzeTxt }}>
                <span style={{ fontWeight: 800, color: BRONZE.accent }}>{data?.courseLabel || `${sel.rnum}C${sel.cnum}`}</span>
                <span>{hippoOf(sel.meeting)}</span>
                <span>{sel.course?.discipline || sel.course?.specialty || ''}</span>
                {sel.course?.distance ? <span>{sel.course.distance} m</span> : null}
                {statusChip(raceStatus(sel.course, now))}
              </div>
            )}
            {err && <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(244,63,94,.35)', color: '#fecaca', background: 'rgba(127,29,29,.18)', fontSize: 13 }}>{err}</div>}
            {data && (
              <div style={{ marginTop: 8, fontSize: 11, color: BRONZE.muted }}>
                Synthèse = ordre du marché (cote la plus basse = P1) · {data.nbAvecCote} chevaux cotés / {data.ordre.length} partants
                {data.sansCote?.length ? <span style={{ color: '#d8b86a' }}> · sans cote : {data.sansCote.join(', ')}</span> : null}
              </div>
            )}
          </section>

          {/* Corps Générateur */}
          <div className="generateur-row">
            <section style={{ padding: 'clamp(14px, 2.5vw, 20px)', borderRadius: 18, border: '1px solid ' + BRONZE.bord, background: 'linear-gradient(165deg, rgba(28,22,10,.6) 0%, rgba(13,10,4,.85) 100%)', boxShadow: '0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,215,0,.15)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 15, letterSpacing: '.16em', color: BRONZE.accent, fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800 }}>
                    LA TABLE DE LA SYNTHÈSE (MARCHÉ)
                  </h2>
                  {data && (
                    <div style={{ marginTop: 4, fontSize: 11, color: BRONZE.muted }}>
                      Source : {data.source}
                      {' · '}{data.ordre.length} numéros
                      {data.discipline && <>{' · '} discipline : {data.discipline}</>}
                      {data.hippodrome && <>{' · '} {data.hippodrome}</>}
                      {data.distance ? <>{' · '}{data.distance} m</> : null}
                      {manquants.length > 0 && <div style={{ marginTop: 2, color: '#d8b86a' }}>+ {manquants.join(' · ')} — sans cote, ajouté en fin</div>}
                      <div style={{ marginTop: 3, color: BRONZE.muted }}>Cliquez un numéro pour que le moteur l’ignore</div>
                      {ignores.size > 0 && <div style={{ marginTop: 2, color: '#fda4af' }}>Ignorés : {[...ignores].sort((a, b) => a - b).join(' - ')}</div>}
                      {(data?.ordre?.length > 0) && (
                        <div style={{ marginTop: 6, padding: '6px 8px', borderRadius: 8, border: '1px solid rgba(251,113,133,.28)', background: 'rgba(127,29,29,.18)' }}>
                          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.12em', color: '#fda4af', marginBottom: 4 }}>Délaissés</div>
                          <div style={{ marginTop: 2, fontSize: 14, color: '#fecdd3', fontWeight: 800, letterSpacing: '.04em' }}>{exclusionsNums.join(' - ') || '—'}</div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <span style={{ fontSize: 10, letterSpacing: '.16em', color: BRONZE.muted, fontWeight: 800 }}>DISCIPLINE</span>
                {[null, ...DISCIPLINES].map((d) => {
                  const actif = discipline === d || (d === null && discipline === null)
                  return (
                    <button key={d || 'TOUS'} type="button" onClick={() => choisirDiscipline(d)} aria-pressed={actif}
                      style={{ padding: '5px 14px', borderRadius: 999, cursor: 'pointer', fontSize: 11.5, fontWeight: 800, letterSpacing: '.08em', color: actif ? '#241a02' : '#d8b86a', border: actif ? 'none' : '1px solid rgba(218,165,32,.4)', background: actif ? 'linear-gradient(150deg, #ffe97a, #ffd700 55%, #b98410)' : 'rgba(255,215,0,.05)', boxShadow: actif ? '0 3px 12px rgba(255,215,0,.3)' : 'none' }}>{d || 'TOUS'}</button>
                  )
                })}
              </div>

              {!sel && <div style={{ padding: '18px 4px', color: BRONZE.bronzeTxt, fontSize: 13 }}>Choisissez une réunion puis une course dans le programme.</div>}
              {sel && !data && !err && <div style={{ padding: '18px 4px', color: BRONZE.bronzeTxt, fontSize: 13 }}>{TXT_CHARGEMENT}</div>}
              {sel && !data && err && <div style={{ marginTop: 12, padding: '14px 4px', borderRadius: 12, border: '1px solid rgba(244,63,94,.35)', color: '#fecaca', background: 'rgba(127,29,29,.18)', fontSize: 13 }}>{TXT_VIDE}</div>}

              {data && carnet && (
                <>
                  <div style={{ overflowX: 'auto', padding: '4px 2px 10px' }}>
                    <div className="gen-carnet" style={{ display: 'grid', gridTemplateColumns: `repeat(${carnet.length}, 84px)`, gap: 8, width: 'max-content' }}>
                      {carnet.map((col, i) => (
                        <div key={i} style={{ display: 'grid', gap: 8 }}>
                          {[col.haut, col.bas].map((c, k) => (
                            c ? (
                              <button key={k} type="button" className="gen-carnet-cell" aria-pressed={ignores.has(c.num)} onClick={() => toggleIgnore(c.num)}
                                title={`P${c.slot} · N°${c.num}${c.cote ? ` · cote ${c.cote}` : ' · sans cote'}${ignores.has(c.num) ? ' — ignoré' : ''}`}
                                style={{ position: 'relative', cursor: 'pointer', font: 'inherit', display: 'grid', justifyItems: 'center', gap: 2, padding: '7px 6px 8px', borderRadius: 10, background: ignores.has(c.num) ? 'linear-gradient(160deg, rgba(127,29,29,.55) 0%, rgba(30,8,8,.6) 100%)' : BRONZE.carte, border: ignores.has(c.num) ? '1.5px solid rgba(248,113,113,.75)' : (c.presse ? '1px solid rgba(218,165,32,.3)' : '1.5px dashed rgba(255,215,0,.6)'), boxShadow: ignores.has(c.num) ? 'inset 0 0 18px rgba(248,113,113,.25), 0 3px 8px rgba(0,0,0,.5)' : 'inset 0 1px 0 rgba(255,215,0,.2), 0 3px 8px rgba(0,0,0,.5)', opacity: ignores.has(c.num) ? 0.62 : 1 }}>
                                <span style={{ fontSize: 8, color: ignores.has(c.num) ? '#fca5a5' : BRONZE.muted, letterSpacing: '.18em', fontWeight: 800 }}>P{c.slot}</span>
                                <span style={{ fontSize: 23, lineHeight: 1.1, fontWeight: 800, fontFamily: 'Georgia, "Times New Roman", serif', color: ignores.has(c.num) ? '#fda4af' : '#ffd766', textDecoration: ignores.has(c.num) ? 'line-through' : 'none', textShadow: ignores.has(c.num) ? 'none' : '0 0 12px rgba(255,215,0,.3)' }}>{c.num}</span>
                                <span style={{ fontSize: 9, color: ignores.has(c.num) ? '#fca5a5' : '#b59a55' }}>{c.cote ? c.cote : '+'}</span>
                              </button>
                            ) : <div key={k} style={{ height: 64 }} />
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Panneau droit */}
            <section className="gen-panneau" style={{ padding: 'clamp(12px, 2vw, 16px)', borderRadius: 18, border: '1px solid ' + BRONZE.bord, background: 'linear-gradient(165deg, rgba(28,22,10,.6) 0%, rgba(13,10,4,.85) 100%)', boxShadow: '0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,215,0,.15)', display: 'grid', gap: 10, alignContent: 'start' }}>
              <span style={{ display: 'block', padding: '6px 10px', textAlign: 'center', border: '1.5px solid #d8b86a', borderRadius: 6, color: '#ffe97a', background: 'rgba(255,215,0,.05)', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, letterSpacing: '.2em', fontSize: 10, textIndent: '.2em', whiteSpace: 'nowrap' }}>LE GAGNANT</span>
              {[{ txt: '1ER CHOIX', val: predictions?.gagnant1 }, { txt: '2ÈME CHOIX', val: predictions?.gagnant2 }].map(({ txt, val }) => (
                <div key={txt} style={{ display: 'grid', gridTemplateColumns: '1fr 52px', gap: 6, alignItems: 'center' }}>
                  <div style={{ padding: '0 10px', height: 44, display: 'flex', alignItems: 'center', border: '1.5px solid rgba(218,165,32,.4)', borderRadius: 8, background: 'rgba(255,215,0,.05)', color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 10, letterSpacing: '.12em', whiteSpace: 'nowrap' }}>{txt}</div>
                  <div style={{ width: 52, height: 44, borderRadius: 8, border: '1.5px solid rgba(255,215,0,.6)', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #5a4410 0%, #3d2c06 100%)', boxShadow: 'inset 0 1px 0 rgba(255,215,0,.35), 0 3px 8px rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 20 }}>{Number.isFinite(val) ? val : '?'}</div>
                </div>
              ))}

              <span style={{ display: 'block', padding: '6px 10px', textAlign: 'center', marginTop: 6, border: '1.5px solid #d8b86a', borderRadius: 6, color: '#ffe97a', background: 'rgba(255,215,0,.05)', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, letterSpacing: '.2em', fontSize: 10, textIndent: '.2em', whiteSpace: 'nowrap' }}>BASE TRIO SYSTÈME</span>
              {[gen?.trio1 || predictions?.trio1].map((trio, i) => (
                <div key={i}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 52px)', gap: 4, fontSize: 8, fontWeight: 800, letterSpacing: '.08em', color: '#a89468' }}>
                    <div style={{ textAlign: 'center' }}>1ER</div><div style={{ textAlign: 'center' }}>2ÈME</div><div style={{ textAlign: 'center' }}>3ÈME</div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 52px)', gap: 4, marginTop: 3 }}>
                    {[0, 1, 2].map((pos) => (
                      <div key={pos} style={{ width: 52, height: 44, display: 'grid', placeItems: 'center', borderRadius: 8, border: '1.5px solid rgba(255,215,0,.55)', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #5a4410 0%, #3d2c06 100%)', boxShadow: 'inset 0 1px 0 rgba(255,215,0,.35), 0 3px 8px rgba(0,0,0,.45)', color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 20 }}>{trio && Number.isFinite(trio[pos]) ? trio[pos] : '?'}</div>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          </div>

          {/* BASE QUINTE + COMBINAISONS */}
          <div style={{ maxWidth: 720, margin: 0, marginRight: 'auto', display: 'grid', gap: 16 }}>
            <section style={{ padding: 'clamp(16px, 3vw, 24px)', borderRadius: 18, border: '1px solid rgba(218,165,32,.45)', background: 'linear-gradient(165deg, rgba(38,29,8,.72) 0%, rgba(16,12,4,.94) 100%)', boxShadow: '0 16px 44px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,215,0,.22)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', padding: '7px 18px', borderRadius: 8, border: '1.5px solid #d8b86a', color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 900, letterSpacing: '.3em', fontSize: 14, textIndent: '.3em', boxShadow: 'inset 0 0 14px rgba(255,215,0,.18), 0 2px 8px rgba(0,0,0,.4)', background: 'rgba(255,215,0,.05)' }}>BASE QUINTE</span>
                <button type="button" onClick={lancerGeneration} disabled={genBusy || !data}
                  style={{ padding: '10px 22px', borderRadius: 10, cursor: (genBusy || !data) ? 'default' : 'pointer', border: 'none', color: '#241a02', fontFamily: 'Inter, system-ui, sans-serif', fontWeight: 900, letterSpacing: '.22em', fontSize: 13, textIndent: '.22em', background: (genBusy || !data) ? 'rgba(255,215,0,.35)' : 'linear-gradient(160deg, #fff3b0 0%, #ffd700 42%, #b98410 100%)', boxShadow: (genBusy || !data) ? 'none' : '0 6px 18px rgba(255,215,0,.32), inset 0 1px 1px rgba(255,255,255,.75)' }}>{genBusy ? 'GENERATION…' : 'GENERER'}</button>
              </div>
              {maquetteNote && <p style={{ margin: '10px 2px 0', fontSize: 11.5, color: '#d8b86a' }}>{maquetteNote}</p>}

              {[
                { id: 'b1', cible: 9, label: 'BASE 1', base: true },
                { id: 'n1', cible: 5, label: 'COMBINAISON 3', base: false }, { id: 'n2', cible: 5, label: 'COMBINAISON 4', base: false }, { id: 'n3', cible: 5, label: 'COMBINAISON 5', base: false }, { id: 'n4', cible: 5, label: 'COMBINAISON 6', base: false }, { id: 'n5', cible: 5, label: 'COMBINAISON 7', base: false },
              ].map(({ id, cible, label, base }) => {
                const digits = nums[id] || []
                const digitsTyped = digits.filter((v) => String(v).trim() !== '')
                const picks = gen[id]
                const engineCount = Math.max(0, cible - digitsTyped.length)
                const TypedCell = (d, i) => {
                  const plein = String(d).trim() !== ''
                  return (
                    <div key={i} style={{ position: 'relative', width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: plein ? '1px solid rgba(255,215,0,.5)' : '1.5px dashed rgba(218,165,32,.4)', background: plein ? 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #3a2e0c 0%, #241a06 100%)' : 'rgba(255,255,255,.03)', boxShadow: plein ? 'inset 0 1px 0 rgba(255,215,0,.25), 0 3px 8px rgba(0,0,0,.45)' : 'none' }}>
                      <input type="text" inputMode="numeric" maxLength={2} value={d} onChange={(e) => setDigit(e, id, i)} placeholder="X" aria-label={`Case ${i + 1}`}
                        style={{ width: '100%', height: '100%', textAlign: 'center', background: 'transparent', border: 'none', outline: 'none', color: plein ? '#ffd766' : '#6f5f2e', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21, caretColor: '#ffd766' }} />
                      {plein && <button type="button" onClick={() => supprimerDigit(id, i)} title="Supprimer" style={{ position: 'absolute', top: -7, right: -7, width: 22, height: 22, borderRadius: '50%', border: '1px solid rgba(248,113,113,.6)', background: '#3a0a0a', color: '#fda4af', fontSize: 13, cursor: 'pointer' }}>×</button>}
                    </div>
                  )
                }
                const EngineCell = (n, i) => (<div key={i} style={{ width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: '1.5px solid rgba(255,215,0,.7)', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.22), transparent 55%), linear-gradient(160deg, #5a4410 0%, #3d2c06 100%)', boxShadow: 'inset 0 1px 0 rgba(255,215,0,.4), 0 3px 10px rgba(0,0,0,.5), 0 0 14px rgba(255,215,0,.18)', color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21 }}>{n}</div>)
                const EmptyCell = (i) => (<div key={i} style={{ width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: '1.5px dashed rgba(218,165,32,.35)', color: '#6f5f2e', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21 }}>?</div>)
                const RCircle = () => (<span title="R — option aléatoire" style={{ width: 34, height: 34, borderRadius: '50%', display: 'inline-grid', placeItems: 'center', border: '1.5px solid rgba(218,165,32,.6)', color: '#d8b86a', background: 'rgba(255,215,0,.05)', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 15, flex: '0 0 auto' }}>R</span>)
                return (
                  <div key={id} style={{ marginTop: 14, borderTop: '1px solid rgba(218,165,32,.14)', paddingTop: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 9, letterSpacing: '.2em', color: '#a89468', fontWeight: 800 }}>{label}</span>
                      <span style={{ fontSize: 9, color: '#6f5f2e' }}>({cible} cases)</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {base && (<><div style={{ display: 'flex', gap: 6 }}>{Array.from({ length: 5 }).map((_, i) => TypedCell((nums[id] || [])[i] ?? '', i))}</div><RCircle /></>)}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {picks
                          ? [...picks.map((n, i) => EngineCell(n, i)), ...Array.from({ length: Math.max(0, engineCount - picks.length) }, (_, i) => EmptyCell(picks.length + i))]
                          : Array.from({ length: engineCount }).map((_, i) => EmptyCell(i))}
                      </div>
                    </div>
                  </div>
                )
              })}
            </section>
          </div>
        </div>
      </main>
    </>
  )
}
