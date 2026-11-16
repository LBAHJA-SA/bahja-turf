/* =============================================================================
 * tools/valider-moteur.mjs — LA VALIDATION HORS ÉCHANTILLON DU MOTEUR
 *
 *   node tools/valider-moteur.mjs
 *
 * Protocole strict, identique à celui validé le 04/11/2026 :
 *   train ≤ 2025-12-31 · test = 2026 (AUCUN réemploi pour choisir les paramètres)
 *   modèle ré-appris sur train, β calibré sur train, noté sur test.
 *
 * Mesures OBLIGATOIRES, moteur vs marché (cotes complètes), par Winner /
 * Couple / Trio :
 *   LogLoss · Brier · Hit@1 · calibration (ECE par tranches de probabilité)
 *   + même tableau par discipline, avec effectifs n.
 *
 * Sortie : affichage + data/moteur-validation.json (jamais livré sur l'archive).
 * ============================================================================= */
import fs from 'node:fs'
import {
  calculerMoteur, scoresDe, ETAT, etatPartant,
} from '../src/lib/moteur-couple.js'

const idx = JSON.parse(fs.readFileSync('data/dna-index2.json', 'utf8'))
const f2 = (x) => (100 * x).toFixed(1) + '%'
const f4 = (x) => x.toFixed(4)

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
const bucketD = (d) => (!d ? '?' : d <= 1400 ? 'SPRINT' : d <= 1900 ? 'MILE' : d <= 2450 ? 'MOYEN' : 'LONG')
const KEYS = ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre']

function feats(p, lettre) {
  const mus = parseMusique(p.m)
  const avg = (arr) => {
    let s = 0, w = 0
    arr.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s += PTS(r.place) * wi; w += wi })
    return w ? s / w : null
  }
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

/* ---------- construction du corpus ---------- */
const courses = []
for (const c of idx) {
  const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
  if (ps.length < 6) continue
  const disc = discOf(c)
  const lettre = Object.entries(LETTER_TO_DISC).find(([, v]) => v === disc)?.[0]
  const F = ps.map((p) => feats(p, lettre))
  const P = {}
  for (const k of KEYS) P[k] = percentiles(F.map((f) => f[k]))
  const arrivee = ps.slice().sort((a, b) => a.r - b.r).map((p) => p.n)
  if (arrivee.length < 3) continue
  courses.push({ date: c.date, disc, n: ps.length, distance: c.distance,
    cle1: disc + '|' + bucketD(c.distance) + '|' + (ps.length < 10 ? 'PETIT' : 'GRAND'),
    cle2: disc + '|' + (ps.length < 10 ? 'PETIT' : 'GRAND'),
    cle3: disc + '|' + bucketD(c.distance),
    ps, P, arrivee, cotes: ps.map((p) => p.c) })
}
const learn = (re) => {
  const acc = {}
  let n = 0
  for (const r of re) {
    n++
    const top = new Set(r.arrivee.slice(0, 3))
    for (const k of KEYS) {
      let s = 0
      for (let i = 0; i < r.ps.length; i++) if (top.has(r.ps[i].n)) s += r.P[k][i]
      acc[k] = (acc[k] || 0) + s / 3
    }
  }
  const raw = {}
  for (const k of KEYS) raw[k] = n ? Math.max(0, (acc[k] / n - 0.5) * 2) : 0
  const tot = Object.values(raw).reduce((a, b) => a + b, 0)
  for (const k of KEYS) raw[k] = tot ? raw[k] / tot : 0.5 / KEYS.length
  return raw
}
function fitTables(train) {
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
  return { KEYS, universal, tables }
}

const train = courses.filter((r) => r.date <= '2025-12-31')
const testAll = courses.filter((r) => r.date >= '2026-01-01')
const test = testAll.filter((r) => r.cotes.every((c) => Number(c) > 0))
console.log('train', train.length, '· test 2026', testAll.length, '· test 2026 (cotes complètes)', test.length)
const modele = fitTables(train)
console.log('train', train.length, '· test 2026', test.length)

