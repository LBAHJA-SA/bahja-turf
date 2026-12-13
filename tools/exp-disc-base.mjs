/* ================================= LA BASE 1 ÉCOUTE-T-ELLE LA DISCIPLINE ? ===
 * 13/12/2026 — remarque du propriétaire : « BASE 1 (8 cases) لا يتغير مع
 * تغيير DISCIPLINE يعطي نفس النتائج » — la BASE 1 ne change pas quand on
 * change le sélecteur DISCIPLINE.
 *
 * Vérifié d'abord sur le 13/12 (tools/apercu-generateur.mjs) : avec les
 * cotes, BASE identique en ATTELÉ et en PLAT ; sans cotes, elle diffère.
 * Cause : le post-pass marché de la BASE 1 triait uniquement par cote.
 *
 * Ce script mesure, sur les courses à cotes PMU direct complètes :
 *   ① la QUALITÉ de la BASE quand le sélecteur = la discipline réelle de
 *      la course (production · marché pur · fusions alpha=0,5/1/2/4) ;
 *   ② la SENSIBILITÉ au sélecteur : même course jouée avec l'AUTRE grande
 *      discipline — la BASE (ensemble, puis séquence) et les combinaisons
 *      changent-elles ?
 *
 * Hors échantillon (base = dates strictement antérieures).
 *   node tools/exp-disc-base.mjs                  (400 dernières courses)
 *   node tools/exp-disc-base.mjs --limit=1076     (toutes)
 *   node tools/exp-disc-base.mjs --only=prod,tout,f1
 * ======================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots } from '../frontend/GENERATEUR/moteur.js'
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

/** cotes PMU direct du Quinté (ARCHIVE-QUINTE/data/{date}.json) — idem exp-base8. */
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
  b1: { typed: [], cible: 8 },
  n1: { typed: [], cible: 5 }, n2: { typed: [], cible: 5 }, n3: { typed: [], cible: 5 },
  n4: { typed: [], cible: 5 }, n5: { typed: [], cible: 5 },
}
const IDS = ['n1', 'n2', 'n3', 'n4', 'n5']

const VARIANTES = [
  { cle: 'prod', txt: 'production (sans marché)', marcheBase: null, alpha: 0, cotesOn: false },
  { cle: 'tout', txt: 'marché pur (actuel)', marcheBase: 'tout', alpha: 0, cotesOn: true },
  { cle: 'f05', txt: 'fusion α=0,5', marcheBase: 'fusion', alpha: 0.5, cotesOn: true },
  { cle: 'f075', txt: 'fusion α=0,75', marcheBase: 'fusion', alpha: 0.75, cotesOn: true },
  { cle: 'f1', txt: 'fusion α=1', marcheBase: 'fusion', alpha: 1, cotesOn: true },
  { cle: 'f15', txt: 'fusion α=1,5', marcheBase: 'fusion', alpha: 1.5, cotesOn: true },
  { cle: 'f2', txt: 'fusion α=2', marcheBase: 'fusion', alpha: 2, cotesOn: true },
  { cle: 'f4', txt: 'fusion α=4', marcheBase: 'fusion', alpha: 4, cotesOn: true },
].filter((v) => !ONLY.length || ONLY.includes(v.cle))

async function jouer(date, e, v, sel) {
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }
  const ordre = ordreDuJour(e)
  const out = await genererMoteur({
    ordre, discipline: sel, disciplineCourse: normDiscipline(e.discipline),
    ignored: [], lignes, db: dbPrev, hippodrome: e.hippodrome || null, distance: e.distance ?? null,
    milieu: 1, milieuTrio: 1, quotaP9: 1,
    cotes: v.cotesOn ? cotesDe(date) : null, marcheBase: v.marcheBase, marcheAlpha: v.alpha,
  })
  const arr = e.arrivee.slice(0, 5)
  const base = (out.b1 || []).slice()
  const combos = IDS.map((id) => (out[id] || []).slice())
  const setB = new Set(base)
  const union = new Set([...base, ...combos.flat()])
  const hits = arr.filter((n) => setB.has(n)).length
  const uHits = arr.filter((n) => union.has(n)).length
  return { base, combos, hits, uHits }
}

