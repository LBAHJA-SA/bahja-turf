/* ================= LE GAGNANT CHANGE-T-IL AVEC LA DISCIPLINE ? ========
 * 13/12/2026 — remarque du propriétaire : « الفائز لم يعد يتغير حسب نوع
 * السباق » (le gagnant ne change plus selon le type de course), et
 * « الاختيارات عند المحرك لازالت جبانة » (les choix du moteur sont encore
 * timides).
 *
 * Fait connu (§18.10) : gagnant1/gagnant2 sont invariants au sélecteur
 * parce que les slots P1/P3 dominent le top5R dans TOUTES les disciplines.
 * Ce script vérifie :
 *   ① les classements winR / top5R par slot dans chaque pool disciplinaire ;
 *   ② des variantes de règle (critère top5R vs winR × zones restreintes vs
 *      libres, + spécialiste disciplinaire) : qualité hors échantillon
 *      (gagnant dans le quinté / vainqueur) ET sensibilité au sélecteur.
 *
 *   node tools/exp-gagnant-disc.mjs [--limit=400]
 * ==================================================================== */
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
const LIMIT = Number(args.find((a) => a.startsWith('--limit='))?.split('=')[1] || 400) || 400

function slotsDe(e) { return attributionSlots(e.synthese, e.runners) }

function statsPool(dbObj, disc) {
  const st = {}
  const ensure = (s) => (st[s] ||= { seen: 0, win: 0, top3: 0, top5: 0 })
  let n = 0
  for (const e of Object.values(dbObj || {})) {
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    if (disc && normDiscipline(e.discipline) !== disc) continue
    const slots = slotsDe(e)
    n++
    for (const s of new Set(Object.values(slots))) ensure(s).seen++
    e.arrivee.slice(0, 5).forEach((num, i) => {
      const s = slots[num]
      if (!s) return
      const o = ensure(s)
      if (i === 0) o.win++
      if (i < 3) o.top3++
      o.top5++
    })
  }
  for (const s of Object.keys(st)) {
    const o = st[s]
    o.winR = o.seen ? o.win / o.seen : 0
    o.top3R = o.seen ? o.top3 / o.seen : 0
    o.top5R = o.seen ? o.top5 / o.seen : 0
  }
  return { st, n }
}

const pct1 = (x) => (100 * x).toFixed(1) + ' %'

/* ① classements par discipline (archive complète, diagnostic) */
console.log('\n① CLASSEMENTS PAR SLOT — winR et top5R (archive complète)')
for (const disc of ['ATTELÉ', 'PLAT', 'HAIE', 'STEEPLE', null]) {
  const { st, n } = statsPool(db, disc)
  const nom = disc || 'TOUS'
  const ligne = (cle) => Object.entries(st)
    .filter(([, o]) => o.seen >= 30)
    .sort((a, b) => b[1][cle] - a[1][cle] || Number(a[0]) - Number(b[0]))
    .slice(0, 6)
    .map(([s, o]) => `P${s}:${pct1(o[cle])}`)
    .join(' ')
  console.log(`  ${nom.padEnd(8)} (${n} c.) winR → ${ligne('winR')}`)
  console.log(`  ${' '.padEnd(8)}        top5R → ${ligne('top5R')}`)
}

/* ② variantes hors échantillon */
function ordreDuJour(e) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [
    ...synthe.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  const slots = slotsDe(e)
  for (const c of ordre) c.slot = slots[c.num]
  return ordre
}

const byT5 = (a, b) => b.top5R - a.top5R || b.top5 - a.top5 || b.top3R - a.top3R || b.winR - a.winR || a.slot - b.slot
const byW = (a, b) => b.winR - a.winR || b.top5R - a.top5R || b.top5 - a.top5 || a.slot - b.slot
const pick = (list, fn) => (list.slice().sort(fn)[0] || {}).num

function variantes(scored, stGlob) {
  const ratio = (x) => {
    const g = stGlob[x.slot]
    const gr = g && g.seen ? g.top5R : 0
    return gr > 0 ? x.top5R / gr : 0
  }
  const byR = (a, b) => ratio(b) - ratio(a) || byT5(a, b)
  const le1 = [...scored].filter((x) => x.slot <= 4)
  const su3 = (g1) => scored.filter((x) => x.slot >= 3 && x.num !== g1)
  const v0g1 = pick(le1, byT5) ?? pick(scored, byT5)
  const v1g1 = pick(le1, byW) ?? pick(scored, byW)
  const v2g1 = pick(scored, byT5)
  const v3g1 = pick(scored, byW)
  const v4g1 = pick(scored.filter((x) => x.slot <= 8), byR) ?? pick(scored, byR)
  /* V5 (13/12/2026, ordre du propriétaire) : g2 vient de P8+ */
  const su8 = (g1) => scored.filter((x) => x.slot >= 8 && x.num !== g1)
  const v5g2 = pick(su8(v0g1), byT5) ?? pick(su3(v0g1), byT5) ?? pick(scored.filter((x) => x.num !== v0g1), byT5)
  /* V6/V7 (correction du propriétaire) : « P8+ » = slots ≥9 (P9, P10, P11,
   * P13…) choisis selon les statistiques du type de course — V6 par winR
   * du pool disciplinaire, V7 par top5R du pool. */
  const su9 = (g1) => scored.filter((x) => x.slot >= 9 && x.num !== g1)
  const replis = (g1) => pick(su3(g1), byT5) ?? pick(scored.filter((x) => x.num !== g1), byT5)
  const v6g2 = pick(su9(v0g1), byW) ?? replis(v0g1)
  const v7g2 = pick(su9(v0g1), byT5) ?? replis(v0g1)
  return {
    V0: [v0g1, pick(su3(v0g1), byT5) ?? pick(scored.filter((x) => x.num !== v0g1), byT5)],
    V1: [v1g1, pick(su3(v1g1), byW) ?? pick(scored.filter((x) => x.num !== v1g1), byW)],
    V2: [v2g1, pick(su3(v2g1), byT5) ?? pick(scored.filter((x) => x.num !== v2g1), byT5)],
    V3: [v3g1, pick(su3(v3g1), byW) ?? pick(scored.filter((x) => x.num !== v3g1), byW)],
    V4: [v4g1, pick(su3(v4g1), byR) ?? pick(scored.filter((x) => x.num !== v4g1), byR)],
    V5: [v0g1, v5g2],
    V6: [v0g1, v6g2],
    V7: [v0g1, v7g2],
  }
}
const CLEFS = ['V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7']
const TXT = {
  V0: 'V0 avant (top5R · g1≤P4, g2≥P3)',
  V1: 'V1 winR · mêmes zones',
  V2: 'V2 top5R · g1 tous slots',
  V3: 'V3 winR · g1 tous slots',
  V4: 'V4 spécialiste · ratio disc/global',
  V5: 'V5 (g1≤P4, g2≥P8 top5R)',
  V6: 'V6 g2≥P9 par winR disciplinaire',
  V7: 'V7 g2≥P9 par top5R disciplinaire',
}

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})
const cibles = dates.slice(-LIMIT)

