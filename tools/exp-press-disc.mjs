/* tools/exp-press-disc.mjs
 *
 *   node tools/exp-press-disc.mjs
 *
 * Le générateur COMPLET sur 99 courses à PRESSE RÉELLE, avec les disciplines
 * EXACTES (data/disciplines.json) :
 *   prod      : hippodrome seul (comportement actuel quand la discipline = TOUS)
 *   disc      : discipline de la course, tous hippodromes
 *   discDist  : discipline + distance (±200 m)
 *   global    : tout l'archive
 *
 * C'est le contrôle hors archive : la presse réelle n'est pas l'ordre du marché.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const Q = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'quintes.json'), 'utf8'))
const rawArch = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const PREC = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8'))

/* archive corrigée : discipline exacte (lecture du JSON PMU) */
const ARCH = {}
for (const [d, e] of Object.entries(rawArch)) ARCH[d] = PREC[d] ? { ...e, discipline: PREC[d] } : e

const pressRaces = Q.filter((x) => Array.isArray(x.presse) && x.presse.length >= 5 && Array.isArray(x.arrivee) && x.arrivee.length >= 5)
  .sort((a, b) => a.date.localeCompare(b.date))

function toEntry(x) {
  const runners = Object.keys(x.cotes || {}).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  const rr = runners.length ? runners : Array.from({ length: x.nb || 20 }, (_, i) => i + 1)
  return { synthese: x.presse, runners: rr, arrivee: x.arrivee, discipline: x.discipline, hippodrome: x.track, distance: x.distance }
}

const L = (n) => ({ typed: [], cible: n })
const LIGNES = { b1: L(8), n1: L(5), n2: L(5), n3: L(5), n4: L(5), n5: L(5) }
const VARS = ['prod', 'disc', 'discDist', 'global']
const S = Object.fromEntries(VARS.map((v) => [v, { n: 0, c5: 0, c4: 0, c3: 0, cx: 0, b5: 0, b4: 0 }]))
const perDisc = {}

for (const x of pressRaces) {
  const dbPrev = {}
  for (const k of Object.keys(ARCH).sort()) { if (k >= x.date) break; dbPrev[k] = ARCH[k] }
  const e = toEntry(x)
  const slots = attributionSlots(e.synthese, e.runners)
  const ordre = [...e.synthese.map((num) => ({ num, presse: true })), ...e.runners.filter((n) => !e.synthese.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false }))]
  for (const c of ordre) c.slot = slots[c.num]
  const setArr = new Set(x.arrivee.slice(0, 5))
  const disc = normDiscipline(x.discipline)
  if (!perDisc[disc]) perDisc[disc] = Object.fromEntries(VARS.map((v) => [v, { n: 0, c5: 0, c4: 0, c3: 0, cx: 0, b5: 0, b4: 0 }]))

  const configs = {
    prod: { pool: 'hippodrome', discipline: null, disciplineCourse: disc, hippodrome: x.track || null, distance: x.distance ?? null },
    disc: { pool: 'discipline', discipline: disc, disciplineCourse: disc, hippodrome: null, distance: null },
    discDist: { pool: 'discDist', discipline: disc, disciplineCourse: disc, hippodrome: null, distance: x.distance ?? null },
    global: { pool: 'global', discipline: null, disciplineCourse: disc, hippodrome: null, distance: null },
  }
  for (const v of VARS) {
    const out = await genererMoteur({ ordre, ignored: [], lignes: LIGNES, db: dbPrev, departs: undefined, ...configs[v] })
    const combos = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => out[id] || []).filter((c) => c.length === 5)
    let best = 0
    for (const c of combos) best = Math.max(best, c.filter((n) => setArr.has(n)).length)
    const base = (out.b1 || []).slice(0, 8)
    const bh = base.filter((n) => setArr.has(n)).length
    for (const t of [S[v], perDisc[disc][v]]) {
      t.n++; t.cx += best
      if (best === 5) t.c5++
      if (best >= 4) t.c4++
      if (best >= 3) t.c3++
      if (bh === 5) t.b5++
      if (bh >= 4) t.b4++
    }
  }
}

const pct = (a, n) => (100 * a / n).toFixed(1).padStart(5) + '%'
const show = (name, r) => console.log(`  ${name.padEnd(11)} ${String(r.n).padStart(4)}  ${pct(r.c5, r.n)}  ${pct(r.c4, r.n)}  ${pct(r.c3, r.n)}  ${(r.cx / r.n).toFixed(2)}   ${pct(r.b5, r.n)}  ${pct(r.b4, r.n)}`)

console.log(`\n  PRESSE REELLE — ${pressRaces.length} courses — disciplines exactes\n`)
console.log('  pool          n    5/5     4+     3+   x/5    base5  base4+')
for (const v of VARS) show(v, S[v])
console.log('\n  par discipline :')
for (const d of Object.keys(perDisc).sort()) {
  console.log(`  ${d} (${perDisc[d].prod.n})`)
  for (const v of VARS) show('  ' + v, perDisc[d][v])
}
