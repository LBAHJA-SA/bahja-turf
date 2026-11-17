/* =============================================================================
 * tools/dna-v2.mjs — WINNER / COUPLE / TRIO RECONSTRUITS COMME OBJECTIFS
 * INDÉPENDANTS (04/11/2026)
 *
 *   node tools/dna-v2.mjs
 *
 * Constatations de départ (mesurées, voir 04/11) :
 *   - le modèle actuel poids = heuristique (percentile moyen du top-3 − 0,5),
     poids ≥ 0 forcé, une seule famille d'objectifs implicite ;
 *   - les features ne viennent QUE de la musique + âge + deferre ;
 *   - gain/valeur/poids/corde : couverts hors 2020, aucun pouvoir dans l'archive.
 *
 * Plan :
 *   1. Diagnostic : ablation par feature sur 2025 (validation temporelle).
 *   2. MLE (Plackett–Luce conditionnel) par objectif : winner / couple / trio.
 *   3. Sélection gloutonne de features sur la fenêtre 2025, ré-fit final sur le
 *      train complet ≤ 2025-12-31, NOTATION sur 2026 uniquement.
 *
 * Règle : aucune édition que si v2 bat v1 hors échantillon sur le test 2026.
 * ============================================================================= */
import fs from 'node:fs'
import { percentiles } from './reference/moteur-couple.empreinte-legacy.js'

const idx = JSON.parse(fs.readFileSync('data/dna-index2.json', 'utf8'))
const f2 = (x) => (100 * x).toFixed(1) + '%'
const f4 = (x) => x.toFixed(4)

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
const PTS = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p >= 6 && p <= 9 ? 1.5 : 0)

const weighted = (arr, PTSD) => {
  let s = 0, w = 0
  arr.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s += PTSD(r.place) * wi; w += wi })
  return w ? s / w : null
}

const FEATURES = {
  forme: (p, lettre) => weighted(parseMusique(p.m).slice(0, 5), PTS),
  forme3: (p, lettre) => weighted(parseMusique(p.m).slice(0, 3), PTS),
  formeDisc: (p, lettre) => weighted(parseMusique(p.m).filter((r) => r.lettre === lettre).slice(0, 5), PTS),
  placeRate8: (p) => {
    const l8 = parseMusique(p.m).slice(0, 8)
    return l8.length ? l8.filter((r) => r.place >= 1 && r.place <= 3).length / l8.length : null
  },
  disq: (p) => {
    const l8 = parseMusique(p.m).slice(0, 8)
    return l8.length ? l8.filter((r) => !r.positionne).length / l8.length : null
  },
  zeroes3: (p) => {
    const l3 = parseMusique(p.m).slice(0, 3)
    return l3.length ? l3.filter((r) => !r.positionne).length / l3.length : null
  },
  best: (p) => {
    const b3 = parseMusique(p.m).slice(0, 3).filter((r) => r.place > 0)
    return b3.length ? 1 / Math.min(...b3.map((r) => r.place)) : null
  },
  trend: (p) => {
    const mus = parseMusique(p.m).slice(0, 6)
    if (mus.length < 3) return null
    const r5t = (arr, o) => arr.slice(o, o + 2).reduce((a, r) => a + PTS(r.place), 0) / (arr.slice(o, o + 2).length || 1)
    return r5t(mus, 0) - r5t(mus, 2)                       // forme récente − forme 3e-4e
  },
  age: (p) => (p.a == null ? null : Number(p.a)),
  jeune: (p) => (p.a == null ? null : -Math.abs(Number(p.a) - 6)),
  deferre: (p) => (p.d && /[DP]/.test(String(p.d)) ? 1 : 0),
  sexeF: (p) => (p.s === 'F' || p.s === 'FEM' || p.s === 'M' ? undefined : /F|J/.test(String(p.s || '')) ? 1 : 0),
  winRateNC: (p) => (p.nc > 0 ? p.nv / p.nc : null),
  placeRateNC: (p) => (p.nc > 0 ? p.np / p.nc : null),
  logNCporRace: (p) => (p.nc > 0 ? Math.log10(p.nc / Math.max(1, p.np + p.nv)) : null),
}

