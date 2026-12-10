/* tools/exp-quota-p9.mjs — 10/12/2026
 *
 * Spécification du propriétaire (résultats réels) :
 *   « BASE 1 (8 chevaux) : 5 de P1-P8 + 3 de P9-P18 ;
 *     chaque combinaison quinté : 1 ou 2 numéros hors de P8 (P9+) ».
 *
 * Variantes (flux complet comme le moteur, pool = discipline, milieuTrio
 * de production dans le flux) :
 *   Q0prod       production actuelle
 *   Q1specScan   BASE par balayage des patterns (plafonds 5 bas / 3 hauts)
 *                + combos 1-2 P9+ par balayage
 *   Q2comboOnly  BASE standard + combos 1-2 P9+
 *   Q3baseScan   BASE par balayage 5+3 + combos standard
 *   Q4comboGe1   BASE standard + combos ≥1 P9+ (référence E1)
 *   Q5basePanel  BASE standard ajustée 5+3 (compléments hauts par top5R
 *                du pool discipline) + combos standard
 *   Q6specPanel  Q5 + combos 1-2 P9+
 *
 * Métriques quinté complet + conformité de composition (% BASE 5+3,
 * % combos 1-2 P9+), par discipline, moitiés, 90 dernières, décembre 2026.
 *   node tools/exp-quota-p9.mjs [--quiet]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
const QUIET = process.argv.includes('--quiet')
const discOf = (date, e) => normDiscipline(CARTE[date] || (e && e.discipline))

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length &&
    Array.isArray(e.runners) && e.runners.length
})
const memoSlots = new Map()
const slotsOf = (d) => {
  if (!memoSlots.has(d)) memoSlots.set(d, attributionSlots(db[d].synthese, db[d].runners))
  return memoSlots.get(d)
}
function ordreDuJour(e) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const syn = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [
    ...syn.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !syn.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  const sl = attributionSlots(e.synthese, e.runners)
  for (const c of ordre) c.slot = sl[c.num]
  return ordre
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '—')
const DISCORDRE = ['ATTELÉ', 'PLAT', 'HAIE', 'STEEPLE', 'MONTÉ', 'AUTRE', 'OBSTACLE']

function poolOf(prevDates) {
  const items = []
  const slotStat = {}
  for (const d of prevDates) {
    const e = db[d]
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    const sl = slotsOf(d)
    for (const s of new Set(Object.values(sl))) (slotStat[s] ||= { seen: 0, win: 0, top3: 0, top5: 0 }).seen++
    const comboS = e.arrivee.slice(0, 5).map((n) => sl[n])
    if (comboS.some((s) => s == null) || new Set(comboS).size !== 5) continue
    comboS.forEach((s, i) => {
      const o = slotStat[s]
      if (i === 0) o.win++
      if (i < 3) o.top3++
      o.top5++
    })
    items.push({ slots: comboS, key: comboS.slice().sort((a, b) => a - b).join('-'), date: d })
  }
  const seen = new Set()
  const dedup = items.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
  const marg5 = {}
  for (const p of dedup) for (const s of p.slots) marg5[s] = (marg5[s] || 0) + 1
  const sc = (p) => p.slots.reduce((x, s) => x + (marg5[s] || 0), 0)
  dedup.sort((a, b) => sc(b) - sc(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)))
  return { dedup, marg5, slotStat }
}
function milieuFull(ranked, marg5) {
  if (ranked.length < 7) return ranked.slice()
  const garde = ranked.slice(0, 6)
  const couverts = new Set(garde.flatMap((p) => p.slots))
  const restants = ranked.slice(6)
  let best = null, bs = -Infinity
  for (const p of restants) {
    let sc = 0, midAll = 0, midTrio = 0
    for (const s of p.slots) sc += (marg5[s] || 0) * (couverts.has(s) ? 1 : 2.2)
    for (const s of p.slots) if (s >= 9 && !couverts.has(s)) midAll++
    for (const s of p.slots.slice(0, 3)) if (s >= 9 && !couverts.has(s)) midTrio++
    sc += 10 * midAll + 10 * midTrio
    if (sc > bs) { bs = sc; best = p }
  }
  return [...garde, best, ...restants.filter((p) => p !== best)]
}

const nP9 = (cand) => cand.slots.filter((s) => s >= 9).length

function baseStandard(cands, slotByNum) {
  const picks = []
  const used = new Set()
  let idx = 0
  while (idx < cands.length && picks.length < 8) {
    for (const n of cands[idx].nums) {
      if (picks.length >= 8) break
      if (!used.has(n)) { used.add(n); picks.push(n) }
    }
    idx++
  }
  return { picks, nextIdx: idx }
}
function baseScan(cands) {
  const picks = []
  const used = new Set()
  let low = 0, high = 0, lastIdx = -1
  outer:
  for (let i = 0; i < cands.length; i++) {
    lastIdx = i
    const c = cands[i]
    for (let k = 0; k < 5; k++) {
      const n = c.nums[k], s = c.slots[k]
      if (used.has(n)) continue
      if (s <= 8 && low < 5) { used.add(n); picks.push(n); low++ }
      else if (s >= 9 && high < 3) { used.add(n); picks.push(n); high++ }
      if (picks.length >= 8) break outer
    }
  }
  if (picks.length < 8) {
    for (const c of cands) {
      for (const n of c.nums) {
        if (picks.length >= 8) break
        if (!used.has(n)) { used.add(n); picks.push(n) }
      }
      if (picks.length >= 8) break
    }
  }
  return { picks, nextIdx: lastIdx + 1 }
}
function basePanel(cands, ordre, slotStat, slotByNum, nLow = 5, nHigh = 3) {
  const std = baseStandard(cands, slotByNum)
  const top5R = (slot) => {
    const st = slotStat[slot] || { seen: 0, top5: 0 }
    return st.top5 / (st.seen || 1)
  }
  const parSlot = (min, max) => ordre
    .filter((c) => c.slot >= min && c.slot <= max)
    .slice()
    .sort((a, b) => top5R(b.slot) - top5R(a.slot) || a.slot - b.slot)
    .map((c) => c.num)
  const lowPicks = std.picks.filter((n) => slotByNum[n] <= 8)
  const highPicks = std.picks.filter((n) => slotByNum[n] >= 9)
  const have = new Set()
  const picks = []
  for (const n of lowPicks.slice(0, nLow)) { picks.push(n); have.add(n) }
  for (const n of parSlot(1, 8)) { if (picks.length >= nLow) break; if (!have.has(n)) { picks.push(n); have.add(n) } }
  const lowEnd = picks.length
  for (const n of highPicks.slice(0, nHigh)) { if (!have.has(n)) { picks.push(n); have.add(n) } }
  for (const n of parSlot(9, 18)) {
    if (picks.filter((x) => slotByNum[x] >= 9).length >= nHigh) break
    if (!have.has(n)) { picks.push(n); have.add(n) }
  }
  while (picks.length < 8) {
    const n = ordre.find((c) => !have.has(c.num))?.num
    if (n == null) break
    picks.push(n); have.add(n)
  }
  return { picks: picks.slice(0, 8), nextIdx: std.nextIdx, lowEnd }
}
/* Bandes hautes dynamiques sur les slots réellement présents aujourd'hui :
 * [9..max] découpé en 3 groupes contigus — jamais de bande impossible. */
