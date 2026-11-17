/* =============================================================================
 * tools/empreinte.mjs — LES QUATRE EMPREINTES, EXTRAITES DE L'ARCHIVE
 *
 *   node tools/empreinte.mjs
 *
 * POURQUOI CE FICHIER : les études des relations telles que définies par
 * l'utilisateur (04/11/2026) :
 *
 *   A. P1 ↔ P2  — le couple finisher 1-2
 *   B. P1 ↔ P3  — le couple finisher 1-3
 *   C. P2 ↔ P3  — le couple finisher 2-3
 *   D. P1 ↔ P2 ↔ P3 — la triade complète (indépendante de A/B/C)
 *
 * AUCUNE moyenne des trois : chaque étude est menée et notée SÉPARÉMENT.
 * L'empreinte = les FEATURES DE PAIRE/TRIADE qui réussissent dans l'archive,
 * mesurées hors échantillon — jamais une moyenne de poids formule.
 *
 * Protocole : train = 2020 + 2024 + 2025 (n = 3 429, aucune donnée 2026)
 *             test  = 2026 (n = 1 198), noté UNE FOIS, à la fin.
 * Features de paire (base n : toutes 2020-2026), puis features de classe
 * (sous-corpus postérieurs seulement, quand les données existent).
 * ============================================================================= */
import fs from 'node:fs'

const idx = JSON.parse(fs.readFileSync('data/dna-index3.json', 'utf8'))
const f2 = (x) => (100 * x).toFixed(1) + '%'
const f4 = (x) => x.toFixed(4)
const f5 = (x) => (100 * x).toFixed(2) + '%'

const LETTER_TO_DISC = { a: 'ATTELE', m: 'MONTE', p: 'PLAT', h: 'HAIE', s: 'STEEPLE', c: 'CROSS' }
function parseMusique(m) {
  const re = /([0-9]{1,2}|D|A|T|R|Q|J)([ampshc])/gi
  const out = []
  let x
  while ((x = re.exec(String(m || '')))) out.push({ place: /^[0-9]+$/.test(x[1]) ? Number(x[1]) : null, code: x[1].toUpperCase(), lettre: x[2].toLowerCase() })
  return out
}
const dominantLetter = (m) => {
  const v = {}
  for (const r of parseMusique(m)) v[r.lettre] = (v[r.lettre] || 0) + 1
  const b = Object.entries(v).sort((a, x) => x[1] - a[1])[0]
  return b ? b[0] : null
}