/* ---------- construction ---------- */
const all = []
for (const c of idx) {
  const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
  if (ps.length < 6) continue
  const disc = discOf(c)
  const lettre = Object.entries(LETTER_TO_DISC).find(([, v]) => v === disc)?.[0]
  const featRaw = ps.map((p) => {
    const o = {}
    for (const [k, f] of Object.entries(FEATURES)) o[k] = f(p, lettre)
    return o
  })
  const P = {}
  for (const k of Object.keys(FEATURES)) P[k] = percentiles(featRaw.map((f) => f[k]))
  if (ps.length < 1) continue
  all.push({ date: c.date, disc, dist: c.distance, n: ps.length, ps, P, arrivee: ps.slice().sort((a, b) => a.r - b.r).map((p) => p.n) })
}
const FEAT_KEYS = Object.keys(FEATURES)
console.log('courses exploitables', all.length, '· features', FEAT_KEYS.length, FEAT_KEYS.join(','))

/* ---------- indice domaine ---------- */
const doySplit = (d, lim) => (d < lim ? 'train' : 'test')
const TR_END = '2025-12-31', VAL_END = '2024-12-31', TEST_FROM = '2026-01-01'

/* ---------- modèles heuristiques (copie v1, isolé par objectif) ---------- */
const learnTarget = (list, top) => {
  const acc = {}
  let n = 0
  for (const r of list) {
    n++
    const topset = new Set(r.arrivee.slice(0, top))
    for (const k of FEAT_KEYS) {
      let s = 0
      for (let i = 0; i < r.ps.length; i++) if (topset.has(r.ps[i].n)) s += r.P[k][i]
      acc[k] = (acc[k] || 0) + s / top
    }
  }
  const raw = {}
  for (const k of FEAT_KEYS) raw[k] = n ? Math.max(0, (acc[k] / n - 0.5) * 2) : 0
  return raw
}
const norm = (o) => { const t = Object.values(o).reduce((a, b) => a + b, 0); const r = {}; for (const k of Object.keys(o)) r[k] = t ? o[k] / t : 0.5 / Object.keys(o).length; return r }

/* ---------- MLE PL (winner/couple/trio) via Nelder–Mead ---------- */
function negLL(theta, list, type, featKeys) {
  let ll = 0
  for (const r of list) {
    const v = featKeys.map((k) => 0)
    const ws = new Array(r.ps.length)
    for (let i = 0; i < r.ps.length; i++) {
      let s = 0
      for (let f = 0; f < featKeys.length; f++) s += theta[f] * r.P[featKeys[f]][i]
      v[i] = s
      ws[i] = Math.exp(s)
    }
    const W = ws.reduce((a, b) => a + b, 0)
    const id = new Map(r.ps.map((p, i) => [p.n, i]))
    const a = id.get(r.arrivee[0]), b = id.get(r.arrivee[1]), c = id.get(r.arrivee[2])
    if (type === 'winner') {
      ll += v[a] - Math.log(W)
    } else if (type === 'couple') {
      const pij = (ws[a] / W) * (ws[b] / (W - ws[a]))
      const pji = (ws[b] / W) * (ws[a] / (W - ws[b]))
      ll += Math.log(Math.max(1e-300, pij + pji))
    } else if (type === 'trio') {
      const perms = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]
      let D = 0
      for (const [x, y, z] of perms) {
        D += (ws[x] / W) * (ws[y] / (W - ws[x])) * (ws[z] / (W - ws[x] - ws[y]))
      }
      ll += Math.log(Math.max(1e-300, D))
    }
  }
  return -(ll / list.length)
}
function nelderMead(f, x0, { iter = 400, tol = 1e-7 } = {}) {
  const n = x0.length
  let simplex = [x0.slice()]
  for (let i = 0; i < n; i++) { const v = x0.slice(); v[i] += (i % 2 ? -0.5 : 0.5) * 0.35; simplex.push(v) }
  let vals = simplex.map(f)
  for (let it = 0; it < iter; it++) {
    const order = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0])
    simplex = order.map(([, i]) => simplex[i]); vals = order.map(([v]) => v)
    let max = -Infinity, min = Infinity
    for (const v of vals) { if (v > max) max = v; if (v < min) min = v }
    if (max - min < tol) break
    const centroid = new Array(n).fill(0)
    for (let i = 0; i < n; i++) for (let d = 0; d < n; d++) centroid[d] += simplex[i][d] / n
    for (let d = 0; d < n; d++) centroid[d] = (centroid[d] * (n + 1) - simplex[n][d]) / n
    const xr = centroid.map((c, d) => c + 1.0 * (centroid[d] - simplex[n][d]))
    const rVal = f(xr)
    if (rVal < vals[0]) {
      const xe = centroid.map((c, d) => c + 2.0 * (centroid[d] - simplex[n][d]))
      const eVal = f(xe)
      if (eVal < rVal) { simplex[n] = xe; vals[n] = eVal } else { simplex[n] = xr; vals[n] = rVal }
    } else if (rVal < vals[n - 1]) { simplex[n] = xr; vals[n] = rVal }
    else {
      const xc = centroid.map((c, d) => c + 0.5 * (centroid[d] - simplex[n][d]))
      const cVal = f(xc)
      if (cVal < vals[n]) { simplex[n] = xc; vals[n] = cVal }
      else for (let i = 1; i < n; i++) { simplex[i] = simplex[0].map((v0, d) => v0 + 0.5 * (simplex[i][d] - v0)); vals[i] = f(simplex[i]) }
    }
  }
  const best = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0])[0]
  return { theta: simplex[best[1]], loss: best[0] }
}