function bandesHautes(maxSlot) {
  const highs = []
  for (let s = 9; s <= maxSlot; s++) highs.push(s)
  if (highs.length <= 3) return highs.map((s) => [s])
  const bands = [[], [], []]
  highs.forEach((s, i) => bands[Math.min(2, Math.floor(i * 3 / highs.length))].push(s))
  return bands.filter((b) => b.length)
}
function baseScanSpread(cands, maxSlot, limite = 80) {
  const bands = bandesHautes(maxSlot)
  const bandeDe = {}
  bands.forEach((b, bi) => b.forEach((s) => { bandeDe[s] = bi }))
  const picks = []
  const used = new Set()
  const skippedHigh = [], skippedLow = []
  let low = 0
  const comptes = bands.map(() => 0)
  let i = 0
  outer:
  for (; i < cands.length && i < limite; i++) {
    const c = cands[i]
    for (let k = 0; k < 5; k++) {
      const n = c.nums[k], s = c.slots[k]
      if (used.has(n)) continue
      if (s <= 8) {
        if (low < 5) { used.add(n); picks.push(n); low++ } else skippedLow.push(n)
      } else {
        const bi = bandeDe[s]
        if (bi == null || comptes[bi] >= 1) skippedHigh.push(n)
        else { used.add(n); picks.push(n); comptes[bi]++ }
      }
      if (picks.length >= 8) break outer
    }
  }
  const nextIdx = Math.min(i + 1, cands.length)
  const nbHauts = () => picks.length - low
  for (const n of skippedHigh) {
    if (picks.length >= 8 || nbHauts() >= 3) break
    if (!used.has(n)) { used.add(n); picks.push(n) }
  }
  for (const n of skippedLow) {
    if (picks.length >= 8) break
    if (!used.has(n)) { used.add(n); picks.push(n); low++ }
  }
  return { picks, nextIdx }
}
function basePanelSpread(cands, ordre, slotStat, slotByNum) {
  const bands = bandesHautes(Math.max(...ordre.map((c) => c.slot)))
  const std = baseStandard(cands, slotByNum)
  const top5R = (slot) => {
    const st = slotStat[slot] || { seen: 0, top5: 0 }
    return st.top5 / (st.seen || 1)
  }
  const have = new Set()
  const picks = []
  for (const n of std.picks.filter((x) => slotByNum[x] <= 8).slice(0, 5)) { picks.push(n); have.add(n) }
  for (const n of ordre.filter((c) => c.slot >= 1 && c.slot <= 8).slice().sort((a, b) => top5R(b.slot) - top5R(a.slot)).map((c) => c.num)) {
    if (picks.length >= 5) break
    if (!have.has(n)) { picks.push(n); have.add(n) }
  }
  for (const bande of bands) {
    const cand = ordre.filter((c) => bande.includes(c.slot) && !have.has(c.num))
      .sort((a, b) => top5R(b.slot) - top5R(a.slot) || a.slot - b.slot)[0]
    if (cand) { picks.push(cand.num); have.add(cand.num) }
  }
  for (const c of ordre.filter((x) => x.slot >= 9).slice().sort((a, b) => top5R(b.slot) - top5R(a.slot))) {
    if (picks.filter((x) => slotByNum[x] >= 9).length >= 3 || picks.length >= 8) break
    if (!have.has(c.num)) { picks.push(c.num); have.add(c.num) }
  }
  while (picks.length < 8) {
    const n = ordre.find((c) => !have.has(c.num))?.num
    if (n == null) break
    picks.push(n); have.add(n)
  }
  return { picks: picks.slice(0, 8), nextIdx: std.nextIdx }
}
function selectCombos(cands, startIdx, rule) {
  if (rule === 'std') return cands.slice(startIdx, startIdx + 5)
  const sel = []
  const skipped = []
  for (let i = startIdx; i < cands.length && sel.length < 5; i++) {
    const n9 = nP9(cands[i])
    const ok = rule === '1-2' ? (n9 >= 1 && n9 <= 2) : rule === '1-3' ? (n9 >= 1 && n9 <= 3) : n9 >= 1
    if (ok) sel.push(cands[i]); else skipped.push(cands[i])
  }
  if (sel.length < 5) for (const c of skipped) { if (sel.length >= 5) break; if (nP9(c) >= 1) sel.push(c) }
  if (sel.length < 5) for (let i = startIdx; i < cands.length && sel.length < 5; i++) {
    if (!sel.includes(cands[i]) && !skipped.includes(cands[i])) sel.push(cands[i])
  }
  if (sel.length < 5) for (const c of skipped) { if (sel.length >= 5) break; sel.push(c) }
  return sel.slice(0, 5)
}

