/* tools/exp-combos.mjs
 *
 * Compare, HORS ECHANTILLON, plusieurs façons de choisir les 5 combinaisons
 * de 5 chevaux du générateur. Le moteur actuel classe les « patterns »
 * (quintés historiques ramenés en rangs de presse P1..Pn) par la SOMME des
 * fréquences marginales de leurs rangs. On teste :
 *
 *   marginal   : règle actuelle (somme des top5Freq)
 *   freq       : fréquence de CE pattern exact (dans tout le passé)
 *   freqDisc   : fréquence du pattern dans la discipline
 *   freqCtx    : fréquence dans le contexte (hippo+disc+dist, repli)
 *   subset8    : 5 sous-ensembles de 5 les plus fréquents dans le top-8
 *   subset10   : idem dans le top-10
 *   blend      : freq + 0.01 * marginal
 *
 * Mesure : meilleure des 5 combinaisons (5/5, 4+, 3+, x/5 moyen).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const args = process.argv.slice(2)
const LIMIT = Number((args.find((a) => a.startsWith('--limit=')) || '').split('=')[1] || 0)
const FROM = (args.find((a) => a.startsWith('--from=')) || '').split('=')[1] || null

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 && Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})

const key = (arr) => arr.slice().sort((a, b) => a - b).join('-')
const memoSlots = new Map()
function slotsOf(d) {
  if (memoSlots.has(d)) return memoSlots.get(d)
  const e = db[d]
  const sl = attributionSlots(e.synthese, e.runners)
  memoSlots.set(d, sl)
  return sl
}

const grandGroupe = (d) => d === 'ATTELÉ' ? 'TROT/ATTELE' : d === 'PLAT' ? 'PLAT' : (d === 'HAIE' || d === 'STEEPLE') ? 'OBSTACLE' : 'AUTRE'

function collect(dbPrevDates, onlyDisc, onlyHippo, onlyDist) {
  const pats = []
  for (const d of dbPrevDates) {
    const e = db[d]
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    if (onlyDisc && normDiscipline(e.discipline) !== onlyDisc) continue
    if (onlyHippo && String(e.hippodrome || '').trim().toUpperCase() !== String(onlyHippo).trim().toUpperCase()) continue
    if (onlyDist != null) { const A = Number(e.distance), B = Number(onlyDist); if (!(Number.isFinite(A) && Number.isFinite(B) && Math.abs(A - B) <= 200)) continue }
    const sl = slotsOf(d)
    const set = e.arrivee.slice(0, 5).map((n) => sl[n])
    if (set.some((s) => s == null)) continue
    if (new Set(set).size !== 5) continue
    pats.push({ set: set.slice().sort((a, b) => a - b), date: d })
  }
  return pats
}

function buildContext(dbPrevDates, target) {
  const e = target
  const disc = normDiscipline(e.discipline)
  const hip = e.hippodrome || null
  const dist = e.distance ?? null
  let base = []
  if (hip && disc && dist != null) { const a = collect(dbPrevDates, disc, hip, dist); if (a.length >= 4) base = a }
  if (!base.length && hip && disc) { const a = collect(dbPrevDates, disc, hip, null); if (a.length >= 6) base = a }
  if (!base.length && disc && dist != null) { const a = collect(dbPrevDates, disc, null, dist); if (a.length >= 6) base = a }
  if (!base.length && disc) base = collect(dbPrevDates, disc, null, null)
  if (!base.length && hip) base = collect(dbPrevDates, null, hip, null)
  if (!base.length) base = collect(dbPrevDates, null, null, null)
  return base
}

/** tous les patterns du passé (global), avec compteurs. */
function globalCounts(dbPrevDates) {
  const pats = collect(dbPrevDates, null, null, null)
  const count = {}, dateMax = {}
  for (const p of pats) {
    const k = key(p.set)
    count[k] = (count[k] || 0) + 1
    if (!dateMax[k] || p.date > dateMax[k]) dateMax[k] = p.date
  }
  return { pats, count, dateMax }
}

/** top sous-ensembles de 5 rangs dans 1..maxSlot, appris sur le passé. */
function subsetModel(dbPrevDates, maxSlot) {
  const cnt = {}
  for (const d of dbPrevDates) {
    const e = db[d]
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    const sl = slotsOf(d)
    const ranks = e.arrivee.slice(0, 5).map((n) => sl[n])
    if (ranks.some((s) => s == null)) continue
    if (ranks.some((s) => s > maxSlot)) continue
    const k = ranks.slice().sort((a, b) => a - b).join('-')
    cnt[k] = (cnt[k] || 0) + 1
  }
  return Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k.split('-').map(Number))
}

