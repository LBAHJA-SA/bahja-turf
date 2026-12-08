/* tools/exp-press.mjs
 * Validation sur la PRESSE REELLE (data/quintes.json, 99 courses).
 * Deux sources de patterns :
 *   a) le passe de la presse reelle (quintes)
 *   b) l'archive du site (synthese.json, majoritairement ordre du marche)
 * et on evalue plusieurs jeux de 5 rangs.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { patternsFromArchive, attributionSlots } from '../frontend/GENERATEUR/moteur.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const Q = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'quintes.json'), 'utf8'))
const ARCH = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))

const pressRaces = Q.filter((x) => Array.isArray(x.presse) && x.presse.length >= 5 && Array.isArray(x.arrivee) && x.arrivee.length >= 5)
  .sort((a, b) => a.date.localeCompare(b.date))

function toEntry(x) {
  const runners = Array.isArray(x.cotes) ? [] : Object.keys(x.cotes || {}).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  const rr = runners.length ? runners : Array.from({ length: x.nb || 20 }, (_, i) => i + 1)
  return { synthese: x.presse, runners: rr, arrivee: x.arrivee, discipline: x.discipline, hippodrome: x.track, distance: x.distance }
}

const RANKSETS = {
  'prod(3-7)': [2, 3, 4, 5, 6],
  'top5': [0, 1, 2, 3, 4],
  'p5[1,3,4,6,12]': [0, 2, 3, 5, 11],
  'p4[2,7,8,9,12]': [1, 6, 7, 8, 11],
  'p3[2,7,8,10,12]': [1, 6, 7, 9, 11],
  'px[2,7,8,9,10]': [1, 6, 7, 8, 9],
  '[1,2,3,4,6]': [0, 1, 2, 3, 5],
  '[1,3,4,6,10]': [0, 2, 3, 5, 9],
}

function run(sourceName, buildDb) {
  const res = Object.fromEntries(Object.keys(RANKSETS).map((k) => [k, { n: 0, h5: 0, h4: 0, h3: 0, x: 0 }]))
  let used = 0
  for (const x of pressRaces) {
    const dbPrev = buildDb(x.date)
    const pats = patternsFromArchive(dbPrev, null, null, undefined, null, null)
    if (!pats.length) continue
    const e = toEntry(x)
    const slots = attributionSlots(e.synthese, e.runners)
    const slotToNum = {}
    for (const [num, s] of Object.entries(slots)) slotToNum[s] = Number(num)
    const setArr = new Set(x.arrivee.slice(0, 5))
    used++
    for (const [k, ranks] of Object.entries(RANKSETS)) {
      let best = -1
      for (const r of ranks) {
        const p = pats[r]
        if (!p) continue
        const nums = p.slots.map((s) => slotToNum[s])
        if (nums.some((n) => !Number.isFinite(n))) continue
        const hit = nums.filter((n) => setArr.has(n)).length
        if (hit > best) best = hit
      }
      if (best < 0) { res[k].n++; continue }
      const o = res[k]; o.n++; o.x += best
      if (best === 5) o.h5++
      if (best >= 4) o.h4++
      if (best >= 3) o.h3++
    }
  }
  const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'
  console.log(`\n  SOURCE = ${sourceName} — ${used} courses a presse reelle\n`)
  console.log('  rangs              5/5     4+      3+    x/5')
  for (const k of Object.keys(RANKSETS)) {
    const o = res[k]
    console.log(`  ${k.padEnd(17)} ${pct(o.h5, o.n)}  ${pct(o.h4, o.n)}  ${pct(o.h3, o.n)}  ${(o.x / o.n).toFixed(2)}`)
  }
}

run('passe de la PRESSE reelle (quintes)', (date) => {
  const d = {}
  for (const x of pressRaces) { if (x.date >= date) break; d[x.date] = toEntry(x) }
  return d
})

run('archive du site (synthese.json, ordre marche)', (date) => {
  const d = {}
  for (const k of Object.keys(ARCH).sort()) { if (k >= date) break; const e = ARCH[k]; if (e && Array.isArray(e.synthese) && Array.isArray(e.runners)) d[k] = e }
  return d
})