const VARIANTES = {
  Q0prod: () => ({ base: 'std', combo: 'std' }),
  Q1specScan: () => ({ base: 'scan', combo: '1-2' }),
  Q2comboOnly: () => ({ base: 'std', combo: '1-2' }),
  Q3baseScan: () => ({ base: 'scan', combo: 'std' }),
  Q4comboGe1: () => ({ base: 'std', combo: '>=1' }),
  Q5basePanel: () => ({ base: 'panel', combo: 'std' }),
  Q6specPanel: () => ({ base: 'panel', combo: '1-2' }),
  Q7base62: () => ({ base: 'panel62', combo: 'std' }),
  Q8base71: () => ({ base: 'panel71', combo: 'std' }),
  Q10shipScan: () => ({ base: 'scan', combo: '1-3' }),
  Q9spreadScan: () => ({ base: 'spreads', combo: '1-3' }),
  Q11spreadPanel: () => ({ base: 'spreadpanel', combo: '1-3' }),
}
const NOMS = Object.keys(VARIANTES)
const acc = Object.fromEntries(NOMS.map((n) => [n, []]))
const parDisc = Object.fromEntries(NOMS.map((n) => [n, {}]))
const conform = Object.fromEntries(NOMS.map((n) => [n, { base53: 0, combo12: 0, combos: 0, n: 0 }]))
const distHauts = Object.fromEntries(NOMS.map((n) => [n, {}]))

