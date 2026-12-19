/* =============================================================================
 * backend/DNA/donnees.js â€” LES DONNÃ‰ES DE LA PAGE Â« DNA COURSE Â» (23/10/2026)
 *
 * â›” CE FICHIER TOURNE DANS LE NAVIGATEUR. Aucun import `node:*`.
 *
 * POURQUOI IL EXISTE
 *   La page DNA COURSE (frontend/DNA/DnaCourse.jsx) est l'Ã©cran du moteur
 *   RACE_DNA_ENGINE, repris tel quel. Dans l'application autonome il lisait
 *   deux routes d'un serveur Flask (`/api/programme`, `/api/race`). Ici, il
 *   n'y a plus de serveur Ã  cÃ´tÃ© : la page est une page du site, comme
 *   Analyse course ou QuintÃ© â€” elle prend donc SES donnÃ©es lÃ  oÃ¹ le site les
 *   prend dÃ©jÃ .
 *
 * LES TROIS LECTURES
 *
 *   fetchMeetings(date)               â†’ le programme du jour
 *       `backend/ANALYSE/programme.js` (le programme PMU, le mÃªme que la page
 *       Â« Analyse course Â») + `backend/ANALYSE/paris.js` (les pastilles des
 *       paris). On ne rÃ©invente ni la liste, ni les numÃ©ros de rÃ©union : R1,
 *       R2â€¦ sont ceux du PMU.
 *       âš  23/10/2026 â€” ET LA RÃ‰UNION DU MAROC, EN DERNIER : le programme PMU
 *       ne contient AUCUNE course marocaine, si bien que Casablanca avait
 *       disparu de la page. `backend/DNA/morocco.js` lit la SOREC
 *       (`e-sorec.ma`) et rend la rÃ©union dans la mÃªme forme, avec
 *       `num = 100 + index` et `country: 'MA'` â€” l'Ã©cran affiche Â« MA Â».
 *
 *   fetchRace(date, rnum, cnum)       â†’ les partants + la cote
 *       PMU : `backend/ANALYSE/parisTurf.js` (`partantsDeCourse`), la mÃªme
 *       source que la fiche d'un cheval dans Â« Analyse course Â».
 *       Maroc (rnum â‰¥ 100) : `courseSorec` de `morocco.js` â€” la SOREC donne
 *       cote, ouverture, corde, musique et arrivÃ©e.
 *
 *   extractDnaCourse(participants, â€¦) â†’ LE MOTEUR
 *       `POST /api/dna` : la route du site (middleware Vite en local, fonction
 *       Vercel en ligne) qui relaie au moteur RACE_DNA_ENGINE.
 *
 * âš  CE QUE LE MOTEUR LIT VRAIMENT DANS UN PARTANT
 *   `num`, `horse` (le nom, pour retrouver le cheval dans l'archive), `cote`.
 *   Le reste (Ã¢ge, poids, corde) est passÃ© quand on l'a â€” jamais inventÃ©.
 * ========================================================================== */

import { programmePmu } from '../../backend/ANALYSE/programme.js'
import { partantsDeCourse } from '../../backend/ANALYSE/parisTurf.js'
import { parisDuJour, parisDe, partantsCasacourses } from '../../backend/ANALYSE/paris.js'
import { programmeSorec, courseSorec, MAROC_OFFSET } from './morocco.js'

/* La course telle qu'on l'a lue, pour que `fetchRace` retrouve son identifiant
 * chez la source de chevaux. ClÃ© : Â« 2026-10-23|R1|C3 Â». */
const COURSES = new Map()

/* ------------------------------------------------------------- discipline -- */

/* Le moteur range l'archive en quatre familles (store.disc_set) : ATTELE,
 * MONTE, PLAT, HAIE, STEEPLE, CROSS. Le programme, lui, Ã©crit Â« AttelÃ© Â»,
 * Â« Plat Â», Â« Haies Â»â€¦ On traduit, sans jamais deviner. */