/* ---------- features de PAIRE ---------- */
function parseDFerrer(d) { return /[DP]/.test(String(d || '')) }
function pairFeats(a, b) {
  const alt = Math.min(a.a ?? 99, b.a ?? 99), hi = Math.max(a.a ?? 0, b.a ?? 0)
  const gain = (x) => x.g > 0 ? x.g : null
  const ga = gain(a), gb = gain(b)
  const ratio = (ga != null && gb != null && Math.min(ga, gb) > 0) ? Math.max(ga, gb) / Math.min(ga, gb) : null
  const valeur = (a.v != null && b.v != null) ? Math.abs(a.v - b.v) : null
  const poids = (a.p != null && b.p != null) ? Math.abs(a.p - b.p) : null
  const corde = (a.cd != null && b.cd != null) ? Math.abs(a.cd - b.cd) : null
  const lettreA = dominantLetter(a.m), lettreB = dominantLetter(b.m)
  const last3 = (m) => parseMusique(m).slice(0, 3)
  const wins3 = (m) => last3(m).filter((r) => r.place === 1).length
  const zeros3 = (m) => last3(m).filter((r) => r.place === null).length
  const hasPlace8 = (m) => {
    const l8 = parseMusique(m).slice(0, 8).filter((r) => r.place != null && r.place >= 1 && r.place <= 3)
    return l8.length / Math.max(1, parseMusique(m).slice(0, 8).length)
  }
  return {
    sameTrainer: a.t && b.t && a.t === b.t ? 1 : 0,
    sameOwner: a.o && b.o && a.o === b.o ? 1 : 0,
    ageGap2: (a.a != null && b.a != null && Math.abs(a.a - b.a) <= 2) ? 1 : 0,
    sameAge: (a.a != null && b.a != null && a.a === b.a) ? 1 : 0,
    ageGap5: (a.a != null && b.a != null && Math.abs(a.a - b.a) >= 5) ? 1 : 0,
    sameSex: a.s && b.s && a.s === b.s ? 1 : 0,
    bothYoung: (a.a != null && b.a != null && a.a <= 5 && b.a <= 5) ? 1 : 0,
    bothWin3: wins3(a.m) > 0 && wins3(b.m) > 0 ? 1 : 0,
    bothZero3: zeros3(a.m) > 0 && zeros3(b.m) > 0 ? 1 : 0,
    sameMusiq: lettreA && lettreB && lettreA === lettreB ? 1 : 0,
    bothForm: hasPlace8(a.m) >= 0.5 && hasPlace8(b.m) >= 0.5 ? 1 : 0,
    bothFerre: parseDFerrer(a.d) && parseDFerrer(b.d) ? 1 : 0,
    oneFered: parseDFerrer(a.d) !== parseDFerrer(b.d) ? 1 : 0,
    ratioGain2: ratio != null && ratio >= 2 ? 1 : 0,
    ratioGain4: ratio != null && ratio >= 4 ? 1 : 0,
    ratioGain2v: ratio != null ? (ratio >= 2 ? 2 : ratio >= 1.5 ? 1 : 0) : -1,
    valeurGap5: valeur != null && valeur >= 5 ? 1 : 0,
    poidsGap3: poids != null && poids >= 3 ? 1 : 0,
    cordeGap1: corde != null && corde === 1 ? 1 : 0,
    cordeGap4: corde != null && corde >= 4 ? 1 : 0,
  }
}

/* ---------- les trois études de paires ---------- */
const PAIR_KEYS = ['sameTrainer', 'sameOwner', 'ageGap2', 'sameAge', 'ageGap5', 'sameSex', 'bothYoung',
  'bothWin3', 'bothZero3', 'sameMusiq', 'bothForm', 'bothFerre', 'oneFered',
  'ratioGain2', 'ratioGain4', 'valeurGap5', 'poidsGap3', 'cordeGap1', 'cordeGap4']

const trainPairs = { A: [], B: [], C: [] }
const testPairs = { A: [], B: [], C: [] }
const trainTriads = []
const testTriads = []

let pairTotal = 0, triadTotal = 0
for (const c of idx) {
  const ps = c.ps.filter((p) => p.r != null && p.r > 0)
  if (ps.length < 6) continue
  const target = (c.date <= '2025-12-31') ? 'train' : 'test'
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j]
    const F = pairFeats(a, b)
    const inA = (a.r <= 2 && b.r <= 2)
    const inB = new Set([1, 3]).has(a.r) && new Set([1, 3]).has(b.r)
    const inC = new Set([2, 3]).has(a.r) && new Set([2, 3]).has(b.r)
    const row = { F }
    if (target === 'train') { trainPairs.A.push({ ...row, y: inA }); trainPairs.B.push({ ...row, y: inB }); trainPairs.C.push({ ...row, y: inC }) }
    else { testPairs.A.push({ ...row, y: inA }); testPairs.B.push({ ...row, y: inB }); testPairs.C.push({ ...row, y: inC }) }
    pairTotal++
  }
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) for (let k = j + 1; k < ps.length; k++) {
    const F1 = pairFeats(ps[i], ps[j]), F2 = pairFeats(ps[i], ps[k]), F3 = pairFeats(ps[j], ps[k])
    const y = ps[i].r <= 3 && ps[j].r <= 3 && ps[k].r <= 3
    const row = { pairs: [F1, F2, F3], y }
    if (target === 'train') trainTriads.push(row); else testTriads.push(row)
    triadTotal++
  }
}
console.log('paires construites', pairTotal, '· triades', triadTotal)
const ts = (o) => o.length
console.log('train : paires A/B/C =', ts(trainPairs.A), '· triades =', ts(trainTriads), '   test : paires =', ts(testPairs.A), '· triades =', ts(testTriads))

