/* tools/lire-backtest.mjs — lit data/backtest-generateur.json et sort les
 * métriques du générateur, y compris la COUVERTURE PAR BANDE de P.
 *
 *   node tools/lire-backtest.mjs [--json=chemin]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const arg = (process.argv.slice(2).find((a) => a.startsWith('--json=')) || '').split('=')[1]
const F = arg || path.join(RACINE, 'data', 'backtest-generateur.json')
const bt = JSON.parse(fs.readFileSync(F, 'utf8'))
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))

const band = (s) => (s == null ? null : s <= 4 ? 1 : s <= 8 ? 2 : s <= 10 ? 3 : s <= 12 ? 4 : 5)
const bands = { 1: [0, 0], 2: [0, 0], 3: [0, 0], 4: [0, 0], 5: [0, 0] }
let u5 = 0, u4 = 0, uni = 0, n = 0

for (const r of bt.rows || []) {
  const e = db[r.date]
  if (!e || !Array.isArray(e.arrivee)) continue
  const sl = attributionSlots(e.synthese, e.runners)
  const combos = (r.combos || []).filter((c) => c.length === 5 || c.length === 8)
  const union = new Set(combos.flat())
  const arr = e.arrivee.slice(0, 5)
  const hit = arr.filter((z) => union.has(z)).length
  if (hit === 5) u5++
  if (hit >= 4) u4++
  n++
  uni += union.size
  for (const z of arr) {
    const b = band(sl[z])
    if (!b) continue
    bands[b][1]++
    if (union.has(z)) bands[b][0]++
  }
}

const p = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '—')
const T = bt.total
const xm = (bt.rows || []).reduce((a, r) => {
  const arr = (r.arrivee || [])
  let best = 0
  for (const c of r.combos || []) {
    if (c.length !== 5 && c.length !== 8) continue
    const s = new Set(c)
    best = Math.max(best, arr.filter((z) => s.has(z)).length)
  }
  return a + best
}, 0) / Math.max(1, (bt.rows || []).length)
console.log(`  ${path.basename(F)}  ·  ${n} courses`)
console.log(`  combos   5/5 ${p(T['5/5'], T.n)}   4+ ${p(T['4+'], T.n)}   3+ ${p(T['3+'], T.n)}   x/5 ${xm.toFixed(2)}`)
console.log(`  base 8   5/5 ${p(T.base5, T.n)}   4+ ${p(T['base4+'], T.n)}`)
console.log(`  union    5/5 ${p(u5, n)}   4+ ${p(u4, n)}   taille moyenne ${(uni / n).toFixed(1)}`)
console.log(`  bandes   P1-4 ${p(bands[1][0], bands[1][1])} · P5-8 ${p(bands[2][0], bands[2][1])} · P9-10 ${p(bands[3][0], bands[3][1])} · P11-12 ${p(bands[4][0], bands[4][1])} · P13+ ${p(bands[5][0], bands[5][1])}`)