/* ---------- β calibré sur train (log-vraisemblance du trio) ---------- */
const logD = (wW, i, j, k) => {
  const w = wW.w, W = wW.W
  return Math.log((w[i] / W) * (w[j] / (W - w[i])) * (w[k] / (W - w[i] - w[j])))
}
let best = { beta: 1.75, ll: -Infinity }
const trainScores = train.map((r) => {
  const { s } = scoresDe(r.ps.map((p) => ({ num: p.n, musique: p.m, age: p.a, deferre: p.d, nom: '' })), { discipline: r.disc, distance: r.distance, nbPartants: r.n }, modele)
  return { s, id: new Map(r.ps.map((p, i) => [p.n, i])), arr: r.arrivee }
})
for (let beta = 0.25; beta <= 12; beta += 0.25) {
  let ll = 0
  for (const r of trainScores) {
    const w = r.s.map((v) => Math.exp(beta * v))
    const W = w.reduce((a, b) => a + b, 0)
    ll += logD({ w, W }, r.id.get(r.arr[0]), r.id.get(r.arr[1]), r.id.get(r.arr[2]))
  }
  if (ll > best.ll) best = { beta, ll }
}
const BETA = best.beta
console.log('β calibré sur train :', BETA)

/* ---------- évaluation ---------- */
const video = () => ({ n: 0, logloss: 0, brier: 0, hit1: 0, ece: 0, bins: Array.from({ length: 10 }, () => ({ n: 0, p: 0, y: 0 })) })
const evalSet = (list) => {
  const res = { moteur: { winner: video(), couple: video(), trio: video() }, marche: { winner: video(), couple: video(), trio: video() } }
  for (const r of list) {
    const cotes = r.cotes.map(Number)
    const okM = cotes.every((c) => c > 0)
    const partants = r.ps.map((p) => ({ num: p.n, nom: '', musique: p.m, age: p.a, deferre: p.d, cote: p.c }))
    const g = calculerMoteur({ partants, course: { discipline: r.disc, distance: r.distance, nbPartants: r.n }, modele, beta: BETA })
    const id = new Map(r.ps.map((p, i) => [p.n, i]))
    const a = id.get(r.arrivee[0]), b = id.get(r.arrivee[1]), c = id.get(r.arrivee[2])
    const sM = cotes.map((c0) => 1 / c0)
    const SM = sM.reduce((x, y) => x + y, 0)
    const pM = sM.map((x) => x / SM)

    /* gagnant — toutes les prédictions pour la calibration proprement dite */
    for (const [M, vec] of [[res.moteur.winner, g.chevaux.map((x) => x.p)], [res.marche.winner, pM]]) {
      const pTrue = vec[a]
      M.n++
      M.logloss += -Math.log(Math.max(1e-12, pTrue))
      M.brier += vec.reduce((acc, v, k) => acc + (v - (k === a ? 1 : 0)) ** 2, 0)
      if (vec.indexOf(Math.max(...vec)) === a) M.hit1++
      for (let k = 0; k < vec.length; k++) {
        const p = Math.min(0.999999, Math.max(0, vec[k]))
        const bin = Math.min(9, Math.floor(p * 10))
        M.bins[bin].n++; M.bins[bin].p += p; M.bins[bin].y += (k === a ? 1 : 0)
      }
    }
    /* couple — positions 1 et 2, NO-ORDER */
    const vraiePaire = [a, b].sort((x, y) => x - y)
    for (const [M, coupleList] of [[res.moteur.couple, g.couples.map((c2) => ({ ii: Math.min(c2.ii, c2.jj), jj: Math.max(c2.ii, c2.jj), p: c2.p }))]]) {
      let hit = 0, brier = 0, ll = 0
      for (const c2 of coupleList) {
        const y = (c2.ii === vraiePaire[0] && c2.jj === vraiePaire[1]) ? 1 : 0
        if (y) { ll = -Math.log(Math.max(1e-12, c2.p)) }
        brier += (c2.p - y) ** 2
      }
      const argmax = coupleList.reduce((x, y) => (y.p > x.p ? y : x))
      if (argmax.ii === vraiePaire[0] && argmax.jj === vraiePaire[1]) hit = 1
      M.n++; M.logloss += ll; M.brier += brier; M.hit1 += hit
    }
    /* couple marché — mêmes formules PL que le moteur, poids 1/cote */
    {
      const M = res.marche.couple
      const wS = sM
      const WS = SM
      const list = []
      for (let i = 0; i < r.n; i++) for (let j = i + 1; j < r.n; j++) {
        const pij = (wS[i] / WS) * (wS[j] / (WS - wS[i])) + (wS[j] / WS) * (wS[i] / (WS - wS[j]))
        list.push({ i, j, p: pij })
      }
      let hit = 0, brier = 0, ll = 0
      for (const c2 of list) {
        const y = (c2.i === vraiePaire[0] && c2.j === vraiePaire[1]) ? 1 : 0
        if (y) ll = -Math.log(Math.max(1e-12, c2.p))
        brier += (c2.p - y) ** 2
      }
      const argmax = list.reduce((x, y) => (y.p > x.p ? y : x))
      if (argmax.i === vraiePaire[0] && argmax.j === vraiePaire[1]) hit = 1
      M.n++; M.logloss += ll; M.brier += brier; M.hit1 += hit
    }
    /* trio — positions 1,2,3 désordre, D */
    {
      const M = res.moteur.trio
      const vraieTriade = [a, b, c].sort((x, y) => x - y)
      let ll = 0, brier = 0, hit = 0
      for (const t of g.trios) {
        const key = [t.ii, t.jj, t.kk].sort((x, y) => x - y)
        const y = (key[0] === vraieTriade[0] && key[1] === vraieTriade[1] && key[2] === vraieTriade[2]) ? 1 : 0
        if (y) ll = -Math.log(Math.max(1e-12, t.D))
        brier += (t.D - y) ** 2
      }
      const argmax = g.trios.reduce((x, y) => (y.D > x.D ? y : x))
      const ak = [argmax.ii, argmax.jj, argmax.kk].sort((x, y) => x - y)
      if (ak[0] === vraieTriade[0] && ak[1] === vraieTriade[1] && ak[2] === vraieTriade[2]) hit = 1
      M.n++; M.logloss += ll; M.brier += brier; M.hit1 += hit
    }
    /* trio marché — PL sur les poids 1/cote, une seule passe */
    {
      const M = res.marche.trio
      const vraieTriade = [a, b, c].sort((x, y) => x - y)
      const wS = sM, WS = SM
      const n = r.n
      let brier = 0, ll = 0, bestTri = null, bestD = 0
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
        const D = [[i, j, k], [i, k, j], [j, i, k], [j, k, i], [k, i, j], [k, j, i]]
          .reduce((acc, [x, y, z]) => acc + (wS[x] / WS) * (wS[y] / (WS - wS[x])) * (wS[z] / (WS - wS[x] - wS[y])), 0)
        const y = (i === vraieTriade[0] && j === vraieTriade[1] && k === vraieTriade[2]) ? 1 : 0
        if (y) ll = -Math.log(Math.max(1e-12, D))
        brier += (D - y) ** 2
        if (D > bestD) { bestD = D; bestTri = [i, j, k] }
      }
      let hit = 0
      if (bestTri && bestTri[0] === vraieTriade[0] && bestTri[1] === vraieTriade[1] && bestTri[2] === vraieTriade[2]) hit = 1
      M.n++; M.logloss += ll; M.brier += brier; M.hit1 += hit
    }
  }
  return res
}

