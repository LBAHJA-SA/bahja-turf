/* =============================================================================
 * tools/dna-history.mjs — HISTORIQUE PAR CHEVAL : distance, hippodrome, going
 *
 *   node tools/dna-history.mjs
 *
 * Features qui MANQUENT au modèle actuel ( musique + âge + deferre ) :
 *   sdTop3   top-3 du cheval sur ses courses à ±400 m, même discipline
 *   sdWin    win  du cheval                                   (idem)
 *   distTop3 top-3                    ±400 m, toute discipline
 *   hipTop3  top-3                    sur ce hippodrome
 *   goingTop3 top-3                  sur le même type de terrain
 *   daysSince jours depuis sa dernière course
 *
 * PROTOCOLE STRICT : chaque course n'utilise que l'historique AVANT sa date.
 * Sélection sur 2025 (val) → NOTATION sur 2026 (test, une fois).
 * ============================================================================= */
import fs from 'node:fs'
import { percentiles } from './reference/moteur-couple.empreinte-legacy.js'

const idx = JSON.parse(fs.readFileSync('data/dna-index3.json', 'utf8'))
const f2 = (x) => (100 * x).toFixed(1) + '%'
const f4 = (x) => x.toFixed(4)

/* ---------- index chronologique des participations ---------- */
const byHorse = new Map()
for (const c of idx) {
  for (const p of c.ps) {
    if (!p.id) continue
    if (!byHorse.has(p.id)) byHorse.set(p.id, [])
    byHorse.get(p.id).push({
      date: c.date, disc: c.disc, distance: c.distance || 0, hippo: c.hippo, going: c.going || '',
      place: p.r == null ? null : p.r, num: p.n, raceKey: c.file,
    })
  }
}
for (const arr of byHorse.values()) arr.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0)
const idxByHorse = new Map()
for (const [id, arr] of byHorse) idxByHorse.set(id, arr)

/* ---------- features ---------- */
function historyFor(p, c) {
  const out = { sdTop3: null, sdWin: null, distTop3: null, hipTop3: null, goingTop3: null, daysSince: null, sdCours: 0 }
  if (!p.id) return out
  const arr = idxByHorse.get(p.id) || []
  const before = arr.filter((x) => x.date < c.date || (x.date === c.date && x.raceKey !== c.file))
  if (!before.length) return out
  const within = (a, b) => Math.abs(a - b) <= 400
  const sameDistDisc = before.filter((x) => within(x.distance || 0, c.distance || 0) && x.disc === c.disc)
  const sameDist = before.filter((x) => within(x.distance || 0, c.distance || 0))
  const sameHip = before.filter((x) => x.hippo === c.hippo)
  const sameGoing = c.going ? before.filter((x) => x.going === c.going) : []
  const rate = (list) => {
    const placed = list.filter((x) => x.place != null)
    return placed.length ? placed.filter((x) => x.place <= 3).length / placed.length : null
  }
  const wins = (list) => {
    const placed = list.filter((x) => x.place != null)
    return placed.length ? placed.filter((x) => x.place === 1).length / placed.length : null
  }
  out.sdTop3 = rate(sameDistDisc)
  out.sdWin = wins(sameDistDisc)
  out.distTop3 = rate(sameDist)
  out.hipTop3 = rate(sameHip)
  out.goingTop3 = rate(sameGoing)
  out.sdCours = sameDistDisc.length
  const last = before[before.length - 1]
  out.daysSince = Math.max(0, Math.round((Date.parse(c.date) - Date.parse(last.date)) / 86400000))
  return out
}
const NEW_KEYS = ['sdTop3', 'sdWin', 'distTop3', 'hipTop3', 'goingTop3', 'daysSince']

