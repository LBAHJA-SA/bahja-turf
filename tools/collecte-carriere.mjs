/* =============================================================================
 * tools/collecte-carriere.mjs — LE COLLECTEUR QUOTIDIEN DE CARRIÈRE
 *
 *   node tools\collecte-carriere.mjs [date]          (défaut : aujourd'hui)
 *
 * Contrat demandé par l'utilisateur (04/11/2026) :
 *   pour CHAQUE cheval de CHAQUE course du jour, conserver UNE CAPTURE par passage
 *   avec : gain · valeur · poids · corde · nombre de victoires
 *   + date & heure de capture · identifiant de course · n° du cheval
 *   + SOURCE de chaque valeur · STATUT DE DISPONIBILITÉ de chaque valeur.
 *
 * Intégrité temporelle :
 *   - le fichier est en JSONL APPEND-ONLY : jamais réécrit, jamais écrasé ;
 *   - chaque ligne porte `captureAt` (horodatage), `heureDepart` et `avantCourse` ;
 *   - une ligne prise AVANT le départ n'est JAMAIS modifiée après la course ;
 *   - les recaptures successives (08:45 / 20:30) créent donc des lignes SÉPARÉES :
 *     c'est voulu — l'historique pré-course est la donnée la plus précieuse.
 *
 * Sources :
 *   ① PMU  online.turfinfo.api.pmu.fr/rest/client/61/programme/{DDMMYYYY}/R{r}/C{c}/participants
 *        → gain (gainsParticipant.gainsCarrière), corde (placeCorde),
 *          nombreVictoires, nombreCourses
 *   ② Equidia  data/reu/{date}_R{r}_C{c}_{PAYS}.json
 *        (produits par tools/archive-reu.mjs, lancé par le cycle quotidien)
 *        → valeur (r.valeur), poids (r.pds_calc_hand_partant | pds_cond_monte_partant | poids)
 *   Si Equidia n'est pas encore passé : valeur/poids → dispo=false, jamais inventés.
 *
 * Sortie : data/collecte-carriere.jsonl   (append seul, 1 ligne = 1 cheval)
 *          data/collecte-carriere-status.json  (résumé du dernier passage)
 * ============================================================================= */
import fs from 'node:fs'
import path from 'node:path'

const DATA = path.resolve('data')
const F_JSONL = path.join(DATA, 'collecte-carriere.jsonl')
const F_STATUS = path.join(DATA, 'collecte-carriere-status.json')
const REU = path.join(DATA, 'reu')

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const PMU = 'https://online.turfinfo.api.pmu.fr/rest/client/61/programme'
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => { console.log('  ' + a.join(' ')) }
const jj = (iso) => { const [y, m, d] = String(iso).split('-'); return `${d}${m}${y}` }

async function pmuJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  if (!r.ok) throw new Error('HTTP ' + r.status)
  return r.json()
}

const lireJSONS = (dossier) => { try { return fs.readdirSync(dossier).filter((f) => f.endsWith('.json')) } catch { return [] } }

/** ③ Equidia : valeur/poids par course+partant depuis le détail archivé.
 *  Le suffixe pays n'est pas garanti (FRANCE / FRA / …) : on cherche par motif. */
function detailEquidia(date, rNum, cNum) {
  let fichiers = []
  try { fichiers = fs.readdirSync(REU) } catch { return null }
  const prefixe = `${date}_R${rNum}_C${cNum}_`
  for (const f of fichiers) {
    if (!f.startsWith(prefixe) || !f.endsWith('.json')) continue
    try { return JSON.parse(fs.readFileSync(path.join(REU, f), 'utf8')) } catch { return null }
  }
  return null
}

/** Construit la ligne d'un partant. Aucune valeur n'est devinée :
 *  chaque champ porte `{ v, dispo, src }`. */
