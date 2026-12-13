/* ==================================== AJOUTER UNE SYNTHÈSE FOURNIE ====
 * 13/12/2026 — le propriétaire donne la Synthèse du lendemain et demande
 * de l'ajouter à l'archive et de publier. Règles (§13.6 + §16.2) :
 *   - JAMAIS de Synthèse pour une date passée, JAMAIS de date inventée ;
 *   - les métadonnées (hippodrome, discipline, distance, courseId) sont
 *     lues dans le programme PMU du jour (casacourses), jamais devinées ;
 *   - si l'entrée existe déjà, on s'arrête (le job du jour en est maître) ;
 *   - le ticket d'archive est calculé par le VRAI moteur (src/lib/quinte.js,
 *     quotas 3-3-1-1-0) avec le marché du moment s'il existe, source 'auto'
 *     (le job quotidien pourra le re-geler, comme pour toute entrée auto) ;
 *   - data/synthese.json et public/data/synthese.json restent synchrones.
 *
 *   node tools/ajouter-synthese.mjs 2026-12-14 "3 4 6 1 5 7 14 16 9 12 11 10 13 2 8 15"
 *   node tools/ajouter-synthese.mjs 2026-12-14 3,4,6,1,5,7,14,16,9,12,11,10,13,2,8,15 --sans-marche
 * ==================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildGrid, remplirGrille, classerPartants, computeStats } from '../src/lib/quinte.js'
import { chargerCotes } from './cotes.mjs'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const F_DATA = path.join(RACINE, 'data', 'synthese.json')
const F_PUB = path.join(RACINE, 'public', 'data', 'synthese.json')

const argv = process.argv.slice(2)
const date = argv.find((a) => !a.startsWith('--'))
const numsArg = argv.find((a) => a !== date && !a.startsWith('--'))
const SANS_MARCHE = argv.includes('--sans-marche')
if (!date || !numsArg || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error('Usage : node tools/ajouter-synthese.mjs YYYY-MM-DD "n1 n2 ..." [--sans-marche]')
  process.exit(1)
}
const synthese = [...new Set(numsArg.split(/[\s,;]+/).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0))]
if (synthese.length < 8) {
  console.error(`Synthèse invalide (${synthese.length} numéros) — rien écrit.`)
  process.exit(1)
}
const aujourdhui = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
if (date < aujourdhui) {
  console.error(`Refus : ${date} est une date PASSÉE (aujourd'hui ${aujourdhui}). Le job quotidien clôture hier, il ne collecte jamais une Synthèse passée.`)
  process.exit(1)
}

/* --- la course Quinté du jour, lue dans le programme PMU --- */
const prog = await (await fetch(`https://pro.casacourses.com/api/programme?date=${date}`, { headers: { accept: 'application/json' } })).json()
let trouve = null
for (const m of prog.meetings || []) {
  const races = m.races || []
  for (let i = 0; i < races.length; i++) {
    if ((races[i].available_bet_types || []).includes('sorec_quinte')) {
      trouve = { meeting: m, race: races[i], index: i }
      break
    }
  }
  if (trouve) break
}
if (!trouve) {
  console.error(`Aucune course Quinté trouvée le ${date} dans le programme PMU — rien écrit (aucune donnée inventée).`)
  process.exit(1)
}
const { meeting, race, index } = trouve
const courseId = `${date}_${meeting.reunion_code}_C${index + 1}`
const typeBrut = String(race.type || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const discipline = typeBrut.startsWith('TROT') || typeBrut.startsWith('ATT') ? 'ATTELE'
  : typeBrut.startsWith('HAI') ? 'HAIE'
  : typeBrut.startsWith('STEEP') ? 'STEEPLE'
  : typeBrut.startsWith('MON') ? 'MONTE'
  : 'PLAT'
const hippodrome = (meeting.track || {}).name || meeting.track
const distance = race.distance ?? null
const starters = race.starters ?? null
if (starters != null && starters !== synthese.length) {
  console.log(`⚠ starters programme = ${starters}, synthèse fournie = ${synthese.length} numéros distincts. Les numéros fournis font foi pour l'ordre ; runners = ces numéros.`)
}
const runners = [...synthese].sort((a, b) => a - b)

/* --- ticket d'archive par le vrai moteur (quotas 3-3-1-1-0) --- */
const dbLue = JSON.parse(fs.readFileSync(F_DATA, 'utf8'))
if (dbLue[date]) {
  console.error(`Refus : l'entrée ${date} existe déjà dans l'archive — le job quotidien en est maître. Rien écrit.`)
  process.exit(1)
}
const participants = synthese.map((num) => ({ num }))
const classement = classerPartants(participants, discipline)
const stats = computeStats(Object.values(dbLue).filter((x) => x && Array.isArray(x.arrivee) && x.arrivee.length))
let cotes = {}
let mode = 'defaut'
if (!SANS_MARCHE) {
  try {
    cotes = await chargerCotes(courseId)
    if (cotes && Object.keys(cotes).length >= 4) mode = 'defaut+marche'
  } catch (e) {
    console.log(`marché illisible (${e.message}) — ticket sans marché`)
  }
}
const grid = buildGrid(synthese, runners)
const r = remplirGrille(grid, classement, discipline, cotes, stats)
const ticket = (r.ticket || []).slice()
if (ticket.length !== 8) {
  console.error(`Refus : le moteur a rendu un ticket de ${ticket.length} numéros (attendu 8, quotas 3-3-1-1-0). Rien écrit.`)
  process.exit(1)
}
const maintenant = new Date().toISOString()
const entree = {
  date,
  found: true,
  placeholder: false,
  source: 'proprietaire',
  synthese,
  runners,
  nbPartants: synthese.length,
  discipline,
  hippodrome,
  distance,
  courseId,
  arrivee: null,
  ticket,
  groupes: r.detail.map((g) => ({ id: g.id, pris: g.cases.filter((c) => c.pris).map((c) => c.num) })),
  scores: [],
  surprises: [],
  ticketMode: mode,
  cloture: null,
  collecte: maintenant,
  ticketSource: 'auto',
  ticketPoseLe: maintenant,
  ticketMatin: ticket,
  ticketMoteur: ticket,
}

/* --- écriture : relecture fraîche, ordre décroissant des dates (convention du fichier) --- */
const db2 = JSON.parse(fs.readFileSync(F_DATA, 'utf8'))
if (db2[date]) {
  console.error(`Refus au moment d'écrire : ${date} est apparu entre-temps (job quotidien ?). Rien écrit.`)
  process.exit(1)
}
db2[date] = entree
const triee = {}
for (const d of Object.keys(db2).sort().reverse()) triee[d] = db2[d]
const txt = JSON.stringify(triee, null, 2) + '\n'
fs.writeFileSync(F_DATA, txt, 'utf8')
fs.writeFileSync(F_PUB, txt, 'utf8')

console.log(`\n${date} · ${hippodrome} · ${discipline} · ${distance} m · courseId ${courseId}`)
console.log(`synthèse (${synthese.length}) : ${synthese.join(' · ')}`)
console.log(`ticket archive (${mode}) : ${ticket.join(' · ')}`)
console.log(`groupes : ${entree.groupes.map((g) => `${g.id}[${g.pris.join(' ')}]`).join('  ')}`)
console.log(`écrit : data/synthese.json + public/data/synthese.json synchronisés (${Object.keys(triee).length} dates)`)