/* ---------- corpus enrichi ---------- */
const LETTER_TO_DISC = { a: 'ATTELE', m: 'MONTE', p: 'PLAT', h: 'HAIE', s: 'STEEPLE', c: 'CROSS' }
function parseV1(m) {
  const re = /([0-9]{1,2}|D|A|T|R|Q|J)([ampshc])/gi
  const out = []
  let x
  while ((x = re.exec(String(m || '')))) out.push({ place: /^[0-9]+$/.test(x[1]) ? Number(x[1]) : 0, lettre: x[2].toLowerCase() })
  return out
}
function discOf(c) {
  const d = (c.disc || '').toUpperCase()
  if (/ATTELE|TROT/.test(d)) return 'ATTELE'
  if (/MONTE/.test(d)) return 'MONTE'
  if (/PLAT|GALOP/.test(d)) return 'PLAT'
  if (/STEEPLE/.test(d)) return 'STEEPLE'
  if (/HAIE/.test(d)) return 'HAIE'
  if (/CROSS/.test(d)) return 'CROSS'
  const v = {}
  for (const p of c.ps) for (const r of parseV1(p.m)) v[r.lettre] = (v[r.lettre] || 0) + 1
  const b = Object.entries(v).sort((a, x) => x[1] - a[1])[0]
  return b ? LETTER_TO_DISC[b[0]] || 'AUTRE' : 'AUTRE'
}
const PTS = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p >= 6 && p <= 9 ? 1.5 : 0)
const wAvg = (arr) => {
  let s = 0, w = 0
  arr.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s += PTS(r.place) * wi; w += wi })
  return w ? s / w : null
}
const featsBase = (p, lettre) => {
  const mus = parseV1(p.m)
  const avg = (arr) => wAvg(arr)
  const last8 = mus.slice(0, 8)
  const b3 = mus.slice(0, 3).filter((r) => r.place > 0)
  return {
    forme: avg(mus.slice(0, 5)),
    formeDisc: avg(mus.filter((r) => r.lettre === lettre).slice(0, 5)),
    placeRate: last8.length ? last8.filter((r) => r.place >= 1 && r.place <= 3).length / last8.length : null,
    disq: last8.length ? last8.filter((r) => r.place === 0).length / last8.length : null,
    best: b3.length ? 1 / Math.min(...b3.map((r) => r.place)) : null,
    age: p.a, jeune: p.a == null ? null : -Math.abs(Number(p.a) - 6),
    deferre: p.d && /[DP]/.test(String(p.d)) ? 1 : 0,
  }
}
const BASE_KEYS = ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre']

const courses = []
for (const c of idx) {
  const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
  if (ps.length < 6) continue
  const disc = discOf(c)
  const lettre = Object.entries(LETTER_TO_DISC).find(([, v]) => v === disc)?.[0]
  const FB = ps.map((p) => featsBase(p, lettre))
  const H = ps.map((p) => historyFor(p, c))
  const P = {}
  for (const k of BASE_KEYS) P[k] = percentiles(FB.map((f) => f[k]))
  for (const k of NEW_KEYS) P[k] = percentiles(H.map((f) => f[k]))
  const arrivee = ps.slice().sort((a, b) => a.r - b.r).map((p) => p.n)
  if (arrivee.length < 3) continue
  courses.push({ date: c.date, disc, dist: c.distance, n: ps.length, ps, P, arrivee, hasHistory: H.some((h) => h.sdCours > 0 || h.hipTop3 != null) })
}
console.log('courses exploitables', courses.length)
const withHist = courses.filter((r) => r.hasHistory).length
console.log('courses avec ≥1 partant ayant de l’historique calculable :', withHist)

const learn = (list, keys, top = 3) => {
  const acc = {}
  let n = 0
  for (const r of list) {
    n++
    const topset = new Set(r.arrivee.slice(0, top))
    for (const k of keys) {
      let s = 0
      for (let i = 0; i < r.ps.length; i++) if (topset.has(r.ps[i].n)) s += r.P[k][i]
      acc[k] = (acc[k] || 0) + s / top
    }
  }
  const raw = {}
  for (const k of keys) raw[k] = n ? Math.max(0, (acc[k] / n - 0.5) * 2) : 0
  const t = Object.values(raw).reduce((a, b) => a + b, 0)
  for (const k of keys) raw[k] = t ? raw[k] / t : 0.5 / keys.length
  return raw
}
const train = courses.filter((r) => r.date <= '2025-12-31')
const val = train.filter((r) => r.date > '2024-12-31')
const train25 = train.filter((r) => r.date <= '2024-12-31')
const test = courses.filter((r) => r.date >= '2026-01-01')
console.log('train', train.length, '(dont val 2025:', val.length, '· 2020-2024:', train25.length, ') · test 2026', test.length)

