/* ================================================== LE GAGNANT ET LES PLACES ===
 * 13/12/2026 — demandes du propriétaire :
 *
 *  ① « LE GAGNANT a choisi 18 et 10. Le générateur doit respecter 18 et le
 *     mettre dans les cinq combinaisons, et 10 dans deux ou trois. »
 *  ② « L'ordre des P dans chaque combinaison est très important : le 3e,
 *     parfois le 2e, parfois tous viennent de P10+. »
 *  ③ « La plupart du temps P1-P4 ne donne qu'un ou deux chevaux. »
 *
 * Ce script mesure chaque demande séparément, sur l'archive, hors échantillon
 * (base = dates strictement antérieures), et dit le prix de chacune.
 *
 *   node tools/exp-gagnants.mjs                 (toutes les courses)
 *   node tools/exp-gagnants.mjs --limit=400     (les 400 dernières)
 * ======================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots, choisirPredictions } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
for (const d of Object.keys(db)) if (CARTE[d] && db[d]) db[d] = { ...db[d], discipline: CARTE[d] }

const args = process.argv.slice(2)
const LIMIT = Number(args.find((a) => a.startsWith('--limit='))?.split('=')[1] || 0) || 0

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})
const cibles = LIMIT ? dates.slice(-LIMIT) : dates

const lignes = {
  b1: { typed: [], cible: 8 },
  n1: { typed: [], cible: 5 },
  n2: { typed: [], cible: 5 },
  n3: { typed: [], cible: 5 },
  n4: { typed: [], cible: 5 },
  n5: { typed: [], cible: 5 },
}
const ids = ['n1', 'n2', 'n3', 'n4', 'n5']

function ordreDuJour(e) {
  const partants = new Set(e.runners.filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [
    ...synthe.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  const slots = attributionSlots(e.synthese, e.runners)
  for (const c of ordre) c.slot = slots[c.num]
  return ordre
}

const VIDE = () => ({
  n: 0, union5: 0, union4: 0, combos5: 0, best4: 0,
  g1arrive: 0, g1couvert: 0, g2arrive: 0, g2couvert: 0,
  premier: 0, troisiemeOk: 0, placesExactes: 0, trioSet: 0, p10place3: 0, combos: 0,
  p14: [0, 0, 0, 0, 0, 0],
  p58: [0, 0, 0, 0, 0, 0],
  base14: 0, base58: 0,
})
const add = (o, r) => {
  for (const k of Object.keys(o)) {
    if (k === 'p14' || k === 'p58') { r[k].forEach((v, i) => { o[k][i] += v }); continue }
    o[k] += r[k]
  }
}

async function jouer(date, e, params) {
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }
  const ordre = ordreDuJour(e)
  const disc = normDiscipline(e.discipline)
  const pred = choisirPredictions({ ordre, discipline: null, disciplineCourse: disc, db: dbPrev, departs: null, hippodrome: e.hippodrome, distance: e.distance })
  const g1 = pred?.gagnant1 ?? null
  const g2 = pred?.gagnant2 ?? null
  const out = await genererMoteur({
    ordre, discipline: null, disciplineCourse: disc, ignored: [], lignes, db: dbPrev,
    hippodrome: e.hippodrome || null, distance: e.distance ?? null,
    milieu: 1, milieuTrio: 1, quotaP9: 1, cotes: null,
    gagnants: params.gagnants ? [g1, g2] : null,
    gagnant1Combos: 5,
    gagnant2Combos: params.g2 ?? 3,
    plafondP1P4: params.plafond ?? null,
    plafondP5P8: params.p58 ?? null,
    partBas: params.bas ?? 5,
    ordrePlaces: params.ordre ?? 1,
    p10Place3: params.p10 ?? 0,
  })
  const sl = {}
  for (const c of ordre) sl[c.num] = c.slot
  const arr = e.arrivee.slice(0, 5)
  const base = out.b1 || []
  const combos = ids.map((id) => (out[id] || []).slice())
  const union = new Set([...base, ...combos.flat()])
  const hits = (t) => arr.filter((n) => t.includes(n)).length
  const best = Math.max(0, ...combos.map(hits))
  const r = VIDE()
  r.n = 1
  r.union5 = arr.every((n) => union.has(n)) ? 1 : 0
  r.union4 = arr.filter((n) => union.has(n)).length >= 4 ? 1 : 0
  r.combos5 = best === 5 ? 1 : 0
  r.best4 = best >= 4 ? 1 : 0
  r.g1arrive = g1 != null && arr.includes(g1) ? 1 : 0
  r.g1couvert = g1 != null && combos.some((c) => c.includes(g1)) ? 1 : 0
  r.g2arrive = g2 != null && arr.includes(g2) ? 1 : 0
  r.g2couvert = g2 != null && combos.some((c) => c.includes(g2)) ? 1 : 0
  r.premier = combos.filter((c) => c[0] === arr[0]).length
  r.troisiemeOk = combos.filter((c) => c[2] === arr[2]).length
  r.placesExactes = combos.reduce((a, c) => a + c.filter((n, i) => n === arr[i]).length, 0)
  r.trioSet = combos.filter((c) => {
    const t = new Set(c.slice(0, 3))
    return arr.slice(0, 3).every((n) => t.has(n))
  }).length
  r.p10place3 = combos.filter((c) => (sl[c[2]] ?? 0) >= 10).length
  r.combos = combos.length
  for (const c of combos) {
    let k14 = 0, k58 = 0
    for (const n of c) {
      const s = sl[n]
      if (s != null && s <= 4) k14++
      else if (s != null && s <= 8) k58++
    }
    r.p14[Math.min(5, k14)]++
    r.p58[Math.min(5, k58)]++
  }
  for (const n of base) {
    const s = sl[n]
    if (s != null && s <= 4) r.base14++
    else if (s != null && s <= 8) r.base58++
  }
  return r
}

const args2 = process.argv.slice(2)
const ONLY = (args2.find((a) => a.startsWith('--only='))?.split('=')[1] || '').split(',').filter(Boolean)
const VARIANTES = [
  { cle: 'production', gagnants: 0, g2: 0, plafond: null, ordre: 0, txt: 'production (ordre du pattern)' },
  { cle: 'g13', gagnants: 1, g2: 3, plafond: null, ordre: 1, p10: 1, bas: 5, txt: 'gagnants 5/3 seuls (sans plafond)' },
  { cle: 'a', gagnants: 1, g2: 3, plafond: [2, 2, 3, 3, 3], p58: 2, ordre: 1, p10: 1, bas: 5, txt: 'P1-P4 2-2-3-3-3 & P5-P8<=2 (5 bas)' },
  { cle: 'b', gagnants: 1, g2: 3, plafond: [2, 3, 3, 3, 3], p58: 2, ordre: 1, p10: 1, bas: 5, txt: 'P1-P4 2-3-3-3-3 & P5-P8<=2 (5 bas)' },
  { cle: 'c', gagnants: 1, g2: 3, plafond: 3, p58: 2, ordre: 1, p10: 1, bas: 5, txt: 'PRODUCTION · P1-P4<=3 & P5-P8<=2' },
  { cle: 'd', gagnants: 1, g2: 3, plafond: 3, p58: 2, ordre: 1, p10: 0, bas: 5, txt: 'idem c, sans P10 forcé en 3e' },
  { cle: 'e', gagnants: 1, g2: 3, plafond: 3, p58: 2, ordre: 0, p10: 0, bas: 5, txt: 'idem c, ordre du pattern' },
].filter((v) => !ONLY.length || ONLY.includes(v.cle))

console.log(`\nEXP GAGNANTS/PLACES · ${cibles.length} courses · hors échantillon\n`)
const res = {}
const resH = { 1: {}, 2: {} }
for (const v of VARIANTES) { res[v.cle] = VIDE(); resH[1][v.cle] = VIDE(); resH[2][v.cle] = VIDE() }
let i = 0
const milieu = Math.floor(cibles.length / 2)
for (const date of cibles) {
  const h = i < milieu ? 1 : 2
  for (const v of VARIANTES) {
    const r = await jouer(date, db[date], v)
    add(res[v.cle], r)
    add(resH[h][v.cle], r)
  }
  i++
  if (i % 50 === 0) process.stdout.write(`  ... ${i}/${cibles.length}\r`)
}
process.stdout.write(' '.repeat(40) + '\r')

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + ' %' : '—')
const t = (h) => `${h.padStart(7)}`
console.log(`${'règle'.padEnd(42)} ${t('union5')} ${t('union4')} ${t('1combo5')} ${t('1combo4')} ${t('g1 pris')} ${t('g2 pris')}`)
for (const v of VARIANTES) {
  const o = res[v.cle]
  console.log(`${v.txt.padEnd(42)} ${pct(o.union5, o.n).padStart(7)} ${pct(o.union4, o.n).padStart(7)} ${pct(o.combos5, o.n).padStart(7)} ${pct(o.best4, o.n).padStart(7)} ${pct(o.g1couvert, o.n).padStart(7)} ${pct(o.g2couvert, o.n).padStart(7)}`)
}

console.log(`\nORDRE DU TICKET (5 combinaisons × ${cibles.length} courses)`)
console.log(`${'règle'.padEnd(42)} ${t('1er juste')} ${t('3e juste')} ${t('places/c')} ${t('trio set')} ${t('3e=P10+')}`)
for (const v of VARIANTES) {
  const o = res[v.cle]
  console.log(`${v.txt.padEnd(42)} ${pct(o.premier, o.combos).padStart(7)} ${pct(o.troisiemeOk, o.combos).padStart(7)} ${(o.placesExactes / (o.combos || 1)).toFixed(2).padStart(7)} ${pct(o.trioSet, o.combos).padStart(7)} ${pct(o.p10place3, o.combos).padStart(7)}`)
}

console.log('\nSTABILITÉ — union 5/5 par moitié')
console.log(`${'règle'.padEnd(42)} ${t('moitié 1')} ${t('moitié 2')}`)
for (const v of VARIANTES) {
  console.log(`${v.txt.padEnd(42)} ${pct(resH[1][v.cle].union5, resH[1][v.cle].n).padStart(7)} ${pct(resH[2][v.cle].union5, resH[2][v.cle].n).padStart(7)}`)
}

console.log('\nNOMBRE DE P1-P4 PAR COMBINAISON (réel : 1 ou 2 → 63,9 % · 3 → 28,0 % · 4 → 4,0 %)')
for (const v of VARIANTES) {
  const o = res[v.cle]
  const tot = o.p14.reduce((a, b) => a + b, 0) || 1
  console.log(`  ${v.txt.padEnd(44)} ${o.p14.map((x, k) => `${k}:${pct(x, tot)}`).join(' ')}`)
}

console.log('\nNOMBRE DE P5-P8 PAR COMBINAISON (réel : 0 → 10,2 % · 1 → 41,2 % · 2 → 38,1 % · 3+ → 10,5 %)')
for (const v of VARIANTES) {
  const o = res[v.cle]
  const tot = o.p58.reduce((a, b) => a + b, 0) || 1
  console.log(`  ${v.txt.padEnd(44)} ${o.p58.map((x, k) => `${k}:${pct(x, tot)}`).join(' ')}`)
}

console.log('\nCOMPOSITION DE LA BASE (moyenne par ticket de 8)')
console.log(`  ${'règle'.padEnd(44)} ${t('P1-P4')} ${t('P5-P8')} ${t('P9+')}`)
for (const v of VARIANTES) {
  const o = res[v.cle]
  const n = o.n || 1
  console.log(`  ${v.txt.padEnd(44)} ${(o.base14 / n).toFixed(2).padStart(7)} ${(o.base58 / n).toFixed(2).padStart(7)} ${((8 * n - o.base14 - o.base58) / n).toFixed(2).padStart(7)}`)
}

console.log('\nLE GAGNANT ARRIVE-T-IL ? (fait d\'archive, indépendant de la règle)')
const o = res.production
console.log(`  gagnant1 dans le quinté ${pct(o.g1arrive, o.n)} · gagnant2 dans le quinté ${pct(o.g2arrive, o.n)}`)
