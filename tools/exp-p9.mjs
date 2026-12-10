/* tools/exp-p9.mjs — 10/12/2026
 *
 * Observation du propriétaire : « si vous regardez bien les combinaisons
 * quinté, vous trouverez 1 à 3 numéros hors des huit premiers — le P9+ est
 * nécessaire dans le quinté, surtout ce mois-ci ».
 *
 * F) FAIT — distribution du nombre d'arrivants P9+ (slot ≥ 9) par quinté :
 *    total, par discipline, novembre 2026, décembre 2026, 90 dernières courses.
 *
 * E) Chaque combinaison doit-elle contenir ≥1 P9+ ? (hors échantillon,
 *    flux complet comme le moteur, BASE 1 inchangée, milieuTrio production)
 *      E0prod     production actuelle
 *      E1p9       chaque combinaison : ≥1 slot ≥9 (remplacement minimal,
 *                 le candidat suivant le plus tôt qui en contient un)
 *      E2p9trio   chaque combinaison : ≥1 slot ≥9 dans ses 3 premiers slots
 *      E3p9pref   ≥1 P9+ partout ; remplacement cherché d'abord dans le trio
 *    Métriques : 5/5 · 4+ · 3+ · union 5/5 · trio préfixe ≥2 · base 4+,
 *    par discipline, par moitiés, et sur les 90 dernières courses.
 *    Distribution du nombre de P9+ PAR combinaison (production).
 *
 *   node tools/exp-p9.mjs [--quiet]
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
const args = process.argv.slice(2)
const QUIET = args.includes('--quiet')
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

/* ══ F) LE FAIT — combien de P9+ dans les quintés réels ? ═════════════════ */
console.log('')
console.log('  F) FAIT — nombre d\'arrivants P9+ (slot ≥9) par quinté réel')
{
  const dist = (list) => {
    const d = { 0: 0, 1: 0, 2: 0, 3: 0, '4+': 0 }
    for (const date of list) {
      const sl = slotsOf(date)
      const c = db[date].arrivee.slice(0, 5).filter((n) => sl[n] >= 9).length
      d[c >= 4 ? '4+' : c]++
    }
    return d
  }
  const ligne = (nom, list) => {
    const d = dist(list); const n = list.length
    console.log(`     ${nom.padEnd(22)} n=${String(n).padStart(4)}  0:${pct(d[0], n).padStart(6)}  1:${pct(d[1], n).padStart(6)}  2:${pct(d[2], n).padStart(6)}  3:${pct(d[3], n).padStart(6)}  4+:${pct(d['4+'], n).padStart(6)}  · ≥1:${pct(n - d[0], n)} · moy ${((d[1] + 2 * d[2] + 3 * d[3] + 4 * d['4+']) / Math.max(1, n)).toFixed(2)}`)
  }
  ligne('TOTAL', dates)
  for (const disc of DISCORDRE) {
    const l = dates.filter((d) => discOf(d, db[d]) === disc)
    if (l.length >= 20) ligne(disc, l)
  }
  ligne('novembre 2026', dates.filter((d) => d.startsWith('2026-11')))
  ligne('décembre 2026', dates.filter((d) => d.startsWith('2026-12')))
  ligne('90 dernières courses', dates.slice(-90))
  ligne('30 dernières courses', dates.slice(-30))
}

/* ══ pool + classement + milieu (production, bonus trio compris) ══════════ */
function poolOf(prevDates) {
  const items = []
  for (const d of prevDates) {
    const e = db[d]
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    const sl = slotsOf(d)
    const comboS = e.arrivee.slice(0, 5).map((n) => sl[n])
    if (comboS.some((s) => s == null) || new Set(comboS).size !== 5) continue
    items.push({ slots: comboS, key: comboS.slice().sort((a, b) => a - b).join('-'), date: d })
  }
  const seen = new Set()
  const dedup = items.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
  const marg5 = {}
  for (const p of dedup) for (const s of p.slots) marg5[s] = (marg5[s] || 0) + 1
  const sc = (p) => p.slots.reduce((x, s) => x + (marg5[s] || 0), 0)
  dedup.sort((a, b) => sc(b) - sc(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)))
  return { dedup, marg5 }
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
/* consommation moteur : BASE (8) puis combos (5×5), candidats en flux */
function consommer(cands, typed = []) {
  const used = new Set(typed)
  const picks = []
  let i = 0
  while (i < cands.length && picks.length < 8 - typed.length) {
    for (const n of cands[i].nums) {
      if (picks.length >= 8 - typed.length) break
      if (!used.has(n)) { used.add(n); picks.push(n) }
    }
    i++
  }
  const combos = []
  while (i < cands.length && combos.length < 5) { combos.push(cands[i].nums); i++ }
  return { base: picks, combos, nextIdx: i }
}
const aP9 = (cand) => cand.slots.some((s) => s >= 9)
const aP9trio = (cand) => cand.slots.slice(0, 3).some((s) => s >= 9)

