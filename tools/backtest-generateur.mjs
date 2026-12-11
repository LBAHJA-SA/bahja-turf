/* ---------------------------------------------------------------
 * tools/backtest-generateur.mjs
 *
 *   node tools/backtest-generateur.mjs [--limit N] [--from DATE] [--disc] [--quiet]
 *
 * Rejoue le GENERATEUR (frontend/GENERATEUR/moteur.js) sur l'archive,
 * HORS ECHANTILLON : pour chaque course cible, la base d'anatomie `db`
 * ne contient QUE les dates STRICTEMENT ANTERIEURES (aucune fuite).
 *
 * On mesure le QUINTE COMPLET, pas les positions :
 *   - 5/5  : une des 5 combinaisons (n1..n5) contient les 5 arrives
 *   - 4+   : une des 5 combinaisons contient >= 4 arrives
 *   - 3+   : une des 5 combinaisons contient >= 3 arrives
 *   - BASE : le ticket de 8 (b1) contient >= 4 / les 5 arrives
 *
 * --disc : passe la discipline REELLE de la course au moteur (au lieu de TOUS).
 * ------------------------------------------------------------- */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots, choisirPredictions, exclusionsParStats } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
/* Discipline EXACTE superposée comme dans la page (fetchArchiveDb) :
 * sans elle, TROT/OBSTACLE grossiers faussent le pool par discipline. */
const CARTE_DISC = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
for (const d of Object.keys(db)) { if (CARTE_DISC[d] && db[d]) db[d] = { ...db[d], discipline: CARTE_DISC[d] } }

const args = process.argv.slice(2)
const opt = (name, def = null) => {
  const i = args.indexOf(name)
  return i >= 0 ? (args[i + 1] ?? true) : def
}
const LIMIT = Number(opt('--limit', 0)) || 0
const FROM = opt('--from', null)
const USE_DISC = args.includes('--disc')
const MILIEU = Number((args.find((a) => a.startsWith('--milieu=')) || '').split('=')[1] ?? 1)
const MILIEU_TRIO = Number((args.find((a) => a.startsWith('--milieu-trio=')) || '').split('=')[1] ?? 1)
const QUOTA_P9 = Number((args.find((a) => a.startsWith('--quota-p9=')) || '').split('=')[1] ?? 1)
const QUIET = args.includes('--quiet')

const discOf = (e) => normDiscipline(e.discipline)
const grandGroupe = (d) => {
  if (d === 'ATTELÃ‰') return 'TROT/ATTELE'
  if (d === 'PLAT') return 'PLAT'
  if (d === 'HAIE' || d === 'STEEPLE') return 'OBSTACLE'
  return 'AUTRE'
}

/** ordre du jour = synthese puis runners non citÃ©s, avec slot du carnet. */
function ordreDuJour(e) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [
    ...synthe.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  const slots = attributionSlots(e.synthese, e.runners)
  for (const c of ordre) c.slot = slots[c.num]
  return ordre
}

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length &&
    Array.isArray(e.runners) && e.runners.length
})

const cibles = dates.filter((d) => !FROM || d >= FROM).slice(0, LIMIT || undefined)

const lignes = {
  b1: { typed: [], cible: 8 },
  n1: { typed: [], cible: 5 },
  n2: { typed: [], cible: 5 },
  n3: { typed: [], cible: 5 },
  n4: { typed: [], cible: 5 },
  n5: { typed: [], cible: 5 },
}

const row = (name, n, hit5, hit4, hit3) => ({
  name, n, hit5, hit4, hit3,
  p5: hit5 / n, p4: hit4 / n, p3: hit3 / n,
})

const rows = []
const parDisc = {}
const parHalf = { 1: [], 2: [] }
let processed = 0