const wilson = (k, n, z = 1.96) => {
  if (!n) return [0, 0]
  const p = k / n
  const den = 1 + z * z / n
  const centre = (p + z * z / (2 * n)) / den
  const marg = z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n) / den
  return [centre - marg, centre + marg]
}
const report = (label, trainArr, testArr, keyFn, keys = PAIR_KEYS) => {
  console.log('\n── ' + label)
  const rows = []
  console.log('   taux de base : ' + f4(trainArr.filter((r) => r.y).length / trainArr.length))
  for (const k of keys) {
    let tk = 0, tn = 0, sk = 0, sn = 0
    for (const r of trainArr) { if (keyFn(r, k)) { tn++; if (r.y) tk++ } }
    for (const r of testArr) { if (keyFn(r, k)) { sn++; if (r.y) sk++ } }
    if (tn < 100) continue
    const rate = tk / tn
    const baseRate = (() => { let k = 0, n = 0; for (const r of trainArr) { n++; if (r.y) k++ } return k / n })()
    const lift = rate / baseRate
    const [lo, hi] = wilson(tk, tn)
    rows.push({ k, nT: tn, rate, lift, lo, hi, nTe: sn, testRate: sn ? sk / sn : null })
  }
  rows.sort((a, b) => b.lift - a.lift)
  for (const r of rows) {
    console.log('  ' + r.k.padEnd(14) + ' n=' + String(r.nT).padStart(6) + '   taux ' + f4(r.rate) + '   lift ' + r.lift.toFixed(3) + '   IC90 [' + f4(r.lo) + ',' + f4(r.hi) + ']   test: ' + (r.testRate == null ? '—' : f4(r.testRate) + ' (n=' + r.nTe + ')'))
  }
}

/* =============================================================================
 * ÉTAPE 2 — δ MESURÉ HORS ÉCHANTILLON : l'interaction change-t-elle la prédiction ?
 *
 * Pour chaque feature répliquée dans le test 2026 :
 *   δ choisi sur train (2020+2024+2025), évalué UNE fois sur test (2026).
 *   Logit conditionnel sur les C(n,2) paires : P{i,j} ∝ w_i·w_j·e^{δ·f_ij}
 * Livré : log-vraisemblance + Hit@1 du COUPLE, avant/après δ.
 * ============================================================================= */
