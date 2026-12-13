/* ⭐ 13/12/2026 — MESURE DE LA BASE 1 (8 chevaux) : carnet vs marché.
 *
 * Question du propriétaire : « comment réparer les tickets du générateur et
 * améliorer le choix des huit chevaux ? »
 *
 * Diagnostic (tools/diag-gen-tmp.mjs, 60 courses) : 0 % de pertes par largeur,
 * 8,7 % par choix, concentrées P5-8 / P9-12 / P13+ ; P1-4 à 0 %.
 *
 * Ce script compare, sur le MÊME moteur et le MÊME pool (discipline) :
 *   production        → balayage d'archive (fréquence marginale)
 *   --marche=hauts    → les 3 hauts = cote la plus courte de chaque sous-bande
 *   --marche=hauts+mid→ idem + P5-P8 à la cote
 *   --marche=tout     → les 5 bas à la cote + hauts par bande
 *
 * Métriques : BASE 5/5 · 4+ · 3+ · moyenne x/5 · couverture par bande de
 * carnet · union des combinaisons (contrôle : ne doit pas s'effondrer).
 * Hors échantillon (base = dates strictement antérieures) et moitié/moitié.
 *
 *   node tools/exp-base8.mjs --marche=hauts
 *   node tools/exp-base8.mjs --marche=hauts+mid --limit=200
 */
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
  const i = args.indexOf(n)
  if (i >= 0) return args[i + 1] ?? true
  const p = args.find((a) => a.startsWith(n + '='))
  return p ? p.slice(n.length + 1) : def
}
const MARQUE = opt('--marche', null)
const LIMIT = Number(opt('--limit', 0)) || 0

/** cotes PMU direct du Quinté (ARCHIVE-QUINTE/data/{date}.json). */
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

const lignes = {
  b1: { typed: [], cible: 8 },
  n1: { typed: [], cible: 5 },
  n2: { typed: [], cible: 5 },
  n3: { typed: [], cible: 5 },
  n4: { typed: [], cible: 5 },
  n5: { typed: [], cible: 5 },
}

const bande = (s) => (s <= 4 ? 'P1-4' : s <= 8 ? 'P5-8' : s <= 12 ? 'P9-12' : 'P13+')
const BANDES = ['P1-4', 'P5-8', 'P9-12', 'P13+']
const vide = () => ({ n: 0, struct: 0, h5: 0, h4: 0, h3: 0, hx: 0, u5: 0, u4: 0, bandes: Object.fromEntries(BANDES.map((b) => [b, { arr: 0, pris: 0 }])) })
const cumule = (o, r) => {
  o.n++; o.struct += r.struct; o.h5 += r.h5; o.h4 += r.h4; o.h3 += r.h3; o.hx += r.hx; o.u5 += r.u5; o.u4 += r.u4
  for (const b of BANDES) { o.bandes[b].arr += r.bandes[b].arr; o.bandes[b].pris += r.bandes[b].pris }
}

async function jouer(date, e, marche) {
  const dbPrev = {}
  for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }
  const ordre = ordreDuJour(e)
  const cotes = cotesDe(date)
  const out = await genererMoteur({
    ordre, discipline: normDiscipline(e.discipline), disciplineCourse: normDiscipline(e.discipline),
    ignored: [], lignes, db: dbPrev, hippodrome: e.hippodrome || null, distance: e.distance ?? null,
    milieu: 1, milieuTrio: 1, quotaP9: 1, cotes, marcheBase: marche,
  })
  const sl = {}
  for (const c of ordre) sl[c.num] = c.slot
  const arr = e.arrivee.slice(0, 5)
  const base = (out.b1 || []).slice(0, 8)
  const setB = new Set(base)
  const combos = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => out[id] || []).filter((c) => c.length === 5)
  const union = new Set([...base, ...combos.flat()])
  const hits = arr.filter((n) => setB.has(n)).length
  const uHits = arr.filter((n) => union.has(n)).length
  const bas = base.filter((n) => (sl[n] ?? 99) <= 8).length
  const hauts = base.filter((n) => (sl[n] ?? 0) >= 9).length
  const struct = base.length === 8 && bas === 5 && hauts === 3 ? 1 : 0
  const bandes = Object.fromEntries(BANDES.map((b) => [b, { arr: 0, pris: 0 }]))
  for (const n of arr) {
    const b = bande(sl[n])
    bandes[b].arr++
    if (setB.has(n)) bandes[b].pris++
  }
  return { struct, h5: hits === 5 ? 1 : 0, h4: hits >= 4 ? 1 : 0, h3: hits >= 3 ? 1 : 0, hx: hits, u5: uHits === 5 ? 1 : 0, u4: uHits >= 4 ? 1 : 0, bandes }
}

const cibles = dates.filter((d) => {
  const e = db[d]
  return cotesDe(d) !== null && e && e.arrivee && e.arrivee.length >= 5
}).slice(0, LIMIT || undefined)