/* ---------- 2015/2025 split ---------- */
const trainAll = all.filter((r) => r.date <= TR_END)
const trainStrict = trainAll.filter((r) => r.date <= VAL_END)
const val2025 = trainAll.filter((r) => r.date > VAL_END)
const test2026 = all.filter((r) => r.date >= TEST_FROM)
console.log('train strict (≤2024)', trainStrict.length, '· val 2025', val2025.length, '· train total ≤2025', trainAll.length, '· test 2026', test2026.length)

/* ---------- échelle β des poids PL ---------- */
const negLLWithBeta = (beta, theta, list, type, featKeys) => negLL(theta.map((t) => t), list, type, featKeys)

/* ---------- selection gloutonne par objectif sur la fenêtre 2025 ---------- */
const coreStart = ['forme', 'formeDisc', 'placeRate8', 'disq', 'best', 'age']
function mleOnValley(list, type, core, addPool, rounds) {
  let feats = [...core]
  let bestVal = Infinity
  let bestTheta = null
  const fit = (listF, feats) => nelderMead((t) => negLL(t, listF, type, feats), new Array(feats.length).fill(0), { iter: 300, tol: 1e-6 })
  let cur = fit(val2025, feats)
  for (let round = 0; round < rounds; round++) {
    let improved = false
    for (const k of addPool) {
      if (feats.includes(k)) continue
      const trial = [...feats, k]
      const fitT = fit(val2025, trial)
      if (fitT.loss < cur.loss) { cur = fitT; feats = trial; improved = true }
    }
    if (!improved) break
  }
  const finalFit = fit(list, feats)
  return { feats, theta: finalFit.theta, trainLoss: finalFit.loss, valLoss: cur.loss }
}

const pool = FEAT_KEYS.filter((k) => !coreStart.includes(k))
console.log('\n=== sélection gloutonne par objectif (fenêtre val 2025 =', val2025.length, ' courses) ===')

const results = {}
for (const type of ['winner', 'couple', 'trio']) {
  const v = mleOnValley(val2025, type, coreStart, pool, 8)
  results[type] = v
  console.log('  ' + type.toUpperCase().padEnd(7) + ' features retenues : ' + v.feats.join(', ') + '   valLoss ' + f4(v.valLoss))
}

/* ---------- ré-fit final sur train complet ≤ 2025 ---------- */
console.log('\n=== ré-fit final sur train ≤ 2025-12-31 ===')
const finals = {}
for (const type of ['winner', 'couple', 'trio']) {
  const { feats } = results[type]
  const t = nelderMead((t2) => negLL(t2, trainAll, type, feats), new Array(feats.length).fill(0), { iter: 400, tol: 1e-7 })
  finals[type] = { feats, theta: t.theta }
  console.log('  ' + type.toUpperCase().padEnd(7) + ' loss train ' + f4(t.loss) + '   features ' + feats.join(','))
}

const learnNorm = norm(learnTarget(trainAll, 3))

