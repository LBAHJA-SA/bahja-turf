/* ================== LES COMBINAISONS DEPUIS LA BASE 1 ================
 * 13/12/2026 — ordre du propriétaire : « الأرقام التي اختيرت في BASE 1 هي
 * من يجب الاعتماد عليها في التركيبات الخماسية لا غير، ممكن إضافة رقم
 * اليها من P13+ » puis précisé : pool = 5 numéros P1-P8 + 4 numéros P9+
 * (BASE 8 + 1 P13+ ajouté), et les deux choix de LE GAGNANT forcés dans
 * la BASE (« الاختيارات عند المحرك لازالت جبانة »).
 *
 * Ce script compare, mêmes cotes/même pool (fusion α=1, gagnants imposés) :
 *   avant   → combosDepuisBase=0 (combinaisons libres, bundle précédent)
 *   apres   → combosDepuisBase=1, baseExtraP13=1 (pool de 9)
 *   strict  → combosDepuisBase=1, baseExtraP13=0 (pool de 8)
 * Métriques : BASE (le forçage des gagnants peut la changer), union des
 * 6 lignes, meilleure combinaison, part des combinaisons contenant le
 * numéro P13+ ajouté.
 *
 *   node tools/exp-combos-base.mjs [--limit=400|2000] [--only=avant,apres]
 * ==================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots, choisirPredictions, weekOfMonth } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
for (const d of Object.keys(db)) if (CARTE[d] && db[d]) db[d] = { ...db[d], discipline: CARTE[d] }

const args = process.argv.slice(2)
const opt = (n, def = null) => {
  const p = args.find((a) => a.startsWith(n + '='))
  return p ? p.slice(n.length + 1) : def
}
const LIMIT = Number(opt('--limit', 400)) || 400
const ONLY = (opt('--only', '') || '').split(',').filter(Boolean)

function cotesDe(date) {
  const f = path.join(RACINE, 'ARCHIVE-QUINTE', 'data', `${date}.json`)
  if (!fs.existsSync(f)) return null
  let j
  try { j = JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null }
  const ps = j.participants || []
  if (!ps.length) return null
  const out = {}
  for (const p of ps) {
    const n = Number(p.numPmu)
    const d1 = p.dernierRapportDirect && Number(p.dernierRapportDirect.rapport)
    const d2 = p.dernierRapportReference && Number(p.dernierRapportReference.rapport)
    const v = Number.isFinite(d1) && d1 > 1 ? d1 : (Number.isFinite(d2) && d2 > 1 ? d2 : null)
    if (Number.isFinite(n) && v) out[n] = v
  }
  return Object.keys(out).length >= Math.max(8, ps.length * 0.8) ? out : null
}

function ordreDuJour(e) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [
    ...synthe.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  const slots = attributionSlots(e.synthese, e.runners)
  for (const c of ordre) c.slot = slots[c.num]
  return ordre
}

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})
const cibles = dates.filter((d) => cotesDe(d) !== null).slice(-LIMIT)

const lignes = {
  b1: { typed: [], cible: 9 },
  n1: { typed: [], cible: 5 }, n2: { typed: [], cible: 5 }, n3: { typed: [], cible: 5 },
  n4: { typed: [], cible: 5 }, n5: { typed: [], cible: 5 },
}
const IDS = ['n1', 'n2', 'n3', 'n4', 'n5']

const VARIANTES = [
  { cle: 'avant', txt: 'avant (combos libres)', minBase: 0, force: 0, baseExtraP13: 1 },
  { cle: 'semaine', txt: 'avant + filtre semaine', minBase: 0, force: 0, baseExtraP13: 1, semaine: 1 },
  { cle: 'min3', txt: 'NEW ≥3 du pool', minBase: 3, force: 1, baseExtraP13: 1 },
  { cle: 'min3a05', txt: '≥3 α=0,5', minBase: 3, force: 1, baseExtraP13: 1, alpha: 0.5 },
  { cle: 'min3a05not3', txt: '≥3 α=0,5 · t3 libre (contrôle trio coupé)', minBase: 3, force: 1, baseExtraP13: 1, alpha: 0.5, trioMin: 0, trioMax: 0 },
  { cle: 'min3a05t1', txt: '≥3 α=0,5 · t3 dans 1 combo', minBase: 3, force: 1, baseExtraP13: 1, alpha: 0.5, trioMin: 1, trioMax: 1 },
  { cle: 'min3a0', txt: '≥3 marché pur α=0', minBase: 3, force: 1, baseExtraP13: 1, alpha: 0 },
  { cle: 'min3nf', txt: '≥3 sans forçage gagnants', minBase: 3, force: 0, baseExtraP13: 1 },
  { cle: 'min4', txt: '≥4 du pool', minBase: 4, force: 1, baseExtraP13: 1 },
  { cle: 'strict', txt: 'pool BASE seul (8)', minBase: 5, force: 1, baseExtraP13: 0 },
].filter((v) => !ONLY.length || ONLY.includes(v.cle))

async function jouer(date, e, v) {
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }
  const ordre = ordreDuJour(e)
  const disc = normDiscipline(e.discipline)
  const cotesJour = cotesDe(date)
  const pred = choisirPredictions({ ordre, discipline: null, disciplineCourse: disc, db: dbPrev, departs: null, hippodrome: e.hippodrome, distance: e.distance, cotes: cotesJour })
  const out = await genererMoteur({
    ordre, discipline: null, disciplineCourse: disc,
    ignored: [], lignes, db: dbPrev, hippodrome: e.hippodrome || null, distance: e.distance ?? null,
    milieu: 1, milieuTrio: 1, quotaP9: 1, cotes: cotesJour,
    gagnants: [pred?.gagnant1, pred?.gagnant2],
    combosMinBase: v.minBase, gagnantsDansBase: v.force, baseExtraP13: v.baseExtraP13,
    marcheAlpha: v.alpha ?? 1,
    trioCombosMin: v.trioMin ?? 2, trioCombosMax: v.trioMax ?? 3,
    semaine: v.semaine ? weekOfMonth(date) : null, dateCourse: date,
  })
  const sl = {}
  for (const c of ordre) sl[c.num] = c.slot
  const arr = e.arrivee.slice(0, 5)
  const base = (out.b1 || []).slice()
  const combos = IDS.map((id) => (out[id] || []).slice())
  const setB = new Set(base)
  const union = new Set([...base, ...combos.flat()])
  const hits = arr.filter((n) => setB.has(n)).length
  const uHits = arr.filter((n) => union.has(n)).length
  const best = Math.max(0, ...combos.map((c) => arr.filter((n) => c.includes(n)).length))
  const extraDansCombos = combos.filter((c) => c.some((n) => !setB.has(n))).length
  const nbBaseParCombo = combos.map((c) => c.filter((n) => setB.has(n)).length)
  const g1 = pred?.gagnant1
  const g2 = pred?.gagnant2
  const bandeDe = (s) => (s == null ? '?' : s <= 4 ? 'P1-4' : s <= 8 ? 'P5-8' : s <= 12 ? 'P9-12' : 'P13+')
  const bandes = {}
  for (const n of arr) {
    const b = bandeDe(sl[n])
    bandes[b] ||= { arr: 0, pris: 0 }
    bandes[b].arr++
    if (setB.has(n)) bandes[b].pris++
  }
  const placeG1 = g1 != null ? arr.indexOf(g1) + 1 : 0 // 0 = hors top5
  return {
    bandes, placeG1,
    hits, uHits, best,
    baseContientG1: g1 != null && setB.has(g1) ? 1 : 0,
    baseContientG2: g2 != null && setB.has(g2) ? 1 : 0,
    combosTousG1: g1 != null && combos.every((c) => c.includes(g1)) ? 1 : 0,
    extraDansCombos, combosN: combos.length, nbBaseParCombo,
  }
}

const vide = () => ({ n: 0, h5: 0, h4: 0, h3: 0, hx: 0, u5: 0, u4: 0, c5: 0, c4: 0, bg1: 0, bg2: 0, tousG1: 0, extra: 0, combosN: 0, nbBase: [0, 0, 0, 0, 0, 0], bandes: {}, g1places: [0, 0, 0, 0, 0, 0] })
const res = {}
const resH = { 1: {}, 2: {} }
for (const v of VARIANTES) { res[v.cle] = vide(); resH[1][v.cle] = vide(); resH[2][v.cle] = vide() }

console.log(`\nEXP COMBOS-DEPUIS-BASE · ${cibles.length} courses à cotes complètes · hors échantillon\n`)
const milieuIx = Math.floor(cibles.length / 2)
let i = 0
for (const date of cibles) {
  const e = db[date]
  const h = i < milieuIx ? 1 : 2
  for (const v of VARIANTES) {
    const r = await jouer(date, e, v)
    const o = res[v.cle]
    o.n++
    o.h5 += r.hits === 5 ? 1 : 0
    o.h4 += r.hits >= 4 ? 1 : 0
    o.h3 += r.hits >= 3 ? 1 : 0
    o.hx += r.hits
    o.u5 += r.uHits === 5 ? 1 : 0
    o.u4 += r.uHits >= 4 ? 1 : 0
    o.c5 += r.best === 5 ? 1 : 0
    o.c4 += r.best >= 4 ? 1 : 0
    o.bg1 += r.baseContientG1; o.bg2 += r.baseContientG2; o.tousG1 += r.combosTousG1
    o.extra += r.extraDansCombos; o.combosN += r.combosN
    for (const k of r.nbBaseParCombo) o.nbBase[Math.min(5, k)]++
    for (const [b, v] of Object.entries(r.bandes || {})) {
      o.bandes[b] ||= { arr: 0, pris: 0 }
      o.bandes[b].arr += v.arr; o.bandes[b].pris += v.pris
    }
    if (r.placeG1 != null) o.g1places[Math.min(5, r.placeG1)]++
    const oh = resH[h][v.cle]
    oh.n++; oh.u5 += r.uHits === 5 ? 1 : 0; oh.h4 += r.hits >= 4 ? 1 : 0
  }
  i++
  if (i % 100 === 0) process.stdout.write(`  ... ${i}/${cibles.length}\r`)
}
process.stdout.write(' '.repeat(40) + '\r')

const pct = (x, n) => (n ? ((100 * x) / n).toFixed(1) + ' %' : '—')
const t = (h) => h.padStart(9)
console.log(`${'règle'.padEnd(24)} ${t('BASE 5/5')} ${t('BASE 4+')} ${t('BASE 3+')} ${t('x/5')} ${t('union 5/5')} ${t('union 4+')} ${t('1combo5')} ${t('1combo4')}`)
for (const v of VARIANTES) {
  const o = res[v.cle]
  console.log(`${v.txt.padEnd(24)} ${pct(o.h5, o.n).padStart(9)} ${pct(o.h4, o.n).padStart(9)} ${pct(o.h3, o.n).padStart(9)} ${(o.hx / o.n).toFixed(2).padStart(9)} ${pct(o.u5, o.n).padStart(9)} ${pct(o.u4, o.n).padStart(9)} ${pct(o.c5, o.n).padStart(9)} ${pct(o.c4, o.n).padStart(9)}`)
}
console.log(`\n${'règle'.padEnd(24)} ${t('g1∈BASE')} ${t('g2∈BASE')} ${t('g1 partout')} ${t('extra P13+')}`)
for (const v of VARIANTES) {
  const o = res[v.cle]
  console.log(`${v.txt.padEnd(24)} ${pct(o.bg1, o.n).padStart(9)} ${pct(o.bg2, o.n).padStart(9)} ${pct(o.tousG1, o.n).padStart(9)} ${pct(o.extra, o.combosN).padStart(9)}`)
}
console.log('\nnombres de la BASE (8) par combinaison — distribution 0..5 :')
for (const v of VARIANTES) {
  const o = res[v.cle]
  const tot = o.nbBase.reduce((a, b) => a + b, 0) || 1
  console.log(`  ${v.txt.padEnd(24)} ${o.nbBase.map((x, k) => `${k}:${pct(x, tot)}`).join(' ')}`)
}
console.log('\nARRIVANTS PRIS DANS LA BASE PAR BANDE (couverture) :')
for (const v of VARIANTES) {
  const o = res[v.cle]
  const cells = ['P1-4', 'P5-8', 'P9-12', 'P13+'].map((b) => {
    const x = o.bandes[b]
    return x ? `${b} ${pct(x.pris, x.arr)} (${x.arr})` : `${b} —`
  }).join(' · ')
  console.log(`  ${v.txt.padEnd(24)} ${cells}`)
}
console.log('\nPLACE RÉELLE DU GAGNANT 1 (1=pas en top5) :')
for (const v of VARIANTES) {
  const o = res[v.cle]
  console.log(`  ${v.txt.padEnd(24)} ${o.g1places.map((x, k) => `${k}:${pct(x, o.n)}`).join(' ')}`)
}
console.log('\nunion 5/5 par moitié :')
for (const v of VARIANTES) {
  console.log(`  ${v.txt.padEnd(24)} ${pct(resH[1][v.cle].u5, resH[1][v.cle].n).padStart(9)} · ${pct(resH[2][v.cle].u5, resH[2][v.cle].n).padStart(9)}`)
}
