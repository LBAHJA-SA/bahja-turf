/* ============================================================ DIAGNOSTIC ===
 * 13/12/2026 — « le générateur perd par le CHOIX, pas par la LARGEUR ».
 *
 * Prend les N derniers Quintés de l'archive (défaut 30, `node
 * tools/diag-choix.mjs 60`) et classe chaque arrivant du quinté dans un
 * destin : couvert par la BASE 1 · perdu par le CHOIX (le bloc avait la place
 * mais un autre cheval a été pris) · perdu par la LARGEUR (aucun siège dans
 * son bloc).
 *
 * Ce que la mesure a donné le 13/12 (60 courses, 300 arrivants) :
 *   couverts 91,3 % · CHOIX 8,7 % · LARGEUR 0,0 %
 *   P1-4 0,0 % · P5-8 10,0 % · P9-12 20,3 % · P13+ 16,1 %
 * → la structure 5+3 était bonne, c'est la provenance du choix qui péchait :
 *   d'où la règle du marché dans `genererMoteur` (MOTEUR.md §⑪, AGENTS §18.16).
 * ======================================================================== */
import fs from 'node:fs'
import { genererMoteur, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const raw = JSON.parse(fs.readFileSync(new URL('../data/synthese.json', import.meta.url), 'utf8'))
const carte = JSON.parse(fs.readFileSync(new URL('../data/disciplines.json', import.meta.url), 'utf8'))
const db = {}
for (const [k, e] of Object.entries(raw)) db[k] = carte[k] ? { ...e, discipline: carte[k] } : e

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 && Array.isArray(e.synthese) && e.synthese.length >= 10 && Array.isArray(e.runners) && e.runners.length >= 10
})
const N = Number(process.argv[2] || 30)
const last = dates.slice(-N)

const band = (s) => (s <= 4 ? 'P1-4' : s <= 8 ? 'P5-8' : s <= 12 ? 'P9-12' : 'P13+')
const BANDS = ['P1-4', 'P5-8', 'P9-12', 'P13+']

const tot = { courses: 0, arr: 0, couverts: 0, choix: 0, largeur: 0, base5: 0, base4: 0, bestCombo5: 0, union5: 0 }
const parBande = Object.fromEntries(BANDS.map((b) => [b, { arr: 0, couverts: 0, choix: 0, largeur: 0 }]))
const exemples = []

for (const d of last) {
  const e = db[d]
  const sl = attributionSlots(e.synthese, e.runners)
  const partants = new Set(e.runners)
  const syn = e.synthese.filter((n) => partants.has(n))
  const ordre = [
    ...syn.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !syn.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  for (const c of ordre) c.slot = sl[c.num]
  const lignes = { b1: { typed: [], cible: 8 }, n1: { typed: [], cible: 5 }, n2: { typed: [], cible: 5 }, n3: { typed: [], cible: 5 }, n4: { typed: [], cible: 5 }, n5: { typed: [], cible: 5 } }
  const dbPrev = {}
  for (const k of Object.keys(db).sort()) { if (k >= d) break; dbPrev[k] = db[k] }
  const out = await genererMoteur({ ordre, discipline: null, disciplineCourse: normDiscipline(e.discipline), ignored: [], lignes, db: dbPrev, hippodrome: e.hippodrome, distance: e.distance, milieu: 1, milieuTrio: 1, quotaP9: 1 })
  const base = out.b1 || []
  const combos = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => out[id] || []).filter((c) => c.length)
  const union = new Set([...base, ...combos.flat()])
  const arr = e.arrivee.slice(0, 5)
  const hit = (xs) => arr.filter((n) => xs.includes(n)).length

  tot.courses++
  if (hit(base) === 5) tot.base5++
  if (hit(base) >= 4) tot.base4++
  const best = Math.max(0, ...combos.map(hit))
  if (best === 5) tot.bestCombo5++
  if (hit([...union]) === 5) tot.union5++

  let ligne = `${d} ${e.hippodrome} : ${arr.join('-')} (${arr.map((n) => 'P' + sl[n]).join(' ')})`
  for (const n of arr) {
    const b = band(sl[n])
    const couvert = union.has(n)
    const bandePresente = [...union].some((x) => band(sl[x]) === b)
    tot.arr++
    parBande[b].arr++
    if (couvert) { tot.couverts++; parBande[b].couverts++ }
    else if (bandePresente) { tot.choix++; parBande[b].choix++ }
    else { tot.largeur++; parBande[b].largeur++ }
  }
  const manques = arr.filter((n) => !union.has(n)).map((n) => `${n}(${band(sl[n])}${[...union].some((x) => band(sl[x]) === band(sl[n])) ? ' choix' : ' largeur'})`)
  ligne += ` | manques: ${manques.join(' ') || '—'}`
  exemples.push(ligne)
}

const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '—')
console.log(`\nDIAGNOSTIC GENERATEUR · ${N} dernieres courses (${last[0]} → ${last[last.length - 1]})`)
console.log(`  BASE 8 : 5/5 ${pct(tot.base5, tot.courses)} · 4+ ${pct(tot.base4, tot.courses)} · meilleure combo 5/5 ${pct(tot.bestCombo5, tot.courses)} · union 5/5 ${pct(tot.union5, tot.courses)}`)
console.log(`\n  ARRIVANTS (${tot.arr}) : couverts ${pct(tot.couverts, tot.arr)} · perdus par CHOIX ${pct(tot.choix, tot.arr)} · perdus par LARGEUR ${pct(tot.largeur, tot.arr)}`)
console.log('\n  par bande :')
for (const b of BANDS) {
  const o = parBande[b]
  console.log(`    ${b.padEnd(6)} arr ${String(o.arr).padStart(4)}  couverts ${pct(o.couverts, o.arr).padStart(6)}  choix ${pct(o.choix, o.arr).padStart(6)}  largeur ${pct(o.largeur, o.arr).padStart(6)}`)
}
console.log('\n  detail des manques :')
for (const l of exemples) console.log('   ', l)