const scoreOf = (list, keys, theta) => list.map((r) => r.ps.map((p, i) => {
  let s = 0
  for (const k of keys) s += (theta[k] || 0) * r.P[k][i]
  return s
}))
const evalType = (list, scores, type) => {
  let hit1 = 0, ll = 0, n = 0
  for (let t = 0; t < list.length; t++) {
    const ws = scores[t].map((s) => Math.exp(1.75 * s))
    const W = ws.reduce((a, b) => a + b, 0)
    const arr = list[t].arrivee
    const id = new Map(list[t].ps.map((p, i) => [p.n, i]))
    const a = id.get(arr[0]), b = id.get(arr[1]), c = id.get(arr[2])
    n++
    if (type === 'winner') {
      ll += -Math.log(Math.max(1e-12, ws[a] / W))
      if (ws.indexOf(Math.max(...ws)) === a) hit1++
    } else if (type === 'couple') {
      ll += -Math.log(Math.max(1e-12, (ws[a] / W) * (ws[b] / (W - ws[a])) + (ws[b] / W) * (ws[a] / (W - ws[b]))))
      let bestP = -1, bestKey = null
      for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
        const p = (ws[i] / W) * (ws[j] / (W - ws[i])) + (ws[j] / W) * (ws[i] / (W - ws[j]))
        if (p > bestP) { bestP = p; bestKey = [Math.min(list[t].ps[i].n, list[t].ps[j].n), Math.max(list[t].ps[i].n, list[t].ps[j].n)] }
      }
      const arr2 = arr.slice(0, 2).sort((x, y) => x - y)
      if (bestKey && bestKey[0] === arr2[0] && bestKey[1] === arr2[1]) hit1++
    } else {
      let D = 0
      for (const [x, y, z] of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]])
        D += (ws[x] / W) * (ws[y] / (W - ws[x])) * (ws[z] / (W - ws[x] - ws[y]))
      ll += -Math.log(Math.max(1e-12, D))
      let bestD = -1, bestKey = null
      for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) for (let k = j + 1; k < ws.length; k++) {
        let D2 = 0
        for (const [x, y, z] of [[i, j, k], [i, k, j], [j, i, k], [j, k, i], [k, i, j], [k, j, i]])
          D2 += (ws[x] / W) * (ws[y] / (W - ws[x])) * (ws[z] / (W - ws[x] - ws[y]))
        if (D2 > bestD) { bestD = D2; bestKey = [list[t].ps[i].n, list[t].ps[j].n, list[t].ps[k].n].sort((p, q) => p - q) }
      }
      const arr3 = arr.slice(0, 3).sort((x, y) => x - y)
      if (bestKey && bestKey[0] === arr3[0] && bestKey[1] === arr3[1] && bestKey[2] === arr3[2]) hit1++
    }
  }
  return { n, hit1: hit1 / n, logloss: ll / n }
}

/* ---------- A/B : chaque feature ajoutée seule sur val 2025 ---------- */
const baseTheta = learn(train, BASE_KEYS, 3)
const valScoresBase = scoreOf(val, BASE_KEYS, baseTheta)
console.log('\n=== A/B sur val 2025 — ajout d’une feature à la base ===')
const baseline = { winner: evalType(val, valScoresBase, 'winner'), couple: evalType(val, valScoresBase, 'couple'), trio: evalType(val, valScoresBase, 'trio') }
console.log('  base (8 features, poids refaits sur train)  winner ' + f2(baseline.winner.hit1) + '   trio ' + f2(baseline.trio.hit1))
for (const k of NEW_KEYS) {
  for (const w of [0.08, 0.15, 0.25]) {
    const keys = [...BASE_KEYS, k]
    const theta = learn(train, BASE_KEYS, 3) // base apprise identique
    theta[k] = w
    const sc = scoreOf(val, keys, theta)
    const r = { winner: evalType(val, sc, 'winner'), couple: evalType(val, sc, 'couple'), trio: evalType(val, sc, 'trio') }
    console.log('  + ' + k.padEnd(9) + ' w=' + w.toFixed(2) + '  winner ' + f2(r.winner.hit1).padStart(6) + ' (Δ ' + ((r.winner.hit1 - baseline.winner.hit1) >= 0 ? '+' : '') + ((r.winner.hit1 - baseline.winner.hit1) * 100).toFixed(1) + ')   trio ' + f2(r.trio.hit1).padStart(6) + ' (Δ ' + ((r.trio.hit1 - baseline.trio.hit1) >= 0 ? '+' : '') + ((r.trio.hit1 - baseline.trio.hit1) * 100).toFixed(1) + ')')
  }
}