{
  let done = 0
  const prevByDisc = {}
  const prevAll = []
  for (const date of dates) {
    const e = db[date]
    const disc = discOf(date, e)
    if (prevAll.length >= 20) {
      const ordre = ordreDuJour(e)
      const slotToNum = {}
      const slotByNum = {}
      for (const c of ordre) { if (c.slot != null) slotToNum[c.slot] = c.num; slotByNum[c.num] = c.slot }
      const arrivee = e.arrivee.slice(0, 5)
      const pod = arrivee.slice(0, 3)
      const setArr = new Set(arrivee)
      const setPod = new Set(pod)
      const Pdisc = poolOf(prevByDisc[disc] || [])
      const P = Pdisc.dedup.length >= 6 ? Pdisc : poolOf(prevAll)
      const flux = milieuFull(P.dedup, P.marg5)
      const cands = flux
        .map((p) => ({ slots: p.slots, nums: p.slots.map((s) => slotToNum[s]) }))
        .filter((c) => c.nums.every(Number.isFinite) && new Set(c.nums).size === 5)
      for (const nom of NOMS) {
        const spec = VARIANTES[nom]()
        let b
        if (spec.base === 'scan') b = baseScan(cands)
        else if (spec.base === 'panel') b = basePanel(cands, ordre, P.slotStat, slotByNum, 5, 3)
        else if (spec.base === 'panel62') b = basePanel(cands, ordre, P.slotStat, slotByNum, 6, 2)
        else if (spec.base === 'panel71') b = basePanel(cands, ordre, P.slotStat, slotByNum, 7, 1)
        else if (spec.base === 'spreads') b = baseScanSpread(cands, Math.max(...ordre.map((c) => c.slot)))
        else if (spec.base === 'spreadpanel') b = basePanelSpread(cands, ordre, P.slotStat, slotByNum)
        else b = baseStandard(cands, slotByNum)
        const comboCands = selectCombos(cands, b.nextIdx, spec.combo)
        const combos = comboCands.map((c) => c.nums)
        const hit = (c) => c.filter((n) => setArr.has(n)).length
        const best = combos.reduce((m, c) => Math.max(m, hit(c)), 0)
        const uni = new Set(combos.flat())
        const uniHit = [...uni].filter((n) => setArr.has(n)).length
        const baseHit = b.picks.filter((n) => setArr.has(n)).length
        let tExact = 0, t2 = 0
        for (const c of combos) {
          const h = c.slice(0, 3).filter((n) => setPod.has(n)).length
          if (h === 3) tExact++
          if (h >= 2) t2++
        }
        const row = {
          date, disc, best, uniHit, baseHit,
          trioExactAny: tExact > 0 ? 1 : 0, trio2Any: t2 > 0 ? 1 : 0,
          baseLow: b.picks.filter((n) => slotByNum[n] <= 8).length,
          baseHigh: b.picks.filter((n) => slotByNum[n] >= 9).length,
        }
        acc[nom].push(row)
        ;(parDisc[nom][disc] ||= []).push(row)
        const cf = conform[nom]
        cf.n++
        for (const n of b.picks) {
          const s = slotByNum[n]
          if (s >= 9) distHauts[nom][s] = (distHauts[nom][s] || 0) + 1
        }
        if (row.baseLow === 5 && row.baseHigh === 3) cf.base53++
        for (const c of comboCands) {
          cf.combos++
          const n9 = nP9(c)
          if (n9 >= 1 && n9 <= 2) cf.combo12++
        }
      }
      done++
    }
    prevAll.push(date)
    ;(prevByDisc[disc] ||= []).push(date)
    if (!QUIET && done % 150 === 0 && done > 0) process.stdout.write(`  ... ${done}/${dates.length}\r`)
  }
  if (!QUIET) process.stdout.write(' '.repeat(40) + '\r')

  console.log('')
  console.log(`  QUOTA P9 DU PROPRIÉTAIRE — BASE 5×(P1-P8)+3×(P9-P18), combos 1-2 P9+ · ${done} courses hors échantillon`)
  console.log('     variante       n    5/5    4+     3+    x/5   union5/5 uni4+  trioExact trio≥2  base5/5 base4+  base x/5')
  const ligne = (nom, list) => {
    const n = list.length
    const s = (f) => list.filter(f).length
    const x = n ? list.reduce((a, r) => a + r.best, 0) / n : 0
    const bx = n ? list.reduce((a, r) => a + r.baseHit, 0) / n : 0
    console.log(`     ${nom.padEnd(13)} ${String(n).padStart(4)} ${pct(s((r) => r.best === 5), n).padStart(6)} ${pct(s((r) => r.best >= 4), n).padStart(6)} ${pct(s((r) => r.best >= 3), n).padStart(6)} ${x.toFixed(2)}  ${pct(s((r) => r.uniHit === 5), n).padStart(8)} ${pct(s((r) => r.uniHit >= 4), n).padStart(6)}  ${pct(s((r) => r.trioExactAny), n).padStart(8)} ${pct(s((r) => r.trio2Any), n).padStart(7)} ${pct(s((r) => r.baseHit === 5), n).padStart(8)} ${pct(s((r) => r.baseHit >= 4), n).padStart(7)}  ${bx.toFixed(2)}`)
  }
  for (const nom of NOMS) ligne(nom, acc[nom])
  console.log('')
  console.log('     conformité à la spécification')
  for (const nom of NOMS) {
    const cf = conform[nom]
    console.log(`     ${nom.padEnd(13)} BASE 5+3 : ${pct(cf.base53, cf.n).padStart(6)}   combos 1-2 P9+ : ${pct(cf.combo12, cf.combos).padStart(6)}`)
  }
  console.log('     distribution des slots HAUTS choisis pour la BASE (P9+)')
  for (const nom of ['Q0prod', 'Q10shipScan', 'Q9spreadScan', 'Q11spreadPanel']) {
    const D = distHauts[nom]
    const tot = Object.values(D).reduce((a, b) => a + b, 0)
    const cells = []
    for (let s = 9; s <= 20; s++) if (D[s]) cells.push(`P${s}:${pct(D[s], tot)}`)
    console.log(`     ${nom.padEnd(13)} ${cells.join(' ')}`)
  }
  console.log('')
  console.log('     par discipline (combos 4+ · union 5/5 · base 4+)')
  for (const disc of DISCORDRE) {
    const cells = NOMS.map((nom) => {
      const l = parDisc[nom][disc] || []
      if (!l.length) return `${nom} —`
      const s = (f) => l.filter(f).length
      return `${nom} ${pct(s((r) => r.best >= 4), l.length)}/${pct(s((r) => r.uniHit === 5), l.length)}/${pct(s((r) => r.baseHit >= 4), l.length)}`
    })
    const n = (acc.Q0prod || []).filter((r) => r.disc === disc).length
    if (n) console.log(`     ${disc.padEnd(10)} n=${String(n).padStart(3)}  ${cells.join('  ')}`)
  }
  const half = Math.floor(done / 2)
  console.log('     moitiés (combos 4+ · union 5/5 · base 4+)')
  for (const nom of NOMS) {
    const s = (l, f) => pct(l.filter(f).length, l.length)
    const a = acc[nom].slice(0, half), b = acc[nom].slice(half)
    console.log(`     ${nom.padEnd(13)} 1ère ${s(a, (r) => r.best >= 4)} · ${s(a, (r) => r.uniHit === 5)} · ${s(a, (r) => r.baseHit >= 4)}   |   2ème ${s(b, (r) => r.best >= 4)} · ${s(b, (r) => r.uniHit === 5)} · ${s(b, (r) => r.baseHit >= 4)}`)
  }
  console.log('     90 dernières courses (combos 4+ · union 5/5 · base 4+)')
  for (const nom of NOMS) {
    const l = acc[nom].slice(-90)
    const s = (f) => pct(l.filter(f).length, l.length)
    console.log(`     ${nom.padEnd(13)} ${s((r) => r.best >= 4)} · ${s((r) => r.uniHit === 5)} · ${s((r) => r.baseHit >= 4)}`)
  }
  console.log(`     décembre 2026 (n=${acc.Q0prod.filter((r) => r.date.startsWith('2026-12')).length})`)
  for (const nom of NOMS) {
    const l = acc[nom].filter((r) => r.date.startsWith('2026-12'))
    const s = (f) => pct(l.filter(f).length, l.length)
    console.log(`     ${nom.padEnd(13)} 4+ ${s((r) => r.best >= 4)} · union ${s((r) => r.uniHit === 5)} · base4+ ${s((r) => r.baseHit >= 4)}`)
  }

  let seed = 555444333
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  const boot = (rowsB, f, label) => {
    const mB = new Map(rowsB.map((r) => [r.date, r]))
    const pairs = []
    for (const a of acc.Q0prod) { const b = mB.get(a.date); if (b) pairs.push([f(a), f(b)]) }
    const n = pairs.length
    const dObs = pairs.reduce((s, [a, b]) => s + (b - a), 0) / n
    let mieux = 0, pire = 0
    for (let t = 0; t < 10000; t++) {
      let d = 0
      for (let i = 0; i < n; i++) { const [a, b] = pairs[Math.floor(rnd() * n)]; d += b - a }
      if (d > 0) mieux++; else if (d < 0) pire++
    }
    console.log(`     ${label.padEnd(30)} écart=${dObs >= 0 ? '+' : ''}${(100 * dObs).toFixed(2)} pts · mieux ${(100 * mieux / 10000).toFixed(1)}% · pire ${(100 * pire / 10000).toFixed(1)}%`)
  }
  console.log('')
  console.log('  BOOTSTRAP APPARIÉ vs Q0prod — 10 000 tirages')
  for (const v of ['Q1specScan', 'Q2comboOnly', 'Q3baseScan', 'Q5basePanel', 'Q6specPanel', 'Q7base62', 'Q8base71', 'Q10shipScan', 'Q9spreadScan', 'Q11spreadPanel']) {
    console.log(`  ${v} vs Q0prod`)
    boot(acc[v], (r) => (r.best >= 4 ? 1 : 0), '  combos 4+')
    boot(acc[v], (r) => (r.uniHit === 5 ? 1 : 0), '  union 5/5')
    boot(acc[v], (r) => (r.baseHit >= 4 ? 1 : 0), '  base 4+')
    boot(acc[v], (r) => r.baseHit, '  base x/5 (pts, ×100)')
  }
}

fs.writeFileSync(path.join(RACINE, 'data', 'exp-quota-p9.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  conformite: conform,
  rows: Object.fromEntries(NOMS.map((n) => [n, acc[n]])),
}, null, 1))
console.log('')
console.log('  -> data/exp-quota-p9.json')