/** instantiate slot-patterns to today's numbers. */
function instantiate(patterns, slotToNum) {
  const out = []
  for (const p of patterns) {
    const nums = p.map((s) => slotToNum[s])
    if (nums.some((n) => !Number.isFinite(n))) continue
    if (new Set(nums).size !== 5) continue
    out.push(nums)
  }
  return out
}

const targetDates = dates.filter((d) => !FROM || d >= FROM).slice(0, LIMIT || undefined)

const STRATS = ['marginal', 'freq', 'freqDisc', 'freqCtx', 'subset8', 'subset10', 'blend']
const res = Object.fromEntries(STRATS.map((s) => [s, { n: 0, h5: 0, h4: 0, h3: 0, x: 0 }]))
const resDisc = {}

let done = 0
for (const date of targetDates) {
  const e = db[date]
  const prev = []
  for (const d of dates) { if (d >= date) break; prev.push(d) }

  const slots = slotsOf(date)
  const slotToNum = {}
  for (const [num, s] of Object.entries(slots)) slotToNum[s] = Number(num)
  const arr = e.arrivee.slice(0, 5)
  const setArr = new Set(arr)

  const { pats, count, dateMax } = globalCounts(prev)
  // marginal top5Freq
  const top5Freq = {}
  for (const p of pats) for (const s of p.set) top5Freq[s] = (top5Freq[s] || 0) + 1
  const ctx = buildContext(prev, e)
  const ctxCount = {}
  for (const p of ctx) { const k = key(p.set); ctxCount[k] = (ctxCount[k] || 0) + 1 }
  const disc = normDiscipline(e.discipline)
  const discCount = {}
  for (const p of pats) if (normDiscipline(db[p.date].discipline) === disc) { const k = key(p.set); discCount[k] = (discCount[k] || 0) + 1 }

  const dedup = new Map()
  for (const p of pats) if (!dedup.has(key(p.set))) dedup.set(key(p.set), p.set)
  const patList = [...dedup.entries()].map(([k, set]) => ({ set, k }))

  const pickTop = (scorer) => {
    return patList.slice().sort((a, b) => scorer(b) - scorer(a) || (dateMax[b.k] || '') .localeCompare(dateMax[a.k] || '') || a.k.localeCompare(b.k)).slice(0, 5).map((p) => p.set)
  }

  const cands = {}
  cands.marginal = pickTop((p) => p.set.reduce((s, x) => s + (top5Freq[x] || 0), 0))
  cands.freq = pickTop((p) => count[p.k] || 0)
  cands.freqDisc = pickTop((p) => discCount[p.k] || 0)
  cands.freqCtx = pickTop((p) => ctxCount[p.k] || 0)
  cands.blend = pickTop((p) => (count[p.k] || 0) + 0.01 * p.set.reduce((s, x) => s + (top5Freq[x] || 0), 0))
  cands.subset8 = subsetModel(prev, 8)
  cands.subset10 = subsetModel(prev, 10)

  const g = grandGroupe(disc)
  if (!resDisc[g]) resDisc[g] = Object.fromEntries(STRATS.map((s) => [s, { n: 0, h5: 0, h4: 0, h3: 0, x: 0 }]))

  for (const s of STRATS) {
    const combos = instantiate(cands[s], slotToNum)
    let best = 0
    for (const c of combos) { const h = c.filter((n) => setArr.has(n)).length; if (h > best) best = h }
    const r = res[s]; r.n++; r.x += best
    if (best === 5) r.h5++
    if (best >= 4) r.h4++
    if (best >= 3) r.h3++
    const rd = resDisc[g][s]; rd.n++; rd.x += best
    if (best === 5) rd.h5++
    if (best >= 4) rd.h4++
    if (best >= 3) rd.h3++
  }
  done++
  if (done % 100 === 0) process.stdout.write(`  ... ${done}/${targetDates.length}\r`)
}
process.stdout.write(' '.repeat(40) + '\r')

const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'
console.log(`\n  EXPERIENCE COMBINAISONS — ${done} courses — meilleure des 5\n`)
console.log('  strategie      5/5     4+      3+    x/5')
for (const s of STRATS) {
  const r = res[s]
  console.log(`  ${s.padEnd(12)} ${pct(r.h5, r.n)}  ${pct(r.h4, r.n)}  ${pct(r.h3, r.n)}  ${(r.x / r.n).toFixed(2)}`)
}
console.log('\n  par groupe (5/5 / 4+ / x/5) :')
for (const g of Object.keys(resDisc).sort()) {
  console.log(`  ${g}`)
  for (const s of STRATS) {
    const r = resDisc[g][s]
    if (!r.n) continue
    console.log(`    ${s.padEnd(10)} ${pct(r.h5, r.n)}  ${pct(r.h4, r.n)}  ${(r.x / r.n).toFixed(2)}  (n=${r.n})`)
  }
}
