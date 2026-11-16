/* tools/dna-pts-fix.mjs — l'effet de la correction PTS_PLACE(0).
 *
 *   AVANT : PTS(0) = 4        (un non-placé / disqualifié vaut une 4e place)
 *   APRÈS : PTS(0) = 0        (la donnée manquante ne rapporte rien)
 *
 * Les poids sont RÉAPPRIS dans chaque variante (sinon la comparaison serait
 * faussée). Apprentissage ≤ 2025-12-31, test = 2026 uniquement.
 */
import fs from 'node:fs'

const idx = JSON.parse(fs.readFileSync('data/dna-index2.json', 'utf8'))
const f3 = (x) => (100 * x).toFixed(1) + '%'

const LETTER_TO_DISC = { a: 'ATTELE', m: 'MONTE', p: 'PLAT', h: 'HAIE', s: 'STEEPLE', c: 'CROSS' }
function parseMusique(m) {
  const re = /([0-9]{1,2}|D|A|T|R)([ampshc])/gi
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
const bucketD = (d) => (!d ? '?' : d <= 1400 ? 'SPRINT' : d <= 1900 ? 'MILE' : d <= 2450 ? 'MOYEN' : 'LONG')
const KEYS = ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre']

const PTS_AVANT = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p <= 5 ? 4 : p <= 9 ? 1.5 : 0)
const PTS_APRES = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p <= 9 ? 1.5 : 0)

