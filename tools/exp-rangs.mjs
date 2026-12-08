/* tools/exp-rangs.mjs
 * Pour chaque course, on classe les patterns du passé (global, règle marginale
 * actuelle) et on mesure, RANG PAR RANG, la valeur du pattern :
 * combien de fois il contient 5/5, >=4, >=3 des arrivants.
 *
 * Sert à choisir QUELS rangs mettre dans les 5 combinaisons.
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

const MAXR = 25
const rank = Array.from({ length: MAXR }, () => ({ n: 0, h5: 0, h4: 0, h3: 0, x: 0 }))
let exactInList = 0, exactBestRankSum = 0, exactBestRankN = 0
let first4 = {}, first3 = {}
let total = 0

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
  const arrSlots = arr.map((n) => slots[n]).filter((s) => s != null)
  const arrKey = arrSlots.slice().sort((a, b) => a - b).join('-')

  total++
  let sawExact = false
  for (let r = 0; r < Math.min(MAXR, pats.length); r++) {
    const p = pats[r]
    const nums = p.slots.map((s) => slotToNum[s])
    if (nums.some((n) => !Number.isFinite(n))) { rank[r].n++; continue }
    const hit = nums.filter((n) => setArr.has(n)).length
    const o = rank[r]
    o.n++; o.x += hit
    if (hit === 5) o.h5++
    if (hit >= 4) o.h4++
    if (hit >= 3) o.h3++
    if (p.key === arrKey && !sawExact) { sawExact = true; exactInList++; exactBestRankSum += r + 1; exactBestRankN++ }
    if (hit >= 4 && first4[r] == null) first4[r] = (first4[r] || 0)
  }
  // meilleur rang a >=4 / >=3
  let r4 = null, r3 = null
  for (let r = 0; r < Math.min(MAXR, pats.length); r++) {
    const nums = pats[r].slots.map((s) => slotToNum[s])
    if (nums.some((n) => !Number.isFinite(n))) continue
    const hit = nums.filter((n) => setArr.has(n)).length
    if (r4 == null && hit >= 4) r4 = r + 1
    if (r3 == null && hit >= 3) r3 = r + 1
  }
  if (r4 != null) first4[r4] = (first4[r4] || 0) + 1
  if (r3 != null) first3[r3] = (first3[r3] || 0) + 1
}

const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'
console.log(`\n  VALEUR PAR RANG — ${total} courses\n`)
console.log('  rang   5/5     4+      3+    x/5')
for (let r = 0; r < MAXR; r++) {
  const o = rank[r]
  if (!o.n) continue
  console.log(`  ${String(r + 1).padStart(3)}  ${pct(o.h5, o.n)}  ${pct(o.h4, o.n)}  ${pct(o.h3, o.n)}  ${(o.x / o.n).toFixed(2)}`)
}
console.log(`\n  pattern exact de l'arrivee present dans la liste : ${pct(exactInList, total)} (${exactInList}/${total})`)
console.log(`  quand present, rang moyen du pattern exact : ${(exactBestRankSum / Math.max(1, exactBestRankN)).toFixed(1)}`)

// meilleur rang pour >=4 et >=3 : distribution
console.log('\n  distribution du PREMIER rang atteignant >=4 :')
for (const r of Object.keys(first4).map(Number).sort((a, b) => a - b)) console.log(`    rang ${String(r).padStart(2)} : ${first4[r]}`)
console.log('  distribution du PREMIER rang atteignant >=3 :')
for (const r of Object.keys(first3).map(Number).sort((a, b) => a - b)) console.log(`    rang ${String(r).padStart(2)} : ${first3[r]}`)
