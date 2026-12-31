import { useEffect, useMemo, useState } from 'react'
import Entete from '../../src/Entete.jsx'
import {
  aujourdhui, fetchRecap, fetchArchive, dateCorrespondALaDate, fetchArchiveDb,
} from './synthese.js'
import { genererMoteur, choisirPredictions, exclusionsParStats } from './moteur.js'
import { chargerParticipants, chargerCotes } from './participants.js'
import { statsParDiscipline, statsParHippodrome, ticketArchive53, ordonnerParArrivee, ticketArrivee53 } from '../../src/lib/quinte.js'
import { loadParticipants2026, rankReality, pickIdentityMix } from './reality.js'
import GenDonnees from './GenDonnees.jsx'

/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/GENERATEUR/GenerateurBahjaTurf.jsx — GENERATEUR QUINTE BAHJA TURF
 *  13/11/2026 — page autonome : ses fichiers, rien des autres pages.
 *  Identité visuelle propre : bronze & or « registre » (pas d'import inter-pages).
 * ════════════════════════════════════════════════════════════════════════ */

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

export default function GenerateurBahjaTurf() {
  const [onglet, setOnglet] = useState('generateur') // generateur | archive | stats
  const TXT_VIDE = 'Aucune Synthèse publiée pour cette date.'
  const TXT_GENERE = '✅ Génération réussie.'
  const TXT_ECHEC = 'Échec — voir la console.'
  const TXT_NON_CHARGE = 'Synthèse non chargée — choisissez une date avec archive.'
  const TXT_CLIQUE_IGNORE = 'Cliquez un numéro pour que le moteur l’ignore'
  const TXT_CHARGEMENT = 'Chargement de la Synthèse…'

  const [date, setDate] = useState(aujourdhui())
  const [chargement, setChargement] = useState(true)
  const [data, setData] = useState(null) // { synthese, source }
  const [erreur, setErreur] = useState('')
  const [ignores, setIgnores] = useState(() => new Set())
  /* ⭐ 16/12/2026 — non-partants (NP) du jour, cachés par date comme les cotes :
   * le moteur les reconnaît et ne les choisit jamais (voir lancerGeneration). */
  const [npCache, setNpCache] = useState({ date: null, liste: [] })
  const toggleIgnore = (n) => setIgnores((s) => {
    const next = new Set(s)
    if (next.has(n)) next.delete(n); else next.add(n)
    return next
  })
  // ⭐ Filtre discipline — ATTELÉ / PLAT / HAIE / STEEPLE / MONTÉ / AUTOSTART
  const DISCIPLINES = ['ATTELÉ', 'PLAT', 'HAIE', 'STEEPLE', 'MONTÉ', 'AUTOSTART']
  const [discipline, setDiscipline] = useState(null) // null = TOUS
  const [departs, setDeparts] = useState(null)
  const besoinDeparts = discipline === 'AUTOSTART'
  /* departs.json (~13 Mo) n'est chargé QUE si l'utilisateur choisit AUTOSTART. */
  const chargerDeparts = async () => {
    if (departs?.courses) return departs.courses
    try {
      const r = await fetch('/data/departs.json', { headers: { Accept: 'application/json' } })
      if (!r.ok) return null
      const j = await r.json()
      if (j && j.courses) { setDeparts(j); return j.courses }
      return null
    } catch { return null }
  }
  useEffect(() => { if (besoinDeparts && !departs) chargerDeparts() }, [besoinDeparts, departs]) // eslint-disable-line react-hooks/exhaustive-deps
  const courses = besoinDeparts && departs ? departs.courses : undefined

  const [maquetteNote, setMaquetteNote] = useState('')
  const [archiveDb, setArchiveDb] = useState(null)
  useEffect(() => { let vivant = true; fetchArchiveDb().then((db) => { if (vivant) setArchiveDb(db) }); return () => { vivant = false } }, [])

  const arriveeJour = useMemo(() => {
    const e = archiveDb?.[date]
    if (!e || !Array.isArray(e.arrivee) || !e.arrivee.length) return null
    return e.arrivee.filter((n) => Number.isFinite(n) && n > 0)
  }, [archiveDb, date])
  const metaJour = useMemo(() => archiveDb?.[date] || null, [archiveDb, date])
  const archiveRecs = useMemo(() => Object.values(archiveDb || {}).filter((e) => e && Array.isArray(e.synthese) && e.synthese.length), [archiveDb])
  const statsByDiscipline = useMemo(() => statsParDiscipline(archiveRecs), [archiveRecs])
  const statsByHippo = useMemo(() => statsParHippodrome(archiveRecs), [archiveRecs])
  const hippodrome = metaJour?.hippodrome || null
  const distanceCourse = metaJour?.distance ?? null
  /* ⭐ 13/12/2026 — le marché du jour, gardé par date (une seule requête). */
  const [cotes, setCotes] = useState(null)
  const [cotesDate, setCotesDate] = useState(null)
  const [realG, setRealG] = useState(null)
  /* ⭐ 17/12/2026 — LE MARCHÉ CHOISIT LE GAGNANT (tools/exp-refonte.mjs) :
   * le panneau LE GAGNANT et la BASE TRIO lisent le même choix que le
   * moteur, cotes du jour incluses ; sans cotes, repli winR de discipline. */
  const predictions = useMemo(() => (archiveDb && data?.ordre?.length ? choisirPredictions({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, db: archiveDb, departs: courses, hippodrome, distance: distanceCourse, dateCourse: date, nonPartants: npCache.date === date ? npCache.liste : [], cotes: cotesDate === date ? cotes : null }) : null), [archiveDb, data, discipline, courses, hippodrome, distanceCourse, date, npCache, cotes, cotesDate])
  const exclusionsAuto = useMemo(() => (archiveDb && data?.ordre?.length ? exclusionsParStats({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, db: archiveDb, departs: courses, hippodrome, distance: distanceCourse }) : { p1p6: [], p7p14: [] }), [archiveDb, data, discipline, courses, hippodrome, distanceCourse])
  const exclusionsNums = useMemo(() => [...(exclusionsAuto.p1p6 || []), ...(exclusionsAuto.p7p14 || [])].map((x) => x.num), [exclusionsAuto])
  const [nums, setNums] = useState({
    b1: ['', '', '', '', ''],

    n1: [], n2: [], n3: [], n4: [], n5: [],
  })
  const [gen, setGen] = useState({})          // résultats du moteur { b1: [5,6,...] }
  const [genBusy, setGenBusy] = useState(false)

  /* ⭐ 15/12/2026 — CHANGEMENT DE DATE = PAGE VIERGE (audit externe).
   * Avant : nums/gen/ignores/maquetteNote de l'ancienne course SURVIVAIENT
   * au changement de date — des numéros tapés ou des résultats générés
   * pour un autre hippodrome restaient affichés sans signal. Maintenant
   * tout l'état de génération est lié à la date et repart à zéro. */
  const changerDate = (v) => {
    setDate(v)
    setNums({ b1: ['', '', '', '', ''], n1: [], n2: [], n3: [], n4: [], n5: [] })
    setGen({})
    setGenBusy(false)
    setIgnores(new Set())
    setMaquetteNote('')
  }

  useEffect(() => {
    let vivant = true
    setChargement(true)
    setErreur('')
    setData(null)
    ;(async () => {
      // ① Live d'abord
      let base = null
      try {
        const r = await fetchRecap()
        if (dateCorrespondALaDate(r.datePage, date)) {
          base = { synthese: r.synthese, source: 'pronostics-turf.info' }
        }
      } catch { /* live bloqué — on bascule sur l'archive */ }
      // ② Fallback : archive partagée — lecture seule, les runners toujours depuis l'archive
      const arch = await fetchArchive(date).catch(() => null)
      if (!base && arch) base = { synthese: arch.synthese, source: 'archive' }
      if (!vivant) return
      if (!base) { setErreur(TXT_VIDE); return }
      /* ⭐ ne pas ignorer ceux que la presse n'a pas notés : les partants manquants
       *   sont ajoutés à la suite, en presse, avec un « + » sur leur tuile */
      /* ⭐ متباريوه يوم السباق من كاساركوس — يكمّل بهم الأرشيف ما لم تذكره
       *   الصحافة (لا كوجود في الأرشيف إلا بعد نهاية السباق). */
      const runnersArch = arch?.runners || []
      let runners = runnersArch
      if (!runners.length) {
        const live = await chargerParticipants(date, base.synthese).catch(() => null)
        if (live?.runners?.length) runners = live.runners
      }
      /* ⭐ 16/12/2026 — les NP (non-partants) RESTENT dans l'ordre : leurs
       * cases P restent stables par rapport à l'archive (les retirer ici
       * renuméroterait tout le carnet). C'est le MOTEUR qui les exclut des
       * choix via `nonPartants` (absents fusionnés) — voir lancerGeneration.
       * (Le filtre d'ordre du 15/12 est donc retiré au profit du moteur.) */
      const cites = base.synthese.filter((n) => Number.isFinite(n))
      const ordre = [
        ...cites.map((num) => ({ num, presse: true })),
        ...runners.filter((n) => Number.isFinite(n) && !cites.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
      ].filter((c, i, a) => a.findIndex((x) => x.num === c.num) === i)
      setData({ ordre, source: base.source, discipline: arch?.discipline || null })
    })()
      .catch(() => { if (vivant) setErreur(TXT_VIDE) })
      .finally(() => { if (vivant) setChargement(false) })
    return () => { vivant = false }
  }, [date]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── التبديل بين التخصصات دون تغيير تاريخ البحث ──────────────────── */
  const choisirDiscipline = (d) => {
    setDiscipline(d)
  }

  /* ── Moteur : remplit uniquement les cases « ? » (constat MOTEUR.md) ── */
  const setDigit = (e, id, idx) => {
    const v = e.target.value.replace(/[^0-9]/g, '').slice(0, 2)
    setNums((s) => ({ ...s, [id]: s[id].map((x, i) => (i === idx ? v : x)) }))
  }
  const supprimerDigit = (id, j) => setNums((s) => ({ ...s, [id]: s[id].map((x, i) => (i === j ? '' : x)) }))
  const clickX = (id, j) => () => setNums((s) => ({ ...s, [id]: s[id].map((x, i) => (i === j ? '' : x)) }))

  const LIGNES = [
    { id: 'b1', cible: 9 },
    { id: 'n1', cible: 5 }, { id: 'n2', cible: 5 }, { id: 'n3', cible: 5 }, { id: 'n4', cible: 5 }, { id: 'n5', cible: 5 },
  ]

  const lancerGeneration = async () => {
    setGenBusy(true)
    setMaquetteNote('')
    try {
      const db = await fetchArchiveDb()
      if (!db || !data?.ordre || !data.ordre.length) {
        setMaquetteNote(TXT_NON_CHARGE)
        return
      }
      const lignesCfg = Object.fromEntries(LIGNES.map(({ id, cible }) => [id, { typed: nums[id] || [], cible }]))
      let coursesActuelles = courses
      if (besoinDeparts && !coursesActuelles) coursesActuelles = await chargerDeparts()
      const hip = (archiveDb?.[date]?.hippodrome) || metaJour?.hippodrome || null
      const dist = (archiveDb?.[date]?.distance) ?? metaJour?.distance ?? null
      /* ⭐ 13/12/2026 — LE MARCHÉ DU JOUR POUR LE CHOIX DES 8.
       * Mesuré sur 1067 courses (tools/exp-base8.mjs) :
       * BASE 5/5 4,3 → 9,6 % · 4+ 34,8 → 44,6 % · 3+ 73,4 → 85,1 %
       * · union 59,4 → 67,1 % — mieux dans les DEUX moitiés et dans les
       * trois disciplines. Sans cote, le moteur retombe sur la production
       * (le choix d'avant), donc aucune régression possible. */
      let cotesJour = cotesDate === date ? cotes : null
      if (!cotesJour) {
        try {
          /* ⭐ 16/12/2026 — coordonnées Equidia depuis l'entrée d'archive
           * d'abord (courseId {date}_R{r}_C{c}) : évite les deux appels
           * casacourses de chargerParticipants (programme + détail) à
           * chaque GENERER — c'était l'essentiel de la lenteur perçue
           * (le calcul moteur lui-même prend < 100 ms, mesuré).
           * chargerParticipants ne sert qu'en repli, sans courseId archivé. */
          let pmuCoords = null
          const cid = archiveDb?.[date]?.courseId || metaJour?.courseId || db?.[date]?.courseId || ''
          const mm = String(cid).match(/_R(\d+)_C(\d+)$/)
          if (mm) pmuCoords = { r: Number(mm[1]), c: Number(mm[2]) }
          if (!pmuCoords) {
            const infos = await chargerParticipants(date, data.ordre.map((o) => o.num))
            pmuCoords = infos?.pmu ? { r: infos.pmu.r, c: infos.pmu.c } : null
          }
          const m = pmuCoords ? await chargerCotes(date, pmuCoords.r, pmuCoords.c) : null
          if (m && Object.keys(m).length >= Math.max(8, Math.round(data.ordre.length * 0.8))) cotesJour = m
        } catch { /* pas de marché en direct */ }
        /* repli : le cache publié par le job du jour (public/data/cotes.json) */
        if (!cotesJour) {
          try {
            const rep = await fetch('/data/cotes.json')
            if (rep.ok) {
              const j = await rep.json()
              const cle = Object.keys(j).find((k) => k.startsWith(date + '_'))
              const ent = cle ? j[cle] : null
              if (ent && Array.isArray(ent.cotes)) {
                const m = {}
                for (const c of ent.cotes) if (c && c.num && c.cote > 1) m[c.num] = { cote: c.cote }
                if (Object.keys(m).length >= Math.max(8, Math.round(data.ordre.length * 0.8))) cotesJour = m
              }
            }
          } catch { /* pas de cache */ }
        }
        /* ⭐ 15/12/2026 — la date du marché n'est enregistrée QU'EN CAS DE
         * SUCCÈS (audit externe) : avant, un échec de chargement marquait
         * la date comme « servie » et GENERER ne réessayait plus jamais
         * pour cette date, même après retour du réseau. */
        if (cotesJour) {
          setCotes(cotesJour)
          setCotesDate(date)
        }
      }
      /* ⭐ 13/12/2026 — LE GAGNANT PILOTE LES COMBINAISONS.
       * Le propriétaire : « LE GAGNANT a choisi 18 et 10 ; le générateur doit
       * respecter 18 dans les cinq combinaisons et 10 dans deux ou trois ».
       * Les deux choix sont recalculés sur l'archive fraîche (db), pas sur
       * l'état de la page : la même source que le panneau LE GAGNANT. */
      /* ⭐ 16/12/2026 — NON-PARTANTS (NP) du jour, reconnus par le moteur.
       * Source : le détail casacourses de LA course (runners[].status),
       * un seul appel caché par date dans l'état (comme le marché).
       * Échec → liste vide : le moteur fonctionne comme avant. */
      let nonPartants = npCache.date === date ? npCache.liste : []
      if (npCache.date !== date) {
        try {
          const cidNp = archiveDb?.[date]?.courseId || metaJour?.courseId || db?.[date]?.courseId || ''
          const mmNp = String(cidNp).match(/_R(\d+)_C(\d+)$/)
          if (mmNp) {
            const detNp = await (await fetch(`https://pro.casacourses.com/api/race/pmu-R${mmNp[1]}C${mmNp[2]}?date=${date}`)).json()
            nonPartants = (detNp.runners || []).filter((x) => x.status === false).map((x) => Number(x.number)).filter((n) => Number.isFinite(n) && n > 0)
            setNpCache({ date, liste: nonPartants })
          }
        } catch { /* NP inconnus : génération normale */ }
      }
      /* ⭐ 26/12/2026 — les Délaissés sont une SUGGESTION, jamais une
       * exclusion automatique (§18.3) : seuls les numéros ignorés à la main
       * et les NP sortent du choix. `exclusionsAuto` reste affiché plus bas. */
      const exclusSet = new Set([...ignores].map(Number))
      const pred = (data?.ordre?.length && db)
        ? choisirPredictions({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, db, departs: coursesActuelles, hippodrome: hip, distance: dist, dateCourse: date, nonPartants: [...new Set([...(nonPartants||[]), ...exclusSet])], cotes: cotesJour })
        : null
      /* ⭐ dédoublonnés (15/12) : si choisirPredictions retombe sur g1 pour
       * g2 (petit peloton), le même numéro ne doit pas être envoyé deux fois. */
      let gagnants = [...new Set([pred?.gagnant1, pred?.gagnant2].filter((n) => Number.isFinite(n)))]
      const out = await genererMoteur({ ordre: data.ordre, discipline, disciplineCourse: data.discipline, ignored: [...exclusSet], lignes: lignesCfg, db, diversify: ['n1', 'n2', 'n3', 'n4', 'n5'], departs: coursesActuelles, hippodrome: hip, distance: dist, cotes: cotesJour, gagnants, dateCourse: date, nonPartants })
      // Ordre d'arrivée attendu (stats type course) — pas presse, pas cote.
      // BASE 1 : ignorés manuels seulement — les Délaissés restent une suggestion (§18.3).
      const manualIgnSet = new Set([...ignores].map(Number))
      const ticketExclSet = new Set(manualIgnSet)
      const synthNumsAll = (data?.ordre || []).map((x) => x.num)
      const discCourse = data?.discipline || discipline
      const outOrd = { ...out }

      // ⭐ RÉALITÉ (PMU): quand disponible, on classe par facteurs réels et on applique l'identité mix.
      let realityNote = ''
      const p2026 = await loadParticipants2026()
      const pRec = p2026 && p2026[date]
      const reality = pRec ? rankReality(pRec.partants, { ...pRec, discipline: pRec.discipline || discCourse, distance: pRec.distance || rec?.distance }) : null
      const rankReal = reality ? reality.map((r) => r.num).filter((n) => !manualIgnSet.has(Number(n))) : null

      if (rankReal && rankReal.length >= 8) {
        realityNote = ' · réalité PMU (forme/corde/âge/gains/chrono/déférre)'
        // ⭐ GAGNANT "bonheur" = meilleur réalité dans la zone P5-P12 (preuve archive: gagnant vient souvent de P7-P12)
        // GAGNANT "favori" = meilleur réalité dans P1-P4. (pas l'inverse)
        const pOf = (n) => { const i = synthNumsAll.indexOf(Number(n)); return i >= 0 ? i + 1 : 99 }
        const gFav = rankReal.find((n) => pOf(n) >= 1 && pOf(n) <= 4) ?? rankReal[0]
        const gHappy = rankReal.find((n) => pOf(n) >= 5 && pOf(n) <= 12 && Number(n) !== Number(gFav))
          ?? rankReal.find((n) => pOf(n) >= 5 && pOf(n) <= 16 && Number(n) !== Number(gFav))
          ?? rankReal.find((n) => Number(n) !== Number(gFav)) ?? rankReal[0]
        const g1 = gHappy
        const g2 = gFav
        gagnants = [g1, g2]
        // BASE 1 = identité mix (2 fort + 3 moyen + 2 faible + 1 surprise) depuis rang réel
        const mixBaseSpec = [{ from: 1, to: 4, count: 2 }, { from: 5, to: 8, count: 3 }, { from: 9, to: 12, count: 2 }, { from: 13, to: 16, count: 1 }]
        const baseMix = []
        const addB = (n) => { const v = Number(n); if (Number.isFinite(v) && !manualIgnSet.has(v) && !baseMix.includes(v)) baseMix.push(v) }
        for (const { from, to, count } of mixBaseSpec) { for (const n of rankReal.slice(from - 1, to).slice(0, count)) addB(n) }
        for (const n of rankReal) { if (baseMix.length >= 8) break; addB(n) }
        // ne pas remettre les numéros saisis à la main (avant R) après R
        const typedB1 = new Set((nums.b1 || []).map(v=>Number(v)).filter(Number.isFinite))
        const restB1 = baseMix.filter(n => !typedB1.has(Number(n)))
        const needB1 = Math.max(0, 9 - typedB1.size)
        if (Array.isArray(outOrd.b1)) outOrd.b1 = restB1.slice(0, needB1)

        // Combos = identité mix diversifiée (g1 dans 2-3 combos, pas 5/5), ordre par rang réel
        const comboKeys = Object.keys(outOrd).filter((k) => /^n\d+$/.test(k) && Array.isArray(outOrd[k]))
        const combos = pickIdentityMix(reality, g1, manualIgnSet)
        const p1p4set = new Set(synthNumsAll.slice(0,4).map(Number))
        const usedComboKeys = new Set()
        comboKeys.forEach((k, i) => {
          let c = combos[i] || combos[combos.length - 1] || rankReal.slice(0, 5)
          // règle identité: pas plus de 3 chevaux de P1-P4 dans une même combinaison
          const inP = c.filter(n=>p1p4set.has(Number(n)))
          if (inP.length > 3) {
            const keep = new Set(inP.slice(0,3).map(Number))
            c = c.filter(n => !p1p4set.has(Number(n)) || keep.has(Number(n)))
            for (const n of rankReal) { if (c.length >= 5) break; const v=Number(n); if(!c.includes(v) && !p1p4set.has(v)) c.push(v) }
            for (const n of rankReal) { if (c.length >= 5) break; const v=Number(n); if(!c.includes(v)) c.push(v) }
          }
          let ordered = [...c].sort((a, b) => rankReal.indexOf(a) - rankReal.indexOf(b)).slice(0, 5)
          const keyOf = (arr) => arr.map(Number).slice().sort((x,y)=>x-y).join('-')
          let ck = keyOf(ordered)
          if (usedComboKeys.has(ck)) {
            for (let rep = ordered.length - 1; rep >= 0 && usedComboKeys.has(ck); rep--) {
              for (const cand of rankReal) {
                const v = Number(cand); if (!Number.isFinite(v) || ordered.includes(v)) continue
                const trial = ordered.slice(); trial[rep] = v
                const tk = keyOf(trial)
                if (!usedComboKeys.has(tk)) { ordered = trial.sort((a,b)=>rankReal.indexOf(a)-rankReal.indexOf(b)); ck = tk; break }
              }
            }
          }
          usedComboKeys.add(ck)
          outOrd[k] = ordered.slice(0, 5)
        })
        // autres lignes numériques : ranger par réalité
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
      if (Array.isArray(outOrd.b1)) {
        const typedB1 = new Set((nums.b1 || []).map(v=>Number(v)).filter(Number.isFinite))
        const fullB1 = ticketArrivee53(synthNumsAll, statsByDiscipline, discCourse, 4, 3, new Set([...ticketExclSet, ...typedB1]), hip, statsByHippo)
        const needB1 = Math.max(0, 9 - typedB1.size)
        outOrd.b1 = fullB1.filter(n => !typedB1.has(Number(n))).slice(0, needB1)
      }
      const comboKeys = Object.keys(outOrd).filter((k) => /^n\d+$/.test(k) && Array.isArray(outOrd[k]))
      const bandA = synthNumsAll.filter((n, i) => i < 8 && !manualIgnSet.has(Number(n)))
      const bandB = synthNumsAll.filter((n, i) => i >= 8 && i < 16 && !manualIgnSet.has(Number(n)))
      const rankA = ordonnerParArrivee(bandA, synthNumsAll, statsByDiscipline, discCourse)
      const rankB = ordonnerParArrivee(bandB, synthNumsAll, statsByDiscipline, discCourse)
      const g1 = gagnants[0]
      const g1Band = Number.isFinite(Number(g1)) && synthNumsAll.slice(0, 8).includes(Number(g1)) ? 'A'
        : Number.isFinite(Number(g1)) && synthNumsAll.slice(8, 16).includes(Number(g1)) ? 'B' : null
      const usedComboKeys = new Set()
      const pickCombo = (i) => {
        const build = (shift) => {
          const seen = new Set(); const combo = []
          const add = (n) => { const v = Number(n); if (Number.isFinite(v) && !seen.has(v)) { seen.add(v); combo.push(v) } }
          if (Number.isFinite(Number(g1)) && i < 3) add(g1) // g1 dans 3 combos, pas 5/5
          const nA = g1Band === 'A' ? 2 : 3
          const nB = g1Band === 'B' ? 1 : 2
          const patA = [[0,1,2],[1,2,3],[0,2,4],[2,3,4],[0,3,5],[1,4,5],[0,1,4],[0,2,5],[1,3,6]]
          const patB = [[0,1,2],[1,2,3],[0,2,4],[2,3,4],[1,3,5],[0,1,3],[0,4,5],[1,2,5],[0,3,4]]
          const pa = patA[(i + shift) % patA.length] || [i, i+1, i+2]
          const pb = patB[(i + shift) % patB.length] || [i, i+1, i+2]
          const poolA = rankA.length ? rankA : rankB
          const poolB = rankB.length ? rankB : rankA
          const a = pa.slice(0, nA).map((j) => poolA[j % Math.max(1, poolA.length)])
          const b = pb.slice(0, nB).map((j) => poolB[j % Math.max(1, poolB.length)])
          for (const n of [...a, ...b]) add(n)
          const poolAll = [...rankA, ...rankB, ...synthNumsAll.filter(x=>!manualIgnSet.has(Number(x)))]
          // diversification: essayer de varier avec un offset selon la combo
          const rotated = poolAll.length ? [...poolAll.slice(i % poolAll.length), ...poolAll.slice(0, i % poolAll.length)] : poolAll
          for (const n of rotated) { if (combo.length >= 5) break; add(n) }
          // règle identité: pas plus de 3 chevaux de P1-P4 dans une même combinaison
          const p1p4 = new Set(synthNumsAll.slice(0,4).map(Number))
          let inP1P4 = combo.filter(n=>p1p4.has(Number(n)))
          let base = combo.slice(0, 5)
          if (inP1P4.length > 3) {
            const keep = new Set(inP1P4.slice(0,3).map(Number))
            const trimmed = combo.filter(n => !p1p4.has(Number(n)) || keep.has(Number(n)))
            for (const n of poolAll) { if (trimmed.length >= 5) break; const v=Number(n); if(!trimmed.includes(v) && !p1p4.has(v)) trimmed.push(v) }
            for (const n of poolAll) { if (trimmed.length >= 5) break; const v=Number(n); if(!trimmed.includes(v)) trimmed.push(v) }
            base = trimmed.slice(0,5)
          }
          // anti-doublon: si la combinaison (même ensemble) existe déjà, remplacer un cheval
          const keyOf = (arr) => arr.map(Number).slice().sort((x,y)=>x-y).join('-')
          let outC = base.slice(0,5)
          let k = keyOf(outC)
          if (usedComboKeys.has(k)) {
            const gNum = Number(g1)
            for (let rep = outC.length - 1; rep >= 0 && usedComboKeys.has(k); rep--) {
              if (Number(outC[rep]) === gNum && i < 3) continue
              for (const cand of poolAll) {
                const v = Number(cand); if (!Number.isFinite(v) || outC.includes(v)) continue
                const trial = outC.slice(); trial[rep] = v
                const tk = keyOf(trial)
                if (!usedComboKeys.has(tk)) { outC = trial; k = tk; break }
              }
            }
          }
          // si encore doublon, tenter un décalage différent
          if (usedComboKeys.has(k) && shift < 6) return build(shift + 1)
          usedComboKeys.add(k)
          return ordonnerParArrivee(outC.slice(0, 5), synthNumsAll, statsByDiscipline, discCourse, hip, statsByHippo)
        }
        return build(0)
      }
      comboKeys.forEach((k, i) => { outOrd[k] = pickCombo(i) })
      for (const k of Object.keys(outOrd)) {
        if (!/^(b1|n\d+)$/.test(k) && Array.isArray(outOrd[k]) && outOrd[k].every(v=>Number.isFinite(Number(v)))) {
          outOrd[k] = ordonnerParArrivee(outOrd[k].filter(n=>!manualIgnSet.has(Number(n))), synthNumsAll, statsByDiscipline, discCourse)
        }
      }
      setRealG(null)
      setGen(outOrd)
      const noteG = gagnants.length === 2 ? ` · gagnants ${gagnants[0]}·${gagnants[1]}` : ''
      setMaquetteNote((cotesJour ? `${TXT_GENERE} · base : marché × discipline (${Object.keys(cotesJour).length} cotes)` : TXT_GENERE) + noteG)
    } catch (e) {
      console.error(e)
      setMaquetteNote(TXT_ECHEC)
    } finally {
      setGenBusy(false)
    }
  }

  /* Deux lignes lues en colonnes : le haut porte la parité du P1,
   * le bas l'autre — dans l'ordre de la presse (les non-notés sont annexés
   * à la fin), la colonne k → P(2k-1) en haut, P(2k) en bas.
   * Aucun groupe G1..G5, aucun import des pages Quinté — identité bronzée. */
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
    for (let i = 0; i < Math.max(h.length, b.length); i++) {
      colonnes.push({ haut: h[i] || null, bas: b[i] || null })
    }
    return colonnes
  }, [data])

  /* Ceux que la presse n'a pas notés — annexés à la fin avec un « + » */
  const manquants = useMemo(
    () => (data?.ordre || []).filter((c) => !c.presse).map((c) => c.num),
    [data]
  )

  return (
    <>
      <Entete page="generateur" />

      <main
        style={{
          minHeight: 'calc(100vh - 68px)',
          padding: 'clamp(16px, 3vw, 26px) 16px clamp(20px, 5vw, 48px)',
          color: BRONZE.texte,
          background: 'radial-gradient(900px 480px at 12% 0%, rgba(255,215,0,.07) 0%, transparent 55%), #0a0803',
        }}
      >
        <div style={{ display: 'grid', gap: 16, width: '100%' }}>
          {/* Onglets */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[
              { id: 'generateur', lib: 'Générateur' },
              { id: 'archive', lib: 'Archive' },
              { id: 'stats', lib: 'Statistiques' },
            ].map((t) => {
              const actif = onglet === t.id
              return (
                <button key={t.id} type="button" onClick={() => setOnglet(t.id)}
                  style={{
                    padding: '8px 18px', borderRadius: 999, cursor: 'pointer',
                    border: '1px solid ' + (actif ? BRONZE.accent : BRONZE.bord),
                    background: actif ? 'linear-gradient(150deg, #f9e7a0, #ffd700 55%, #a8791a)' : 'rgba(255,215,0,.04)',
                    color: actif ? '#241a02' : BRONZE.accent, fontWeight: 800, fontSize: 12, letterSpacing: '.08em',
                  }}>{t.lib}</button>
              )
            })}
          </div>

          {onglet !== 'generateur' ? (
            <div className="gen-donnees-wrap" style={{ minWidth: 0, maxWidth: '100%' }}>
              <GenDonnees vue={onglet} />
            </div>
          ) : (
          <>

          {/* ── ligne 2 colonnes : la Synthèse + panneau de droite ─────────── */}
          <div className="generateur-row">
          <section style={{
            padding: 'clamp(14px, 2.5vw, 20px)',
            borderRadius: 18,
            border: '1px solid ' + BRONZE.bord,
            background: 'linear-gradient(165deg, rgba(28,22,10,.6) 0%, rgba(13,10,4,.85) 100%)',
            boxShadow: '0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,215,0,.15)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h2 style={{
                  margin: 0, fontSize: 15, letterSpacing: '.16em', color: BRONZE.accent,
                  fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800,
                }}>
                  LA TABLE DE LA SYNTHÈSE
                </h2>
                {data && (
                  <div style={{ marginTop: 4, fontSize: 11, color: BRONZE.muted }}>
                    Source : {data.source}
                    {' · '}{data.ordre.length} numéros
                    {data.discipline && <>{' · '} discipline : {data.discipline}</>}
                    {manquants.length > 0 && (
                      <div style={{ marginTop: 2, color: '#d8b86a' }}>
                        + {manquants.join(' · ')} — non cité par la presse, ajouté
                      </div>
                    )}
                    <div style={{ marginTop: 3, color: BRONZE.muted }}>
                      {TXT_CLIQUE_IGNORE}
                    </div>
                    {ignores.size > 0 && (
                      <div style={{ marginTop: 2, color: '#fda4af' }}>
                        Ignorés : {[...ignores].sort((a, b) => a - b).join(' - ')}
                      </div>
                    )}
                    {(data?.ordre?.length > 0) && (
                      <div style={{ marginTop: 6, padding: '6px 8px', borderRadius: 8, border: '1px solid rgba(251,113,133,.28)', background: 'rgba(127,29,29,.18)' }}>
                        <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.12em', color: '#fda4af', marginBottom: 4 }}>
                          Délaissés
                        </div>
                        <div style={{ marginTop: 2, fontSize: 14, color: '#fecdd3', fontWeight: 800, letterSpacing: '.04em' }}>
                          {exclusionsNums.join(' - ') || '—'}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: BRONZE.bronzeTxt }}>
                <span>Date</span>
                <input
                  type="date"
                  className="gen-date"
                  value={date}
                  onChange={(e) => changerDate(e.target.value)}
                  style={{
                    colorScheme: 'dark', background: 'rgba(255,215,0,.05)', color: '#ffe97a',
                    border: '1px solid rgba(218,165,32,.45)', borderRadius: 10, padding: '6px 10px', fontSize: 13,
                    fontFamily: 'ui-monospace, Consolas, monospace',
                  }}
                />
              </label>
            </div>

            {/* ── Filtre discipline ───────────────────────────────────── */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <span style={{ fontSize: 10, letterSpacing: '.16em', color: BRONZE.muted, fontWeight: 800 }}>
                DISCIPLINE
              </span>
              {[null, ...DISCIPLINES].map((d) => {
                const actif = discipline === d || (d === null && discipline === null)
                return (
                  <button
                    key={d || 'TOUS'}
                    type="button"
                    onClick={() => choisirDiscipline(d)}
                    aria-pressed={actif}
                    style={{
                      padding: '5px 14px', borderRadius: 999, cursor: 'pointer',
                      fontSize: 11.5, fontWeight: 800, letterSpacing: '.08em',
                      color: actif ? '#241a02' : '#d8b86a',
                      border: actif ? 'none' : '1px solid rgba(218,165,32,.4)',
                      background: actif ? 'linear-gradient(150deg, #ffe97a, #ffd700 55%, #b98410)' : 'rgba(255,215,0,.05)',
                      boxShadow: actif ? '0 3px 12px rgba(255,215,0,.3)' : 'none',
                    }}
                  >{d || 'TOUS'}</button>
                )
              })}
            </div>

            {!chargement && metaJour && (
              <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, border: '1px solid rgba(34,197,94,.35)', background: 'rgba(20,83,45,.18)' }}>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.14em', color: '#86efac', marginBottom: 6 }}>
                  RÉSULTAT OFFICIEL {arriveeJour ? '' : '(non disponible)'}
                </div>
                {metaJour.nom ? (
                  <div style={{ fontSize: 11, color: '#d1fae5', marginBottom: 6 }}>
                    {[metaJour.hippo, metaJour.race, metaJour.nom].filter(Boolean).join(' · ')}
                    {metaJour.discipline ? ` · ${metaJour.discipline}` : ''}
                    {metaJour.distance ? ` · ${metaJour.distance}m` : ''}
                    {metaJour.partants ? ` · ${metaJour.partants} partants` : ''}
                  </div>
                ) : null}
                {arriveeJour ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {arriveeJour.map((n, i) => {
                      const slot = (data?.ordre || []).find((c) => c.num === n)?.slot
                      return (
                        <div key={i} style={{ minWidth: 42, padding: '6px 8px', borderRadius: 10, textAlign: 'center', background: i === 0 ? 'rgba(250,204,21,.22)' : i < 3 ? 'rgba(34,197,94,.18)' : 'rgba(255,255,255,.06)', border: '1px solid ' + (i === 0 ? 'rgba(250,204,21,.55)' : i < 3 ? 'rgba(34,197,94,.45)' : 'rgba(255,255,255,.12)') }}>
                          <div style={{ fontSize: 9, color: '#bbf7d0', fontWeight: 800 }}>{i + 1}{i === 0 ? 'er' : 'e'}</div>
                          <div style={{ fontSize: 18, fontWeight: 900, color: i === 0 ? '#fde68a' : '#ecfdf5', lineHeight: 1.1 }}>{n}</div>
                          {slot ? <div style={{ fontSize: 9, color: '#86efac' }}>P{slot}</div> : null}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: '#bbf7d0' }}>Arrivée non disponible dans l archive.</div>
                )}
              </div>
            )}

            {chargement && (
              <div style={{ padding: '18px 4px', color: BRONZE.bronzeTxt, fontSize: 13 }}>{TXT_CHARGEMENT}</div>
            )}

            {!chargement && erreur && (
              <div style={{ marginTop: 12, padding: '14px 4px', borderRadius: 12, border: '1px solid rgba(244,63,94,.35)', color: '#fecaca', background: 'rgba(127,29,29,.18)', fontSize: 13 }}>
                {erreur}
              </div>
            )}

            {!chargement && !erreur && data && carnet && (
              <>
                {/* Deux lignes lues en colonnes — identité bronzée */}
                <div style={{ overflowX: 'auto', padding: '4px 2px 10px' }}>
                  <div className="gen-carnet" style={{ display: 'grid', gridTemplateColumns: `repeat(${carnet.length}, 84px)`, gap: 8, width: 'max-content' }}>
                    {carnet.map((col, i) => (
                      <div key={i} style={{ display: 'grid', gap: 8 }}>
                        {[col.haut, col.bas].map((c, k) => (
                          c ? (
                            <button
                              key={k}
                              type="button"
                              className="gen-carnet-cell"
                              aria-pressed={ignores.has(c.num)}
                              onClick={() => toggleIgnore(c.num)}
                              title={`P${c.slot} · N°${c.num}${ignores.has(c.num) ? ' — ignoré par le moteur' : (c.presse ? '' : ' · non cité par la presse')}${ignores.has(c.num) ? '' : ' — cliquer pour ignorer'}`}
                              style={{
                                position: 'relative', cursor: 'pointer', font: 'inherit',
                                display: 'grid', justifyItems: 'center', gap: 2,
                                padding: '7px 6px 8px', borderRadius: 10,
                                background: ignores.has(c.num)
                                  ? 'linear-gradient(160deg, rgba(127,29,29,.55) 0%, rgba(30,8,8,.6) 100%)'
                                  : BRONZE.carte,
                                border: ignores.has(c.num)
                                  ? '1.5px solid rgba(248,113,113,.75)'
                                  : (c.presse ? '1px solid rgba(218,165,32,.3)' : '1.5px dashed rgba(255,215,0,.6)'),
                                boxShadow: ignores.has(c.num)
                                  ? 'inset 0 0 18px rgba(248,113,113,.25), 0 3px 8px rgba(0,0,0,.5)'
                                  : 'inset 0 1px 0 rgba(255,215,0,.2), 0 3px 8px rgba(0,0,0,.5)',
                                opacity: ignores.has(c.num) ? 0.62 : 1,
                              }}
                            >
                              <span style={{ fontSize: 8, color: ignores.has(c.num) ? '#fca5a5' : BRONZE.muted, letterSpacing: '.18em', fontWeight: 800 }}>
                                P{c.slot}
                              </span>
                              <span style={{
                                fontSize: 23, lineHeight: 1.1, fontWeight: 800,
                                fontFamily: 'Georgia, "Times New Roman", serif',
                                color: ignores.has(c.num) ? '#fda4af' : '#ffd766',
                                textDecoration: ignores.has(c.num) ? 'line-through' : 'none',
                                textShadow: ignores.has(c.num) ? 'none' : '0 0 12px rgba(255,215,0,.3)',
                              }}>{c.num}</span>
                              {!c.presse && (
                                <span style={{ position: 'absolute', top: 3, right: 5, fontSize: 11, fontWeight: 800, color: '#ffe97a', textShadow: '0 0 8px rgba(255,215,0,.6)' }}>+</span>
                              )}
                            </button>
                          ) : (
                            <div key={k} style={{ height: 64 }} />
                          )
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
                {/* Copie du ticket archivé (8 chevaux) sous la Synthèse */}
                {(() => {
                  const t8 = ticketArchive53(metaJour, statsByDiscipline, statsByHippo)
                  if (!t8.length) return null
                  return (
                    <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, border: '1px solid ' + BRONZE.bord, background: BRONZE.carte }}>
                      <span style={{ display: 'block', fontSize: 10, letterSpacing: '.14em', color: BRONZE.muted, fontWeight: 800, textTransform: 'uppercase' }}>
                        Ticket archivé · copie (8 chevaux · DNA hippodrome)
                      </span>
                      <div style={{ marginTop: 4, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 16, fontWeight: 800, color: '#ffd766', letterSpacing: '.04em' }}>
                        {t8.join(' · ')}
                      </div>
                    </div>
                  )
                })()}
              </>
            )}
          </section>

          {/* ── PANNEAU DE DROITE — LE GAGNANT + BASE TRIO SYSTÈME ───────── */}
          <section className="gen-panneau" style={{
            padding: 'clamp(12px, 2vw, 16px)',
            borderRadius: 18,
            border: '1px solid ' + BRONZE.bord,
            background: 'linear-gradient(165deg, rgba(28,22,10,.6) 0%, rgba(13,10,4,.85) 100%)',
            boxShadow: '0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,215,0,.15)',
            display: 'grid', gap: 10, alignContent: 'start',
          }}>
            {/* LE GAGNANT — en-tête + 2 choix */}
            <span style={{
              display: 'block', padding: '6px 10px', textAlign: 'center',
              border: '1.5px solid #d8b86a', borderRadius: 6,
              color: '#ffe97a', background: 'rgba(255,215,0,.05)',
              fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800,
              letterSpacing: '.2em', fontSize: 10, textIndent: '.2em', whiteSpace: 'nowrap',
            }}>LE GAGNANT</span>
            {[{ txt: '1ER CHOIX', val: realG?.g1 ?? predictions?.gagnant1 }, { txt: '2ÈME CHOIX', val: realG?.g2 ?? predictions?.gagnant2 }].map(({ txt, val }) => (
              <div key={txt} style={{ display: 'grid', gridTemplateColumns: '1fr 52px', gap: 6, alignItems: 'center' }}>
                <div style={{
                  padding: '0 10px', height: 44, display: 'flex', alignItems: 'center',
                  border: '1.5px solid rgba(218,165,32,.4)', borderRadius: 8,
                  background: 'rgba(255,215,0,.05)',
                  color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif',
                  fontWeight: 800, fontSize: 10, letterSpacing: '.12em', whiteSpace: 'nowrap',
                }}>{txt}</div>
                <div style={{
                  width: 52, height: 44, borderRadius: 8,
                  border: '1.5px solid rgba(255,215,0,.6)',
                  background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #5a4410 0%, #3d2c06 100%)',
                  boxShadow: 'inset 0 1px 0 rgba(255,215,0,.35), 0 3px 8px rgba(0,0,0,.45)',
                  display: 'grid', placeItems: 'center',
                  color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 20,
                }}>{Number.isFinite(val) ? val : '?'}</div>
              </div>
            ))}

            {/* BASE TRIO SYSTÈME — en-tête + 1 seul trio (3 places) */}
            <span style={{
              display: 'block', padding: '6px 10px', textAlign: 'center', marginTop: 6,
              border: '1.5px solid #d8b86a', borderRadius: 6,
              color: '#ffe97a', background: 'rgba(255,215,0,.05)',
              fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800,
              letterSpacing: '.2em', fontSize: 10, textIndent: '.2em', whiteSpace: 'nowrap',
            }}>BASE TRIO SYSTÈME</span>
            {[gen?.trio1 || predictions?.trio1].map((trio, i) => (
              <div key={i}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 52px)', gap: 4, fontSize: 8, fontWeight: 800, letterSpacing: '.08em', color: '#a89468' }}>
                  <div style={{ textAlign: 'center' }}>1ER</div>
                  <div style={{ textAlign: 'center' }}>2ÈME</div>
                  <div style={{ textAlign: 'center' }}>3ÈME</div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 52px)', gap: 4, marginTop: 3 }}>
                  {[0, 1, 2].map((pos) => (
                    <div key={pos} style={{
                      width: 52, height: 44, display: 'grid', placeItems: 'center',
                      borderRadius: 8, border: '1.5px solid rgba(255,215,0,.55)',
                      background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #5a4410 0%, #3d2c06 100%)',
                      boxShadow: 'inset 0 1px 0 rgba(255,215,0,.35), 0 3px 8px rgba(0,0,0,.45)',
                      color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 20,
                    }}>{trio && Number.isFinite(trio[pos]) ? trio[pos] : '?'}</div>
                  ))}
                </div>
              </div>
            ))}
          </section>
          </div>{/* fin .generateur-row */}

          {/* ── colonne de gauche : BASE QUINTE + COMBINISON + en construction ── */}
          <div style={{ maxWidth: 720, margin: 0, marginRight: 'auto', display: 'grid', gap: 16 }}>
          {/* ── BASE QUINTE + COMBINISON — le moteur réel ──────────────── */}
          <section style={{
            padding: 'clamp(16px, 3vw, 24px)',
            borderRadius: 18,
            border: '1px solid rgba(218,165,32,.45)',
            background: 'linear-gradient(165deg, rgba(38,29,8,.72) 0%, rgba(16,12,4,.94) 100%)',
            boxShadow: '0 16px 44px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,215,0,.22)',
          }}>
            {/* En-tête + bouton Générer */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center',
                padding: '7px 18px', borderRadius: 8,
                border: '1.5px solid #d8b86a', color: '#ffe97a',
                fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 900,
                letterSpacing: '.3em', fontSize: 14, textIndent: '.3em',
                boxShadow: 'inset 0 0 14px rgba(255,215,0,.18), 0 2px 8px rgba(0,0,0,.4)',
                background: 'rgba(255,215,0,.05)',
              }}>BASE QUINTE</span>
              <button
                type="button"
                onClick={lancerGeneration}
                disabled={genBusy}
                style={{
                  padding: '10px 22px', borderRadius: 10, cursor: genBusy ? 'default' : 'pointer',
                  border: 'none', color: '#241a02',
                  fontFamily: 'Inter, system-ui, sans-serif', fontWeight: 900,
                  letterSpacing: '.22em', fontSize: 13, textIndent: '.22em',
                  background: genBusy ? 'rgba(255,215,0,.35)' : 'linear-gradient(160deg, #fff3b0 0%, #ffd700 42%, #b98410 100%)',
                  boxShadow: genBusy ? 'none' : '0 6px 18px rgba(255,215,0,.32), inset 0 1px 1px rgba(255,255,255,.75)',
                }}
              >{genBusy ? 'GENERATION…' : 'GENERER'}</button>
            </div>
            {maquetteNote && (
              <p style={{ margin: '10px 2px 0', fontSize: 11.5, color: '#d8b86a' }}>{maquetteNote}</p>
            )}

            {/* Lignes BASE QUINTE + COMBINISON QUINTE — 5 gauche + R + moteur (8) · ou 5 cases pures (5) */}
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
                  <div key={i} style={{
                    position: 'relative', width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10,
                    border: plein ? '1px solid rgba(255,215,0,.5)' : '1.5px dashed rgba(218,165,32,.4)',
                    background: plein
                      ? 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.14), transparent 60%), linear-gradient(160deg, #3a2e0c 0%, #241a06 100%)'
                      : 'rgba(255,255,255,.03)',
                    boxShadow: plein ? 'inset 0 1px 0 rgba(255,215,0,.25), 0 3px 8px rgba(0,0,0,.45)' : 'none',
                  }}>
                    <input
                      type="text" inputMode="numeric" maxLength={2} value={d}
                      onChange={(e) => setDigit(e, id, i)}
                      placeholder="X"
                      aria-label={`Case ${i + 1}`}
                      style={{
                        width: '100%', height: '100%', textAlign: 'center', background: 'transparent', border: 'none', outline: 'none',
                        color: plein ? '#ffd766' : '#6f5f2e',
                        fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21,
                        caretColor: '#ffd766',
                      }}
                    />
                    {plein && (
                      <button type="button" onClick={() => supprimerDigit(id, i)} title="Supprimer"
                        style={{ position: 'absolute', top: -7, right: -7, width: 22, height: 22, borderRadius: '50%', border: '1px solid rgba(248,113,113,.6)', background: '#3a0a0a', color: '#fda4af', fontSize: 13, cursor: 'pointer' }}>×</button>
                    )}
                  </div>
                )
              }
              const EngineCell = (n, i) => (
                <div key={i} style={{ width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: '1.5px solid rgba(255,215,0,.7)', background: 'radial-gradient(circle at 35% 30%, rgba(255,255,255,.22), transparent 55%), linear-gradient(160deg, #5a4410 0%, #3d2c06 100%)', boxShadow: 'inset 0 1px 0 rgba(255,215,0,.4), 0 3px 10px rgba(0,0,0,.5), 0 0 14px rgba(255,215,0,.18)', color: '#ffe97a', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21 }}>{n}</div>
              )
              const EmptyCell = (i) => (
                <div key={i} style={{ width: 52, height: 48, display: 'grid', placeItems: 'center', borderRadius: 10, border: '1.5px dashed rgba(218,165,32,.35)', color: '#6f5f2e', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 21 }}>?</div>
              )
              const RCircle = () => (
                <span title="R — option aléatoire"
                  style={{ width: 34, height: 34, borderRadius: '50%', display: 'inline-grid', placeItems: 'center', border: '1.5px solid rgba(218,165,32,.6)', color: '#d8b86a', background: 'rgba(255,215,0,.05)', fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 800, fontSize: 15, flex: '0 0 auto' }}>R</span>
              )
              return (
                <div key={id} style={{ marginTop: 14, borderTop: '1px solid rgba(218,165,32,.14)', paddingTop: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <span style={{ fontSize: 9, letterSpacing: '.2em', color: '#a89468', fontWeight: 800 }}>{label}</span>
                    <span style={{ fontSize: 9, color: '#6f5f2e' }}>({cible} cases)</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {/* Lignes 1–4 : 5 cases gauche + R + cases moteur */}
                    {base && (
                      <>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {Array.from({ length: 5 }).map((_, i) => TypedCell((nums[id] || [])[i] ?? '', i))}
                        </div>
                        <RCircle />
                      </>
                    )}
                    {/* Toutes les lignes : `cible` cases (« ? » tant que le moteur n'a pas généré) */}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {picks
                        ? [
                            ...picks.map((n, i) => EngineCell(n, i)),
                            ...Array.from({ length: Math.max(0, engineCount - picks.length) }, (_, i) => EmptyCell(picks.length + i)),
                          ]
                        : Array.from({ length: engineCount }).map((_, i) => EmptyCell(i))}
                    </div>
                  </div>
                </div>
              )
            })}
          </section>

          {/* ── En construction — jusqu'à ce que la fonction de la page soit fixée */}
          <section style={{
            padding: 'clamp(16px, 3vw, 26px)',
            borderRadius: 18,
            border: '1px dashed rgba(218,165,32,.4)',
            background: 'rgba(255,215,0,.04)',
            display: 'grid', gap: 10, justifyItems: 'center', textAlign: 'center',
          }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              padding: '5px 14px', borderRadius: 999, fontSize: 11.5, fontWeight: 800, letterSpacing: '.14em',
              color: '#241a02', background: 'linear-gradient(150deg, #f9e7a0, #ffd700 55%, #a8791a)',
            }}>
              <i className="bi bi-hourglass-split" aria-hidden="true" />
              EN CONSTRUCTION
            </div>
            <p style={{ margin: 0, maxWidth: 560, color: BRONZE.bronzeTxt, fontSize: 13.5, lineHeight: 1.8 }}>
              La page est prête — son contenu se définit ici, ensemble.
            </p>
          </section>
          </div>{/* fin de la colonne de gauche */}

          </>
          )}
        </div>
      </main>
    </>
  )
}
