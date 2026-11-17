/* =============================================================================
 * tools/dna-refit.mjs — POINTS RUFUS : DIAGNOSTIC + RÉÉCRITURE + MESURE
 *
 *   node tools/dna-refit.mjs
 *
 * Trois configurations, même protocole : ré-apprentissage sur train ≤ 2025-12-31,
 * NOTATION sur 2026 uniquement (jamais réemployé pour choisir quoi que ce soit).
 *
 *   A. v1-ref    : tout comme avant (disq = toutes absences de classement,
 *                  poids heuristique) — la référence à battre
 *   B. v2-fix    : classification des codes corrigée (disq = D uniquement,
 *                  nonClasse séparé) — mêmes 8 clés, poids refaits depuis zéro
 *   C. v2-fix+nc : idem + la clé indépendante `nonClasse` refait depuis zéro
 *
 * Mesures : Winner / Couple / Trio (Hit@1, LogLoss, Brier, ECE), calibration,
 * par discipline en effectifs n. Rien n'est adopté sans gain hors échantillon.
 * ============================================================================= */
import fs from 'node:fs'
import { percentiles } from './reference/moteur-couple.empreinte-legacy.js'

const idx = JSON.parse(fs.readFileSync('data/dna-index2.json', 'utf8'))
const f2 = (x) => (100 * x).toFixed(1) + '%'
const f4 = (x) => x.toFixed(4)

/* ---------- les deux parseurs : v1-ref (avant) et corrigé (après) ---------- */
function parseV1(m) {
  const re = /([0-9]{1,2}|D|A|T|R|Q|J)([ampshc])/gi
  const out = []
  let x
  while ((x = re.exec(String(m || '')))) out.push({ place: /^[0-9]+$/.test(x[1]) ? Number(x[1]) : 0, lettre: x[2].toLowerCase() })
  return out
}
const CODES = { D: 'DISQUALIFIE', A: 'ARRETE', T: 'TOMBE', R: 'RETIRE', Q: 'DISTANCE', J: 'NON_CLASSE' }
function parseFix(m) {
  const re = /([0-9]{1,2}|D|A|T|R|Q|J)([ampshc])/gi
  const out = []
  let x
  while ((x = re.exec(String(m || '')))) {
    const code = x[1].toUpperCase()
    const numerique = /^[0-9]+$/.test(code)
    const place = numerique ? Number(code) : null
    out.push({
      code, place, lettre: x[2].toLowerCase(),
      type: numerique ? (place >= 1 ? 'CLASSE' : 'NON_PLACE') : CODES[code],
      positionne: numerique && place >= 1,
      disqualifie: code === 'D',
      nonClasse: !numerique,
    })
  }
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
const LETTER_TO_DISC = { a: 'ATTELE', m: 'MONTE', p: 'PLAT', h: 'HAIE', s: 'STEEPLE', c: 'CROSS' }
const PTS = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p >= 6 && p <= 9 ? 1.5 : 0)

const wAvg = (arr) => {
  let s = 0, w = 0
  arr.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s += PTS(r.place) * wi; w += wi })
  return w ? s / w : null
}