/* ---------- concurrents : v1 (objectif implicite) vs v2 (MLE par objectif) ---------- */

/* evaluation marche */
const evalTypes = (list, theta, feats, type) => {
  let hit1 = 0, ll = 0, n = 0, brier = 0
  for (const r of list) {
    const v = feats.map((k, f) => r.ps.map((_, i) => theta[f] * r.P[k][i]))
    const ws = r.ps.map((_, i) => { let s = 0; for (let f = 0; f < feats.length; f++) s += theta[f] * r.P[feats[f]][i]; return Math.exp(s) })
    const W = ws.reduce((a, b) => a + b, 0)
    const id = new Map(r.ps.map((p, i) => [p.n, i]))
    const a = id.get(r.arrivee[0]), b = id.get(r.arrivee[1]), c = id.get(r.arrivee[2])
    n++
    if (type === 'winner') {
      const pTrue = ws[a] / W
      ll += -Math.log(Math.max(1e-12, pTrue))
      brier += ws.reduce((acc, wi, k) => acc + ((wi / W) - (k === a ? 1 : 0)) ** 2, 0)
      if (ws.indexOf(Math.max(...ws)) === a) hit1++
    } else if (type === 'couple') {
      const pij = (ws[a] / W) * (ws[b] / (W - ws[a])) + (ws[b] / W) * (ws[a] / (W - ws[b]))
      ll += -Math.log(Math.max(1e-12, pij))
      /* hit@1 : meilleure paire selon le moteur */
      let bestP = -1, bestKey = null
      for (let i = 0; i < r.ps.length; i++) for (let j = i + 1; j < r.ps.length; j++) {
        const p = (ws[i] / W) * (ws[j] / (W - ws[i])) + (ws[j] / W) * (ws[i] / (W - ws[j]))
        if (p > bestP) { bestP = p; bestKey = [Math.min(r.ps[i].n, r.ps[j].n), Math.max(r.ps[i].n, r.ps[j].n)] }
      }
      const arr = r.arrivee.slice(0, 2).sort((x, y) => x - y)
      if (bestKey && bestKey[0] === arr[0] && bestKey[1] === arr[1]) hit1++
    } else {
      let D = 0
      for (const [x, y, z] of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]])
        D += (ws[x] / W) * (ws[y] / (W - ws[x])) * (ws[z] / (W - ws[x] - ws[y]))
      ll += -Math.log(Math.max(1e-12, D))
      /* hit@1 : meilleure triade */
      let bestD = -1, bestKey = null
      for (let i = 0; i < r.ps.length; i++) for (let j = i + 1; j < r.ps.length; j++) for (let k = j + 1; k < r.ps.length; k++) {
        let D2 = 0
        for (const [x, y, z] of [[i, j, k], [i, k, j], [j, i, k], [j, k, i], [k, i, j], [k, j, i]])
          D2 += (ws[x] / W) * (ws[y] / (W - ws[x])) * (ws[z] / (W - ws[x] - ws[y]))
        if (D2 > bestD) { bestD = D2; bestKey = [r.ps[i].n, r.ps[j].n, r.ps[k].n].sort((p, q) => p - q) }
      }
      const arr3 = r.arrivee.slice(0, 3).sort((x, y) => x - y)
      if (bestKey && bestKey[0] === arr3[0] && bestKey[1] === arr3[1] && bestKey[2] === arr3[2]) hit1++
    }
  }
  return { n, hit1: hit1 / n, logloss: ll / n, brier: brier / n }
}

const seed = fs.existsSync('data/dna-v2.json') ? JSON.parse(fs.readFileSync('data/dna-v2.json', 'utf8')) : null
console.log('\n=== évaluation : v2 vs v1 vs marché (test 2026) ===')
const evalAll = (list, nom) => {
  const out = {}
  for (const type of ['winner', 'couple', 'trio']) {
    const { feats, theta } = finals[type]
    out[type] = evalTypes(list, theta, feats, type)
  }
  return out
}
const testCotes = test2026.filter((r) => r.ps.every((p) => Number(p.c) > 0))
const emp = evalAll(testCotes, 'v2')