function variante(cands, mode) {
  if (mode === 'E0prod') return cands
  const sim = consommer(cands)
  const start = sim.nextIdx - sim.combos.length
  const out = cands.slice()
  const poolIdx = []
  for (let i = start + 5; i < cands.length; i++) poolIdx.push(i)
  const used = new Set(out.slice(start, start + 5))
  const prend = (pred) => {
    const j = poolIdx.findIndex((i) => pred(cands[i]) && !used.has(cands[i]))
    if (j < 0) return null
    const [idx] = poolIdx.splice(j, 1)
    return idx
  }
  const remplace = (pos, idx) => { used.delete(out[pos]); out[pos] = cands[idx]; used.add(out[pos]) }
  for (let k = 0; k < 5; k++) {
    const pos = start + k
    if (!out[pos]) break
    if (mode === 'E1p9' && !aP9(out[pos])) {
      const j = prend(aP9)
      if (j != null) remplace(pos, j)
    } else if (mode === 'E2p9trio' && !aP9trio(out[pos])) {
      const j = prend(aP9trio)
      if (j != null) remplace(pos, j)
    } else if (mode === 'E3p9pref' && !aP9(out[pos])) {
      let j = prend(aP9trio)
      if (j == null) j = prend(aP9)
      if (j != null) remplace(pos, j)
    }
  }
  return out
}

