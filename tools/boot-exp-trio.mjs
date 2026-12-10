/* tools/boot-exp-trio.mjs — bootstrap apparié sur data/exp-trio-disc.json
 * Compare C0prod vs C6both / C7trioPlus (et panneau V0 vs V2/V3) course par
 * course : P(la variante ≥ production) sur 10 000 tirages, métriques
 * combos 4+, union 5/5, trioBest (moy.), trio≥2 du panneau.
 *   node tools/boot-exp-trio.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const J = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'exp-trio-disc.json'), 'utf8'))
let seed = 123456789
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
const TIRAGES = 10000

function boot(rowsA, rowsB, fA, fB, label) {
  // appariement par date
  const mB = new Map(rowsB.map((r) => [r.date, r]))
  const pairs = []
  for (const a of rowsA) { const b = mB.get(a.date); if (b) pairs.push([fA(a), fB(b)]) }
  const n = pairs.length
  if (!n) return
  const dObs = pairs.reduce((s, [a, b]) => s + (b - a), 0) / n
  let mieux = 0, pire = 0, egal = 0
  for (let t = 0; t < TIRAGES; t++) {
    let d = 0
    for (let i = 0; i < n; i++) { const [a, b] = pairs[Math.floor(rnd() * n)]; d += b - a }
    d /= n
    if (d > 1e-12) mieux++; else if (d < -1e-12) pire++; else egal++
  }
  console.log(`  ${label.padEnd(34)} n=${String(n).padStart(4)}  écart=${dObs >= 0 ? '+' : ''}${(100 * dObs).toFixed(2)} pts  mieux ${(100 * mieux / TIRAGES).toFixed(1)}% · pire ${(100 * pire / TIRAGES).toFixed(1)}% · égal ${(100 * egal / TIRAGES).toFixed(1)}%`)
}

console.log('  BOOTSTRAP APPARIÉ — 10 000 tirages (data/exp-trio-disc.json)')
for (const v of ['C6both', 'C7trioPlus', 'C3milieuTrio']) {
  console.log(`  ${v} vs C0prod`)
  boot(J.comboRows.C0prod, J.comboRows[v], (r) => (r.best >= 4 ? 1 : 0), (r) => (r.best >= 4 ? 1 : 0), '  combos 4+')
  boot(J.comboRows.C0prod, J.comboRows[v], (r) => (r.uniHit === 5 ? 1 : 0), (r) => (r.uniHit === 5 ? 1 : 0), '  union 5/5')
  boot(J.comboRows.C0prod, J.comboRows[v], (r) => r.trioBest, (r) => r.trioBest, '  trioBest (pts, ×100)')
  boot(J.comboRows.C0prod, J.comboRows[v], (r) => (r.trio2Any ? 1 : 0), (r) => (r.trio2Any ? 1 : 0), '  trio préfixe ≥2')
}
for (const v of ['V2quinté18', 'V3trio18', 'V6trioGag']) {
  console.log(`  panneau ${v} vs V0prod`)
  boot(J.panneauRows.V0prod, J.panneauRows[v], (r) => (r.trio2 ? 1 : 0), (r) => (r.trio2 ? 1 : 0), '  trio ≥2')
  boot(J.panneauRows.V0prod, J.panneauRows[v], (r) => r.trioHit, (r) => r.trioHit, '  trio x/3 (pts, ×100)')
  boot(J.panneauRows.V0prod, J.panneauRows[v], (r) => r.gag1win, (r) => r.gag1win, '  gag1 = 1er')
}
if (J.delRows) {
  for (const v of ['D1del4', 'D3del2']) {
    console.log(`  ${v} vs D0prod (Délaissés exclus)`)
    boot(J.delRows.D0prod, J.delRows[v], (r) => (r.best >= 4 ? 1 : 0), (r) => (r.best >= 4 ? 1 : 0), '  combos 4+')
    boot(J.delRows.D0prod, J.delRows[v], (r) => (r.uniHit === 5 ? 1 : 0), (r) => (r.uniHit === 5 ? 1 : 0), '  union 5/5')
    boot(J.delRows.D0prod, J.delRows[v], (r) => (r.baseHit >= 4 ? 1 : 0), (r) => (r.baseHit >= 4 ? 1 : 0), '  base 4+')
    boot(J.delRows.D0prod, J.delRows[v], (r) => r.best, (r) => r.best, '  best combo x/5 (pts, ×100)')
  }
}