function disciplineCode(brut) {
  const d = String(brut || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
  if (/ATTEL|TROT/.test(d)) return 'ATTELE'
  if (/MONTE/.test(d)) return 'MONTE'
  if (/PLAT|GALOP/.test(d)) return 'PLAT'
  if (/STEEP/.test(d)) return 'STEEPLE'
  if (/HAIE/.test(d)) return 'HAIE'
  if (/CROSS/.test(d)) return 'CROSS'
  return d
}

/* ---------------------------------------------------------------- l'heure -- */

/** Le dÃ©calage (ms) d'un fuseau Ã  un instant donnÃ© â€” DST compris. */
function decalage(tz, instantMs) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  const p = Object.fromEntries(dtf.formatToParts(new Date(instantMs)).map((x) => [x.type, x.value]))
  const commeUtc = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second)
  return commeUtc - instantMs
}

/**
 * Â« 2026-10-23 Â» + Â« 18:23 Â» (heure locale de la rÃ©union) â†’ l'instant en ms.
 * Le Maroc vit Ã  Africa/Casablanca, la France Ã  Europe/Paris : on ne mÃ©lange
 * pas les deux (c'est l'erreur qui dÃ©calait les rÃ©unions marocaines d'une heure).
 */
function instant(date, heure, pays) {
  const m = /(\d{1,2})\s*[:hH]\s*(\d{2})/.exec(String(heure || ''))
  if (!m || !date) return null
  const [a, mo, j] = String(date).split('-').map(Number)
  if (!a || !mo || !j) return null
  const tz = String(pays || '').toUpperCase() === 'MA' ? 'Africa/Casablanca' : 'Europe/Paris'
  const naif = Date.UTC(a, mo - 1, j, +m[1], +m[2])
  /* deux passes : le dÃ©calage peut changer Ã  la seconde prÃ¨s (passage DST) */
  let ms = naif - decalage(tz, naif)
  ms = naif - decalage(tz, ms)
  return Number.isFinite(ms) ? ms : null
}

/* ------------------------------------------------------------- programme -- */

/**
 * Le programme du jour, dans la forme que lit l'Ã©cran DNA.
 * â†’ { meetings: [{ num, hippodrome, country, sorec, courses: [course] }] }
 *
 * `num` est le numÃ©ro de RÃ‰UNION DU PMU (1, 2, 3â€¦). Aucun regroupement
 * inventÃ© : une rÃ©union du programme = une boÃ®te Ã  l'Ã©cran.
 */
export async function fetchMeetings(date) {
  if (!date) return { meetings: [] }

  const [prog, paris, maroc] = await Promise.all([
    programmePmu(date),
    parisDuJour(date).catch(() => ({})),
    programmeSorec(date).catch(() => []),
  ])

  const meetings = (prog?.reunions || []).map((m) => {
    const pays = String(m.pays || '').toUpperCase()
    const num = Number(m.reunion ?? m.pmu ?? 0) || 0
    const courses = (m.courses || []).map((c) => {
      const heure = c.heureTf || c.tf?.heure || c.heure || ''
      const pastilles = parisDe(paris, { reunion: num, num: c.num })
      const course = {
        id: c.id || null,
        num: c.num,
        nom: c.nom || '',
        libelle: c.libelle || c.nom || '',
        discipline: disciplineCode(c.discipline || c.specialite),
        specialite: c.specialite || '',
        distance: c.distance || null,
        surface: c.surface || '',
        terrain: c.terrain || '',
        runners: c.nbPartants || null,
        heure,
        time: instant(date, heure, pays),
        types_pari: pastilles,
        quinte: pastilles.includes('quinte'),
      }
      COURSES.set(`${date}|${num}|${c.num}`, { ...course, reunion: num, pays, hippodrome: m.hippodrome || '' })
      return course
    })
    return {
      num,
      hippodrome: m.hippodrome || m.nom || '',
      country: pays,
      sorec: pays === 'MA' ? 'SOREC' : undefined,
      courses,
    }
  })

  /* LE MAROC â€” en dernier, comme dans la copie autonome. `num` vaut dÃ©jÃ 
   * 100 + index (aucune collision avec R1..Rn du PMU) et `country` vaut 'MA'.
   * On enregistre ses courses pour que `fetchRace` retrouve le `sorecId`. */
  for (const m of maroc) {
    for (const c of m.courses || []) {
      COURSES.set(`${date}|${m.num}|${c.num}`, {
        ...c, reunion: m.num, pays: 'MA', hippodrome: m.hippodrome || '',
      })
    }
  }

  // â­ 07/11/2026 â€” Inclure les rÃ©unions internationales SOREC aussi.
  // `maroc` contient maintenant TOUTES les rÃ©unions SOREC (MA + international).
  // On fusionne avec les rÃ©unions PMU, en Ã©vitant les doublons (mÃªme num).
  const numsPmu = new Set(meetings.map((m) => m.num))
  const marocFiltres = maroc.filter((m) => !numsPmu.has(m.num))
  return {
    meetings: [...meetings.filter((m) => m.num > 0 && m.courses.length), ...marocFiltres],
  }
}

