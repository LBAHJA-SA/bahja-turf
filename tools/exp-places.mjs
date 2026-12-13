/* ======================================================== PLACES ET CASES ===
 * 13/12/2026 — « le 3e, parfois le 2e, parfois tous viennent de P10+ ; et
 * P1-P4 ne donne souvent qu'un ou deux chevaux » (propriétaire).
 *
 * Ce script répond à trois questions AVANT de toucher au moteur :
 *   ① quelle est la matrice CASE × PLACE (P1..P18 → 1er..5e) ?
 *   ② pour chaque place 1..5, quelle part vient de P10+ / P9+ ?
 *   ③ combien de P1-P4 (et P5-P8, P9+) arrive dans un quinté, en distribution ?
 *
 * Usage : node tools/exp-places.mjs [--disc=ATTELÉ|PLAT|OBSTACLE]
 * Il ne modifie aucun fichier.
 * ======================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
for (const d of Object.keys(db)) if (CARTE[d] && db[d]) db[d] = { ...db[d], discipline: CARTE[d] }

const args = process.argv.slice(2)
const opt = (n, def = null) => {
  const i = args.indexOf(n)
  if (i >= 0) return args[i + 1] ?? true
  const p = args.find((a) => a.startsWith(n + '='))
  return p ? p.slice(n.length + 1) : def
}
const FILTRE = opt('--disc', null)
const grand = (d) => (d === 'ATTELÉ' ? 'ATTELÉ' : d === 'PLAT' ? 'PLAT' : (d === 'HAIE' || d === 'STEEPLE') ? 'OBSTACLE' : 'AUTRE')

const courses = []
for (const [date, e] of Object.entries(db)) {
  if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
  if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
  if (FILTRE && grand(normDiscipline(e.discipline)) !== FILTRE) continue
  const slots = attributionSlots(e.synthese, e.runners)
  courses.push({ date, slots, arrivee: e.arrivee })
}

/* ① matrice case × place + présence */
const MAXS = 20
const M = Array.from({ length: MAXS + 1 }, () => [0, 0, 0, 0, 0, 0]) // index 1..5
const SEEN = new Array(MAXS + 1).fill(0)
const TOP5 = new Array(MAXS + 1).fill(0)
let arrivees = 0
for (const c of courses) {
  const vus = new Set()
  for (const sl of Object.values(c.slots)) if (sl) { SEEN[sl]++; vus.add(sl) }
  c.arrivee.slice(0, 5).forEach((n, i) => {
    const sl = c.slots[n]
    if (!sl) return
    M[sl][i + 1]++; TOP5[sl]++; arrivees++
  })
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + ' %' : '—')
console.log(`\n${courses.length} courses${FILTRE ? ' · ' + FILTRE : ' (toutes disciplines)'} · ${arrivees} arrivants\n`)
console.log('① MATRICE CASE × PLACE — p(place | la case arrive dans les 5)')
console.log(`${'case'.padEnd(6)} ${'1er'.padStart(7)} ${'2e'.padStart(7)} ${'3e'.padStart(7)} ${'4e'.padStart(7)} ${'5e'.padStart(7)}   ${'n'.padStart(5)}`)
for (let s = 1; s <= MAXS; s++) {
  if (!TOP5[s]) continue
  const l = [1, 2, 3, 4, 5].map((p) => pct(M[s][p], TOP5[s]).padStart(7)).join(' ')
  console.log(`P${String(s).padEnd(5)} ${l}   ${String(TOP5[s]).padStart(5)}`)
}

/* ② part de P9+ / P10+ par place */
console.log('\n② ORIGINE DE CHAQUE PLACE (toutes cases confondues)')
console.log(`${'place'.padEnd(7)} ${'P1-P4'.padStart(8)} ${'P5-P8'.padStart(8)} ${'P9+'.padStart(8)} ${'P10+'.padStart(8)} ${'P13+'.padStart(8)}`)
for (let p = 1; p <= 5; p++) {
  let a = 0, b = 0, c9 = 0, c10 = 0, c13 = 0, tot = 0
  for (let s = 1; s <= MAXS; s++) {
    const v = M[s][p]; tot += v
    if (s <= 4) a += v; else if (s <= 8) b += v; else c9 += v
    if (s >= 10) c10 += v
    if (s >= 13) c13 += v
  }
  console.log(`${String(p).padEnd(7)} ${pct(a, tot).padStart(8)} ${pct(b, tot).padStart(8)} ${pct(c9, tot).padStart(8)} ${pct(c10, tot).padStart(8)} ${pct(c13, tot).padStart(8)}`)
}

/* ③ combien de chevaux par zone dans un quinté */
console.log('\n③ COMPOSITION D\'UN QUINTÉ (nombre de chevaux par zone)')
const compter = (lo, hi, taille) => {
  const d = new Array(taille + 1).fill(0)
  let n = 0
  for (const c of courses) {
    let k = 0
    for (const n2 of c.arrivee.slice(0, 5)) {
      const s = c.slots[n2]
      if (s && s >= lo && s <= hi) k++
    }
    d[Math.min(taille, k)]++; n++
  }
  return { d, n }
}
for (const [nom, lo, hi] of [['P1-P4', 1, 4], ['P5-P8', 5, 8], ['P9-P12', 9, 12], ['P13+', 13, 99], ['P9+', 9, 99]]) {
  const { d, n } = compter(lo, hi, 5)
  const moy = d.reduce((a, v, i) => a + v * i, 0) / (n || 1)
  const det = d.map((v, i) => `${i}:${pct(v, n)}`).join(' ')
  console.log(`  ${nom.padEnd(7)} moy ${moy.toFixed(2)} · ${det}`)
}

/* ④ le PODIUM (3 premiers) */
console.log('\n④ PODIUM — même lecture')
const compter3 = (lo, hi) => {
  const d = new Array(4).fill(0)
  let n = 0
  for (const c of courses) {
    let k = 0
    for (const n2 of c.arrivee.slice(0, 3)) {
      const s = c.slots[n2]
      if (s && s >= lo && s <= hi) k++
    }
    d[Math.min(3, k)]++; n++
  }
  return { d, n }
}
for (const [nom, lo, hi] of [['P1-P4', 1, 4], ['P5-P8', 5, 8], ['P9+', 9, 99]]) {
  const { d, n } = compter3(lo, hi)
  const moy = d.reduce((a, v, i) => a + v * i, 0) / (n || 1)
  console.log(`  ${nom.padEnd(7)} moy ${moy.toFixed(2)} · ${d.map((v, i) => `${i}:${pct(v, n)}`).join(' ')}`)
}

/* ⑤ la 3e place en particulier */
let t3 = 0, t3p9 = 0, t3p10 = 0, t2 = 0, t2p10 = 0
for (const c of courses) {
  const s3 = c.slots[c.arrivee[2]]
  const s2 = c.slots[c.arrivee[1]]
  if (s3) { t3++; if (s3 >= 9) t3p9++; if (s3 >= 10) t3p10++ }
  if (s2) { t2++; if (s2 >= 10) t2p10++ }
}
console.log('\n⑤ LA PLACE QUI VIENT DU BAS')
console.log(`  3e place : P9+ ${pct(t3p9, t3)} · P10+ ${pct(t3p10, t3)}   (n=${t3})`)
console.log(`  2e place : P10+ ${pct(t2p10, t2)}   (n=${t2})`)