for (let ci = 0; ci < cibles.length; ci++) {
  const date = cibles[ci]
  const e = db[date]
  // base HORS ECHANTILLON : dates strictement antÃ©rieures
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }

  const ordre = ordreDuJour(e)
  const disc = USE_DISC ? discOf(e) : null
  const departs = undefined
  const hippodrome = e.hippodrome || null
  const distance = e.distance ?? null

  let out
  try {
    out = await genererMoteur({ ordre, discipline: disc, ignored: [], lignes, db: dbPrev, departs, hippodrome, distance, milieu: MILIEU, milieuTrio: MILIEU_TRIO, quotaP9: QUOTA_P9 })
  } catch (err) {
    if (!QUIET) console.log(`  KO ${date} ${err.message}`)
    continue
  }

  const arrivee = e.arrivee.slice(0, 5)
  const setArr = new Set(arrivee)
  const combos = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => out[id] || []).filter((c) => c.length === 5)
  const base = (out.b1 || []).slice(0, 8)

  const bestCombo = combos.reduce((m, c) => Math.max(m, c.filter((n) => setArr.has(n)).length), 0)
  const baseHit = base.filter((n) => setArr.has(n)).length
  const anyCombo = (k) => combos.some((c) => c.filter((n) => setArr.has(n)).length >= k)

  const r = {
    date,
    disc: discOf(e),
    groupe: grandGroupe(discOf(e)),
    combos,
    base,
    arrivee,
    c5: anyCombo(5),
    c4: anyCombo(4),
    c3: anyCombo(3),
    b5: baseHit === 5,
    b4: baseHit >= 4,
    bestCombo,
    baseHit,
  }
  rows.push(r)
  processed++

  if (!QUIET && (processed % 50 === 0)) {
    process.stdout.write(`  ... ${processed}/${cibles.length}\r`)
  }
}
if (!QUIET) process.stdout.write(' '.repeat(40) + '\r')

function resume(list) {
  const n = list.length
  const s = (k) => list.filter((r) => r[k]).length
  return {
    n,
    '5/5': s('c5'), '4+': s('c4'), '3+': s('c3'),
    'base5': s('b5'), 'base4+': s('b4'),
    p5: n ? s('c5') / n : 0,
    p4: n ? s('c4') / n : 0,
    p3: n ? s('c3') / n : 0,
    pb5: n ? s('b5') / n : 0,
    pb4: n ? s('b4') / n : 0,
  }
}
const fmt = (x) => (100 * x).toFixed(1).padStart(5) + '%'

const all = resume(rows)
console.log('')
console.log(`  BACKTEST GENERATEUR  Â·  ${processed} courses  Â·  discipline=${USE_DISC ? 'reelle' : 'TOUS'}`)
console.log('')
console.log('  ensemble          n     5/5     4+      3+    base5   base4+')
const line = (name, r) => console.log(
  `  ${name.padEnd(16)} ${String(r.n).padStart(4)}  ${fmt(r.p5)}  ${fmt(r.p4)}  ${fmt(r.p3)}  ${fmt(r.pb5)}  ${fmt(r.pb4)}`
)
line('TOUT', all)

const byG = {}
for (const r of rows) { (byG[r.groupe] ||= []).push(r) }
for (const g of Object.keys(byG).sort()) line(g, resume(byG[g]))

const half = Math.floor(rows.length / 2)
const h1 = rows.slice(0, half), h2 = rows.slice(half)
console.log('')
console.log('  moitie 1 (ancienne)  ' + `${resume(h1).n}`)
line('  1ere moitie', resume(h1))
line('  2eme moitie', resume(h2))

// distribution du meilleur cheval trouve dans une combinaison
const dist = {}
for (const r of rows) dist[r.bestCombo] = (dist[r.bestCombo] || 0) + 1
console.log('')
console.log('  meilleure combinaison (chevaux arrives / 5) :')
for (const k of Object.keys(dist).sort()) console.log(`    ${k}/5 : ${dist[k]} (${fmt(dist[k] / rows.length)})`)

const distB = {}
for (const r of rows) distB[r.baseHit] = (distB[r.baseHit] || 0) + 1
console.log('  base 8 (chevaux arrives / 5) :')
for (const k of Object.keys(distB).sort()) console.log(`    ${k}/5 : ${distB[k]} (${fmt(distB[k] / rows.length)})`)

// ecrit un JSON pour comparaison
const outPath = path.join(RACINE, 'data', 'backtest-generateur.json')
fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), discipline: USE_DISC ? 'reelle' : 'TOUS', total: all, byGroupe: Object.fromEntries(Object.entries(byG).map(([g, l]) => [g, resume(l)])), rows: rows.map((r) => ({ date: r.date, disc: r.disc, combos: r.combos, base: r.base, arrivee: r.arrivee })) }, null, 1))
console.log('')
console.log('  -> ' + outPath)