function lignePartant(nowIso, date, rNum, cNum, re, part, atStart, eq) {
  const numeroREunion = Number(rNum)
  const numOrdre = Number(cNum)
  const heureDepart = atStart ? new Date(atStart).toISOString() : null
  const avantCourse = atStart ? (Date.now() < atStart) : null
  const num = Number(part.numPmu ?? part.number ?? part.num)
  const champ = (v) => v == null ? { v: null, dispo: false, src: null } : { v, dispo: true, src: 'PMU' }

  /* Equidia : valeur & poids */
  let valeur = { v: null, dispo: false, src: null }
  let poids = { v: null, dispo: false, src: null }
  if (eq) {
    const runner = (eq.participants || eq.partants || eq.runners || eq.race?.participants || [])
      .find((x) => Number(x.num_partant ?? x.numero ?? x.num) === num)
    if (runner) {
      const v = runner.valeur ?? runner.value ?? null
      const p = runner.poids ?? runner.pds_calc_hand_partant ?? runner.pds_cond_monte_partant ?? runner.weight ?? null
      valeur = v == null ? valeur : { v: Number(v), dispo: true, src: 'Equidia' }
      poids = p == null ? poids : { v: Number(p), dispo: true, src: 'Equidia' }
    }
  }
  const gain = part.gainsParticipant?.gainsCarriere ?? null
  return {
    captureAt: nowIso,
    avantCourse,
    date,
    raceId: `${date}|${numeroREunion}|${numOrdre}`,
    reunion: numeroREunion,
    course: numOrdre,
    hippo: re?.hippodrome?.code || re?.hippodrome?.libelleCourt || '',
    discipline: re?.courses?.[numOrdre - 1]?.discipline || null,
    pays: re?.pays?.code || '',
    heureDepart,
    num,
    cheval: part.nom || '',
    statut: part.statut || null,
    corde: champ(part.placeCorde ?? null),
    gain: gain == null ? { v: null, dispo: false, src: null } : { v: Number(gain), dispo: true, src: 'PMU' },
    valeur,
    poids,
    victoires: champ(part.nombreVictoires ?? null),
    courses: champ(part.nombreCourses ?? null),
    sourcePrincipale: 'PMU',
  }
}

async function main() {
  const date = process.argv[2] || new Date().toISOString().slice(0, 10)
  const nowIso = new Date().toISOString()
  const records = []
  const bilan = { date, captureAt: nowIso, courses: 0, partants: 0, pmu: 0, equidia: 0, equidiaAbsent: 0, avantCourse: 0, apresCourse: 0, erreurs: [] }

  let programme
  try { programme = await pmuJSON(`${PMU}/${jj(date)}`) } catch (e) {
    bilan.erreurs.push('programme: ' + e.message)
    fs.writeFileSync(F_STATUS, JSON.stringify(bilan, null, 1))
    console.log('  collecte ' + date + ' : programme PMU indisponible (' + e.message + ') — rien écrit')
    return
  }

  for (const re of programme?.programme?.reunions || []) {
    for (const c of re.courses || []) {
      if (!c?.numOrdre && c?.numOrdre !== 0) continue
      const detail = {
        heureDepart: c.heureDepart || null,
        discipline: c.discipline || c.specialite || null,
        distance: c.distance || null,
      }
      const rNum = re.numExterne ?? re.numOffici
      const cNum = c.numOrdre
      let participants = []
      try {
        const j = await pmuJSON(`${PMU}/${jj(date)}/R${rNum}/C${cNum}/participants`)
        participants = j?.participants || []
        bilan.pmu++
      } catch (e) {
        bilan.erreurs.push(`R${rNum}C${cNum}: ` + e.message)
        continue
      }
      const eq = detailEquidia(date, rNum, cNum)
      if (eq) bilan.equidia++
      else bilan.equidiaAbsent++
      bilan.courses++
      for (const part of participants) {
        const rec = lignePartant(nowIso, date, rNum, cNum, { ...re, courses: [{ ...c, ...detail }] }, part, detail.heureDepart, eq)
        records.push(rec)
        bilan.partants++
        if (rec.avantCourse === true) bilan.avantCourse++
        else if (rec.avantCourse === false) bilan.apresCourse++
      }
      await pause(120) // courtoisie : pas plus de ~10 requêtes / seconde
    }
  }

  if (records.length) {
    fs.appendFileSync(F_JSONL, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
  }
  fs.writeFileSync(F_STATUS, JSON.stringify(bilan, null, 1))
  log(`collecte ${date} : ${bilan.courses} courses · ${bilan.partants} partants · Equidia ${bilan.equidia}/${bilan.courses} · avantCourse ${bilan.avantCourse} · aprèsCourse ${bilan.apresCourse}`)
  if (bilan.erreurs.length) log('erreurs : ' + bilan.erreurs.join(' · '))
}

main().catch((e) => { console.error('échec collecte: ' + e.message) }) // le cycle quotidien ne doit jamais casser