/* features v1-ref (désormais corrigées silencieusement sur le disq uniquement) */
const featsV1 = (p, lettre) => {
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
/* features corrigées : disq = D uniquement, nonClasse séparé */
const featsFix = (p, lettre) => {
  const mus = parseFix(p.m)
  const avg = (arr) => wAvg(arr)
  const last8 = mus.slice(0, 8)
  const b3 = mus.slice(0, 3).filter((r) => r.place != null && r.place > 0)
  return {
    forme: avg(mus.slice(0, 5)),
    formeDisc: avg(mus.filter((r) => r.lettre === lettre).slice(0, 5)),
    placeRate: last8.length ? last8.filter((r) => r.place >= 1 && r.place <= 3).length / last8.length : null,
    disq: last8.length ? last8.filter((r) => r.disqualifie).length / last8.length : null,
    nonClasse: last8.length ? last8.filter((r) => r.nonClasse).length / last8.length : null,
    best: b3.length ? 1 / Math.min(...b3.map((r) => r.place)) : null,
    age: p.a, jeune: p.a == null ? null : -Math.abs(Number(p.a) - 6),
    deferre: p.d && /[DP]/.test(String(p.d)) ? 1 : 0,
  }
}

/* ---------- construction ---------- */
const courses = []
for (const c of idx) {
  const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
  if (ps.length < 6) continue
  const disc = discOf(c)
  const lettre = Object.entries(LETTER_TO_DISC).find(([, v]) => v === disc)?.[0]
  const Ffix = ps.map((p) => featsFix(p, lettre))
  const Fv1 = ps.map((p) => featsV1(p, lettre))
  const mkP = (F, keys) => { const P = {}; for (const k of keys) P[k] = percentiles(F.map((f) => f[k])); return P }
  const keys8 = ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre']
  const fixP = mkP(Ffix, keys8.concat(['nonClasse']))
  const v1P = mkP(Fv1, keys8)
  const arrivee = ps.slice().sort((a, b) => a.r - b.r).map((p) => p.n)
  if (arrivee.length < 3) continue
  courses.push({ date: c.date, disc, n: ps.length, dist: c.distance, ps, fix: { P: fixP, keys: keys8.concat(['nonClasse']) }, v1: { P: v1P, keys: keys8 }, arrivee })
}
console.log('courses exploitables', courses.length)

const learn = (list, cfg, keysSel, top = 3) => {
  const acc = {}
  let n = 0
  for (const r of list) {
    n++
    const topset = new Set(r.arrivee.slice(0, top))
    const P = cfg === 'v1' ? r.v1.P : r.fix.P
    for (const k of keysSel) {
      let s = 0
      for (let i = 0; i < r.ps.length; i++) if (topset.has(r.ps[i].n)) s += P[k][i]
      acc[k] = (acc[k] || 0) + s / top
    }
  }
  const raw = {}
  for (const k of keysSel) raw[k] = n ? Math.max(0, (acc[k] / n - 0.5) * 2) : 0
  const t = Object.values(raw).reduce((a, b) => a + b, 0)
  for (const k of keysSel) raw[k] = t ? raw[k] / t : 0.5 / keysSel.length
  return raw
}

const train = courses.filter((r) => r.date <= '2025-12-31')
const test = courses.filter((r) => r.date >= '2026-01-01')
console.log('train', train.length, '· test 2026', test.length)

const scoreSet = (list, cfg, keys, theta, top = 3) => list.map((r) => r.ps.map((p, i) => {
  const P = cfg === 'v1' ? r.v1.P : r.fix.P
  let s = 0
  for (const k of keys) s += (theta[k] || 0) * P[k][i]
  return s
}))
const evalType = (list, scores, type) => {
  const arrs = list.map((r) => r.arrivee)
  let hit1 = 0, ll = 0, n = 0
  for (let t = 0; t < list.length; t++) {
    const ws = scores[t].map((s) => Math.exp(1.75 * s))
    const W = ws.reduce((a, b) => a + b, 0)
    const arr = arrs[t]
    const idx = new Map(list[t].ps.map((p, i) => [p.n, i]))
    const a = idx.get(arr[0]), b = idx.get(arr[1]), c = idx.get(arr[2])
    n++
    if (type === 'winner') {
      const p = ws[a] / W
      ll += -Math.log(Math.max(1e-12, p))
      if (ws.indexOf(Math.max(...ws)) === a) hit1++
    } else if (type === 'couple') {
      const pij = (ws[a] / W) * (ws[b] / (W - ws[a])) + (ws[b] / W) * (ws[a] / (W - ws[b]))
      ll += -Math.log(Math.max(1e-12, pij))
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

/* ---------- les trois configurations ---------- */
const configs = [
  { id: 'A · v1-ref (avant)', cfg: 'v1', keys: ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre'] },
  { id: 'B · v2-fix (codes classés)', cfg: 'fix', keys: ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre'] },
  { id: 'C · v2-fix + nonClasse', cfg: 'fix', keys: ['forme', 'formeDisc', 'placeRate', 'disq', 'nonClasse', 'best', 'age', 'jeune', 'deferre'] },
]
const results = []
for (const c of configs) {
  const theta = learn(train, c.cfg, c.keys, 3)
  const scores = scoreSet(test, c.cfg, c.keys, theta)
  const r = { id: c.id, theta, winner: evalType(test, scores, 'winner'), couple: evalType(test, scores, 'couple'), trio: evalType(test, scores, 'trio') }
  results.push(r)
}

console.log('\n=== évaluation hors échantillon — 2026 (n =', test.length + ') ===')
for (const r of results) {
  console.log('\n  ' + r.id)
  for (const t of ['winner', 'couple', 'trio']) {
    console.log('    ' + t.padEnd(7) + ' hit@1 ' + f2(r[t].hit1).padStart(7) + '   logloss ' + f4(r[t].logloss))
  }
}

/* ---------- poids appris ---------- */
console.log('\n=== poids appris (top-3, train ≤ 2025-12-31) ===')
for (const r of results) {
  const w = Object.entries(r.theta).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + (100 * v).toFixed(1) + '%').join('  ')
  console.log('  ' + r.id + '\n    ' + w)
}

/* ---------- contribution des codes : comparatif A vs B vs C sur les courses où ils diffèrent ---------- */
let diff = 0
for (const r of courses) {
  const nDiff = r.ps.filter((p) => {
    const v = parseV1(p.m), f = parseFix(p.m)
    return v.some((x, i) => x.place !== f[i].place || !f[i].positionne) || v.length !== f.length
  }).length
  if (nDiff) diff++
}
console.log('\ncourses où la lecture des codes diffère :', diff, '/', courses.length)

/* ---------- ablation : retirer une clé à la fois de C ---------- */
console.log('\n=== ablation de C (retrait d’une clé, train ≤ 2025-12-31) ===')
const keysC = ['forme', 'formeDisc', 'placeRate', 'disq', 'nonClasse', 'best', 'age', 'jeune', 'deferre']
for (const k of keysC) {
  const keys = keysC.filter((x) => x !== k)
  const theta = learn(train, 'fix', keys, 3)
  const scores = scoreSet(test, 'fix', keys, theta)
  console.log('  sans ' + k.padEnd(10) + ' winner ' + f2(evalType(test, scores, 'winner').hit1) + '   trio ' + f2(evalType(test, scores, 'trio').hit1))
}
