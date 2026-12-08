/* tools/exp-decouple.mjs
 *
 * HORS ECHANTILLON — compare des variantes du GENERATEUR sur le QUINTE COMPLET.
 *
 *   --ctx=global|disc|discDist|hipDisc|hipDiscDist|context
 *   --disc            (la discipline reelle ; sinon TOUS)
 *   --limit=N --from=DATE
 *
 * Variantes :
 *   baseFirst   : ordre actuel { b1, n1..n5 } — la BASE 8 prend les 2 meilleurs patterns
 *   combosFirst : { n1..n5, b1 } — les combos prennent les 5 meilleurs patterns
 *   combosTop8  : combos seuls + BASE 8 = top-8 du carnet
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const args = process.argv.slice(2)
const LIMIT = Number((args.find((a) => a.startsWith('--limit=')) || '').split('=')[1] || 0)
const FROM = (args.find((a) => a.startsWith('--from=')) || '').split('=')[1] || null
const USE_DISC = args.includes('--disc')
const CTX = (args.find((a) => a.startsWith('--ctx=')) || '').split('=')[1] || 'context'

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 && Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})
const grandGroupe = (d) => d === 'ATTELÉ' ? 'TROT/ATTELE' : d === 'PLAT' ? 'PLAT' : (d === 'HAIE' || d === 'STEEPLE') ? 'OBSTACLE' : 'AUTRE'
const slotsCache = new Map()
function slotsOf(d) { if (!slotsCache.has(d)) slotsCache.set(d, attributionSlots(db[d].synthese, db[d].runners)); return slotsCache.get(d) }

function ordreDuJour(e, date) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [...synthe.map((num) => ({ num, presse: true })), ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false }))]
  const slots = slotsOf(date)
  for (const c of ordre) c.slot = slots[c.num]
  return ordre
}

const L = (n) => ({ typed: [], cible: n })
const ORDER_BASE_FIRST = { b1: L(8), n1: L(5), n2: L(5), n3: L(5), n4: L(5), n5: L(5) }
const ORDER_COMBOS_FIRST = { n1: L(5), n2: L(5), n3: L(5), n4: L(5), n5: L(5), b1: L(8) }
const ORDER_COMBOS_ONLY = { n1: L(5), n2: L(5), n3: L(5), n4: L(5), n5: L(5) }

const cibles = dates.filter((d) => !FROM || d >= FROM).slice(0, LIMIT || undefined)
const VARIANTS = ['baseFirst', 'combosFirst', 'combosTop8']
const perCourse = []

for (let ci = 0; ci < cibles.length; ci++) {
  const date = cibles[ci]
  const e = db[date]
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }
  const ordre = ordreDuJour(e, date)
  const disc = USE_DISC || CTX !== 'global' ? normDiscipline(e.discipline) : null
  const ctxHip = (CTX === 'context' || CTX === 'hipDisc' || CTX === 'hipDiscDist') ? (e.hippodrome || null) : null
  const ctxDist = (CTX === 'context' || CTX === 'discDist' || CTX === 'hipDiscDist') ? (e.distance ?? null) : null
  const common = { ordre, discipline: disc, ignored: [], db: dbPrev, departs: undefined, hippodrome: ctxHip, distance: ctxDist }
  const arr = e.arrivee.slice(0, 5)
  const setArr = new Set(arr)
  const g = grandGroupe(normDiscipline(e.discipline))

  const record = (variant, out, base) => {
    const combos = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => out[id] || []).filter((c) => c.length === 5)
    let best = 0
    for (const c of combos) best = Math.max(best, c.filter((n) => setArr.has(n)).length)
    const bh = base.filter((n) => setArr.has(n)).length
    perCourse.push({ half: ci < cibles.length / 2 ? 1 : 2, g, variant, best, bh })
  }

  {
    const out = await genererMoteur({ ...common, lignes: ORDER_BASE_FIRST })
    record('baseFirst', out, (out.b1 || []).slice(0, 8))
  }
  {
    const out = await genererMoteur({ ...common, lignes: ORDER_COMBOS_FIRST })
    record('combosFirst', out, (out.b1 || []).slice(0, 8))
  }
  {
    const out = await genererMoteur({ ...common, lignes: ORDER_COMBOS_ONLY })
    record('combosTop8', out, ordre.slice(0, 8).map((c) => c.num))
  }
  if ((ci + 1) % 100 === 0) process.stdout.write(`  ... ${ci + 1}/${cibles.length}\r`)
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
const show = (name, r) => console.log(`  ${name.padEnd(14)} ${String(r.n).padStart(4)}  ${pct(r.c5, r.n)}  ${pct(r.c4, r.n)}  ${pct(r.c3, r.n)}  ${(r.cx / r.n).toFixed(2)}   ${pct(r.b5, r.n)}  ${pct(r.b4, r.n)}`)

console.log(`\n  DECOUPLAGE — ${cibles.length} courses — ctx=${CTX} disc=${USE_DISC ? 'reelle' : 'TOUS'}\n`)
console.log('  variante          n    5/5     4+     3+   x/5    base5  base4+')
for (const v of VARIANTS) show(v, agg(perCourse.filter((r) => r.variant === v)))

console.log('\n  moities (date) :')
for (const h of [1, 2]) {
  console.log(`  -- moitie ${h}`)
  for (const v of VARIANTS) show('  ' + v, agg(perCourse.filter((r) => r.variant === v && r.half === h)))
}
console.log('\n  par groupe :')
for (const g of [...new Set(perCourse.map((r) => r.g))].sort()) {
  console.log(`  ${g}`)
  for (const v of VARIANTS) show('  ' + v, agg(perCourse.filter((r) => r.variant === v && r.g === g)))
}
