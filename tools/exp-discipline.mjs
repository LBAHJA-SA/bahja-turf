/* tools/exp-discipline.mjs
 *
 *   node tools/exp-discipline.mjs
 *
 * LA question, corrigée : le pool de patterns doit-il être
 *   prod     : l'hippodrome (comportement actuel quand la discipline = TOUS)
 *   disc     : la DISCIPLINE exacte, tous hippodromes
 *   discHip  : discipline + hippodrome
 *   global   : tout l'archive
 *
 * ⚠ Les disciplines sont les VRAIES (data/disciplines.json, lues dans le JSON
 * PMU) : ATTELE 529 · PLAT 421 · HAIE 87 · STEEPLECHASE 30 · MONTE 4. Sans
 * ça, `TROT` et `OBSTACLE` tombaient dans « AUTRE » et 616 courses sur 1072
 * échappaient au filtre — c'est ce qui faussait le test précédent.
 *
 * Mesure hors échantillon (base = dates strictement antérieures), quinté
 * complet : meilleure des 5 combinaisons + la BASE 8.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const raw = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const PREC = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8'))

/* archive corrigée : la discipline exacte remplace le libellé grossier.
 * Additif — on ne touche à aucun fichier d'archive. */
const db = {}
for (const [d, e] of Object.entries(raw)) {
  db[d] = PREC[d] ? { ...e, discipline: PREC[d] } : e
}

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length &&
    Array.isArray(e.runners) && e.runners.length
})

const slotsCache = new Map()
const slotsOf = (d) => { if (!slotsCache.has(d)) slotsCache.set(d, attributionSlots(db[d].synthese, db[d].runners)); return slotsCache.get(d) }

function ordreDuJour(e, date) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [...synthe.map((num) => ({ num, presse: true })), ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false }))]
  const slots = slotsOf(date)
  for (const c of ordre) c.slot = slots[c.num]
  return ordre
}

const L = (n) => ({ typed: [], cible: n })
const LIGNES = { b1: L(8), n1: L(5), n2: L(5), n3: L(5), n4: L(5), n5: L(5) }
const VARS = ['prod', 'disc', 'discDist', 'discHip', 'global']

const perCourse = []
const poolSizes = {}

for (let ci = 0; ci < dates.length; ci++) {
  const date = dates[ci]
  const e = db[date]
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }
  const ordre = ordreDuJour(e, date)
  const disc = normDiscipline(e.discipline)
  const arr = e.arrivee.slice(0, 5)
  const setArr = new Set(arr)

  const configs = {
    prod: { pool: 'hippodrome', discipline: null, disciplineCourse: disc, hippodrome: e.hippodrome || null, distance: e.distance ?? null },
    disc: { pool: 'discipline', discipline: disc, disciplineCourse: disc, hippodrome: null, distance: null },
    discDist: { pool: 'discDist', discipline: disc, disciplineCourse: disc, hippodrome: null, distance: e.distance ?? null },
    discHip: { pool: 'discHip', discipline: disc, disciplineCourse: disc, hippodrome: e.hippodrome || null, distance: e.distance ?? null },
    global: { pool: 'global', discipline: null, disciplineCourse: disc, hippodrome: null, distance: null },
  }
  if (!poolSizes[disc]) poolSizes[disc] = 0
  poolSizes[disc]++

  for (const v of VARS) {
    let out
    try {
      out = await genererMoteur({ ordre, ignored: [], lignes: LIGNES, db: dbPrev, departs: undefined, ...configs[v] })
    } catch { continue }
    const combos = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => out[id] || []).filter((c) => c.length === 5)
    let best = 0
    for (const c of combos) best = Math.max(best, c.filter((n) => setArr.has(n)).length)
    const base = (out.b1 || []).slice(0, 8)
    const bh = base.filter((n) => setArr.has(n)).length
    perCourse.push({ half: ci < dates.length / 2 ? 1 : 2, disc, v, best, bh })
  }
  if ((ci + 1) % 100 === 0) process.stdout.write(`  ... ${ci + 1}/${dates.length}\r`)
}
process.stdout.write(' '.repeat(40) + '\r')

function agg(rows) {
  const o = { n: 0, c5: 0, c4: 0, c3: 0, cx: 0, b5: 0, b4: 0 }
  for (const r of rows) {
    o.n++; o.cx += r.best
    if (r.best === 5) o.c5++
    if (r.best >= 4) o.c4++
    if (r.best >= 3) o.c3++
    if (r.bh === 5) o.b5++
    if (r.bh >= 4) o.b4++
  }
  return o
}
const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'
const show = (name, r) => console.log(`  ${name.padEnd(12)} ${String(r.n).padStart(4)}  ${pct(r.c5, r.n)}  ${pct(r.c4, r.n)}  ${pct(r.c3, r.n)}  ${(r.cx / r.n).toFixed(2)}   ${pct(r.b5, r.n)}  ${pct(r.b4, r.n)}`)

console.log(`\n  DISCIPLINE vs HIPPODROME — ${dates.length} courses — disciplines EXACTES\n`)
console.log('  pool             n    5/5     4+     3+   x/5    base5  base4+')
for (const v of VARS) show(v, agg(perCourse.filter((r) => r.v === v)))

console.log('\n  moities :')
for (const h of [1, 2]) {
  console.log(`  -- moitie ${h}`)
  for (const v of VARS) show('  ' + v, agg(perCourse.filter((r) => r.v === v && r.half === h)))
}

console.log('\n  par discipline :')
for (const d of Object.keys(poolSizes).sort()) {
  console.log(`  ${d}  (${poolSizes[d]} courses)`)
  for (const v of VARS) show('  ' + v, agg(perCourse.filter((r) => r.v === v && r.disc === d)))
}