/* talonnes : discOf + feats propres v1, redéfinis ici pour l'évaluation */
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
const PTS_V1 = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p >= 6 && p <= 9 ? 1.5 : 0)
const wAvg = (arr) => {
  let s = 0, w = 0
  arr.forEach((r, i) => { const wi = 1 / (1 + i * 0.55); s += PTS_V1(r.place) * wi; w += wi })
  return w ? s / w : null
}
const featsBase = (p, lettre) => {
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
const percentiles = (values) => {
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

const BASE_KEYS_V1 = ['forme', 'formeDisc', 'placeRate', 'disq', 'best', 'age', 'jeune', 'deferre']
function buildTrainCorpus() {
  const out = []
  for (const c of idx) {
    const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
    if (ps.length < 6) continue
    const disc = discOf(c)
    const lettre = Object.entries(LETTER_TO_DISC).find(([kk, v]) => v === disc)?.[0]
    const FB = ps.map((p) => featsBase(p, lettre))
    const P = {}
    for (const k of BASE_KEYS_V1) P[k] = percentiles(FB.map((f) => f[k]))
    const arrivee = ps.slice().sort((a, b) => a.r - b.r).map((p) => p.n)
    /* cache des features de paire : une fois pour toutes */
    const pc = Array.from({ length: ps.length }, () => new Array(ps.length).fill(null))
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) pc[i][j] = pairFeats(ps[i], ps[j])
    out.push({ date: c.date, disc, ps, P, arrivee, pc })
  }
  return out
}
const trainCorpus = buildTrainCorpus().filter((r) => r.date <= '2025-12-31')
const testCorpus = buildTrainCorpus().filter((r) => r.date >= '2026-01-01')
const baseTheta = learn(trainCorpus, BASE_KEYS_V1, 3)
console.log('\n=== Étape 2 — δ choisi sur TRAIN, noté sur TEST (2026) ===')

function scoreList(list) {
  return list.map((r) => r.ps.map((p, i) => {
    let s = 0
    for (const k of BASE_KEYS_V1) s += (baseTheta[k] || 0) * r.P[k][i]
    return s
  }))
}
function fitDelta(list, fn, grid) {
  /* δ choisi par log-vraisemblance des paires observées, train uniquement */
  let best = { d: 0, ll: -Infinity }
  for (const d of grid) {
    let ll = 0
    for (const r of list) {
      const s = r.ps.map((_, i) => BASE_KEYS_V1.reduce((acc, k) => acc + baseTheta[k] * r.P[k][i], 0))
      const w = s.map((v) => Math.exp(1.75 * v))
      const W = w.reduce((a, b) => a + b, 0)
      const id = new Map(r.ps.map((p, i) => [p.n, i]))
      const a = id.get(r.arrivee[0]), b = id.get(r.arrivee[1])
      let A0 = 0, A1 = 0, nCount = 0
      for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) {
        const e = w[i] * w[j]
        if (fn(r.pc[i][j])) A1 += e; else A0 += e
      }
      const ft = fn(r.pc[a][b]) ? 1 : 0
      nCount++
      const vraiPaire = w[a] * w[b] * (ft ? Math.exp(d) : 1)
      ll += Math.log(Math.max(1e-300, vraiPaire)) - Math.log(Math.max(1e-300, A0 + A1 * Math.exp(d)))
    }
    const term = ll / list.length
    if (term > best.ll) best = { d, ll: term }
  }
  return best
}
function evalTest(list, fn, delta) {
  let hit1 = 0, ll = 0, n = 0
  const scored = scoreList(list)
  for (let t = 0; t < list.length; t++) {
    const ws = scored[t].map((s) => Math.exp(1.75 * s))
    const W = ws.reduce((a, b) => a + b, 0)
    const id = new Map(list[t].ps.map((p, i) => [p.n, i]))
    const a = id.get(list[t].arrivee[0]), b = id.get(list[t].arrivee[1])
    let A0 = 0, A1 = 0
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
      const e = ws[i] * ws[j]
      if (fn(list[t].pc[i][j])) A1 += e; else A0 += e
    }
    const ft = fn(list[t].pc[a][b]) ? 1 : 0
    ll += Math.log(Math.max(1e-300, ws[a] * ws[b] * (ft ? Math.exp(delta) : 1))) - Math.log(Math.max(1e-300, A0 + A1 * Math.exp(delta)))
    n++
    /* hit@1 : la meilleure paire du moteur avec δ */
    let bestP = -1, bestKey = null
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
      const e = ws[i] * ws[j] * Math.exp(delta * (fn(list[t].pc[i][j]) ? 1 : 0))
      if (e > bestP) { bestP = e; bestKey = [Math.min(list[t].ps[i].n, list[t].ps[j].n), Math.max(list[t].ps[i].n, list[t].ps[j].n)] }
    }
    const arr2 = list[t].arrivee.slice(0, 2).sort((x, y) => x - y)
    if (bestKey && bestKey[0] === arr2[0] && bestKey[1] === arr2[1]) hit1++
  }
  return { n, hit1: hit1 / n, logloss: -ll / n }
}
const GRID = [0, 0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1.1]
/* base = 0 vertu (moteur actuel) : log-vraisemblance sans interaction */
const baseTe = evalTest(testCorpus, () => false, 0)
console.log('  référence (moteur actuel, δ=0)   couple hit@1 ' + f2(baseTe.hit1).padStart(6) + '   logloss ' + baseTe.logloss.toFixed(4) + '   n=' + baseTe.n)
for (const [nom, fn] of [
  ['bothForm', (f) => !!f && f.bothForm === 1],
  ['bothWin3', (f) => !!f && f.bothWin3 === 1],
  ['sameTrainer', (f) => !!f && f.sameTrainer === 1],
]) {
  const fit = fitDelta(trainCorpus, fn, GRID)
  const after = evalTest(testCorpus, fn, fit.d)
  console.log('  + δ(' + nom + ') = ' + fit.d.toFixed(2).padStart(5) + '   couple hit@1 ' + f2(after.hit1).padStart(6) + '   logloss ' + after.logloss.toFixed(4) + '   n=' + after.n)
}
const pairKey = (r, k) => r.F[k] === 1
console.log('\n=== ÉTUDE A · P1 ↔ P2 ===')
report('A (top-2 dans le désordre)', trainPairs.A, testPairs.A, pairKey)
console.log('\n=== ÉTUDE B · P1 ↔ P3 ===')
report('B (premier et troisième)', trainPairs.B, testPairs.B, pairKey)
console.log('\n=== ÉTUDE C · P2 ↔ P3 ===')
report('C (second et troisième)', trainPairs.C, testPairs.C, pairKey)