const res = evalSet(test)
const report = (res2) => {
  const L = []
  L.push('                         gagnant   couple    trio')
  L.push('MOTEUR  LogLoss      ' + f4(res2.moteur.winner.logloss / res2.moteur.winner.n).padStart(9) + f4(res2.moteur.couple.logloss / res2.moteur.couple.n).padStart(10) + f4(res2.moteur.trio.logloss / res2.moteur.trio.n).padStart(10))
  L.push('MOTEUR  Brier        ' + f4(res2.moteur.winner.brier / res2.moteur.winner.n).padStart(9) + f4(res2.moteur.couple.brier / res2.moteur.couple.n).padStart(10) + f4(res2.moteur.trio.brier / res2.moteur.trio.n).padStart(10))
  L.push('MOTEUR  Hit@1        ' + f2(res2.moteur.winner.hit1 / res2.moteur.winner.n).padStart(9) + f2(res2.moteur.couple.hit1 / res2.moteur.couple.n).padStart(10) + f2(res2.moteur.trio.hit1 / res2.moteur.trio.n).padStart(10))
  L.push('MARCHÉ  LogLoss      ' + f4(res2.marche.winner.logloss / res2.marche.winner.n).padStart(9) + f4(res2.marche.couple.logloss / res2.marche.couple.n).padStart(10) + f4(res2.marche.trio.logloss / res2.marche.trio.n).padStart(10))
  L.push('MARCHÉ  Brier        ' + f4(res2.marche.winner.brier / res2.marche.winner.n).padStart(9) + f4(res2.marche.couple.brier / res2.marche.couple.n).padStart(10) + f4(res2.marche.trio.brier / res2.marche.trio.n).padStart(10))
  L.push('MARCHÉ  Hit@1        ' + f2(res2.marche.winner.hit1 / res2.marche.winner.n).padStart(9) + f2(res2.marche.couple.hit1 / res2.marche.couple.n).padStart(10) + f2(res2.marche.trio.hit1 / res2.marche.trio.n).padStart(10))
  return L.join('\n')
}
console.log('\n=== hors échantillon — 2026 (n = ' + res.moteur.winner.n + ') ===')
console.log(report(res))