/* ---------- B : test 2026 (avec / sans historique) + bootstrap apparié ---------- */
console.log('\n=== test 2026 — base vs ajout (hors échantillon) ===')
const testWith = test.filter((r) => r.hasHistory)
console.log('courses test 2026 : ' + test.length + ' · avec historique : ' + testWith.length)
const evalAdd = (list, k, w) => {
  const keys = [...BASE_KEYS, k]
  const theta = { ...learn(train, BASE_KEYS, 3), [k]: w }
  const sc = scoreOf(list, keys, theta)
  return { winner: evalType(list, sc, 'winner'), couple: evalType(list, sc, 'couple'), trio: evalType(list, sc, 'trio') }
}
const evalBase = (list) => { const sc = scoreOf(list, BASE_KEYS, learn(train, BASE_KEYS, 3)); return { winner: evalType(list, sc, 'winner'), couple: evalType(list, sc, 'couple'), trio: evalType(list, sc, 'trio') } }
for (const [k, w] of [['sdWin', 0.15], ['sdWin', 0.25], ['hipTop3', 0.15], ['hipTop3', 0.25], ['sdTop3', 0.25], ['distTop3', 0.25]]) {
  const full = evalAdd(test, k, w)
  const hist = evalAdd(testWith, k, w)
  console.log('  + ' + k.padEnd(8) + ' w=' + w.toFixed(2) +
    '   test complet : winner ' + f2(full.winner.hit1).padStart(6) + '   trio ' + f2(full.trio.hit1).padStart(6) +
    '   | test avec hist. : winner ' + f2(hist.winner.hit1).padStart(6) + '   trio ' + f2(hist.trio.hit1).padStart(6))
}
const baseFull = evalBase(test), baseHist = evalBase(testWith)
console.log('  ' + 'base'.padEnd(17) + '   test complet : winner ' + f2(baseFull.winner.hit1).padStart(6) + '   trio ' + f2(baseFull.trio.hit1).padStart(6) +
  '   | test avec hist. : winner ' + f2(baseHist.winner.hit1).padStart(6) + '   trio ' + f2(baseHist.trio.hit1).padStart(6))

/* bootstrap apparié sur la sous-population avec historique */
const baseS = scoreOf(testWith, BASE_KEYS, learn(train, BASE_KEYS, 3))
const winS = scoreOf(testWith, [...BASE_KEYS, 'sdWin'], { ...learn(train, BASE_KEYS, 3), sdWin: 0.25 })
const samples = []
for (let i = 0; i < 300; i++) {
  let hBase = 0, hWin = 0
  for (let t = 0; t < testWith.length; t++) {
    const r = Math.floor(Math.random() * testWith.length)
    const ws = baseS[r].map((s) => Math.exp(1.75 * s))
    const iw = ws.indexOf(Math.max(...ws))
    if (testWith[r].ps[iw].n === testWith[r].arrivee[0]) hBase++
    const ws2 = winS[r].map((s) => Math.exp(1.75 * s))
    const iw2 = ws2.indexOf(Math.max(...ws2))
    if (testWith[r].ps[iw2].n === testWith[r].arrivee[0]) hWin++
  }
  samples.push(hWin - hBase)
}
samples.sort((a, b) => a - b)
const lo = samples[Math.floor(0.05 * samples.length)], hi = samples[Math.floor(0.95 * samples.length)]
const moy = samples.reduce((a, x) => a + x, 0) / samples.length
console.log('\nbootstrap apparié (winner, 300 réplications de n = ' + testWith.length + ') :')
console.log('  Δ gain médian ' + (moy >= 0 ? '+' : '') + moy.toFixed(1) + ' victoires/300 · IC 90% [' + lo + ' , ' + hi + ']  (0 = aucun effet)')