const vide = () => ({ n: 0, h5: 0, h4: 0, h3: 0, hx: 0, u5: 0, u4: 0, setSame: 0, seqSame: 0, comboSame: 0 })
const res = {}
const resH = { 1: {}, 2: {} }
for (const v of VARIANTES) { res[v.cle] = vide(); resH[1][v.cle] = vide(); resH[2][v.cle] = vide() }

console.log(`\nEXP DISC-BASE · ${cibles.length} courses à cotes complètes (les ${LIMIT} dernières) · hors échantillon\n`)
const milieuIx = Math.floor(cibles.length / 2)
let i = 0
for (const date of cibles) {
  const e = db[date]
  const disc = normDiscipline(e.discipline)
  const selVrai = disc === 'AUTRE' ? null : disc
  const selAlt = disc === 'ATTELÉ' ? 'PLAT' : 'ATTELÉ'
  const h = i < milieuIx ? 1 : 2
  for (const v of VARIANTES) {
    const a = await jouer(date, e, v, selVrai)
    const b = await jouer(date, e, v, selAlt)
    const o = res[v.cle]
    o.n++
    o.h5 += a.hits === 5 ? 1 : 0
    o.h4 += a.hits >= 4 ? 1 : 0
    o.h3 += a.hits >= 3 ? 1 : 0
    o.hx += a.hits
    o.u5 += a.uHits === 5 ? 1 : 0
    o.u4 += a.uHits >= 4 ? 1 : 0
    const setA = [...a.base].sort((x, y) => x - y).join('-')
    const setB = [...b.base].sort((x, y) => x - y).join('-')
    o.setSame += setA === setB ? 1 : 0
    o.seqSame += a.base.join('-') === b.base.join('-') ? 1 : 0
    o.comboSame += a.combos.map((c) => c.join('-')).join('|') === b.combos.map((c) => c.join('-')).join('|') ? 1 : 0
    const oh = resH[h][v.cle]
    oh.n++; oh.h4 += a.hits >= 4 ? 1 : 0; oh.hx += a.hits; oh.h5 += a.hits === 5 ? 1 : 0
  }
  i++
  if (i % 50 === 0) process.stdout.write(`  ... ${i}/${cibles.length}\r`)
}
process.stdout.write(' '.repeat(40) + '\r')

const pct = (x, n) => (n ? ((100 * x) / n).toFixed(1) + ' %' : '—')
const t = (h) => h.padStart(8)
console.log('① QUALITÉ DE LA BASE (sélecteur = discipline réelle de la course)')
console.log(`${'règle'.padEnd(26)} ${t('BASE 5/5')} ${t('BASE 4+')} ${t('BASE 3+')} ${t('x/5')} ${t('union 5/5')} ${t('union 4+')} ${t('4+ moit.1')} ${t('4+ moit.2')}`)
for (const v of VARIANTES) {
  const o = res[v.cle]
  console.log(`${v.txt.padEnd(26)} ${pct(o.h5, o.n).padStart(8)} ${pct(o.h4, o.n).padStart(8)} ${pct(o.h3, o.n).padStart(8)} ${(o.hx / o.n).toFixed(2).padStart(8)} ${pct(o.u5, o.n).padStart(8)} ${pct(o.u4, o.n).padStart(8)} ${pct(resH[1][v.cle].h4, resH[1][v.cle].n).padStart(8)} ${pct(resH[2][v.cle].h4, resH[2][v.cle].n).padStart(8)}`)
}

console.log('\n② SENSIBILITÉ AU SÉLECTEUR DISCIPLINE (même course, autre discipline)')
console.log(`${'règle'.padEnd(26)} ${t('BASE ens.')} ${t('BASE séq.')} ${t('combos id.')}   (100 % = insensible : le sélecteur ne change rien)`)
for (const v of VARIANTES) {
  const o = res[v.cle]
  console.log(`${v.txt.padEnd(26)} ${pct(o.setSame, o.n).padStart(8)} ${pct(o.seqSame, o.n).padStart(8)} ${pct(o.comboSame, o.n).padStart(8)}`)
}