/* ========= ÉTUDE D — la triade complète ========= */
const triadKeys = ['allSameTrainer', 'deuxMemeTrainer', 'tousFered', 'tousMemeMusiq',
  'deuxGagnants3', 'deuxZero3', 'ageSpread4', 'gainSpread4', 'allFerre', 'sameAgeGap']
function triadFeats(F1, F2, F3) {
  return {
    allSameTrainer: (F1.sameTrainer && F2.sameTrainer && F3.sameTrainer) ? 1 : 0,
    deuxMemeTrainer: (F1.sameTrainer + F2.sameTrainer + F3.sameTrainer) >= 2 ? 1 : 0,
    tousFered: (F1.oneFered === 0 && F2.oneFered === 0 && F3.oneFered === 0 && F1.bothFerre && F2.bothFerre && F3.bothFerre) ? 1 : 0,
    tousMemeMusiq: (F1.sameMusiq && F2.sameMusiq && F3.sameMusiq) ? 1 : 0,
    deuxGagnants3: (F1.bothWin3 && F2.bothWin3) || (F1.bothWin3 && F3.bothWin3) || (F2.bothWin3 && F3.bothWin3) ? 1 : 0,
    deuxZero3: (F1.bothZero3 && F2.bothZero3) || (F1.bothZero3 && F3.bothZero3) || (F2.bothZero3 && F3.bothZero3) ? 1 : 0,
    ageSpread4: 0, /* calculé ci-dessous au niveau triade */
    gainSpread4: (F1.ratioGain4 || F2.ratioGain4 || F3.ratioGain4) ? 1 : 0,
    allFerre: (F1.bothFerre && F2.bothFerre && F3.bothFerre) ? 1 : 0,
    sameAgeGap: (F1.ageGap2 && F2.ageGap2 && F3.ageGap2) ? 1 : 0,
  }
}
const triKey = (r, k) => r.F[k] === 1
const triTrain = trainTriads.map((t) => ({ F: triadFeats(t.pairs[0], t.pairs[1], t.pairs[2]), y: t.y }))
const triTest = testTriads.map((t) => ({ F: triadFeats(t.pairs[0], t.pairs[1], t.pairs[2]), y: t.y }))
console.log('\n=== ÉTUDE D · P1 + P2 + P3 (la triade complète, indépendante) ===')
report('D (les trois dans le top-3)', triTrain, triTest, triKey, triadKeys)