/* ECE gagnant (moteur) */
const ece = (bins) => {
  let err = 0, nTot = 0
  for (const b of bins) {
    if (!b.n) continue
    err += b.n * Math.abs(b.p / b.n - b.y / b.n)
    nTot += b.n
  }
  return nTot ? err / nTot : 0
}
console.log('\nECE gagnant (moteur) :', f4(ece(res.moteur.winner.bins)))
console.log('calibration gagnant (moteur) — 10 tranches :')
for (let i = 0; i < 10; i++) {
  const b = res.moteur.winner.bins[i]
  if (!b.n) continue
  console.log('  ' + (i * 10) + '–' + ((i + 1) * 10) + '%   n=' + String(b.n).padStart(4) + '   annoncé ' + f4(b.p / b.n) + '   réalisé ' + f4(b.y / b.n))
}

/* par discipline */
const discs = [...new Set(test.map((r) => r.disc))]
console.log('\n=== par discipline (test 2026) ===')
const tableau = {}
for (const d of discs) {
  const list = test.filter((r) => r.disc === d)
  if (list.length < 20) continue
  const sub = evalSet(list)
  tableau[d] = { n: list.length, moteur: {
    winner: { hit1: sub.moteur.winner.hit1 / sub.moteur.winner.n, logloss: sub.moteur.winner.logloss / sub.moteur.winner.n },
    couple: { hit1: sub.moteur.couple.hit1 / sub.moteur.couple.n, logloss: sub.moteur.couple.logloss / sub.moteur.couple.n },
    trio: { hit1: sub.moteur.trio.hit1 / sub.moteur.trio.n, logloss: sub.moteur.trio.logloss / sub.moteur.trio.n },
  }, marche: {
    winner: { hit1: sub.marche.winner.hit1 / sub.marche.winner.n, logloss: sub.marche.winner.logloss / sub.marche.winner.n },
    couple: { hit1: sub.marche.couple.hit1 / sub.marche.couple.n, logloss: sub.marche.couple.logloss / sub.marche.couple.n },
    trio: { hit1: sub.marche.trio.hit1 / sub.marche.trio.n, logloss: sub.marche.trio.logloss / sub.marche.trio.n },
  } }
  console.log('  ' + d.padEnd(10) + 'n=' + String(list.length).padStart(4) +
    '   moteur g ' + f2(tableau[d].moteur.winner.hit1).padStart(6) + ' c ' + f2(tableau[d].moteur.couple.hit1).padStart(6) + ' t ' + f2(tableau[d].moteur.trio.hit1).padStart(6) +
    '   | marché g ' + f2(tableau[d].marche.winner.hit1).padStart(6) + ' c ' + f2(tableau[d].marche.couple.hit1).padStart(6) + ' t ' + f2(tableau[d].marche.trio.hit1).padStart(6))
}

const sortie = {
  protocole: { trainJusqua: '2025-12-31', test: '2026', betaCalibresOnTrain: BETA, coursesTrain: train.length, coursesTest: test.length },
  moteur: {
    winner: { logLoss: res.moteur.winner.logloss / res.moteur.winner.n, brier: res.moteur.winner.brier / res.moteur.winner.n, hit1: res.moteur.winner.hit1 / res.moteur.winner.n },
    couple: { logLoss: res.moteur.couple.logloss / res.moteur.couple.n, brier: res.moteur.couple.brier / res.moteur.couple.n, hit1: res.moteur.couple.hit1 / res.moteur.couple.n },
    trio: { logLoss: res.moteur.trio.logloss / res.moteur.trio.n, brier: res.moteur.trio.brier / res.moteur.trio.n, hit1: res.moteur.trio.hit1 / res.moteur.trio.n },
  },
  marche: {
    winner: { logLoss: res.marche.winner.logloss / res.marche.winner.n, brier: res.marche.winner.brier / res.marche.winner.n, hit1: res.marche.winner.hit1 / res.marche.winner.n },
    couple: { logLoss: res.marche.couple.logloss / res.marche.couple.n, brier: res.marche.couple.brier / res.marche.couple.n, hit1: res.marche.couple.hit1 / res.marche.couple.n },
    trio: { logLoss: res.marche.trio.logloss / res.marche.trio.n, brier: res.marche.trio.brier / res.marche.trio.n, hit1: res.marche.trio.hit1 / res.marche.trio.n },
  },
  parDiscipline: tableau,
  n: res.moteur.winner.n,
  note: "Le marché n'entre jamais dans s_i ; la comparaison ci-dessus est la couche 4. AUCUNE supériorité du moteur n'est annoncée.",
}
fs.writeFileSync('data/moteur-validation.json', JSON.stringify(sortie, null, 1))
console.log('\n-> data/moteur-validation.json')