/* v1 sur le même sous-corpus : recalcul exact du moteur publié (PTS fixé à 0, δ=0) */
const fromArr = (list, fn) => {
  const out = []
  for (const r of list) {
    const scores = r.ps.map((_, i) => fn(r, i))
    out.push({
      arr: r.arrivee, scores,
      cotes: r.ps.map((p) => p.c),
    })
  }
  return out
}
const wNorm = norm(learnTarget(trainAll, 3))
const v1Out = { winner: { n: 0, hit1: 0, logloss: 0, brier: 0 }, couple: { n: 0, hit1: 0, logloss: 0, brier: 0 }, trio: { n: 0, hit1: 0, logloss: 0, brier: 0 } }
{
  for (const r of testCotes) {
    const ws = r.ps.map((_, i) => {
      let s = 0
      for (const k of FEAT_KEYS) s += (wNorm[k] || 0) * r.P[k][i]
      return Math.exp(2.0 * s)
    })
    const W = ws.reduce((a, b) => a + b, 0)
    const id = new Map(r.ps.map((p, i) => [p.n, i]))
    const a = id.get(r.arrivee[0]), b = id.get(r.arrivee[1]), c = id.get(r.arrivee[2])
    const hitW = ws.indexOf(Math.max(...ws)) === a
    v1Out.winner.n++
    v1Out.winner.hit1 += hitW ? 1 : 0
    v1Out.winner.logloss += -Math.log(Math.max(1e-12, ws[a] / W))
    v1Out.winner.brier += ws.reduce((acc, wi, k) => acc + ((wi / W) - (k === a ? 1 : 0)) ** 2, 0)
    /* couple */
    let bestP = -1, bestKey = null
    for (let i = 0; i < r.ps.length; i++) for (let j = i + 1; j < r.ps.length; j++) {
      const p = (ws[i] / W) * (ws[j] / (W - ws[i])) + (ws[j] / W) * (ws[i] / (W - ws[j]))
      if (p > bestP) { bestP = p; bestKey = [Math.min(r.ps[i].n, r.ps[j].n), Math.max(r.ps[i].n, r.ps[j].n)] }
    }
    const arr = r.arrivee.slice(0, 2).sort((x, y) => x - y)
    v1Out.couple.n++
    if (bestKey && bestKey[0] === arr[0] && bestKey[1] === arr[1]) v1Out.couple.hit1++
    const pij = (ws[a] / W) * (ws[b] / (W - ws[a])) + (ws[b] / W) * (ws[a] / (W - ws[b]))
    v1Out.couple.logloss += -Math.log(Math.max(1e-12, pij))
    /* trio */
    let bestD = -1, bestKey3 = null
    for (let i = 0; i < r.ps.length; i++) for (let j = i + 1; j < r.ps.length; j++) for (let k = j + 1; k < r.ps.length; k++) {
      let D2 = 0
      for (const [x, y, z] of [[i, j, k], [i, k, j], [j, i, k], [j, k, i], [k, i, j], [k, j, i]])
        D2 += (ws[x] / W) * (ws[y] / (W - ws[x])) * (ws[z] / (W - ws[x] - ws[y]))
      if (D2 > bestD) { bestD = D2; bestKey3 = [r.ps[i].n, r.ps[j].n, r.ps[k].n].sort((p, q) => p - q) }
    }
    v1Out.trio.n++
    const arr3 = r.arrivee.slice(0, 3).sort((x, y) => x - y)
    if (bestKey3 && bestKey3[0] === arr3[0] && bestKey3[1] === arr3[1] && bestKey3[2] === arr3[2]) v1Out.trio.hit1++
    let D = 0
    for (const [x, y, z] of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]])
      D += (ws[x] / W) * (ws[y] / (W - ws[x])) * (ws[z] / (W - ws[x] - ws[y]))
    v1Out.trio.logloss += -Math.log(Math.max(1e-12, D))
  }
}
const norm = (o) => { const t = Object.values(o).reduce((a, b) => a + b, 0); const r = {}; for (const k of Object.keys(o)) r[k] = t ? o[k] / t : 0.5 / Object.keys(o).length; return r }

for (const type of ['winner', 'couple', 'trio']) {
  const a = v1Out[type]
  v1Out[type] = { n: a.n, hit1: a.hit1 / a.n, logloss: a.logloss / a.n, brier: a.brier }
}

