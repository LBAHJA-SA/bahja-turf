/* tools/exp-combos2.mjs — 10/12/2026
 *
 * POURQUOI CE TOOL
 * ----------------
 * Le propriétaire : « le générateur n'améliore pas le choix des combinaisons :
 * les résultats montrent des chevaux dans certaines places P, et il les ignore ».
 *
 * Constat mesuré (voir le bloc « couverture par bande ») : les 5 combinaisons de
 * production sont 5 variantes des MÊMES rangs hauts. L'union ne fait que 8,3
 * chevaux : les arrivants de P9-P10 n'entrent que 29 % du temps, ceux de P11-P12
 * 10 %, ceux de P13+ 5 %.
 *
 * CE QUI EST MESURÉ ICI — hors échantillon (base = dates strictement antérieures),
 * quinté complet, et à BASE 1 CONSTANTE : les 2 meilleurs patterns restent
 * consommés par BASE 1 (8 chevaux) comme dans la page ; seules les 5
 * combinaisons affichées changent de règle.
 *
 *   prod      les 5 patterns suivants (règle actuelle)
 *   cov       les 5 patterns qui couvrent le mieux les rangs pas encore vus
 *   covMi     idem, en privilégiant les patterns qui contiennent un rang P9+
 *   mix       les 3 patterns suivants + 2 de couverture
 *   swap      les 5 meilleurs rangs, un rang remplacé à la fois (rangs 6..9)
 *
 * Événements :
 *   combo 5/5 · 4+ · 3+   une des 5 combinaisons contient 5 / ≥4 / ≥3 arrivants
 *   union 5/5 · 4+        l'union des 5 combinaisons contient 5 / ≥4 arrivants
 *   base  5/5 · 4+        la BASE 1 (8 chevaux) contient 5 / ≥4 arrivants
 *   bandes                arrivants de chaque bande P présents dans ≥1 combinaison
 *
 * Référence (plafond des « cases ») : top-k rangs P les plus « quinté ».
 *
 *   node tools/exp-combos2.mjs [--limit=N] [--from=DATE] [--quiet]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8'))
  : {}

const args = process.argv.slice(2)
const LIMIT = Number((args.find((a) => a.startsWith('--limit=')) || '').split('=')[1] || 0)
const FROM = (args.find((a) => a.startsWith('--from=')) || '').split('=')[1] || null
const QUIET = args.includes('--quiet')
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').split('=')[1]
const GARDER = ONLY ? new Set(ONLY.split(',')) : null

const discOf = (date, e) => normDiscipline(CARTE[date] || e.discipline)

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length &&
    Array.isArray(e.runners) && e.runners.length
})

const memoSlots = new Map()
function slotsOf(d) {
  if (!memoSlots.has(d)) memoSlots.set(d, attributionSlots(db[d].synthese, db[d].runners))
  return memoSlots.get(d)
}

/** ordre du jour = Synthèse puis non cités, chaque cheval avec son slot P. */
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

