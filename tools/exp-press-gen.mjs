/* tools/exp-press-gen.mjs — le VRAI genererMoteur sur la presse reelle (99 courses).
 * Compare le contexte actuel (hippodrome) au contexte global, combos ET base.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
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
const L = (n) => ({ typed: [], cible: n })
const LIGNES = { b1: L(8), n1: L(5), n2: L(5), n3: L(5), n4: L(5), n5: L(5) }

const CTXS = ['actuel(tous)', 'actuel(disc)', 'global']
const S = Object.fromEntries(CTXS.map((c) => [c, { n: 0, c5: 0, c4: 0, c3: 0, cx: 0, b5: 0, b4: 0 }]))

for (const x of pressRaces) {
  const dbPrev = {}
  for (const k of Object.keys(ARCH).sort()) { if (k >= x.date) break; const e = ARCH[k]; if (e && Array.isArray(e.synthese) && Array.isArray(e.runners)) dbPrev[k] = e }
  const e = toEntry(x)
  const slots = attributionSlots(e.synthese, e.runners)
  const ordre = [...e.synthese.map((num) => ({ num, presse: true })), ...e.runners.filter((n) => !e.synthese.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false }))]
  for (const c of ordre) c.slot = slots[c.num]
  const setArr = new Set(x.arrivee.slice(0, 5))
  const disc = normDiscipline(x.discipline)

  const configs = {
    'actuel(tous)': { discipline: null, hippodrome: x.track || null, distance: x.distance ?? null },
    'actuel(disc)': { discipline: disc, hippodrome: x.track || null, distance: x.distance ?? null },
    global: { discipline: null, hippodrome: null, distance: null },
  }
  for (const c of CTXS) {
    const out = await genererMoteur({ ordre, ignored: [], lignes: LIGNES, db: dbPrev, departs: undefined, ...configs[c] })
    const combos = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => out[id] || []).filter((z) => z.length === 5)
    let best = 0
    for (const z of combos) best = Math.max(best, z.filter((n) => setArr.has(n)).length)
    const base = (out.b1 || []).slice(0, 8)
    const bh = base.filter((n) => setArr.has(n)).length
    const o = S[c]; o.n++; o.cx += best
    if (best === 5) o.c5++
    if (best >= 4) o.c4++
    if (best >= 3) o.c3++
    if (bh === 5) o.b5++
    if (bh >= 4) o.b4++
  }
}
const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'
console.log(`\n  GENERATEUR COMPLET sur PRESSE REELLE — ${pressRaces.length} courses\n`)
console.log('  contexte          n    5/5     4+     3+   x/5    base5  base4+')
for (const c of CTXS) {
  const o = S[c]
  console.log(`  ${c.padEnd(14)} ${String(o.n).padStart(4)}  ${pct(o.c5, o.n)}  ${pct(o.c4, o.n)}  ${pct(o.c3, o.n)}  ${(o.cx / o.n).toFixed(2)}   ${pct(o.b5, o.n)}  ${pct(o.b4, o.n)}`)
}