const vide = () => ({ n: 0, g1t5: 0, g1win: 0, g1pod: 0, g2t5: 0, either: 0, g1same: 0, pairSame: 0, t2: 0, tex: 0 })
const res = Object.fromEntries(CLEFS.map((k) => [k, vide()]))

console.log(`\n② VARIANTES · ${cibles.length} courses (hors échantillon)`)
let i = 0
for (const date of cibles) {
  const e = db[date]
  const dbPrev = {}
  for (const d of Object.keys(db).sort()) { if (d >= date) break; dbPrev[d] = db[d] } /* ⚠ tri explicite : l'ordre des clés du fichier n'est pas chronologique */
  const ordre = ordreDuJour(e)
  const disc = normDiscipline(e.discipline)
  const alt = disc === 'ATTELÉ' ? 'PLAT' : 'ATTELÉ'
  const poolDe = (dSel) => {
    const p = statsPool(dbPrev, dSel)
    if (p.n >= 6) return p.st
    return statsPool(dbPrev, null).st
  }
  const stGlob = statsPool(dbPrev, null).st
  const scoredDe = (st) => ordre.map((c) => {
    const o = st[c.slot] || { seen: 0, win: 0, top3: 0, top5: 0, winR: 0, top3R: 0, top5R: 0 }
    return { ...c, ...o }
  })
  const scoredRace = scoredDe(poolDe(disc === 'AUTRE' ? null : disc))
  const varRace = variantes(scoredRace, stGlob)
  const varAlt = variantes(scoredDe(poolDe(alt)), stGlob)
  const arr = e.arrivee.slice(0, 5)
  for (const k of CLEFS) {
    const o = res[k]
    const [g1, g2] = varRace[k]
    o.n++
    o.g1t5 += g1 != null && arr.includes(g1) ? 1 : 0
    o.g1win += g1 != null && arr[0] === g1 ? 1 : 0
    o.g1pod += g1 != null && arr.slice(0, 3).includes(g1) ? 1 : 0
    o.g2t5 += g2 != null && arr.includes(g2) ? 1 : 0
    o.either += (g1 != null && arr.includes(g1)) || (g2 != null && arr.includes(g2)) ? 1 : 0
    o.g1same += varAlt[k][0] === g1 ? 1 : 0
    o.pairSame += varAlt[k][0] === g1 && varAlt[k][1] === g2 ? 1 : 0
    /* trio du panneau : [g1, g2, meilleur P9-P18 par top5R] — ensemble */
    const z3 = pick(scoredRace.filter((x) => x.slot >= 9 && x.slot <= 18 && x.num !== g1 && x.num !== g2), byT5)
    const trio = new Set([g1, g2, z3].filter((n) => n != null))
    const tHits = arr.slice(0, 3).filter((n) => trio.has(n)).length
    o.t2 += tHits >= 2 ? 1 : 0
    o.tex += tHits === 3 ? 1 : 0
  }
  i++
  if (i % 100 === 0) process.stdout.write(`  ... ${i}/${cibles.length}\r`)
}
process.stdout.write(' '.repeat(40) + '\r')

const pct = (x, n) => (n ? ((100 * x) / n).toFixed(1) + ' %' : '—')
const t = (h) => h.padStart(8)
console.log(`${'variante'.padEnd(34)} ${t('g1 top5')} ${t('g1 vainq.')} ${t('g1 podium')} ${t('g2 top5')} ${t('l’un des 2')} ${t('trio ≥2')} ${t('trio =')} ${t('g1 ident.')} ${t('paire id.')}`)
for (const k of CLEFS) {
  const o = res[k]
  console.log(`${TXT[k].padEnd(34)} ${pct(o.g1t5, o.n).padStart(8)} ${pct(o.g1win, o.n).padStart(8)} ${pct(o.g1pod, o.n).padStart(8)} ${pct(o.g2t5, o.n).padStart(8)} ${pct(o.either, o.n).padStart(8)} ${pct(o.t2, o.n).padStart(8)} ${pct(o.tex, o.n).padStart(8)} ${pct(o.g1same, o.n).padStart(8)} ${pct(o.pairSame, o.n).padStart(8)}`)
}
console.log('\n(g1 ident. / paire id. = même choix avec l’AUTRE discipline : 100 % = insensible au sélecteur)')
