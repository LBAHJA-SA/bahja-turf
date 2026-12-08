/* tools/exp-rankgrid.mjs
 * Cherche, parmi les C(12,5)=792 combinaisons de 5 rangs, celle qui maximise
 * le QUINTE COMPLET (5/5, 4+, 3+, x/5). Validation : moitie 1 / moitie 2.
 * Les rangs sont ceux du classement actuel (marginal global).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { patternsFromArchive, attributionSlots } from '../frontend/GENERATEUR/moteur.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const args = process.argv.slice(2)
const LIMIT = Number((args.find((a) => a.startsWith('--limit=')) || '').split('=')[1] || 0)
const FROM = (args.find((a) => a.startsWith('--from=')) || '').split('=')[1] || null

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 && Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})
const slotsCache = new Map()
function slotsOf(d) { if (!slotsCache.has(d)) slotsCache.set(d, attributionSlots(db[d].synthese, db[d].runners)); return slotsCache.get(d) }
const cibles = dates.filter((d) => !FROM || d >= FROM).slice(0, LIMIT || undefined)

const R = 12
const perCourse = []
for (const date of cibles) {
  const e = db[date]
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }
  const pats = patternsFromArchive(dbPrev, null, null, undefined, null, null)
  const slots = slotsOf(date)
  const slotToNum = {}
  for (const [num, s] of Object.entries(slots)) slotToNum[s] = Number(num)
  const arr = e.arrivee.slice(0, 5)
  const setArr = new Set(arr)
  const ov = []
  for (let r = 0; r < R; r++) {
    const p = pats[r]
    if (!p) { ov.push(-1); continue }
    const nums = p.slots.map((s) => slotToNum[s])
    if (nums.some((n) => !Number.isFinite(n))) { ov.push(-1); continue }
    ov.push(nums.filter((n) => setArr.has(n)).length)
  }
  perCourse.push({ date, ov })
}

// toutes les combinaisons de 5 rangs parmi 0..R-1
const combos = []
const rec = (start, cur) => {
  if (cur.length === 5) { combos.push(cur.slice()); return }
  for (let r = start; r < R; r++) { cur.push(r); rec(r + 1, cur); cur.pop() }
}
rec(0, [])

function evalSet(set, list) {
  let n = 0, h5 = 0, h4 = 0, h3 = 0, x = 0
  for (const c of list) {
    let best = -1
    for (const r of set) if (c.ov[r] > best) best = c.ov[r]
    if (best < 0) { n++; continue }
    n++; x += best
    if (best === 5) h5++
    if (best >= 4) h4++
    if (best >= 3) h3++
  }
  return { n, h5, h4, h3, x, p5: h5 / n, p4: h4 / n, p3: h3 / n, px: x / n }
}

const half = Math.floor(perCourse.length / 2)
const h1 = perCourse.slice(0, half), h2 = perCourse.slice(half)

const scored = combos.map((set) => ({ set, all: evalSet(set, perCourse), a: evalSet(set, h1), b: evalSet(set, h2) }))
const pct = (x) => (100 * x).toFixed(1).padStart(5) + '%'
const label = (set) => '[' + set.map((r) => r + 1).join(',') + ']'

const top = (key, k = 8) => scored.slice().sort((p, q) => q.all[key] - p.all[key]).slice(0, k)
console.log(`\n  GRILLE DES RANGS — ${perCourse.length} courses — ${combos.length} combinaisons\n`)
for (const key of ['p5', 'p4', 'p3', 'px']) {
  console.log(`  meilleurs par ${key} :`)
  for (const s of top(key)) {
    console.log(`    ${label(s.set).padEnd(16)} 5/5 ${pct(s.all.p5)}  4+ ${pct(s.all.p4)}  3+ ${pct(s.all.p3)}  x/5 ${s.all.px.toFixed(2)}   | halves 5/5 ${pct(s.a.p5)}/${pct(s.b.p5)}  3+ ${pct(s.a.p3)}/${pct(s.b.p3)}`)
  }
  console.log('')
}

// score combine : moyenne des rangs normalises
const maxp5 = Math.max(...scored.map((s) => s.all.p5))
const maxp4 = Math.max(...scored.map((s) => s.all.p4))
const maxp3 = Math.max(...scored.map((s) => s.all.p3))
const maxx = Math.max(...scored.map((s) => s.all.px))
for (const s of scored) {
  s.combo = 0.4 * s.all.p5 / maxp5 + 0.3 * s.all.p4 / maxp4 + 0.2 * s.all.p3 / maxp3 + 0.1 * s.all.px / maxx
}
console.log('  meilleurs par score combine (40% 5/5, 30% 4+, 20% 3+, 10% x/5) :')
for (const s of scored.slice().sort((p, q) => q.combo - p.combo).slice(0, 10)) {
  console.log(`    ${label(s.set).padEnd(16)} 5/5 ${pct(s.all.p5)}  4+ ${pct(s.all.p4)}  3+ ${pct(s.all.p3)}  x/5 ${s.all.px.toFixed(2)}   | halves 5/5 ${pct(s.a.p5)}/${pct(s.b.p5)}  4+ ${pct(s.a.p4)}/${pct(s.b.p4)}  3+ ${pct(s.a.p3)}/${pct(s.b.p3)}`)
}

// validation hors echantillon : choisir sur moitie 1, noter sur moitie 2
for (const key of ['p5', 'p4', 'p3', 'px']) {
  const best1 = scored.slice().sort((p, q) => q.a[key] - p.a[key])[0]
  console.log(`\n  choisi sur moitie 1 par ${key} : ${label(best1.set)} -> moitie 2 : 5/5 ${pct(best1.b.p5)}  4+ ${pct(best1.b.p4)}  3+ ${pct(best1.b.p3)}  x/5 ${best1.b.px.toFixed(2)}`)
}
