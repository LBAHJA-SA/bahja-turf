/* tools/exp-merge.mjs
 * Le filtre DISCIPLINE peut-il rester utile sans perdre le gain du pool global ?
 * Compare, sur l'archive (1070) et sur la presse reelle (99) :
 *   global    : tout l'archive
 *   discFirst : patterns de la discipline d'abord, puis tout l'archive (dedup)
 *   disc      : discipline seule (repli global si vide)
 * Rangs de production (3..7) et top5.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { patternsFromArchive, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const ARCH = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const Q = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'quintes.json'), 'utf8'))

const keyOf = (p) => p.key
function mergeFirst(a, b) {
  const seen = new Set()
  const out = []
  for (const p of [...a, ...b]) { if (seen.has(keyOf(p))) continue; seen.add(keyOf(p)); out.push(p) }
  return out
}
function pools(dbPrev, disc, hip, dist) {
  const g = patternsFromArchive(dbPrev, null, null, undefined, null, null)
  const d = disc ? patternsFromArchive(dbPrev, disc, null, undefined, null, null) : []
  return { global: g, discFirst: mergeFirst(d, g), disc: d.length ? d : g }
}
const RANKSETS = { 'prod(3-7)': [2, 3, 4, 5, 6], top5: [0, 1, 2, 3, 4] }
const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'

function evaluate(name, items) {
  // items: [{pats, slots, setArr, disc}]
  const res = {}
  for (const mode of ['global', 'discFirst', 'disc']) res[mode] = Object.fromEntries(Object.keys(RANKSETS).map((k) => [k, { n: 0, h5: 0, h4: 0, h3: 0, x: 0 }]))
  for (const it of items) {
    const slotToNum = {}
    for (const [num, s] of Object.entries(it.slots)) slotToNum[s] = Number(num)
    const P = pools(it.dbPrev, it.disc, it.hip, it.dist)
    for (const mode of Object.keys(P)) {
      const pats = P[mode]
      for (const [rk, ranks] of Object.entries(RANKSETS)) {
        let best = -1
        for (const r of ranks) {
          const p = pats[r]; if (!p) continue
          const nums = p.slots.map((s) => slotToNum[s])
          if (nums.some((n) => !Number.isFinite(n))) continue
          const hit = nums.filter((n) => it.setArr.has(n)).length
          if (hit > best) best = hit
        }
        const o = res[mode][rk]
        if (best < 0) { o.n++; continue }
        o.n++; o.x += best
        if (best === 5) o.h5++
        if (best >= 4) o.h4++
        if (best >= 3) o.h3++
      }
    }
  }
  console.log(`\n  ${name} — ${items.length} courses\n`)
  for (const mode of ['global', 'discFirst', 'disc']) {
    for (const rk of Object.keys(RANKSETS)) {
      const o = res[mode][rk]
      console.log(`  ${(mode + ' ' + rk).padEnd(22)} 5/5 ${pct(o.h5, o.n)}  4+ ${pct(o.h4, o.n)}  3+ ${pct(o.h3, o.n)}  x/5 ${(o.x / o.n).toFixed(2)}`)
    }
  }
}

// archive 1070
const dates = Object.keys(ARCH).sort().filter((d) => { const e = ARCH[d]; return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 && Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length })
const itemsArch = []
for (const date of dates) {
  const e = ARCH[date]
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = ARCH[d] }
  const slots = attributionSlots(e.synthese, e.runners)
  itemsArch.push({ dbPrev, disc: normDiscipline(e.discipline), hip: e.hippodrome || null, dist: e.distance ?? null, slots, setArr: new Set(e.arrivee.slice(0, 5)) })
}
evaluate('ARCHIVE (1070)', itemsArch)

// presse 99, patterns = archive
const press = Q.filter((x) => Array.isArray(x.presse) && x.presse.length >= 5 && Array.isArray(x.arrivee) && x.arrivee.length >= 5).sort((a, b) => a.date.localeCompare(b.date))
const itemsPress = []
for (const x of press) {
  const dbPrev = {}
  for (const k of dates) { if (k >= x.date) break; dbPrev[k] = ARCH[k] }
  const runners = Object.keys(x.cotes || {}).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  const rr = runners.length ? runners : Array.from({ length: x.nb || 20 }, (_, i) => i + 1)
  const slots = attributionSlots(x.presse, rr)
  itemsPress.push({ dbPrev, disc: normDiscipline(x.discipline), hip: x.track || null, dist: x.distance ?? null, slots, setArr: new Set(x.arrivee.slice(0, 5)) })
}
evaluate('PRESSE REELLE (99, patterns archive)', itemsPress)