console.log(`\nEXP BASE 8 · ${cibles.length} courses à cotes complètes`)
const MARQUES = MARQUE ? [String(MARQUE)] : ['hauts', 'hauts+mid', 'tout']
const prod = vide()
const vars = Object.fromEntries(MARQUES.map((m) => [m, vide()]))
const moities = { 1: { prod: vide(), vars: Object.fromEntries(MARQUES.map((m) => [m, vide()])) }, 2: { prod: vide(), vars: Object.fromEntries(MARQUES.map((m) => [m, vide()])) } }
const DERNIER = MARQUES[MARQUES.length - 1]
const grand = (d) => (d === 'ATTELÉ' ? 'TROT/ATTELE' : d === 'PLAT' ? 'PLAT' : (d === 'HAIE' || d === 'STEEPLE') ? 'OBSTACLE' : 'AUTRE')
const parDisc = {}
const details = []
const milieu = Math.floor(cibles.length / 2)
let i = 0
for (const date of cibles) {
  const e = db[date]
  const a = await jouer(date, e, null)
  cumule(prod, a)
  const h = i < milieu ? 1 : 2
  cumule(moities[h].prod, a)
  for (const m of MARQUES) {
    const b = await jouer(date, e, m)
    cumule(vars[m], b)
    cumule(moities[h].vars[m], b)
    if (m === DERNIER) {
      details.push({ a, b })
      const g = grand(normDiscipline(e.discipline))
      if (!parDisc[g]) parDisc[g] = { n: 0, pa: vide(), pb: vide() }
      parDisc[g].n++
      cumule(parDisc[g].pa, a); cumule(parDisc[g].pb, b)
    }
  }
  i++
  if (i % 50 === 0) process.stdout.write(`  ... ${i}/${cibles.length}\r`)
}
process.stdout.write(' '.repeat(40) + '\r')

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + ' %' : '—')
const ligne = (nom, o) => `${nom.padEnd(22)} ${pct(o.h5, o.n).padStart(7)} ${pct(o.h4, o.n).padStart(7)} ${pct(o.h3, o.n).padStart(7)} ${(o.hx / o.n).toFixed(2).padStart(5)}   ${pct(o.u5, o.n).padStart(7)} ${pct(o.u4, o.n).padStart(7)}`
console.log(`\n${'règle'.padEnd(22)} ${'BASE5/5'.padStart(7)} ${'BASE4+'.padStart(7)} ${'BASE3+'.padStart(7)} ${'x/5'.padStart(5)}   ${'union5'.padStart(7)} ${'union4'.padStart(7)}`)
console.log(ligne('production', prod))
for (const m of MARQUES) console.log(ligne(`marche=${m}`, vars[m]))
console.log(`\nstructure 5 bas + 3 hauts tenue : ${pct(prod.struct, prod.n)} (production) · ${MARQUES.map((m) => pct(vars[m].struct, vars[m].n)).join(' · ')}`)

console.log('\ncouverture des arrivants par bande (production → marché) :')
for (const b of BANDES) {
  const p = prod.bandes[b]
  const cols = MARQUES.map((m) => pct(vars[m].bandes[b].pris, vars[m].bandes[b].arr).padStart(7)).join(' → ')
  console.log(`  ${b.padEnd(6)} ${String(p.arr).padStart(4)} arrivants   ${pct(p.pris, p.arr).padStart(7)} → ${cols}`)
}

console.log('\nmoitié par moitié :')
for (const h of [1, 2]) {
  console.log(`  M${h} ${ligne('production', moities[h].prod).slice(23)}`)
  for (const m of MARQUES) console.log(`  M${h} ${ligne(`marche=${m}`, moities[h].vars[m]).slice(23)}`)
}

/* discipline + bootstrap apparié : est-ce un vrai signal ou du bruit ? */
console.log(`\npar discipline · production → marche=${DERNIER} (BASE 5/5 · 4+ · 3+) :`)
for (const [g, o] of Object.entries(parDisc).sort((x, y) => y[1].n - x[1].n)) {
  const f = (v) => `${pct(v.h5, v.n).padStart(6)} · ${pct(v.h4, v.n).padStart(6)} · ${pct(v.h3, v.n).padStart(6)}`
  console.log(`  ${g.padEnd(12)} ${String(o.n).padStart(4)} c.   ${f(o.pa)}   →   ${f(o.pb)}`)
}

const boot = (cle, n = 10000) => {
  let mieux = 0, pire = 0, egal = 0
  const N = details.length
  for (let t = 0; t < n; t++) {
    let sa = 0, sb = 0
    for (let i = 0; i < N; i++) {
      const r = details[(Math.random() * N) | 0]
      sa += r.a[cle]; sb += r.b[cle]
    }
    if (sb > sa) mieux++; else if (sb < sa) pire++; else egal++
  }
  return { mieux: (100 * mieux) / n, pire: (100 * pire) / n, egal: (100 * egal) / n }
}
console.log(`\nbootstrap apparié (10 000 tirages) · production vs marche=${MARQUES[MARQUES.length - 1]} :`)
for (const cle of ['h5', 'h4', 'h3', 'u5', 'u4']) {
  const b = boot(cle)
  console.log(`  ${cle.padEnd(3)}  marché mieux ${b.mieux.toFixed(1).padStart(5)} %   pire ${b.pire.toFixed(1).padStart(5)} %   égal ${b.egal.toFixed(1).padStart(5)} %`)
}