/* marché */
const marche = { winner: { n: 0, hit1: 0, logloss: 0, brier: 0 }, couple: { n: 0, hit1: 0, logloss: 0, brier: 0 }, trio: { n: 0, hit1: 0, logloss: 0, brier: 0 } }
for (const r of testCotes) {
  const cot = r.ps.map((p) => Number(p.c))
  const w = cot.map((c) => 1 / c)
  const W = w.reduce((a, b) => a + b, 0)
  const id = new Map(r.ps.map((p, i) => [p.n, i]))
  const a = id.get(r.arrivee[0]), b = id.get(r.arrivee[1]), c = id.get(r.arrivee[2])
  marche.winner.n++
  if (w.indexOf(Math.max(...w)) === a) marche.winner.hit1++
  marche.winner.logloss += -Math.log(Math.max(1e-12, w[a] / W))
  let bestP = -1, bestKey = null
  for (let i = 0; i < r.ps.length; i++) for (let j = i + 1; j < r.ps.length; j++) {
    const p = (w[i] / W) * (w[j] / (W - w[i])) + (w[j] / W) * (w[i] / (W - w[j]))
    if (p > bestP) { bestP = p; bestKey = [Math.min(r.ps[i].n, r.ps[j].n), Math.max(r.ps[i].n, r.ps[j].n)] }
  }
  const arr = r.arrivee.slice(0, 2).sort((x, y) => x - y)
  marche.couple.n++
  if (bestKey && bestKey[0] === arr[0] && bestKey[1] === arr[1]) marche.couple.hit1++
  const pij = (w[a] / W) * (w[b] / (W - w[a])) + (w[b] / W) * (w[a] / (W - w[b]))
  marche.couple.logloss += -Math.log(Math.max(1e-12, pij))
  let bestD = -1, bestKey3 = null
  for (let i = 0; i < r.ps.length; i++) for (let j = i + 1; j < r.ps.length; j++) for (let k = j + 1; k < r.ps.length; k++) {
    let D = 0
    for (const [x, y, z] of [[i, j, k], [i, k, j], [j, i, k], [j, k, i], [k, i, j], [k, j, i]])
      D += (w[x] / W) * (w[y] / (W - w[x])) * (w[z] / (W - w[x] - w[y]))
    if (D > bestD) { bestD = D; bestKey3 = [r.ps[i].n, r.ps[j].n, r.ps[k].n].sort((p, q) => p - q) }
  }
  marche.trio.n++
  const arr3 = r.arrivee.slice(0, 3).sort((x, y) => x - y)
  if (bestKey3 && bestKey3[0] === arr3[0] && bestKey3[1] === arr3[1] && bestKey3[2] === arr3[2]) marche.trio.hit1++
  let D = 0
  for (const [x, y, z] of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]])
    D += (w[x] / W) * (w[y] / (W - w[x])) * (w[z] / (W - w[x] - w[y]))
  marche.trio.logloss += -Math.log(Math.max(1e-12, D))
}
for (const type of ['winner', 'couple', 'trio']) {
  const m = marche[type]
  marche[type] = { n: m.n, hit1: m.hit1 / m.n, logloss: m.logloss / m.n }
}

/* affichage */
const L = []
L.push('')
L.push('=== hors échantillon — 2026 (n = ' + testCotes.length + ', cotes complètes) ===')
L.push('                         Winner     Couple      Trio')
for (const [label, src] of [['v1 (actuel)', v1Out], ['v2 (MLE)', emp], ['marché', marche]]) {
  L.push('  ' + label.padEnd(16) + f2(src.winner.hit1).padStart(9) + f2(src.couple.hit1).padStart(10) + f2(src.trio.hit1).padStart(10) +
    '   | logL ' + src.winner.logloss.toFixed(3) + ' ' + src.couple.logloss.toFixed(3) + ' ' + src.trio.logloss.toFixed(3))
}
console.log(L.join('\n'))

fs.writeFileSync('data/dna-v2.json', JSON.stringify({ protocole: 'train ≤2025-12-31 · test 2026 · sélection gloutonne sur 2025', finals, v1: v1Out, marche, v2: emp, note: "v2 n'est pas adopté si v1 reste supérieur hors échantillon." }, null, 1))
console.log('\n-> data/dna-v2.json')
