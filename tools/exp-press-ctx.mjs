/* tools/exp-press-ctx.mjs
 * Presse reelle (99 courses) — source de patterns = archive du site.
 * Compare les contextes reellement utilises par la page :
 *   tous      : discipline TOUS  -> patterns hippodrome seul (comportement actuel)
 *   context   : discipline choisie -> hippodrome+discipline+distance
 *   disc      : discipline seule
 *   global    : tout l'archive
 * et le jeu de rangs de production (3..7) + top5.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { patternsFromArchive, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const Q = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'quintes.json'), 'utf8'))
const ARCH = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))

const pressRaces = Q.filter((x) => Array.isArray(x.presse) && x.presse.length >= 5 && Array.isArray(x.arrivee) && x.arrivee.length >= 5)
  .sort((a, b) => a.date.localeCompare(b.date))

function toEntry(x) {
  const runners = Object.keys(x.cotes || {}).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  const rr = runners.length ? runners : Array.from({ length: x.nb || 20 }, (_, i) => i + 1)
  return { synthese: x.presse, runners: rr, arrivee: x.arrivee, discipline: x.discipline, hippodrome: x.track, distance: x.distance }
}

const RANKSETS = {
  'prod(3-7)': [2, 3, 4, 5, 6],
  'top5': [0, 1, 2, 3, 4],
  'p4[2,7,8,9,12]': [1, 6, 7, 8, 11],
}

const CTXS = ['tous', 'context', 'disc', 'global']
const res = {}
for (const c of CTXS) res[c] = Object.fromEntries(Object.keys(RANKSETS).map((k) => [k, { n: 0, h5: 0, h4: 0, h3: 0, x: 0 }]))

let used = 0
for (const x of pressRaces) {
  const dbPrev = {}
  for (const k of Object.keys(ARCH).sort()) { if (k >= x.date) break; const e = ARCH[k]; if (e && Array.isArray(e.synthese) && Array.isArray(e.runners)) dbPrev[k] = e }
  const e = toEntry(x)
  const slots = attributionSlots(e.synthese, e.runners)
  const slotToNum = {}
  for (const [num, s] of Object.entries(slots)) slotToNum[s] = Number(num)
  const setArr = new Set(x.arrivee.slice(0, 5))
  const disc = normDiscipline(x.discipline)
  const hip = x.track || null
  const dist = x.distance ?? null

  const pools = {
    tous: patternsFromArchive(dbPrev, null, null, undefined, hip, dist),      // discipline TOUS -> hippodrome seul
    context: patternsFromArchive(dbPrev, disc, null, undefined, hip, dist),   // discipline choisie
    disc: patternsFromArchive(dbPrev, disc, null, undefined, null, null),
    global: patternsFromArchive(dbPrev, null, null, undefined, null, null),
  }
  used++
  for (const c of CTXS) {
    const pats = pools[c]
    for (const [rk, ranks] of Object.entries(RANKSETS)) {
      let best = -1
      for (const r of ranks) {
        const p = pats[r]; if (!p) continue
        const nums = p.slots.map((s) => slotToNum[s])
        if (nums.some((n) => !Number.isFinite(n))) continue
        const hit = nums.filter((n) => setArr.has(n)).length
        if (hit > best) best = hit
      }
      const o = res[c][rk]
      if (best < 0) { o.n++; continue }
      o.n++; o.x += best
      if (best === 5) o.h5++
      if (best >= 4) o.h4++
      if (best >= 3) o.h3++
    }
  }
}

const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'
console.log(`\n  PRESSE REELLE — ${used} courses — patterns = archive du site\n`)
for (const c of CTXS) {
  console.log(`  contexte = ${c}`)
  for (const rk of Object.keys(RANKSETS)) {
    const o = res[c][rk]
    console.log(`    ${rk.padEnd(16)} 5/5 ${pct(o.h5, o.n)}  4+ ${pct(o.h4, o.n)}  3+ ${pct(o.h3, o.n)}  x/5 ${(o.x / o.n).toFixed(2)}`)
  }
  console.log('')
}