function feats(p, lettre, PTS) {
  const mus = parseMusique(p.m)
  const rec = mus.slice(0, 5)
  let s = 0, w = 0
  rec.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s += PTS(r.place) * wi; w += wi })
  const same = mus.filter((r) => r.lettre === lettre).slice(0, 5)
  let s2 = 0, w2 = 0
  same.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s2 += PTS(r.place) * wi; w2 += wi })
  const last8 = mus.slice(0, 8)
  const b3 = mus.slice(0, 3).filter((r) => r.place > 0)
  return {
    forme: w ? s / w : null,
    formeDisc: w2 ? s2 / w2 : null,
    placeRate: last8.length ? last8.filter((r) => r.place >= 1 && r.place <= 3).length / last8.length : null,
    disq: last8.length ? last8.filter((r) => r.place === 0).length / last8.length : null,
    best: b3.length ? 1 / Math.min(...b3.map((r) => r.place)) : null,
    age: p.a,
    jeune: p.a == null ? null : -Math.abs(Number(p.a) - 6),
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

function construire(PTS) {
  const courses = []
  for (const c of idx) {
    const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
    if (ps.length < 6) continue
    const disc = discOf(c)
    const lettre = Object.entries(LETTER_TO_DISC).find(([, v]) => v === disc)?.[0]
    const F = ps.map((p) => feats(p, lettre, PTS))
    const P = {}
    for (const k of KEYS) P[k] = percentiles(F.map((f) => f[k]))
    courses.push({
      date: c.date, disc, bn: ps.length < 10 ? 'PETIT' : 'GRAND', n: ps.length,
      cle1: disc + '|' + bucketD(c.distance) + '|' + (ps.length < 10 ? 'PETIT' : 'GRAND'),
      cle2: disc + '|' + (ps.length < 10 ? 'PETIT' : 'GRAND'),
      cle3: disc + '|' + bucketD(c.distance),
      nums: ps.map((p) => p.n), P,
      arrivee3: ps.filter((p) => p.r <= 3).sort((a, b) => a.r - b.r).map((p) => p.n),
      cotes: ps.map((p) => p.c),
    })
  }
  return courses
}

const learn = (re) => {
  const acc = {}
  let n = 0
  for (const r of re) {
    if (r.arrivee3.length !== 3) continue
    n++
    const top = new Set(r.arrivee3)
    for (const k of KEYS) {
      let s = 0
      for (let i = 0; i < r.nums.length; i++) if (top.has(r.nums[i])) s += r.P[k][i]
      acc[k] = (acc[k] || 0) + s / 3
    }
  }
  const raw = {}
  for (const k of KEYS) raw[k] = n ? Math.max(0, (acc[k] / n - 0.5) * 2) : 0
  const tot = Object.values(raw).reduce((a, b) => a + b, 0)
  for (const k of KEYS) raw[k] = tot ? raw[k] / tot : 0.5 / KEYS.length
  return raw
}

function fit(train) {
  const universal = learn(train)
  const tables = {}
  for (const cle of new Set(train.map((r) => r.cle1))) {
    const sub = train.filter((r) => r.cle1 === cle)
    if (sub.length >= 30) tables[cle] = learn(sub)
  }
  for (const cle of new Set(train.map((r) => r.cle2))) {
    const sub = train.filter((r) => r.cle2 === cle)
    if (sub.length >= 60 && !tables[cle]) tables[cle] = learn(sub)
  }
  for (const cle of new Set(train.map((r) => r.cle3))) {
    const sub = train.filter((r) => r.cle3 === cle)
    if (sub.length >= 60 && !tables[cle]) tables[cle] = learn(sub)
  }
  return { universal, tables }
}

/* ⚠ arr contient les 3 arrivants : il faut tester les N PREMIERS de l'arrivée,
   pas les trois (sinon 0% au gagnant et au couplé par construction). */
const inTop = (ord, arr, N) => {
  const top = new Set(ord.slice(0, N))
  return ord.length >= N && arr.slice(0, N).every((x) => top.has(x))
}

function mesure(courses, modele) {
  const ordreEmp = (r) => {
    const e = modele.tables[r.cle1] || modele.tables[r.cle2] || modele.tables[r.cle3] || modele.universal
    return r.nums.map((n, i) => { let v = 0; for (const k of KEYS) v += e[k] * r.P[k][i]; return { n, v, i } })
      .sort((a, b) => b.v - a.v || a.i - b.i).map((x) => x.n)
  }
  const ordreMarche = (r) => r.nums.map((n, i) => ({ n, c: r.cotes[i], i }))
    .filter((x) => x.c != null && x.c > 0).sort((a, b) => a.c - b.c || a.i - b.i).map((x) => x.n)
  const out = { emp: {}, marche: {} }
  for (const N of [1, 2, 3, 6]) {
    let e = 0, m = 0, n = 0
    for (const r of courses) {
      const eo = ordreEmp(r), mo = ordreMarche(r)
      if (eo.length < N || mo.length < N) continue
      n++
      if (inTop(eo, r.arrivee3, N)) e++
      if (inTop(mo, r.arrivee3, N)) m++
    }
    out.emp[N] = n ? e / n : NaN
    out.marche[N] = n ? m / n : NaN
    out.n = n
  }
  return out
}

const A = construire(PTS_AVANT)
const B = construire(PTS_APRES)
const trainA = A.filter((r) => r.date <= '2025-12-31')
const trainB = B.filter((r) => r.date <= '2025-12-31')
const testA = A.filter((r) => r.date >= '2026-01-01')
const testB = B.filter((r) => r.date >= '2026-01-01')

const mA = fit(trainA), mB = fit(trainB)
console.log('apprentissage', trainA.length, '· test 2026', testA.length)

const pA = mesure(testA, mA), pB = mesure(testB, mB)
const L = (x, k) => f3(x.emp[k]).padStart(7)
const M = (x, k) => f3(x.marche[k]).padStart(7)
console.log('\n                        gagnant  couplé   trio   trio≤6   n')
console.log('AVANT  PTS(0)=4         ' + L(pA, 1) + L(pA, 2) + L(pA, 3) + L(pA, 6) + String(pA.n).padStart(6))
console.log('APRÈS  PTS(0)=0         ' + L(pB, 1) + L(pB, 2) + L(pB, 3) + L(pB, 6) + String(pB.n).padStart(6))
console.log('marché (référence)      ' + M(pB, 1) + M(pB, 2) + M(pB, 3) + M(pB, 6))

console.log('\npoids appris (global) :')
for (const k of KEYS) console.log('  ' + k.padEnd(11) + ' avant ' + (100 * mA.universal[k]).toFixed(1).padStart(5) + '%   après ' + (100 * mB.universal[k]).toFixed(1).padStart(5) + '%')

/* stabilité : deux moitiés du test */
const t = testB.slice().sort((a, b) => (a.date < b.date ? -1 : 1))
const h = Math.floor(t.length / 2)
console.log('\nstabilité APRÈS (trio, deux moitiés du test) :')
for (const [nm, set] of [['1re moitié', t.slice(0, h)], ['2e moitié', t.slice(h)]]) {
  const m0 = mesure(set, mB)
  console.log('  ' + nm.padEnd(11) + ' empreinte ' + f3(m0.emp[3]) + '   marché ' + f3(m0.marche[3]) + '   n=' + m0.n)
}