const NOMS = ['E0prod', 'E1p9', 'E2p9trio', 'E3p9pref']
const acc = Object.fromEntries(NOMS.map((n) => [n, []]))
const parDisc = Object.fromEntries(NOMS.map((n) => [n, {}]))
const distP9prod = { 0: 0, 1: 0, 2: 0, 3: 0, '4+': 0, trio0: 0 }
let nbCombosProd = 0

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
      for (const c of ordre) if (c.slot != null) slotToNum[c.slot] = c.num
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
        const cc = variante(cands, nom)
        const { base, combos } = consommer(cc)
        const hit = (c) => c.filter((n) => setArr.has(n)).length
        const best = combos.reduce((m, c) => Math.max(m, hit(c)), 0)
        const uni = new Set(combos.flat())
        const uniHit = [...uni].filter((n) => setArr.has(n)).length
        const baseHit = base.filter((n) => setArr.has(n)).length
        let tExact = 0, t2 = 0
        for (const c of combos) {
          const h = c.slice(0, 3).filter((n) => setPod.has(n)).length
          if (h === 3) tExact++
          if (h >= 2) t2++
        }
        const row = {
          date, disc, best, uniHit, baseHit,
          trioExactAny: tExact > 0 ? 1 : 0, trio2Any: t2 > 0 ? 1 : 0,
        }
        acc[nom].push(row)
        ;(parDisc[nom][disc] ||= []).push(row)
        if (nom === 'E0prod') {
          for (const c of combos) {
            const cand = cc.find((x) => x.nums === c) || cands.find((x) => x.nums === c)
            const n9 = cand ? cand.slots.filter((s) => s >= 9).length : 0
            distP9prod[n9 >= 4 ? '4+' : n9]++
            nbCombosProd++
            if (cand && !aP9trio(cand)) distP9prod.trio0++
          }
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
  console.log(`  E) P9+ DANS CHAQUE COMBINAISON — ${done} courses, hors échantillon`)
  console.log(`     production : P9+ par combinaison — 0:${pct(distP9prod[0], nbCombosProd)} 1:${pct(distP9prod[1], nbCombosProd)} 2:${pct(distP9prod[2], nbCombosProd)} 3:${pct(distP9prod[3], nbCombosProd)} 4+:${pct(distP9prod['4+'], nbCombosProd)} · trio du combo sans P9+ : ${pct(distP9prod.trio0, nbCombosProd)}`)
  console.log('     variante       n    5/5    4+     3+    x/5   union5/5 uni4+  trioExact trio≥2  base4+')
  const ligne = (nom, list) => {
    const n = list.length
    const s = (f) => list.filter(f).length
    const x = n ? list.reduce((a, r) => a + r.best, 0) / n : 0
    console.log(`     ${nom.padEnd(13)} ${String(n).padStart(4)} ${pct(s((r) => r.best === 5), n).padStart(6)} ${pct(s((r) => r.best >= 4), n).padStart(6)} ${pct(s((r) => r.best >= 3), n).padStart(6)} ${x.toFixed(2)}  ${pct(s((r) => r.uniHit === 5), n).padStart(8)} ${pct(s((r) => r.uniHit >= 4), n).padStart(6)}  ${pct(s((r) => r.trioExactAny), n).padStart(8)} ${pct(s((r) => r.trio2Any), n).padStart(7)} ${pct(s((r) => r.baseHit >= 4), n).padStart(7)}`)
  }
  for (const nom of NOMS) ligne(nom, acc[nom])
  console.log('')
  console.log('     par discipline (combos 4+ · union 5/5)')
  for (const disc of DISCORDRE) {
    const cells = NOMS.map((nom) => {
      const l = parDisc[nom][disc] || []
      if (!l.length) return `${nom} —`
      const s = (f) => l.filter(f).length
      return `${nom} ${pct(s((r) => r.best >= 4), l.length)}/${pct(s((r) => r.uniHit === 5), l.length)}`
    })
    const n = (acc.E0prod || []).filter((r) => r.disc === disc).length
    if (n) console.log(`     ${disc.padEnd(10)} n=${String(n).padStart(3)}  ${cells.join('  ')}`)
  }
  const half = Math.floor(done / 2)
  console.log('     moitiés (combos 4+ · union 5/5)')
  for (const nom of NOMS) {
    const s = (l, f) => pct(l.filter(f).length, l.length)
    const a = acc[nom].slice(0, half), b = acc[nom].slice(half)
    console.log(`     ${nom.padEnd(13)} 1ère ${s(a, (r) => r.best >= 4)} · ${s(a, (r) => r.uniHit === 5)}   |   2ème ${s(b, (r) => r.best >= 4)} · ${s(b, (r) => r.uniHit === 5)}`)
  }
  console.log('     90 dernières courses (combos 4+ · union 5/5 · trio ≥2)')
  for (const nom of NOMS) {
    const l = acc[nom].slice(-90)
    const s = (f) => pct(l.filter(f).length, l.length)
    console.log(`     ${nom.padEnd(13)} ${s((r) => r.best >= 4)} · ${s((r) => r.uniHit === 5)} · ${s((r) => r.trio2Any)}`)
  }
  const dec = (nom) => acc[nom].filter((r) => r.date.startsWith('2026-12'))
  console.log(`     décembre 2026 seul (n=${dec('E0prod').length} — trop petit pour trancher)`)
  for (const nom of NOMS) {
    const l = dec(nom)
    const s = (f) => pct(l.filter(f).length, l.length)
    console.log(`     ${nom.padEnd(13)} 4+ ${s((r) => r.best >= 4)} · union ${s((r) => r.uniHit === 5)}`)
  }

  /* bootstrap apparié */
  let seed = 987654321
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  const boot = (rowsB, f, label) => {
    const mB = new Map(rowsB.map((r) => [r.date, r]))
    const pairs = []
    for (const a of acc.E0prod) { const b = mB.get(a.date); if (b) pairs.push([f(a), f(b)]) }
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
  console.log('  BOOTSTRAP APPARIÉ vs E0prod — 10 000 tirages')
  for (const v of ['E1p9', 'E2p9trio', 'E3p9pref']) {
    console.log(`  ${v} vs E0prod`)
    boot(acc[v], (r) => (r.best >= 4 ? 1 : 0), '  combos 4+')
    boot(acc[v], (r) => (r.best === 5 ? 1 : 0), '  combos 5/5')
    boot(acc[v], (r) => (r.uniHit === 5 ? 1 : 0), '  union 5/5')
  }
}

fs.writeFileSync(path.join(RACINE, 'data', 'exp-p9.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  rows: Object.fromEntries(NOMS.map((n) => [n, acc[n]])),
}, null, 1))
console.log('')
console.log('  -> data/exp-p9.json')