/* ---------------------------------------------------------------- partants -- */

/**
 * Une course et ses partants.
 * â†’ { course, participants: [{ num, horse, cote, age, poids, corde }] }
 *
 * âš  Les partants ne sont publiÃ©s par la source de chevaux que pour les courses
 *   qu'elle connaÃ®t (elle donne alors son `id`). Une course du programme PMU
 *   qu'elle ignore n'a pas de partants : on le dit, on n'invente rien.
 */
export async function fetchRace(date, rnum, cnum) {
  const cle = `${date}|${Number(rnum)}|${Number(cnum)}`
  const course = COURSES.get(cle)
  if (!course) throw new Error("Course inconnue â€” rechargez le programme de cette date.")

  /* LE MAROC (rnum â‰¥ 100) : la SOREC donne tout elle-mÃªme â€” cote, ouverture,
   * corde, musique, arrivÃ©e. Aucun croisement avec la source franÃ§aise. */
  if (Number(rnum) >= MAROC_OFFSET) {
    const data = await courseSorec(date, Number(rnum), Number(cnum))
    if (!data || !(data.participants || []).length) {
      throw new Error(
        "La SOREC ne publie pas encore les partants de cette course marocaine. " +
        'Le programme, lui, est complet.'
      )
    }
    return { course: { ...course, ...data.course }, participants: data.participants }
  }

  /* â­ 25/10/2026 â€” LA SOURCE DE CHEVAUX NE PUBLIE PAS TOUTES LES COURSES.
   *
   *  Elle donne son `id` pour celles qu'elle connaÃ®t ; les autres n'avaient
   *  aucun partant et la page s'arrÃªtait sur un message. Or ce ne sont pas
   *  des Â« rÃ©unions Ã©trangÃ¨res Â» : le 25/10, Agen la Garenne R9 (7 courses),
   *  Saint Galmier R11 (9), Chatelaillon R14 (7) et Vire R7 le 26/10 (8) â€”
   *  des rÃ©unions FRANÃ‡AISES entiÃ¨res â€” tombaient dans ce trou.
   *
   *  casacourses, dÃ©jÃ  lu pour les pastilles, les a avec leur cote. On le
   *  tente AVANT de renoncer, et on le DIT (`sourcePartants`) pour que
   *  l'Ã©cran ne fasse pas passer cette source pour la source habituelle. */
  if (!course.id) {
    const secours = await partantsCasacourses(date, Number(rnum), Number(cnum))
    if (secours.length) {
      return {
        course: { ...course, runners: secours.length, sourcePartants: 'casacourses' },
        participants: secours,
      }
    }
    throw new Error(
      'Les partants de cette course ne sont publiÃ©s par aucune des deux sources ' +
      '(source de chevaux et casacourses). Le programme, lui, est complet.'
    )
  }

  const rows = await partantsDeCourse(course.id, course)
  const participants = (rows || [])
    .filter((p) => p && p.num != null)
    .map((p) => ({
      num: p.num,
      horse: p.nom || '',
      cote: p.cote != null ? p.cote : null,
      age: p.age != null ? p.age : null,
      poids: p.poids != null ? p.poids : null,
      corde: p.corde != null ? p.corde : null,
      jockey: p.jockey || '',
      entraineur: p.entraineur || '',
      nonPartant: false,
    }))
    .sort((a, b) => a.num - b.num)

  return { course, participants }
}

