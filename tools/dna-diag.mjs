/* =============================================================================
 * tools/dna-diag.mjs — OÙ LE MOTEUR SE TROUVE-T-IL DANS LES GRANDS PELOTONS
 *   node tools/dna-diag.mjs
 *
 *   1. test 2026 par taille de peloton : PETIT (<10) · GRAND (10-13) · 14+
 *   2. diagnostic des arrivants ratés : qui sont les chevaux que le moteur
 *      exclut de son top-3 alors qu'ils arrivent ?
 *   3. part des erreurs venues du bas du classement (prédiction rang ≥ 4)
 * ============================================================================= */
import fs from 'node:fs'

const idx = JSON.parse(fs.readFileSync('data/dna-index3.json', 'utf8'))
const f2 = (x) => (100 * x).toFixed(1) + '%'
const PTS = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p >= 6 && p <= 9 ? 1.5 : 0)

const LETTER_TO_DISC = { a: 'ATTELE', m: 'MONTE', p: 'PLAT', h: 'HAIE', s: 'STEEPLE', c: 'CROSS' }
function parseMusique(m) {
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
  for (const p of c.ps) for (const r of parseMusique(p.m)) v[r.lettre] = (v[r.lettre] || 0) + 1
  const b = Object.entries(v).sort((a, x) => x[1] - a[1])[0]
  return b ? LETTER_TO_DISC[b[0]] || 'AUTRE' : 'AUTRE'
}
const wAvg = (arr) => {
  let s = 0, w = 0
  arr.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s += PTS(r.place) * wi; w += wi })
  return w ? s / w : null
}
const featsBx = (p, lettre) => {
  const mus = parseMusique(p.m)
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
function percentiles(values) {
  const ix = values.map((v, i) => ({ v, i })).filter((x) => x.v != null && Number.isFinite(x.v))
  ix.sort((a, b) => a.v - b.v)
  const out = new Array(values.length).fill(0.5)
  const n = ix.length
  if (!n) return out
  let i = 0
  while (i < n) {
    let j = i
    while (j + 1 < n && ix[j + 1].v === ix[i].v) j++
    const pr = n === 1 ? 0.5 : (i + j) / 2 / (n - 1)
    for (let k = i; k <= j; k++) out[ix[k].i] = pr
    i = j + 1
  }
  return out
}
const KEYS = ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre']
const learn = (list, top = 3) => {
  const acc = {}
  let n = 0
  for (const r of list) {
    n++
    const topset = new Set(r.arrivee.slice(0, top))
    for (const k of KEYS) {
      let s = 0
      for (let i = 0; i < r.ps.length; i++) if (topset.has(r.ps[i].n)) s += r.P[k][i]
      acc[k] = (acc[k] || 0) + s / top
    }
  }
  const raw = {}
  for (const k of KEYS) raw[k] = n ? Math.max(0, (acc[k] / n - 0.5) * 2) : 0
  const t = Object.values(raw).reduce((a, b) => a + b, 0)
  for (const k of KEYS) raw[k] = t ? raw[k] / t : 0.5 / KEYS.length
  return raw
}

const courses = []
for (const c of idx) {
  const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
  if (ps.length < 6) continue
  const disc = discOf(c)
  const lettre = Object.entries(LETTER_TO_DISC).find(([, v]) => v === disc)?.[0]
  const F = ps.map((p) => featsBx(p, lettre))
  const P = {}
  for (const k of KEYS) P[k] = percentiles(F.map((f) => f[k]))
  const arrivee = ps.slice().sort((a, b) => a.r - b.r).map((p) => p.n)
  if (arrivee.length < 3) continue
  courses.push({ date: c.date, disc, n: ps.length, ps, P, arrivee, cotes: ps.map((p) => p.c) })
}
const train = courses.filter((r) => r.date <= '2025-12-31')
const test = courses.filter((r) => r.date >= '2026-01-01')
const theta = learn(train, 3)
console.log('train', train.length, '· test 2026', test.length)

const scoreOf = (list) => list.map((r) => r.ps.map((p, i) => {
  let s = 0
  for (const k of KEYS) s += (theta[k] || 0) * r.P[k][i]
  return s
}))
const metrics = (list, sc) => {
  let hit1 = 0, ll = 0, n = 0, hit5 = 0, hit3 = 0
  for (let t = 0; t < list.length; t++) {
    const ws = sc[t].map((s) => Math.exp(1.75 * s))
    const W = ws.reduce((a, b) => a + b, 0)
    const arr = list[t].arrivee
    const id = new Map(list[t].ps.map((p, i) => [p.n, i]))
    const a = id.get(arr[0]), b = id.get(arr[1]), c = id.get(arr[2])
    const top3 = [...Array(ws.length).keys()].sort((x, y) => ws[y] - ws[x]).slice(0, 3)
    const top5 = [...Array(ws.length).keys()].sort((x, y) => ws[y] - ws[x]).slice(0, 5)
    n++
    ll += -Math.log(Math.max(1e-12, ws[a] / W))
    if (ws.indexOf(Math.max(...ws)) === a) hit1++
    if ([a, b, c].every((x) => top3.includes(x))) hit3++
    if ([a, b, c, arr[3] == null ? -1 : id.get(arr[3])].every((x) => top5.includes(x))) hit5++
  }
  return { n, hit1: hit1 / n, hit3: hit3 / n, hit5: hit5 / n, logloss: n ? ll / n : 0 }
}
const marcheMetrics = (list) => {
  let hit1 = 0, n = 0, hit3 = 0
  for (const r of list) {
    const cot = r.cotes.map(Number)
    const w = cot.map((c) => (c > 0 ? 1 / c : 0))
    const id = new Map(r.ps.map((p, i) => [p.n, i]))
    const arr = r.arrivee
    const idxA = [id.get(arr[0]), id.get(arr[1]), id.get(arr[2])]
    const order = [...Array(w.length).keys()].filter((i) => w[i] > 0).sort((x, y) => w[y] - w[x])
    const top1 = order[0], top3 = order.slice(0, 3)
    n++
    if (idxA[0] === top1) hit1++
    if (idxA.every((x) => top3.includes(x))) hit3++
  }
  return { n, hit1: hit1 / n, hit3: hit3 / n }
}
const scAll = scoreOf(test)
for (const [label, filter] of [
  ['tous (n=' + test.length + ')', () => true],
  ['PETIT <10', (r) => r.n < 10],
  ['GRAND 10-13', (r) => r.n >= 10 && r.n <= 13],
  ['14+', (r) => r.n >= 14],
]) {
  const sub = test.filter(filter)
  if (!sub.length) continue
  const sc = scoreOf(sub)
  const m = metrics(sub, sc), mc = marcheMetrics(sub)
  console.log('\n  ' + label)
  console.log('    moteur  Winner ' + f2(m.hit1).padStart(6) + '   Trio ' + f2(m.hit3).padStart(6) + '   (Quinté≤5 ' + f2(m.hit5) + ')   logloss ' + m.logloss.toFixed(4))
  console.log('    marché  Winner ' + f2(mc.hit1).padStart(6) + '   Trio ' + f2(mc.hit3).padStart(6))
}

/* ---------- diagnostic : arrivants ratés hors des prédictions du moteur ---------- */
const rows = []
for (let t = 0; t < test.length; t++) {
  const r = test[t]
  const ws = scAll[t].map((s) => Math.exp(1.75 * s))
  const ordre = [...Array(ws.length).keys()].sort((x, y) => ws[y] - ws[x])
  const posPred = new Map(ordre.map((x, k) => [r.ps[x].n, k + 1]))
  arrBlock: for (let k = 0; k < 5 && k < r.arrivee.length; k++) {
    const num = r.arrivee[k]
    const rr = r.ps.find((p) => p.n === num)
    rows.push({ pos: k + 1, pred: posPred.get(num) ?? 99, disc: r.disc, n: r.ps.length })
  }
}
const key = (v) => Math.min(12, Math.max(1, v))
const dist = {}
for (const row of rows) dist[key(row.pred)] = (dist[key(row.pred)] || 0) + 1
console.log('\n=== arrivants top-5 vs position PRÉDITE par le moteur (test 2026) ===')
for (let i = 1; i <= 12; i++) console.log('  prédit ' + String(i).padStart(2) + ' : ' + (dist[i] || 0) + (i <= 3 ? '   ← dans le top-3 retenu' : ''))
const horsTop3 = rows.filter((r) => r.pred > 3).length
console.log('arrivants top-5 hors top-3 du moteur : ' + f2(horsTop3 / rows.length) + '  (' + horsTop3 + '/' + rows.length + ')')
const horsTop3win = rows.filter((r) => r.pos === 1 && r.pred > 3).length
console.log('vainqueurs hors top-3 du moteur    : ' + f2(horsTop3win / test.length) + '  (' + horsTop3win + '/' + test.length + ')')