/** pool + compteurs, en une passe sur les dates antérieures. */
function pool(prev) {
  const items = []
  const slotStat = {}
  for (const d of prev) {
    const e = db[d]
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    const sl = slotsOf(d)
    for (const s of Object.values(sl)) {
      const o = (slotStat[s] ||= { seen: 0, top5: 0, top3: 0, win: 0 })
      o.seen++
    }
    const comboS = e.arrivee.slice(0, 5).map((n) => sl[n])
    if (comboS.some((s) => s == null) || new Set(comboS).size !== 5) continue
    comboS.forEach((s, i) => {
      if (i === 0) slotStat[s].win++
      if (i < 3) slotStat[s].top3++
      slotStat[s].top5++
    })
    items.push({ slots: comboS, key: comboS.slice().sort((a, b) => a - b).join('-'), date: d })
  }
  const seen = new Set()
  const dedup = items.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
  const marginal = {}
  for (const p of dedup) for (const s of p.slots) marginal[s] = (marginal[s] || 0) + 1
  const sc = (p) => p.slots.reduce((x, s) => x + (marginal[s] || 0), 0)
  dedup.sort((a, b) => sc(b) - sc(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  return { dedup, marginal, slotStat }
}

const toNums = (slots, slotToNum) => {
  const nums = slots.map((s) => slotToNum[s])
  if (nums.some((n) => !Number.isFinite(n))) return null
  if (new Set(nums).size !== 5) return null
  return nums
}

const band = (s) => (s == null ? null : s <= 4 ? 1 : s <= 8 ? 2 : s <= 10 ? 3 : s <= 12 ? 4 : 5)

/* ── LES RÈGLES : chacune rend un FLUX ordonné de patterns (slots) ─────── */
/* Le flux est consommé comme dans la page : BASE 1 prend les 8 premiers
 * chevaux (donc les 2 premiers patterns), puis n1..n5 prennent les 5 suivants. */
const REGLES = {
  prod({ dedup }) {
    return dedup.slice()
  },

  /* couverture : parmi les patterns restants, celui qui rapporte le plus de
   * rangs JAMAIS vus l'emporte (bonus ×2,2). */
  cov({ dedup, marginal }) {
    const out = dedup.slice(0, 2)
    const covered = new Set(out.flatMap((p) => p.slots))
    const used = new Set(out.map((p) => p.key))
    while (out.length < 7) {
      let best = null, bs = -Infinity
      for (const p of dedup) {
        if (used.has(p.key)) continue
        const sc = p.slots.reduce((x, s) => x + (marginal[s] || 0) * (covered.has(s) ? 1 : 2.2), 0)
        if (sc > bs) { bs = sc; best = p }
      }
      if (!best) break
      used.add(best.key)
      out.push(best)
      for (const s of best.slots) covered.add(s)
    }
    return out
  },

  /* couverture du MILIEU : après les 2 patterns de BASE 1, on alterne un
   * pattern concentré et un pattern qui contient un rang P9+ pas encore vu. */
  covMi({ dedup, marginal }) {
    const out = dedup.slice(0, 2)
    const covered = new Set(out.flatMap((p) => p.slots))
    const used = new Set(out.map((p) => p.key))
    let tour = 0
    while (out.length < 7) {
      const veutMilieu = tour % 2 === 1
      let best = null, bs = -Infinity
      for (const p of dedup) {
        if (used.has(p.key)) continue
        const mid = p.slots.some((s) => s >= 9 && !covered.has(s))
        if (veutMilieu && !mid) continue
        const sc = p.slots.reduce((x, s) => x + (marginal[s] || 0) * (covered.has(s) ? 1 : 2.2), 0)
        if (sc > bs) { bs = sc; best = p }
      }
      if (!best) { tour++; if (tour > 20) break; continue }
      used.add(best.key)
      out.push(best)
      for (const s of best.slots) covered.add(s)
      tour++
    }
    return out
  },

  /* mix : les 3 patterns suivants (concentration) + 2 de couverture. */
  mix({ dedup, marginal }) {
    const out = dedup.slice(0, 5)
    const covered = new Set(out.flatMap((p) => p.slots))
    const used = new Set(out.map((p) => p.key))
    while (out.length < 7) {
      let best = null, bs = -Infinity
      for (const p of dedup) {
        if (used.has(p.key)) continue
        const sc = p.slots.reduce((x, s) => x + (marginal[s] || 0) * (covered.has(s) ? 1 : 2.2), 0)
        if (sc > bs) { bs = sc; best = p }
      }
      if (!best) break
      used.add(best.key)
      out.push(best)
      for (const s of best.slots) covered.add(s)
    }
    return out
  },

  /* mix2 : les 2 patterns suivants + 3 de couverture (plus large). */
  mix2({ dedup, marginal }) {
    const out = dedup.slice(0, 4)
    const covered = new Set(out.flatMap((p) => p.slots))
    const used = new Set(out.map((p) => p.key))
    while (out.length < 7) {
      let best = null, bs = -Infinity
      for (const p of dedup) {
        if (used.has(p.key)) continue
        const sc = p.slots.reduce((x, s) => x + (marginal[s] || 0) * (covered.has(s) ? 1 : 2.2), 0)
        if (sc > bs) { bs = sc; best = p }
      }
      if (!best) break
      used.add(best.key)
      out.push(best)
      for (const s of best.slots) covered.add(s)
    }
    return out
  },

  /* mix3 : les 4 patterns suivants + 1 SEULE combinaison de couverture. */
  mix3({ dedup, marginal }) {
    const out = dedup.slice(0, 6)
    const covered = new Set(out.flatMap((p) => p.slots))
    const used = new Set(out.map((p) => p.key))
    while (out.length < 7) {
      let best = null, bs = -Infinity
      for (const p of dedup) {
        if (used.has(p.key)) continue
        const sc = p.slots.reduce((x, s) => x + (marginal[s] || 0) * (covered.has(s) ? 1 : 2.2), 0)
        if (sc > bs) { bs = sc; best = p }
      }
      if (!best) break
      used.add(best.key)
      out.push(best)
      for (const s of best.slots) covered.add(s)
    }
    return out
  },

  /* mix3c : comme mix3, mais l'échange n'a lieu que si la combinaison de
   * couverture vaut au moins 80 % du score du pattern qu'elle remplace.
   * → la couverture ne s'achète que lorsqu'elle est « gratuite ». */
  mix3c({ dedup, marginal }) {
    const out = dedup.slice(0, 7)
    const covered = new Set(out.flatMap((p) => p.slots))
    const used = new Set(out.map((p) => p.key))
    const sc = (p) => p.slots.reduce((x, s) => x + (marginal[s] || 0), 0)
    let best = null, bs = -Infinity
    for (const p of dedup) {
      if (used.has(p.key)) continue
      const mid = p.slots.filter((s) => s >= 9 && !covered.has(s)).length
      const s = p.slots.reduce((x, t) => x + (marginal[t] || 0) * (covered.has(t) ? 1 : 2.2), 0) + 10 * mid
      if (s > bs) { bs = s; best = p }
    }
    if (best && sc(best) >= 0.8 * sc(out[6])) out[6] = best
    return out
  },

  /* siege : les 4 patterns suivants + 1 pattern qui apporte UN rang du milieu
   * (P9-P12) pas encore couvert — le « siège » du ticket quinté (G3/G4). */
  siege({ dedup, marginal }) {
    const out = dedup.slice(0, 6)
    const covered = new Set(out.flatMap((p) => p.slots))
    const used = new Set(out.map((p) => p.key))
    let best = null, bs = -Infinity
    for (const p of dedup) {
      if (used.has(p.key)) continue
      const mid = p.slots.filter((s) => s >= 9 && s <= 12 && !covered.has(s)).length
      if (!mid) continue
      const sc = p.slots.reduce((x, s) => x + (marginal[s] || 0), 0) + 40 * mid
      if (sc > bs) { bs = sc; best = p }
    }
    if (best) { used.add(best.key); out.push(best); for (const s of best.slots) covered.add(s) }
    return out
  },

  /* top12 : les 5 combinaisons COUVRENT exactement le top 12 des rangs P
   * (fenêtres glissantes + une combinaison de jonction). */
  top12({ rankSlots }) {
    const r = rankSlots.slice(0, 12)
    const mk = (set) => (set.length === 5 ? { slots: set, key: set.slice().sort((a, b) => a - b).join('-'), date: '' } : null)
    const pats = [
      r.slice(0, 5), r.slice(3, 8), r.slice(5, 10), r.slice(7, 12), [r[0], r[1], r[2], r[10], r[11]],
    ].map(mk).filter(Boolean)
    return pats
  },

  /* swap : les 5 meilleurs rangs par « quinté », un rang remplacé à la fois. */
  swap({ rankSlots }) {
    const top = rankSlots.slice(0, 9)
    const pats = []
    for (let i = 0; i < 5; i++) {
      const set = top.filter((_, j) => j !== i % 5).slice(0, 5)
      if (set.length === 5) pats.push({ slots: set, key: set.slice().sort((a, b) => a - b).join('-'), date: '' })
    }
    return pats
  },
}

const NOMS = Object.keys(REGLES).filter((n) => !GARDER || GARDER.has(n))
const acc = Object.fromEntries(NOMS.map((n) => [n, []]))
const bandsAcc = Object.fromEntries(NOMS.map((n) => [n, { 1: [0, 0], 2: [0, 0], 3: [0, 0], 4: [0, 0], 5: [0, 0] }]))
const refAcc = { 8: [], 10: [], 12: [] }

const cibles = dates.filter((d) => !FROM || d >= FROM).slice(0, LIMIT || undefined)
let done = 0

for (const date of cibles) {
  const e = db[date]
  const disc = discOf(date, e)
  const prev = []
  for (const d of dates) { if (d >= date) break; prev.push(d) }
  if (prev.length < 20) continue

  const ordre = ordreDuJour(e)
  const slotToNum = {}
  for (const c of ordre) if (c.slot != null) slotToNum[c.slot] = c.num
  const arrivee = e.arrivee.slice(0, 5)
  const setArr = new Set(arrivee)

  const poolDisc = pool(prev.filter((d) => discOf(d, db[d]) === disc))
  const poolAll = pool(prev)
  const P = poolDisc.dedup.length >= 6 ? poolDisc : poolAll

  const rankSlots = Object.keys(P.slotStat)
    .filter((s) => slotToNum[s] != null)
    .map(Number)
    .sort((a, b) => {
      const A = P.slotStat[a], B = P.slotStat[b]
      return (B.top5 / (B.seen || 1)) - (A.top5 / (A.seen || 1)) || (B.top5 - A.top5) || a - b
    })

  /* référence « cases » : top-k rangs */
  for (const k of [8, 10, 12]) {
    const nums = rankSlots.slice(0, k).map((s) => slotToNum[s]).filter(Number.isFinite)
    const hit = nums.filter((n) => setArr.has(n)).length
    refAcc[k].push(hit)
  }

  for (const nom of NOMS) {
    let flux = []
    try { flux = REGLES[nom]({ dedup: P.dedup, marginal: P.marginal, slotToNum, rankSlots }) } catch { flux = [] }
    const nums = flux.map((p) => toNums(p.slots, slotToNum)).filter(Boolean)
    const base = []
    for (const c of nums) { for (const n of c) { if (base.length >= 8) break; if (!base.includes(n)) base.push(n) } if (base.length >= 8) break }
    const combos = nums.slice(2, 7)
    const uni = new Set(combos.flat())
    const hit = (c) => c.filter((n) => setArr.has(n)).length
    const best = combos.reduce((m, c) => Math.max(m, hit(c)), 0)
    const uniHit = [...uni].filter((n) => setArr.has(n)).length
    const baseHit = base.filter((n) => setArr.has(n)).length

    acc[nom].push({ date, disc, best, uniHit, baseHit, nCombos: combos.length })
    for (const n of arrivee) {
      const b = band(slotsOf(date)[n])
      if (!b) continue
      bandsAcc[nom][b][1]++
      if (uni.has(n)) bandsAcc[nom][b][0]++
    }
  }
  done++
  if (!QUIET && done % 40 === 0) process.stdout.write(`  ... ${done}/${cibles.length}\r`)
}
if (!QUIET) process.stdout.write(' '.repeat(40) + '\r')

const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '—')
const resume = (list) => {
  const n = list.length
  const s = (f) => list.filter(f).length
  return {
    n,
    c5: s((r) => r.best === 5), c4: s((r) => r.best >= 4), c3: s((r) => r.best >= 3),
    u5: s((r) => r.uniHit === 5), u4: s((r) => r.uniHit >= 4),
    b5: s((r) => r.baseHit === 5), b4: s((r) => r.baseHit >= 4),
    x: n ? list.reduce((a, r) => a + r.best, 0) / n : 0,
    ux: n ? list.reduce((a, r) => a + r.uniHit, 0) / n : 0,
  }
}

console.log('')
console.log(`  EXP-COMBOS2  ·  ${done} courses  ·  hors échantillon  ·  quinté complet`)
console.log('  BASE 1 = 2 premiers patterns (inchangée) · les 5 combinaisons changent')
console.log('')
console.log('  règle       combos 5/5   combos 4+   combos 3+   union 5/5   union 4+   union x/5   base 5/5   base 4+')
const totals = {}
for (const nom of NOMS) {
  const r = resume(acc[nom])
  totals[nom] = r
  console.log(
    `  ${nom.padEnd(10)} ${pct(r.c5, r.n).padStart(9)} ${pct(r.c4, r.n).padStart(11)} ${pct(r.c3, r.n).padStart(11)}` +
    ` ${pct(r.u5, r.n).padStart(11)} ${pct(r.u4, r.n).padStart(10)} ${r.ux.toFixed(2).padStart(9)}` +
    ` ${pct(r.b5, r.n).padStart(10)} ${pct(r.b4, r.n).padStart(9)}`
  )
}

console.log('')
console.log('  référence « cases » (top-k rangs P les plus quinté)')
for (const k of [8, 10, 12]) {
  const l = refAcc[k]
  const n = l.length
  console.log(`  top-${String(k).padEnd(2)}  5/5 ${pct(l.filter((x) => x === 5).length, n).padStart(6)}   4+ ${pct(l.filter((x) => x >= 4).length, n).padStart(6)}   3+ ${pct(l.filter((x) => x >= 3).length, n).padStart(6)}   x/5 ${(l.reduce((a, b) => a + b, 0) / n).toFixed(2)}`)
}

console.log('')
console.log('  couverture par bande de P (arrivants présents dans ≥1 des 5 combinaisons)')
console.log('  règle        P1-4              P5-8              P9-10             P11-12            P13+')
for (const nom of NOMS) {
  const B = bandsAcc[nom]
  const cells = [1, 2, 3, 4, 5].map((b) => `${pct(B[b][0], B[b][1])} (${B[b][0]}/${B[b][1]})`.padEnd(17))
  console.log(`  ${nom.padEnd(11)} ${cells.join(' ')}`)
}

console.log('')
const half = Math.floor(done / 2)
console.log('  moitié par moitié  (combos 5/5 · combos 4+ · union 5/5 · base 4+)')
for (const nom of NOMS) {
  const a = resume(acc[nom].slice(0, half))
  const b = resume(acc[nom].slice(half))
  console.log(`  ${nom.padEnd(10)} ${pct(a.c5, a.n)} · ${pct(a.c4, a.n)} · ${pct(a.u5, a.n)} · ${pct(a.b4, a.n)}   |   ${pct(b.c5, b.n)} · ${pct(b.c4, b.n)} · ${pct(b.u5, b.n)} · ${pct(b.b4, b.n)}`)
}

console.log('')
console.log('  par discipline  (combos 4+ · union 5/5)')
const discs = [...new Set(acc[NOMS[0]].map((r) => r.disc))].sort()
for (const d of discs) {
  const row = NOMS.map((nom) => {
    const l = acc[nom].filter((r) => r.disc === d)
    const r = resume(l)
    return `${nom} ${pct(r.c4, r.n)}/${pct(r.u5, r.n)}`
  })
  const n = acc[NOMS[0]].filter((r) => r.disc === d).length
  console.log(`  ${d.padEnd(10)} n=${String(n).padStart(3)}  ${row.join('  ')}`)
}

const outPath = path.join(RACINE, 'data', 'exp-combos2.json')
fs.writeFileSync(outPath, JSON.stringify({
  generatedAt: new Date().toISOString(), courses: done,
  total: Object.fromEntries(NOMS.map((n) => [n, totals[n]])),
  bands: bandsAcc,
  rows: Object.fromEntries(NOMS.map((n) => [n, acc[n]])),
  reference: Object.fromEntries(Object.entries(refAcc).map(([k, l]) => [k, {
    n: l.length, p5: l.filter((x) => x === 5).length / l.length, p4: l.filter((x) => x >= 4).length / l.length,
  }])),
}, null, 1))
console.log('')
console.log('  -> ' + outPath)