/* ---------------------------------------------------------------- arrivée -- */

function _normTxt(s) { return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, '') }

/** Meilleur effort: récupérer l'arrivée d'une course sauvegardée. */
export async function fetchArriveeCourse(date, rnum, cnum) {
  // Maroc (SOREC)
  if (Number(rnum) >= MAROC_OFFSET) {
    const data = await courseSorec(date, Number(rnum), Number(cnum)).catch(() => null)
    const parts = data?.participants || []
    const arr = parts
      .filter((p) => Number.isFinite(Number(p.finishorder)) && Number(p.finishorder) > 0)
      .sort((a, b) => Number(a.finishorder) - Number(b.finishorder))
      .map((p) => Number(p.num))
      .filter((n) => Number.isFinite(n) && n > 0)
    return arr.length ? arr : null
  }

  // Casacourses (FR / autres)
  try {
    const prog = await fetch(`https://pro.casacourses.com/api/programme?date=${date}`, { headers: { Accept: 'application/json' } }).then((r) => r.ok ? r.json() : null)
    const meetings = prog?.meetings || []
    let target = null
    outer: for (const m of meetings) {
      for (const r of (m.races || [])) {
        const parNum = Number(r.pmu_reunion) === Number(rnum) && Number(r.pmu_course) === Number(cnum)
        const parCode = String(m.reunion_code || '') === 'R' + Number(rnum) && String(r.code || '') === 'C' + Number(cnum)
        if (parNum || parCode) { target = r; break outer }
      }
    }
    if (!target?.id) return null
    const det = await fetch(`https://pro.casacourses.com/api/race/${target.id}?date=${date}`, { headers: { Accept: 'application/json' } }).then((r) => r.ok ? r.json() : null)
    const runners = det?.runners || []
    // formats possibles: finish_order / finish / arrivee
    let arr = runners
      .map((x) => ({ num: Number(x.number), pos: Number(x.finish_order ?? x.finish ?? x.rank ?? x.position ?? NaN) }))
      .filter((x) => Number.isFinite(x.num) && Number.isFinite(x.pos) && x.pos > 0 && x.pos < 99)
      .sort((a, b) => a.pos - b.pos)
      .map((x) => x.num)
    if (!arr.length && Array.isArray(det?.arrivee)) arr = det.arrivee.map(Number).filter((n) => Number.isFinite(n) && n > 0)
    if (!arr.length && typeof det?.arrivee === 'string') arr = det.arrivee.split(/[^0-9]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0)
    // dernier recours: champ texte
    if (!arr.length) {
      for (const x of runners) {
        const s = String(x.finish_order || '')
        const m = s.match(/^(\d+)$/)
        if (m) { /* handled above */ }
      }
    }
    return arr.length ? arr : null
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ moteur -- */

/**
 * LE MOTEUR DNA COURSE â€” `POST /api/dna`.
 *
 * Le corps est exactement celui que le moteur attend (il l'Ã©tait dÃ©jÃ  dans
 * l'application autonome) : `{ participants, hippodrome, disc, distance,
 * surface, date, runners, config }`. Le dÃ©lai est large : le premier appel
 * aprÃ¨s un dÃ©marrage Ã  froid ouvre l'archive (86 886 courses) et peut prendre
 * une minute.
 */
export async function extractDnaCourse(participants, options = {}, timeout = 150000) {
  const ctrl = new AbortController()
  const minuteur = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch('/api/dna', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participants, ...options }),
      signal: ctrl.signal,
    })
    const corps = await res.json().catch(() => ({}))
    if (!res.ok) {
      const e = new Error(
        corps.error
          ? `${corps.error}${corps.detail ? ` â€” ${corps.detail}` : ''}`
          : `Moteur DNA : erreur ${res.status}`
      )
      e.status = res.status
      throw e
    }
    return corps
  } finally {
    clearTimeout(minuteur)
  }
}


