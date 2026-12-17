/* ================= REFONTE — LE GAGNANT, LE TRIO, LA COHERENCE =========
 * 17/12/2026 — réponse mesurée à la critique du propriétaire :
 *   « le moteur ignore les statistiques et l'archive ; le gagnant ne doit
 *     pas être figé en P1 ; le trio contredit les combinaisons ; pas
 *     d'ordre serré par type de course ; le moteur ne jure que par P1-P5 ».
 *
 * Test hors échantillon (chaque course ne lit que les dates antérieures).
 * Compare les règles de LE GAGNANT (g1, g2) et de BASE TRIO (g1,g2,t3) :
 *   - critère top5R (production) vs winR vs winR de la discipline vs marché ;
 *   - g1 libre (tous slots) — plus de verrou P1-P4 ;
 *   - g2 depuis P9+ (constitution) mais choisi par winR/top3R/marché ;
 *   - t3 = 3e du trio (top3R), variantes de zone.
 * Métriques : vainqueur, podium (top3), quinté (top5), trio ≥2 / exact.
 *
 *   node tools/exp-refonte.mjs [--limit=0]
 * ====================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots, weekOfMonth } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
for (const d of Object.keys(db)) if (CARTE[d] && db[d]) db[d] = { ...db[d], discipline: CARTE[d] }

const args = process.argv.slice(2)
const LIMIT = Number(args.find((a) => a.startsWith('--limit='))?.split('=')[1] || 0) || 0
const USE_COTES = !args.includes('--sans-cotes')

function cotesDe(date) {
  f: try {
    const f = path.join(RACINE, 'ARCHIVE-QUINTE', 'data', `${date}.json`)
    if (!fs.existsSync(f)) return null
    const j = JSON.parse(fs.readFileSync(f, 'utf8'))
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
  } catch { return null }
}

/* ── lignes valides ─────────────────────────────────────────────────── */
const rows = []
for (const [k, e] of Object.entries(db)) {
  if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
  if (!Array.isArray(e.synthese) || !Array.isArray(e.runners) || !e.synthese.length) continue
  const slots = attributionSlots(e.synthese, e.runners)
  const arr = e.arrivee.slice(0, 5)
  if (arr.some((n) => slots[n] == null)) continue
  const partants = [...new Set([...(e.synthese || []), ...(e.runners || [])].filter((n) => Number.isFinite(n) && n > 0))]
  const ordre = [
    ...e.synthese.map((num) => ({ num, presse: true })),
    ...partants.filter((n) => !e.synthese.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ].filter((c, i, a) => a.findIndex((x) => x.num === c.num) === i)
    .map((c) => ({ ...c, slot: slots[c.num] })).filter((c) => c.slot != null)
  rows.push({ k, e, disc: normDiscipline(e.discipline), slots, arr, ordre, dist: Number(e.distance) || 0 })
}
rows.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
const cibles = LIMIT > 0 ? rows.slice(-LIMIT) : rows

/* ── stats courantes (mises à jour APRÈS chaque course) ────────────── */
function nouvelleStat() { return { seen: {}, win: {}, t3: {}, t5: {}, place: {}, n: 0 } }
const statsDisc = {}     // discipline -> stat
const statsGlobal = nouvelleStat()
const statsCtx = {}      // discipline|bucket400 -> stat
const statsRecent = {}   // discipline -> array des dernières courses (garde 120)

function ajouterStat(st, r) {
  st.n++
  for (const s of new Set(Object.values(r.slots))) {
    st.seen[s] = (st.seen[s] || 0) + 1
    ;(st.place[s] ||= [0, 0, 0, 0, 0])
  }
  r.arr.forEach((n, i) => {
    const s = r.slots[n]
    if (s == null) return
    if (i === 0) st.win[s] = (st.win[s] || 0) + 1
    if (i < 3) st.t3[s] = (st.t3[s] || 0) + 1
    st.t5[s] = (st.t5[s] || 0) + 1
    if (i < 5) st.place[s][i]++
  })
}
const bucket = (d) => Math.floor((Number(d) || 0) / 400)

/* ── helper de score d'un slot ──────────────────────────────────────── */
function statsPour(r, mode) {
  const d = statsDisc[r.disc] || nouvelleStat()
  if (mode === 'disc') return d
  if (mode === 'ctx') {
    const b = statsCtx[`${r.disc}|${bucket(r.dist)}`]
    if (b && b.n >= 25) return b
    return d
  }
  if (mode === 'recent') {
    const rec = statsRecent[r.disc] || []
    const st = nouvelleStat()
    for (const x of rec) ajouterStat(st, x)
    return st.n >= 20 ? st : d
  }
  if (mode === 'global') return statsGlobal
  return d
}

function scoreSlot(st, s, critere) {
  const seen = st.seen[s] || 0
  const raw = critere === 'win' ? (st.win[s] || 0) : critere === 't3' ? (st.t3[s] || 0) : (st.t5[s] || 0)
  return (raw + 0.5) / (seen + (critere === 'win' ? 20 : 10))
}
function classement(r, mode, critere, cotes) {
  const st = statsPour(r, mode)
  const sc = r.ordre.map((c) => {
    const base = scoreSlot(st, c.slot, critere)
    const co = cotes && cotes[c.num] ? Number(cotes[c.num]) : null
    return { ...c, base, cote: Number.isFinite(co) && co > 1 ? co : null }
  })
  return sc
}
function avecMarche(sc, w) {
  if (!w) return sc
  const avec = sc.filter((x) => x.cote != null)
  if (avec.length < 6) return sc
  // rang de cote (0 = plus court)
  const parCote = avec.slice().sort((a, b) => a.cote - b.cote || a.slot - b.slot)
  parCote.forEach((x, i) => { x.rCote = i / Math.max(1, parCote.length - 1) })
  // rang du score (0 = meilleur)
  const parScore = sc.slice().sort((a, b) => b.base - a.base || a.slot - b.slot)
  parScore.forEach((x, i) => { x.rBase = i / Math.max(1, sc.length - 1) })
  // normaliser 0..1 : score combiné = (1-w)*rBase + w*rCote ; plus petit = mieux
  for (const x of sc) {
    if (x.rCote == null) { x.comb = (1 - w) * x.rBase + w * 0.5; continue }
    x.comb = (1 - w) * x.rBase + w * x.rCote
  }
  return sc
}
const meilleur = (sc, pred, key = 'base') => sc.filter(pred).sort((a, b) => (key === 'comb' ? a.comb - b.comb : b.base - a.base) || a.slot - b.slot)[0]

const REGLES = [
  { cle: 'prod', txt: 'production (top5R, g1 P1-4, g2 P9+)' },
  { cle: 'win', txt: 'winR discipline — g1 libre, g2 P9+' },
  { cle: 'win+ctx', txt: 'winR disc+dist±400 — g1 libre, g2 P9+' },
  { cle: 'win+recent', txt: 'winR 120 dernières — g1 libre, g2 P9+' },
  { cle: 'win+t3', txt: 'winR g1 libre · g2 top3R P9+' },
  { cle: 'win+mkt0.3', txt: 'winR + marché 30 % — g1 libre, g2 P9+' },
  { cle: 'win+mkt0.5', txt: 'winR + marché 50 % — g1 libre, g2 P9+' },
  { cle: 'mkt1', txt: 'marché seul — g1 libre, g2 P9+' },
  { cle: 'winP1P8', txt: 'winR — g1 P1-P8, g2 P9+' },
]
const TR = ['trioAny', 'trioLow', 'trioHigh']
const vide = () => ({ n: 0, g1w: 0, g1t3: 0, g1t5: 0, g2w: 0, g2t3: 0, g2t5: 0, ew: 0, et3: 0, et5: 0, both5: 0, t2: 0, t3: 0, slotsG1: {}, g1P1: 0, mktN: 0 })
const res = {}
for (const rg of REGLES) { res[rg.cle] = vide(); for (const tr of TR) res[rg.cle + '|' + tr] = vide() }

let faits = 0
for (const r of rows) {
  const estCible = cibles.includes(r)
  const cotes = USE_COTES ? cotesDe(r.k) : null
  if (estCible) {
    const arr = r.arr
    for (const rg of REGLES) {
      const mode = rg.cle.startsWith('win+ctx') ? 'ctx' : rg.cle.startsWith('win+recent') ? 'recent' : 'disc'
      const crit = rg.cle === 'win+t3' ? 'win' : 'win'
      let sc = classement(r, mode, crit, cotes)
      if (rg.cle === 'prod') {
        // production : g1 top5R P1-P4, g2 top5R P9+
        const st = statsDisc[r.disc] || nouvelleStat()
        sc = r.ordre.map((c) => ({ ...c, base: scoreSlot(st, c.slot, 't5') }))
      }
      if (rg.cle.includes('+mkt') || rg.cle === 'mkt1') {
        const w = rg.cle === 'win+mkt0.3' ? 0.3 : rg.cle === 'win+mkt0.5' ? 0.5 : 1
        sc = avecMarche(sc, w)
        if (cotes) res[rg.cle].mktN++
      }
      const key = (rg.cle.includes('+mkt') || rg.cle === 'mkt1') && cotes ? 'comb' : 'base'
      let g1, g2
      if (rg.cle === 'prod') {
        g1 = meilleur(sc, (x) => x.slot <= 4) || meilleur(sc, () => true)
        g2 = meilleur(sc, (x) => x.slot >= 9 && x.num !== g1?.num) || meilleur(sc, (x) => x.num !== g1?.num)
      } else {
        const predG1 = rg.cle === 'winP1P8' ? (x) => x.slot <= 8 : () => true
        g1 = meilleur(sc, predG1, key) || meilleur(sc, () => true, key)
        const critG2 = rg.cle === 'win+t3' ? 't3' : crit
        let sc2 = sc
        if (rg.cle === 'win+t3') sc2 = classement(r, 'disc', 't3', cotes)
        g2 = meilleur(sc2, (x) => x.slot >= 9 && x.num !== g1?.num, key) || meilleur(sc2, (x) => x.num !== g1?.num, key)
      }
      // trio : t3 par top3R (même statistique de discipline)
      const stT = statsDisc[r.disc] || nouvelleStat()
      const scT = r.ordre.map((c) => ({ ...c, base: scoreSlot(stT, c.slot, 't3') }))
      const t3Any = meilleur(scT, (x) => x.num !== g1?.num && x.num !== g2?.num)
      const t3Low = meilleur(scT, (x) => x.slot <= 8 && x.num !== g1?.num && x.num !== g2?.num) || t3Any
      const t3High = meilleur(scT, (x) => x.slot >= 9 && x.num !== g1?.num && x.num !== g2?.num) || t3Any

      const maj = (o, x, o2, o3) => {
        o.n++
        const n1 = g1?.num, n2 = g2?.num, n3 = x?.num
        const win = arr[0], top3 = arr.slice(0, 3), top5 = arr
        if (n1 === win) o.g1w++
        if (top3.includes(n1)) o.g1t3++
        if (top5.includes(n1)) o.g1t5++
        if (n2 === win) o.g2w++
        if (top3.includes(n2)) o.g2t3++
        if (top5.includes(n2)) o.g2t5++
        if (win === n1 || win === n2) o.ew++
        if (top3.includes(n1) || top3.includes(n2)) o.et3++
        if (top5.includes(n1) || top5.includes(n2)) o.et5++
        if (top5.includes(n1) && top5.includes(n2)) o.both5++
        const tri = [n1, n2, n3]
        const hits = tri.filter((n) => top3.includes(n)).length
        if (hits >= 2) o.t2++
        if (hits === 3) o.t3++
        if (n1 != null) { o.slotsG1[n1] = o.slotsG1[n1] || 0; const ss = r.slots[n1]; o.slotsG1[ss] = (o.slotsG1[ss] || 0) + 1; if (ss === 1) o.g1P1++ }
      }
      maj(res[rg.cle], t3Any, g2, g1)
      maj(res[rg.cle + '|trioAny'], t3Any)
      maj(res[rg.cle + '|trioLow'], t3Low)
      maj(res[rg.cle + '|trioHigh'], t3High)
    }
    faits++
  }
  // mise à jour des stats APRÈS la course
  const st = (statsDisc[r.disc] ||= nouvelleStat())
  ajouterStat(st, r)
  ajouterStat(statsGlobal, r)
  const kctx = `${r.disc}|${bucket(r.dist)}`
  ;(statsCtx[kctx] ||= nouvelleStat())
  ajouterStat(statsCtx[kctx], r)
  ;(statsRecent[r.disc] ||= []).push(r)
  if (statsRecent[r.disc].length > 120) statsRecent[r.disc].shift()
}

const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1).padStart(5) : '  -  ')
console.log(`\nEXP REFONTE — ${faits} courses hors échantillon${USE_COTES ? ' (cotes archive)' : ' (sans cotes)'}\n`)
console.log(`${'règle'.padEnd(34)} ${'g1 vainq'.padStart(9)} ${'g1 t3'.padStart(7)} ${'g1 t5'.padStart(7)} ${'g2 t3'.padStart(7)} ${'g2 t5'.padStart(7)} ${'2ch vainq'.padStart(9)} ${'2ch t3'.padStart(7)} ${'2ch t5'.padStart(7)} ${'P1 choisi'.padStart(9)}`)
for (const rg of REGLES) {
  const o = res[rg.cle]
  console.log(`${rg.txt.padEnd(34)} ${pct(o.g1w, o.n)} ${pct(o.g1t3, o.n)} ${pct(o.g1t5, o.n)} ${pct(o.g2t3, o.n)} ${pct(o.g2t5, o.n)} ${pct(o.ew, o.n)} ${pct(o.et3, o.n)} ${pct(o.et5, o.n)} ${pct(o.g1P1, o.n)}`)
}
console.log('\nTRIO (g1,g2,t3) — ≥2 du podium / trio exact :')
console.log(`${'règle'.padEnd(34)} ${'any≥2'.padStart(7)} ${'any exact'.padStart(9)} ${'low≥2'.padStart(7)} ${'low exact'.padStart(9)} ${'high≥2'.padStart(7)} ${'high exact'.padStart(9)}`)
for (const rg of REGLES) {
  const f = (tr) => { const o = res[rg.cle + '|' + tr]; return [pct(o.t2, o.n), pct(o.t3, o.n)] }
  const a = f('trioAny'), b = f('trioLow'), c = f('trioHigh')
  console.log(`${rg.txt.padEnd(34)} ${a[0]} ${a[1].padStart(9)} ${b[0]} ${b[1].padStart(9)} ${c[0]} ${c[1].padStart(9)}`)
}
// diversité du slot choisi g1 (top 6) pour win et win+mkt0.5
console.log('\nDIVERSITÉ DU 1er CHOIX PAR SLOT (top 6, règle winR et win+mkt0.5) :')
for (const cle of ['prod', 'win', 'win+ctx', 'win+mkt0.5', 'mkt1']) {
  const o = res[cle]
  const top = Object.entries(o.slotsG1).filter(([k]) => /^\d+$/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 8)
  console.log(`  ${cle.padEnd(12)} ${top.map(([s, v]) => `P${s}:${pct(v, o.n)}`).join(' ')}`)
}
