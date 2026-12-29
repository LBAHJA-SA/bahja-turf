import { useEffect, useMemo, useState } from 'react'
import Entete from '../../src/Entete.jsx'
import Programme from './Programme.jsx'
import { fetchMeetings, fetchRace, fetchArriveeCourse } from './donnees.js'
import { oublier as oublierMaroc } from './morocco.js'
import { aujourdhui, fetchArchiveDb, normDiscipline } from './synthese.js'
import { genererMoteur, choisirPredictions, exclusionsParStats, attributionSlots } from './moteur.js'
import { statsParDiscipline, ordonnerParArrivee, ticketArrivee53 } from '../../src/lib/quinte.js'
import { loadParticipants2026, rankReality, pickIdentityMix } from '../GENERATEUR/reality.js'
import { useNow, raceStatus, statusChip } from '../../src/lib/raceStatus.jsx'
import { chargerArchive, ajouterArchive, supprimerArchive, telechargerArchive } from './archive.js'
import './dna.css'
import './courses.css'

/* Générateur COURSES — page indépendante.
 * - sélection de course comme DNA (date + réunion + course)
 * - synthèse = ordre du marché (cote la plus basse = P1)
 * - moteur indépendant (copie locale), facile à supprimer.
 */

const T = {
  bord: 'rgba(255,122,89,.35)',
  bord2: 'rgba(255,122,89,.16)',
  fond: 'linear-gradient(150deg, rgba(20,30,38,.75) 0%, rgba(10,18,24,.96) 100%)',
  carte: 'linear-gradient(160deg, #14222c 0%, #0c151c 100%)',
  accent: '#ff7a59',
  accent2: '#ffb088',
  bronzeTxt: '#ffb79f',
  muted: '#8ea3ad',
  texte: '#eef6f8',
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
  const [onglet, setOnglet] = useState('generateur') // generateur | archive
  const [archive, setArchive] = useState([])
  const [archiveNote, setArchiveNote] = useState('')
  const [arrBusy, setArrBusy] = useState('')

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
  const [realG, setRealG] = useState(null)
  const [genBusy, setGenBusy] = useState(false)
  const [maquetteNote, setMaquetteNote] = useState('')
  const [nums, setNums] = useState({ b1: ['', '', '', '', ''], n1: [], n2: [], n3: [], n4: [], n5: [] })

  const [archiveDb, setArchiveDb] = useState(null)
  useEffect(() => { let v = true; fetchArchiveDb().then((db) => { if (v) setArchiveDb(db) }); return () => { v = false } }, [])
  useEffect(() => { chargerArchive().then(setArchive).catch(() => {}) }, [])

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

  const sauverArchive = () => {
    if (!sel || !data) { setArchiveNote('Aucune course à sauvegarder.'); return }
    const course = sel.course || {}
    const arrivee = raceData?.course?.arrivee || raceData?.arrivee || course?.arrivee || null
    const hippo = data.hippodrome || hippoOf(sel.meeting) || sel.meeting?.hippodrome || sel.meeting?.track || sel.meeting?.name || ''
    const discRaw = course.discipline || course.specialty || data.discipline || ''
    const discNorm = normDiscipline(discRaw)
    const item = {
      date,
      rnum: sel.rnum,
      cnum: sel.cnum,
      reunion: sel.meeting?.label || sel.meeting?.nom || sel.meeting?.name || hippoOf(sel.meeting),
      hippodrome: hippo,
      discipline: (discNorm && discNorm !== 'AUTRE') ? discNorm : (discRaw || data.discipline || 'AUTRE'),
      disciplineRaw: discRaw || '',
      distance: data.distance ?? course.distance ?? null,
      partants: (raceData?.participants || []).length || data.ordre.length,
      synthese: (data.ordre || []).map((o) => o.num),
      marche: (data.ordre || []).map((o) => ({ num: o.num, cote: o.cote ?? null, rang: o.slot ?? null })),
      cotes: (data.ordre || []).reduce((acc, o) => { if (o.cote != null) acc[o.num] = o.cote; return acc }, {}),
      ticket: {
        base1: Array.isArray(gen.b1) ? gen.b1 : [],
        combinaison3: Array.isArray(gen.n1) ? gen.n1 : [],
        combinaison4: Array.isArray(gen.n2) ? gen.n2 : [],
        combinaison5: Array.isArray(gen.n3) ? gen.n3 : [],
        combinaison6: Array.isArray(gen.n4) ? gen.n4 : [],
        combinaison7: Array.isArray(gen.n5) ? gen.n5 : [],
      },
      gagnant: { choix1: predictions?.gagnant1 ?? null, choix2: predictions?.gagnant2 ?? null },
      trio: Array.isArray(gen?.trio1) ? gen.trio1 : (Array.isArray(predictions?.trio1) ? predictions.trio1 : []),
      ignores: [...ignores].sort((a, b) => a - b),
      delaisses: exclusionsNums,
      arrivee: Array.isArray(arrivee) ? arrivee : null,
      statut: course?.status || raceData?.course?.status || null,
      source: 'generateur-courses/marche',
    }
    const next = ajouterArchive(item)
    setArchive(next)
    setArchiveNote(`✓ Sauvegardé dans l’archive (${next.length} élément(s)).`)
  }

  const chargerArrivee = async (item) => {
    const k = item.id || `${item.date}|R${item.rnum}|C${item.cnum}`
    setArrBusy(k)
    setArchiveNote('')
    try {
      const arr = await fetchArriveeCourse(item.date, item.rnum, item.cnum)
      if (!arr || !arr.length) {
        setArchiveNote(`Aucune arrivée trouvée pour ${item.date} R${item.rnum}C${item.cnum}.`)
        return
      }
      const next = ajouterArchive({ ...item, arrivee: arr })
      setArchive(next.sort((a, b) => String(b.savedAt || b.date || '').localeCompare(String(a.savedAt || a.date || ''))))
      setArchiveNote(`✓ Arrivée mise à jour: ${arr.join('-')} (${item.date} R${item.rnum}C${item.cnum})`)
    } catch (e) {
      setArchiveNote(`Erreur arrivée: ${e.message || e}`)
    } finally {
      setArrBusy('')
    }
  }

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
      /* ⭐ 26/12/2026 — les Délaissés sont une SUGGESTION, jamais une
       * exclusion automatique (§18.3) : seuls les numéros ignorés à la main
       * sortent du choix. `exclusionsAuto` reste affiché plus bas. */
      const exclusSet = new Set([...ignores].map(Number))
      const pred = (data?.ordre?.length && db)
        ? choisirPredictions({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, db, departs: undefined, hippodrome: hip, distance: dist, dateCourse: date, nonPartants: [...new Set([...exclusSet])], cotes: cotesJour })
        : null
      let gagnants = [...new Set([pred?.gagnant1, pred?.gagnant2].filter((n) => Number.isFinite(n)))]
      const out = await genererMoteur({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, ignored: [...exclusSet], lignes: lignesCfg, db, diversify: ['n1', 'n2', 'n3', 'n4', 'n5'], departs: undefined, hippodrome: hip, distance: dist, cotes: cotesJour, gagnants, dateCourse: date, nonPartants: [] })
      const manualIgnSet = new Set([...ignores].map(Number))
      const ticketExclSet = new Set(manualIgnSet)
      const synthNumsAll = (data?.ordre || []).map((x) => x.num)
      const discCourse = data?.discipline || discipline
      const outOrd = { ...out }

      // RÉALITÉ (PMU): quand disponible, on classe par facteurs réels et on applique l'identité mix.
      let realityNote = ''
      const p2026 = await loadParticipants2026()
      const pRec = p2026 && p2026[date]
      const reality = pRec ? rankReality(pRec.partants, { ...pRec, discipline: pRec.discipline || discCourse, distance: pRec.distance || rec?.distance }) : null
      const rankReal = reality ? reality.map((r) => r.num).filter((n) => !manualIgnSet.has(Number(n))) : null

      if (rankReal && rankReal.length >= 8) {
        realityNote = ' · réalité PMU (forme/corde/âge/gains/chrono/déférre)'
        // ⭐ GAGNANT "bonheur" = meilleur réalité dans la zone P5-P12 (preuve archive: gagnant vient souvent de P7-P12)
        // GAGNANT "favori" = meilleur réalité dans P1-P4.
        const pOf = (n) => { const i = synthNumsAll.indexOf(Number(n)); return i >= 0 ? i + 1 : 99 }
        const gFav = rankReal.find((n) => pOf(n) >= 1 && pOf(n) <= 4) ?? rankReal[0]
        const gHappy = rankReal.find((n) => pOf(n) >= 5 && pOf(n) <= 12 && Number(n) !== Number(gFav))
          ?? rankReal.find((n) => pOf(n) >= 5 && pOf(n) <= 16 && Number(n) !== Number(gFav))
          ?? rankReal.find((n) => Number(n) !== Number(gFav)) ?? rankReal[0]
        const g1 = gHappy
        const g2 = gFav
        gagnants = [g1, g2]
        const mixBaseSpec = [{ from: 1, to: 4, count: 2 }, { from: 5, to: 8, count: 3 }, { from: 9, to: 12, count: 2 }, { from: 13, to: 16, count: 1 }]
        const baseMix = []
        const addB = (n) => { const v = Number(n); if (Number.isFinite(v) && !manualIgnSet.has(v) && !baseMix.includes(v)) baseMix.push(v) }
        for (const { from, to, count } of mixBaseSpec) { for (const n of rankReal.slice(from - 1, to).slice(0, count)) addB(n) }
        for (const n of rankReal) { if (baseMix.length >= 8) break; addB(n) }
        if (Array.isArray(outOrd.b1)) outOrd.b1 = baseMix.slice(0, 8)

        const comboKeys = Object.keys(outOrd).filter((k) => /^n\d+$/.test(k) && Array.isArray(outOrd[k]))
        const combos = pickIdentityMix(reality, g1, manualIgnSet)
        comboKeys.forEach((k, i) => {
          const c = combos[i] || combos[combos.length - 1] || rankReal.slice(0, 5)
          const ordered = [...c].sort((a, b) => rankReal.indexOf(a) - rankReal.indexOf(b))
          outOrd[k] = ordered.slice(0, 5)
        })
        for (const k of Object.keys(outOrd)) {
          if (!/^(b1|n\d+)$/.test(k) && Array.isArray(outOrd[k]) && outOrd[k].every(v=>Number.isFinite(Number(v)))) {
            outOrd[k] = outOrd[k].filter(n=>!manualIgnSet.has(Number(n))).sort((a,b)=>rankReal.indexOf(a)-rankReal.indexOf(b))
          }
        }
        setGen(outOrd)
        const noteG = gagnants.length === 2 ? ` · gagnants ${gagnants[0]}·${gagnants[1]}` : ''
        setRealG({ g1, g2 })
        setMaquetteNote('✅ Génération réussie.' + (out.info ? ' · ' + out.info : '') + realityNote + noteG)
        return
      }

      // Fallback (pas de données réalité) : ancien comportement P-stats
      if (Array.isArray(outOrd.b1)) outOrd.b1 = ticketArrivee53(synthNumsAll, statsByDiscipline, discCourse, 4, 3, ticketExclSet)
      const comboKeys = Object.keys(outOrd).filter((k) => /^n\d+$/.test(k) && Array.isArray(outOrd[k]))
      const bandA = synthNumsAll.filter((n, i) => i < 8 && !manualIgnSet.has(Number(n)))
      const bandB = synthNumsAll.filter((n, i) => i >= 8 && i < 16 && !manualIgnSet.has(Number(n)))
      const rankA = ordonnerParArrivee(bandA, synthNumsAll, statsByDiscipline, discCourse)
      const rankB = ordonnerParArrivee(bandB, synthNumsAll, statsByDiscipline, discCourse)
      const g1 = gagnants[0]
      const g1Band = Number.isFinite(Number(g1)) && synthNumsAll.slice(0, 8).includes(Number(g1)) ? 'A'
        : Number.isFinite(Number(g1)) && synthNumsAll.slice(8, 16).includes(Number(g1)) ? 'B' : null
      const pickCombo = (i) => {
        const seen = new Set(); const combo = []
        const add = (n) => { const v = Number(n); if (Number.isFinite(v) && !seen.has(v)) { seen.add(v); combo.push(v) } }
        if (Number.isFinite(Number(g1)) && i < 3) add(g1) // g1 dans 3 combos, pas 5/5
        const nA = g1Band === 'A' ? 2 : 3
        const nB = g1Band === 'B' ? 1 : 2
        const patA = [[0,1,2],[1,2,3],[0,2,4],[2,3,4],[0,3,5],[1,4,5],[0,1,4]]
        const patB = [[0,1,2],[1,2,3],[0,2,4],[2,3,4],[1,3,5],[0,1,3],[0,4,5]]
        const pa = patA[i % patA.length] || [i, i+1, i+2]
        const pb = patB[i % patB.length] || [i, i+1, i+2]
        const poolA = rankA.length ? rankA : rankB
        const poolB = rankB.length ? rankB : rankA
        const a = pa.slice(0, nA).map((j) => poolA[j % Math.max(1, poolA.length)])
        const b = pb.slice(0, nB).map((j) => poolB[j % Math.max(1, poolB.length)])
        for (const n of [...a, ...b]) add(n)
        const poolAll = [...rankA, ...rankB, ...synthNumsAll.filter(x=>!manualIgnSet.has(Number(x)))]
        for (const n of poolAll) { if (combo.length >= 5) break; add(n) }
        // règle identité: pas plus de 2 chevaux de P1-P4 dans une même combinaison
        const p1p4 = new Set(synthNumsAll.slice(0,4).map(Number))
        let inP1P4 = combo.filter(n=>p1p4.has(Number(n)))
        if (inP1P4.length > 2) {
          const keep = new Set(inP1P4.slice(0,2).map(Number))
          const trimmed = combo.filter(n => !p1p4.has(Number(n)) || keep.has(Number(n)))
          for (const n of poolAll) { if (trimmed.length >= 5) break; const v=Number(n); if(!trimmed.includes(v) && !p1p4.has(v)) trimmed.push(v) }
          for (const n of poolAll) { if (trimmed.length >= 5) break; const v=Number(n); if(!trimmed.includes(v)) trimmed.push(v) }
          return ordonnerParArrivee(trimmed.slice(0,5), synthNumsAll, statsByDiscipline, discCourse)
        }
        return ordonnerParArrivee(combo.slice(0, 5), synthNumsAll, statsByDiscipline, discCourse)
      }
      comboKeys.forEach((k, i) => { outOrd[k] = pickCombo(i) })
      setRealG(null)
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

  const statsTop3 = useMemo(() => {
    const rows = []
    for (const it of archive) {
      const arr = Array.isArray(it.arrivee) ? it.arrivee.map(Number).filter(Number.isFinite) : []
      const syn = Array.isArray(it.synthese) ? it.synthese.map(Number).filter(Number.isFinite) : []
      if (!arr.length || !syn.length) continue
      const pos = (num) => { const i = syn.indexOf(Number(num)); return i >= 0 ? i + 1 : null }
      const top = [0, 1, 2].map((i) => ({ rang: i + 1, num: arr[i] ?? null, p: arr[i] != null ? pos(arr[i]) : null }))
      rows.push({ ...it, top })
    }
    const pOf = (rang) => rows.map((r) => r.top[rang - 1]?.p).filter((p) => Number.isFinite(p))
    const freq = (rang) => {
      const m = new Map()
      for (const p of pOf(rang)) m.set(p, (m.get(p) || 0) + 1)
      return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([p, n]) => ({ p, n }))
    }
    const avg = (rang) => { const v = pOf(rang); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length) : null }
    return { rows, freq1: freq(1), freq2: freq(2), freq3: freq(3), avg1: avg(1), avg2: avg(2), avg3: avg(3) }
  }, [archive])

  return (
    <>
      <Entete page="generateur-coursses" />
      <main
        className="generateur-courses-page"
        style={{
          minHeight: 'calc(100vh - 68px)',
          padding: 'clamp(16px, 3vw, 26px) 16px clamp(20px, 5vw, 48px)',
          color: T.texte,
          background: 'radial-gradient(900px 480px at 12% 0%, rgba(255,122,89,.10) 0%, transparent 55%), #08141a',
        }}
      >
        <div style={{ display: 'grid', gap: 16, width: '100%' }}>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[
              { id: 'generateur', lib: 'Générateur' },
              { id: 'archive', lib: `Archive (${archive.length})` },
              { id: 'stats', lib: 'Statistiques' },
            ].map((t) => {
              const actif = onglet === t.id
              return (
                <button key={t.id} type="button" onClick={() => setOnglet(t.id)}
                  style={{ padding: '8px 18px', borderRadius: 999, cursor: 'pointer', border: '1px solid ' + (actif ? T.accent : T.bord), background: actif ? 'linear-gradient(150deg, #ffc2ae, #ff7a59 55%, #b84a34)' : 'rgba(255,122,89,.06)', color: actif ? '#2a120d' : T.accent, fontWeight: 800, fontSize: 12, letterSpacing: '.08em' }}>{t.lib}</button>
              )
            })}
          </div>

          {onglet === 'stats' ? (
            <section style={{ padding: 'clamp(14px, 2.5vw, 20px)', borderRadius: 18, border: '1px solid ' + T.bord, background: 'linear-gradient(165deg, rgba(16,30,38,.62) 0%, rgba(8,18,24,.88) 100%)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 15, letterSpacing: '.16em', color: T.accent, fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800 }}>STATISTIQUES — TOP 3 RÉEL / POSITION P</h2>
                <div style={{ fontSize: 11, color: T.muted }}>{statsTop3.rows.length} course(s) avec arrivée</div>
              </div>
              <div style={{ marginTop: 8, fontSize: 11, color: T.muted }}>
                Pour chaque course sauvegardée: les 3 premiers réels et leur position dans la synthèse marché (P1 = cote la plus basse).
              </div>
              {!statsTop3.rows.length ? (
                <div style={{ marginTop: 14, color: T.bronzeTxt, fontSize: 13 }}>Aucune arrivée enregistrée. Utilise le bouton « Arrivée » dans l’archive.</div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 14 }}>
                    {[{ label: '1er réel', avg: statsTop3.avg1, freq: statsTop3.freq1, color: '#ffd3c7' }, { label: '2e réel', avg: statsTop3.avg2, freq: statsTop3.freq2, color: '#ffb79f' }, { label: '3e réel', avg: statsTop3.avg3, freq: statsTop3.freq3, color: '#8ea3ad' }].map((box) => (
                      <div key={box.label} style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid rgba(255,122,89,.20)', background: 'rgba(255,122,89,.05)' }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: box.color, letterSpacing: '.08em' }}>{box.label}</div>
                        <div style={{ marginTop: 6, fontSize: 12, color: T.texte }}>Position P moyenne: <b style={{ color: T.accent }}>{box.avg != null ? box.avg.toFixed(2) : '—'}</b></div>
                        <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {box.freq.slice(0, 6).map((x) => (
                            <span key={x.p} style={{ padding: '3px 8px', borderRadius: 999, border: '1px solid rgba(255,122,89,.25)', fontSize: 11, color: T.bronzeTxt }}>P{x.p} <b style={{ color: T.accent }}>{x.n}</b></span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div style={{ overflowX: 'auto', marginTop: 14 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 860 }}>
                      <thead>
                        <tr style={{ color: T.muted, borderBottom: '1px solid rgba(255,122,89,.22)' }}>
                          {['Date', 'Course', 'Hippodrome', '1er (P)', '2e (P)', '3e (P)', 'Arrivée'].map((h) => <th key={h} style={{ textAlign: 'left', padding: '8px 6px', fontWeight: 800 }}>{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {statsTop3.rows.map((it) => {
                          const k = `s-${it.id || `${it.date}|R${it.rnum}|C${it.cnum}`}`
                          const cell = (t) => t?.num != null ? <span><b style={{ color: '#ffd3c7' }}>{t.num}</b> <span style={{ color: T.muted }}>(P{t.p ?? '—'})</span></span> : <span style={{ color: T.muted }}>—</span>
                          return (
                            <tr key={k} style={{ borderBottom: '1px solid rgba(255,122,89,.10)' }}>
                              <td style={{ padding: '8px 6px', whiteSpace: 'nowrap' }}>{it.date}</td>
                              <td style={{ padding: '8px 6px', whiteSpace: 'nowrap', color: T.accent, fontWeight: 800 }}>R{it.rnum}C{it.cnum}</td>
                              <td style={{ padding: '8px 6px' }}>{it.hippodrome || it.reunion || <span style={{ color: T.muted }}>—</span>}</td>
                              <td style={{ padding: '8px 6px' }}>{cell(it.top[0])}</td>
                              <td style={{ padding: '8px 6px' }}>{cell(it.top[1])}</td>
                              <td style={{ padding: '8px 6px' }}>{cell(it.top[2])}</td>
                              <td style={{ padding: '8px 6px', fontFamily: 'ui-monospace, Consolas, monospace' }}>{(it.arrivee || []).slice(0, 5).join('-')}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          ) : onglet === 'archive' ? (
            <section style={{ padding: 'clamp(14px, 2.5vw, 20px)', borderRadius: 18, border: '1px solid ' + T.bord, background: 'linear-gradient(165deg, rgba(16,30,38,.62) 0%, rgba(8,18,24,.88) 100%)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 15, letterSpacing: '.16em', color: T.accent, fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800 }}>ARCHIVE DES RÉSULTATS</h2>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => telechargerArchive(archive)} style={{ padding: '8px 14px', borderRadius: 10, cursor: 'pointer', border: '1px solid rgba(255,122,89,.40)', background: 'rgba(255,122,89,.06)', color: T.bronzeTxt, fontWeight: 800, fontSize: 11 }}>⬇ Télécharger JSON</button>
                  <button type="button" onClick={async () => { const a = await chargerArchive(); setArchive(a) }} style={{ padding: '8px 14px', borderRadius: 10, cursor: 'pointer', border: '1px solid rgba(255,122,89,.40)', background: 'rgba(255,122,89,.06)', color: T.bronzeTxt, fontWeight: 800, fontSize: 11 }}>Recharger</button>
                </div>
              </div>
              <div style={{ marginTop: 8, fontSize: 11, color: T.muted }}>
                Base locale (navigateur) + fichier public <code style={{ color: T.bronzeTxt }}>/data/generateur-courses-archive.json</code> si présent. Sert à corriger le moteur.
              </div>
              {archiveNote && <div style={{ marginTop: 8, fontSize: 12, color: '#86efac' }}>{archiveNote}</div>}
              {!archive.length ? (
                <div style={{ marginTop: 14, color: T.bronzeTxt, fontSize: 13 }}>Aucune sauvegarde pour le moment.</div>
              ) : (
                <div style={{ overflowX: 'auto', marginTop: 12 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 980 }}>
                    <thead>
                      <tr style={{ color: T.muted, borderBottom: '1px solid rgba(255,122,89,.22)' }}>
                        {['Date', 'Course', 'Hippodrome', 'Disc.', 'Synthèse marché', 'BASE 1', 'Arrivée', 'Sauvé le', ''].map((h) => <th key={h} style={{ textAlign: 'left', padding: '8px 6px', fontWeight: 800 }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {archive.map((it) => {
                        const k = it.id || `${it.date}|R${it.rnum}|C${it.cnum}`
                        const arr = Array.isArray(it.arrivee) ? it.arrivee : []
                        const b1 = Array.isArray(it.ticket?.base1) ? it.ticket.base1 : []
                        const hit = arr.length && b1.length ? arr.filter((n) => b1.includes(Number(n))).length : null
                        return (
                          <tr key={k} style={{ borderBottom: '1px solid rgba(218,165,32,.10)', verticalAlign: 'top' }}>
                            <td style={{ padding: '8px 6px', whiteSpace: 'nowrap' }}>{it.date}</td>
                            <td style={{ padding: '8px 6px', whiteSpace: 'nowrap', color: T.accent, fontWeight: 800 }}>R{it.rnum}C{it.cnum}</td>
                            <td style={{ padding: '8px 6px' }}>{it.hippodrome || it.reunion || <span style={{ color: T.muted }}>—</span>}</td>
                            <td style={{ padding: '8px 6px' }}>{it.discipline || ''}{it.distance ? ` ${it.distance}m` : ''}</td>
                            <td style={{ padding: '8px 6px', fontFamily: 'ui-monospace, Consolas, monospace', color: '#ffd3c7' }}>{(it.synthese || []).slice(0, 12).join('-')}{(it.synthese || []).length > 12 ? '…' : ''}</td>
                            <td style={{ padding: '8px 6px', fontFamily: 'ui-monospace, Consolas, monospace' }}>{b1.join('-') || '—'}{hit != null ? <span style={{ marginLeft: 6, color: hit >= 4 ? '#86efac' : hit >= 2 ? '#fbbf24' : '#fda4af' }}>({hit}/{Math.min(5, arr.length)})</span> : null}</td>
                            <td style={{ padding: '8px 6px', fontFamily: 'ui-monospace, Consolas, monospace' }}>{arr.length ? arr.join('-') : <span style={{ color: T.muted }}>—</span>}</td>
                            <td style={{ padding: '8px 6px', whiteSpace: 'nowrap', color: T.muted }}>{(it.savedAt || '').replace('T', ' ').slice(0, 16)}</td>
                            <td style={{ padding: '8px 6px', whiteSpace: 'nowrap' }}><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><button type="button" disabled={arrBusy === (it.id || `${it.date}|R${it.rnum}|C${it.cnum}`)} onClick={() => chargerArrivee(it)} style={{ cursor: arrBusy === (it.id || `${it.date}|R${it.rnum}|C${it.cnum}`) ? 'default' : 'pointer', border: '1px solid rgba(34,197,94,.35)', background: 'rgba(34,197,94,.08)', color: '#86efac', borderRadius: 8, padding: '4px 8px', fontSize: 11 }}>{arrBusy === (it.id || `${it.date}|R${it.rnum}|C${it.cnum}`) ? '�' : 'Arriv�e'}</button><button type="button" onClick={() => { const k2 = it.id || `${it.date}|R${it.rnum}|C${it.cnum}`; supprimerArchive(k2); setArchive((a) => a.filter((x) => (x.id || `${x.date}|R${x.rnum}|C${x.cnum}`) !== k2)) }} style={{ cursor: 'pointer', border: '1px solid rgba(248,113,113,.35)', background: 'transparent', color: '#fda4af', borderRadius: 8, padding: '4px 8px', fontSize: 11 }}>Suppr.</button></div></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : (
          <>

          {/* Sélection de la course (comme DNA) */}
          <section style={{ padding: 'clamp(12px,2vw,16px)', borderRadius: 18, border: '1px solid ' + T.bord, background: 'linear-gradient(165deg, rgba(16,30,38,.62) 0%, rgba(8,18,24,.88) 100%)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 900, letterSpacing: '.18em', color: T.accent, fontFamily: 'Georgia, "Times New Roman", serif' }}>
                GÉNÉRATEUR COURSES — ORDRE DU MARCHÉ
              </div>
              <button type="button" onClick={sauverArchive} disabled={!data}
                style={{ padding: '8px 14px', borderRadius: 10, cursor: data ? 'pointer' : 'default', border: '1px solid rgba(34,197,94,.45)', background: data ? 'rgba(34,197,94,.14)' : 'rgba(255,255,255,.04)', color: data ? '#86efac' : T.muted, fontWeight: 800, fontSize: 12 }}>
                💾 Sauver dans l’archive
              </button>
            </div>
            {archiveNote && <div style={{ marginBottom: 8, fontSize: 12, color: '#86efac' }}>{archiveNote}</div>}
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
              <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: T.bronzeTxt }}>
                <span style={{ fontWeight: 800, color: T.accent }}>{data?.courseLabel || `${sel.rnum}C${sel.cnum}`}</span>
                <span>{hippoOf(sel.meeting)}</span>
                <span>{sel.course?.discipline || sel.course?.specialty || ''}</span>
                {sel.course?.distance ? <span>{sel.course.distance} m</span> : null}
                {statusChip(raceStatus(sel.course, now))}
              </div>
            )}
            {err && <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(244,63,94,.35)', color: '#fecaca', background: 'rgba(127,29,29,.18)', fontSize: 13 }}>{err}</div>}
            {data && (
              <div style={{ marginTop: 8, fontSize: 11, color: T.muted }}>
                Synthèse = ordre du marché (cote la plus basse = P1) · {data.nbAvecCote} chevaux cotés / {data.ordre.length} partants
                {data.sansCote?.length ? <span style={{ color: '#ffb79f' }}> · sans cote : {data.sansCote.join(', ')}</span> : null}
              </div>
            )}
          </section>

          {/* Corps Générateur */}
          <div className="generateur-row">
            <section style={{ padding: 'clamp(14px, 2.5vw, 20px)', borderRadius: 18, border: '1px solid ' + T.bord, background: 'linear-gradient(165deg, rgba(16,30,38,.62) 0%, rgba(8,18,24,.88) 100%)', boxShadow: '0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,215,0,.15)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 15, letterSpacing: '.16em', color: T.accent, fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800 }}>
                    LA TABLE DE LA SYNTHÈSE (MARCHÉ)
                  </h2>
                  {data && (
                    <div style={{ marginTop: 4, fontSize: 11, color: T.muted }}>
                      Source : {data.source}
                      {' · '}{data.ordre.length} numéros
                      {data.discipline && <>{' · '} discipline : {data.discipline}</>}
                      {data.hippodrome && <>{' · '} {data.hippodrome}</>}
                      {data.distance ? <>{' · '}{data.distance} m</> : null}
                      {manquants.length > 0 && <div style={{ marginTop: 2, color: '#ffb79f' }}>+ {manquants.join(' · ')} — sans cote, ajouté en fin</div>}
                      <div style={{ marginTop: 3, color: T.muted }}>Cliquez un numéro pour que le moteur l’ignore</div>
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
                <span style={{ fontSize: 10, letterSpacing: '.16em', color: T.muted, fontWeight: 800 }}>DISCIPLINE</span>
                {[null, ...DISCIPLINES].map((d) => {
                  const actif = discipline === d || (d === null && discipline === null)
                  return (
                    <button key={d || 'TOUS'} type="button" onClick={() => choisirDiscipline(d)} aria-pressed={actif}
                      style={{ padding: '5px 14px', borderRadius: 999, cursor: 'pointer', fontSize: 11.5, fontWeight: 800, letterSpacing: '.08em', color: actif ? '#2a120d' : '#ffb79f', border: actif ? 'none' : '1px solid rgba(255,122,89,.35)', background: actif ? 'linear-gradient(150deg, #ffd3c7, #ff7a59 55%, #c44a2f)' : 'rgba(255,122,89,.06)', boxShadow: actif ? '0 3px 12px rgba(255,122,89,.28)' : 'none' }}>{d || 'TOUS'}</button>
                  )
                })}
              </div>

              {!sel && <div style={{ padding: '18px 4px', color: T.bronzeTxt, fontSize: 13 }}>Choisissez une réunion puis une course dans le programme.</div>}
              {sel && !data && !err && <div style={{ padding: '18px 4px', color: T.bronzeTxt, fontSize: 13 }}>{TXT_CHARGEMENT}</div>}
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
                                style={{ position: 'relative', cursor: 'pointer', font: 'inherit', display: 'grid', justifyItems: 'center', gap: 2, padding: '7px 6px 8px', borderRadius: 10, background: ignores.has(c.num) ? 'linear-gradient(160deg, rgba(127,29,29,.55) 0%, rgba(30,8,8,.6) 100%)' : T.carte, border: ignores.has(c.num) ? '1.5px solid rgba(248,113,113,.75)' : (c.presse ? '1px solid rgba(255,122,89,.25)' : '1.5px dashed rgba(255,122,89,.55)'), boxShadow: ignores.has(c.num) ? 'inset 0 0 18px rgba(248,113,113,.25), 0 3px 8px rgba(0,0,0,.5)' : 'inset 0 1px 0 rgba(255,215,0,.2), 0 3px 8px rgba(0,0,0,.5)', opacity: ignores.has(c.num) ? 0.62 : 1 }}>
                                <span style={{ fontSize: 8, color: ignores.has(c.num) ? '#fca5a5' : T.muted, letterSpacing: '.18em', fontWeight: 800 }}>P{c.slot}</span>
                                <span style={{ fontSize: 23, lineHeight: 1.1, fontWeight: 800, fontFamily: 'Georgia, "Times New Roman", serif', color: ignores.has(c.num) ? '#fda4af' : '#ffd3c7', textDecoration: ignores.has(c.num) ? 'line-through' : 'none', textShadow: ignores.has(c.num) ? 'none' : '0 0 12px rgba(255,122,89,.28)' }}>{c.num}</span>
                                <span style={{ fontSize: 9, color: ignores.has(c.num) ? '#fca5a5' : '#8ea3ad' }}>{c.cote ? c.cote : '+'}</span>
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
            <section className="gen-panneau" style={{ padding: 'clamp(12px, 2vw, 16px)', borderRadius: 18, border: '1px solid ' + T.bord, background: 'linear-gradient(165deg, rgba(16,30,38,.62) 0%, rgba(8,18,24,.88) 100%)', boxShadow: '0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,215,0,.15)', display: 'grid', gap: 10, alignContent: 'start' }}>
              <span style={{ display: 'block', padding: '6px 10px', textAlign: 'center', border: '1.5px solid #ffb79f', borderRadius: 6, color: '#ffd3c7', background: 'rgba(255,122,89,.06)', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, letterSpacing: '.2em', fontSize: 10, textIndent: '.2em', whiteSpace: 'nowrap' }}>LE GAGNANT</span>
              {[{ txt: '1ER CHOIX', val: realG?.g1 ?? predictions?.gagnant1 }, { txt: '2ÈME CHOIX', val: realG?.g2 ?? predictions?.gagnant2 }].map(({ txt, val }) => (
                <div key={txt} style={{ display: 'grid', gridTemplateColumns: '1fr 52px', gap: 6, alignItems: 'center' }}>
                  <div style={{ padding: '0 10px', height: 44, display: 'flex', alignItems: 'center', border: '1.5px solid rgba(255,122,89,.35)', borderRadius: 8, background: 'rgba(255,122,89,.06)', color: '#ffd3c7', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 10, letterSpacing: '.12em', whiteSpace: 'nowrap' }}>{txt}</div>
                  <div style={{ width: 52, height: 44, borderRadius: 8, border: '1.5px solid rgba(255,122,89,.55)', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #6a2d22 0%, #3e1b14 100%)', boxShadow: 'inset 0 1px 0 rgba(255,122,89,.28), 0 3px 8px rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', color: '#ffd3c7', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 20 }}>{Number.isFinite(val) ? val : '?'}</div>
                </div>
              ))}

              <span style={{ display: 'block', padding: '6px 10px', textAlign: 'center', marginTop: 6, border: '1.5px solid #ffb79f', borderRadius: 6, color: '#ffd3c7', background: 'rgba(255,122,89,.06)', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, letterSpacing: '.2em', fontSize: 10, textIndent: '.2em', whiteSpace: 'nowrap' }}>BASE TRIO SYSTÈME</span>
              {[gen?.trio1 || predictions?.trio1].map((trio, i) => (
                <div key={i}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 52px)', gap: 4, fontSize: 8, fontWeight: 800, letterSpacing: '.08em', color: '#8ea3ad' }}>
                    <div style={{ textAlign: 'center' }}>1ER</div><div style={{ textAlign: 'center' }}>2ÈME</div><div style={{ textAlign: 'center' }}>3ÈME</div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 52px)', gap: 4, marginTop: 3 }}>
                    {[0, 1, 2].map((pos) => (
                      <div key={pos} style={{ width: 52, height: 44, display: 'grid', placeItems: 'center', borderRadius: 8, border: '1.5px solid rgba(255,122,89,.45)', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #6a2d22 0%, #3e1b14 100%)', boxShadow: 'inset 0 1px 0 rgba(255,122,89,.28), 0 3px 8px rgba(0,0,0,.45)', color: '#ffd3c7', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 20 }}>{trio && Number.isFinite(trio[pos]) ? trio[pos] : '?'}</div>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          </div>

          {/* BASE QUINTE + COMBINAISONS */}
          <div style={{ maxWidth: 720, margin: 0, marginRight: 'auto', display: 'grid', gap: 16 }}>
            <section style={{ padding: 'clamp(16px, 3vw, 24px)', borderRadius: 18, border: '1px solid rgba(255,122,89,.40)', background: 'linear-gradient(165deg, rgba(18,34,42,.72) 0%, rgba(8,18,24,.95) 100%)', boxShadow: '0 16px 44px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,122,89,.18)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', padding: '7px 18px', borderRadius: 8, border: '1.5px solid #ffb79f', color: '#ffd3c7', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 900, letterSpacing: '.3em', fontSize: 14, textIndent: '.3em', boxShadow: 'inset 0 0 14px rgba(255,122,89,.16), 0 2px 8px rgba(0,0,0,.4)', background: 'rgba(255,122,89,.06)' }}>BASE QUINTE</span>
                <button type="button" onClick={lancerGeneration} disabled={genBusy || !data}
                  style={{ padding: '10px 22px', borderRadius: 10, cursor: (genBusy || !data) ? 'default' : 'pointer', border: 'none', color: '#2a120d', fontFamily: 'Inter, system-ui, sans-serif', fontWeight: 900, letterSpacing: '.22em', fontSize: 13, textIndent: '.22em', background: (genBusy || !data) ? 'rgba(255,122,89,.28)' : 'linear-gradient(160deg, #ffd8cc 0%, #ff7a59 42%, #c44a2f 100%)', boxShadow: (genBusy || !data) ? 'none' : '0 6px 18px rgba(255,122,89,.30), inset 0 1px 1px rgba(255,255,255,.75)' }}>{genBusy ? 'GENERATION…' : 'GENERER'}</button>
              </div>
              {maquetteNote && <p style={{ margin: '10px 2px 0', fontSize: 11.5, color: '#ffb79f' }}>{maquetteNote}</p>}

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
                    <div key={i} style={{ position: 'relative', width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: plein ? '1px solid rgba(255,122,89,.45)' : '1.5px dashed rgba(255,122,89,.35)', background: plein ? 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #3a1f1a 0%, #1a1212 100%)' : 'rgba(255,255,255,.03)', boxShadow: plein ? 'inset 0 1px 0 rgba(255,122,89,.22), 0 3px 8px rgba(0,0,0,.45)' : 'none' }}>
                      <input type="text" inputMode="numeric" maxLength={2} value={d} onChange={(e) => setDigit(e, id, i)} placeholder="X" aria-label={`Case ${i + 1}`}
                        style={{ width: '100%', height: '100%', textAlign: 'center', background: 'transparent', border: 'none', outline: 'none', color: plein ? '#ffd3c7' : '#5f7a86', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21, caretColor: '#ffd3c7' }} />
                      {plein && <button type="button" onClick={() => supprimerDigit(id, i)} title="Supprimer" style={{ position: 'absolute', top: -7, right: -7, width: 22, height: 22, borderRadius: '50%', border: '1px solid rgba(248,113,113,.6)', background: '#3a0a0a', color: '#fda4af', fontSize: 13, cursor: 'pointer' }}>×</button>}
                    </div>
                  )
                }
                const EngineCell = (n, i) => (<div key={i} style={{ width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: '1.5px solid rgba(255,122,89,.65)', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.22), transparent 55%), linear-gradient(160deg, #6a2d22 0%, #3e1b14 100%)', boxShadow: 'inset 0 1px 0 rgba(255,122,89,.35), 0 3px 10px rgba(0,0,0,.5), 0 0 14px rgba(255,122,89,.16)', color: '#ffd3c7', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21 }}>{n}</div>)
                const EmptyCell = (i) => (<div key={i} style={{ width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: '1.5px dashed rgba(255,122,89,.30)', color: '#5f7a86', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21 }}>?</div>)
                const RCircle = () => (<span title="R — option aléatoire" style={{ width: 34, height: 34, borderRadius: '50%', display: 'inline-grid', placeItems: 'center', border: '1.5px solid rgba(255,122,89,.55)', color: '#ffb79f', background: 'rgba(255,122,89,.06)', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 15, flex: '0 0 auto' }}>R</span>)
                return (
                  <div key={id} style={{ marginTop: 14, borderTop: '1px solid rgba(255,122,89,.12)', paddingTop: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 9, letterSpacing: '.2em', color: '#8ea3ad', fontWeight: 800 }}>{label}</span>
                      <span style={{ fontSize: 9, color: '#5f7a86' }}>({cible} cases)</span>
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
          </>
          )}
        </div>
      </main>
    </>
  )
}
