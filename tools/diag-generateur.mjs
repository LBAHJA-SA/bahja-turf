/* tools/diag-generateur.mjs — plafonds sur le QUINTE COMPLET (mêmes 1070 courses) */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'
import { buildGrid, remplirGrille } from '../src/lib/quinte.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const bt = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'backtest-generateur.json'), 'utf8'))
const rows = bt.rows

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 && Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})

const grandGroupe = (d) => d === 'ATTELÉ' ? 'TROT/ATTELE' : d === 'PLAT' ? 'PLAT' : (d === 'HAIE' || d === 'STEEPLE') ? 'OBSTACLE' : 'AUTRE'
const pct = (a, b) => (100 * a / b).toFixed(1).padStart(5) + '%'

function orderOf(e) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  return [...synthe, ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b)]
}

const byDate = new Map(rows.map((r) => [r.date, r]))

let N = 0
const acc = {
  top5: { h5: 0, h4: 0, h3: 0 },
  top6: { h5: 0, h4: 0, h3: 0 },
  top7: { h5: 0, h4: 0, h3: 0 },
  top8: { h5: 0, h4: 0, h3: 0 },
  top10: { h5: 0, h4: 0, h3: 0 },
  top12: { h5: 0, h4: 0, h3: 0 },
  unionCur: { h5: 0 },
  engine8: { h5: 0, h4: 0, h3: 0 },
  base8: { h5: 0, h4: 0, h3: 0 },
}
const disc = {}
const overlaps = []

for (const date of dates) {
  const e = db[date]
  const ordre = orderOf(e)
  const arrivee = e.arrivee.slice(0, 5)
  const setArr = new Set(arrivee)
  const g = grandGroupe(normDiscipline(e.discipline))
  if (!disc[g]) disc[g] = { n: 0, top8h5: 0, engine8h5: 0, cur5h5: 0 }
  N++
  disc[g].n++

  const topN = (n) => ordre.slice(0, n)
  for (const [k, n] of [['top5', 5], ['top6', 6], ['top7', 7], ['top8', 8], ['top10', 10], ['top12', 12]]) {
    const hit = topN(n).filter((x) => setArr.has(x)).length
    if (hit === 5) acc[k].h5++
    if (hit >= 4) acc[k].h4++
    if (hit >= 3) acc[k].h3++
  }

  // moteur quinté 3-3-1-2-1, carnet seul (sans marché)
  let tick = []
  try {
    const grid = buildGrid(e.synthese, e.runners)
    const classement = ordre.map((num) => ({ p: { num } }))
    const t = remplirGrille(grid, classement, normDiscipline(e.discipline), null)
    tick = (t?.ticket || []).filter((n) => Number.isFinite(n))
  } catch { tick = [] }
  const eh = tick.filter((x) => setArr.has(x)).length
  if (eh === 5) { acc.engine8.h5++; disc[g].engine8h5++ }
  if (eh >= 4) acc.engine8.h4++
  if (eh >= 3) acc.engine8.h3++

  const r = byDate.get(date)
  if (r) {
    const bc = r.base.filter((x) => setArr.has(x)).length
    if (bc === 5) acc.base8.h5++
    if (bc >= 4) acc.base8.h4++
    if (bc >= 3) acc.base8.h3++
    const u = new Set(r.combos.flat())
    if (arrivee.every((x) => u.has(x))) acc.unionCur.h5++
    if (r.c5) disc[g].cur5h5++
    // overlap moyen entre combinaisons
    let ov = 0, cnt = 0
    for (let i = 0; i < r.combos.length; i++) for (let j = i + 1; j < r.combos.length; j++) {
      const s = new Set(r.combos[i]); ov += r.combos[j].filter((x) => s.has(x)).length; cnt++
    }
    if (cnt) overlaps.push(ov / cnt)
  }
}

console.log(`\n  DIAGNOSTIC — ${N} courses (quinté complet)\n`)
console.log('  plafond         5/5     4+      3+')
for (const k of ['top5', 'top6', 'top7', 'top8', 'top10', 'top12']) {
  const a = acc[k]
  console.log(`  ${k.padEnd(12)} ${pct(a.h5, N)}  ${pct(a.h4, N)}  ${pct(a.h3, N)}`)
}
console.log(`\n  moteur quinté 3-3-1-2-1 (carnet)  ${pct(acc.engine8.h5, N)}  ${pct(acc.engine8.h4, N)}  ${pct(acc.engine8.h3, N)}`)
console.log(`  base 8 du générateur             ${pct(acc.base8.h5, N)}  ${pct(acc.base8.h4, N)}  ${pct(acc.base8.h3, N)}`)
console.log(`  union des 5 combinaisons 5/5     ${pct(acc.unionCur.h5, N)}`)
console.log(`  chevauchement moyen des combos   ${(overlaps.reduce((a, b) => a + b, 0) / overlaps.length).toFixed(2)} / 5`)

console.log('\n  par groupe :')
for (const g of Object.keys(disc).sort()) {
  const d = disc[g]
  console.log(`  ${g.padEnd(14)} n=${String(d.n).padStart(4)}  top8 5/5 ${pct(d.top8h5, d.n)}  moteur8 ${pct(d.engine8h5, d.n)}  combos5 ${pct(d.cur5h5, d.n)}`)
}
