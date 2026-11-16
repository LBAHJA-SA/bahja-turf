/* tools/dna-interactions.mjs — LES INTERACTIONS EXISTENT-ELLES ?
 *
 * Question : « pourquoi deux chevaux peuvent-ils arriver ensemble, et qu'est-ce
 * qui rend un trio plus fort qu'un autre ? »
 *
 * Réponse mathématique à tester :
 *   sous Plackett-Luce  P(ordre) = Π w_i / (W − Σ déjà sortis),
 *   le classement individuel EST le modèle optimal du couple et du trio.
 *   Un moteur Couple/Trio ne peut donc différer QUE par un terme d'interaction.
 *
 * Le test est un LOGIT CONDITIONNEL sur l'espace des issues, pas un simple
 * boost de poids (un boost non renormalisé gagne toujours : c'est un artefact) :
 *
 *   couple : P{i,j} = exp(s_i + s_j + δ·f_ij) / Σ_{k<l} exp(s_k + s_l + δ·f_kl)
 *   trio   : P{i,j,k} = exp(s_i+s_j+s_k + δ·F_ijk) / Σ_{a<b<c} exp(s_a+s_b+s_c + δ·F_abc)
 *
 * δ estimé sur train (≤ 2025-12-31), noté sur test (2026). Erreur-type par
 * course, donc un t réel et pas une différence brute.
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

/* PTS corrigé : 0 = non classé / disqualifié / donnée absente -> 0 point. */
const PTS = (p) => (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p <= 9 ? 1.5 : 0)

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

/* ---------- construction ---------- */
const courses = []
for (const c of idx) {
  const ps = c.ps.filter((p) => p.r != null && p.r > 0 && /[0-9]/.test(p.m || ''))
  if (ps.length < 6) continue
  const disc = discOf(c)
  const lettre = Object.entries(LETTER_TO_DISC).find(([, v]) => v === disc)?.[0]
  const F = ps.map((p) => feats(p, lettre))
  const P = {}
  for (const k of KEYS) P[k] = percentiles(F.map((f) => f[k]))
  const arrivee = ps.slice().sort((a, b) => a.r - b.r).filter((p) => p.r >= 1)
  if (arrivee.length < 3) continue
  courses.push({
    date: c.date, disc, n: ps.length,
    cle1: disc + '|' + bucketD(c.distance) + '|' + (ps.length < 10 ? 'PETIT' : 'GRAND'),
    cle2: disc + '|' + (ps.length < 10 ? 'PETIT' : 'GRAND'),
    cle3: disc + '|' + bucketD(c.distance),
    ps, P, arrivee: arrivee.map((p) => p.n),
    cotes: new Map(ps.map((p) => [p.n, p.c])),
  })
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
  return { universal, tables }
}
const tableOf = (m, r) => m.tables[r.cle1] || m.tables[r.cle2] || m.tables[r.cle3] || m.universal

/* s_i = β · score d'empreinte  (index linéaire du logit conditionnel) */
function scores(r, m, beta) {
  const t = tableOf(m, r)
  const out = []
  for (let i = 0; i < r.ps.length; i++) {
    let s = 0
    for (const k of KEYS) s += (t[k] || 0) * r.P[k][i]
    out.push(beta * s)
  }
  return out
}
function scoresMarche(r) {
  const out = []
  for (const p of r.ps) {
    const c = r.cotes.get(p.n)
    if (!c || !(c > 0)) return null
    out.push(-Math.log(c))
  }
  return out
}

/* ---------- Plackett-Luce ---------- */
const perms3 = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
const logPL_ordre = (w, a, b, c) => {
  const W = w.reduce((x, y) => x + y, 0)
  const wa = w[a], wb = w[b], wc = w[c]
  if (!(wa > 0 && wb > 0 && wc > 0)) return -50
  return Math.log((wa / W) * (wb / Math.max(1e-12, W - wa)) * (wc / Math.max(1e-12, W - wa - wb)))
}

/* équivalence : logit conditionnel sur les paires / triples */
const logP_pair = (s, a, b) => {
  let A = 0
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) A += Math.exp(s[i] + s[j])
  return s[a] + s[b] - Math.log(A)
}
const logP_trio = (s, a, b, c) => {
  let A = 0
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) for (let k = j + 1; k < s.length; k++) A += Math.exp(s[i] + s[j] + s[k])
  return s[a] + s[b] + s[c] - Math.log(A)
}

/* ---------- découpage ---------- */
const train = courses.filter((r) => r.date <= '2025-12-31')
const test = courses.filter((r) => r.date >= '2026-01-01')
const model = fitTables(train)
console.log('courses', courses.length, '· train', train.length, '· test 2026', test.length)

/* ① β calibré sur train (gagnant + couple + trio) */
let best = { beta: 2, ll: -Infinity }
for (let beta = 0.25; beta <= 12; beta += 0.25) {
  let ll = 0
  for (const r of train) {
    const s = scores(r, model, beta)
    const [a, b, c] = [r.arrivee[0], r.arrivee[1], r.arrivee[2]]
    const i = r.ps.findIndex((p) => p.n === a)
    const j = r.ps.findIndex((p) => p.n === b)
    const k = r.ps.findIndex((p) => p.n === c)
    ll += logP_trio(s, i, j, k)
  }
  if (ll > best.ll) best = { beta, ll }
}
const BETA = best.beta
console.log('β calibré sur train :', BETA, '· log-vraisemblance trio par course', (best.ll / train.length).toFixed(4))

/* ② hors échantillon */
const avecCotes = test.filter((r) => scoresMarche(r))
console.log('test avec cotes complètes :', avecCotes.length)

function evalSet(list, sDe) {
  let g = 0, p = 0, t = 0, ll = 0, n = 0
  for (const r of list) {
    const s = sDe(r)
    if (!s) continue
    n++
    const idx = new Map(r.ps.map((x, i) => [x.n, i]))
    const [a, b, c] = [idx.get(r.arrivee[0]), idx.get(r.arrivee[1]), idx.get(r.arrivee[2])]
    ll += logP_trio(s, a, b, c)
    const ord = s.map((v, i) => ({ v, i })).sort((x, y) => y.v - x.v).map((x) => x.i)
    if (ord[0] === a) g++
    if ((ord[0] === a || ord[0] === b) && (ord[1] === a || ord[1] === b)) p++
    const top3 = new Set(ord.slice(0, 3))
    if (top3.has(a) && top3.has(b) && top3.has(c)) t++
  }
  return { n, g: g / n, p: p / n, t: t / n, ll: ll / n }
}
const aff = (nom, x) =>
  nom.padEnd(24) + 'n=' + String(x.n).padStart(4) + '   gagnant ' + f3(x.g).padStart(6) +
  '   couple ' + f3(x.p).padStart(6) + '   trio ' + f3(x.t).padStart(6) + '   logL ' + x.ll.toFixed(4)

const emp = evalSet(avecCotes, (r) => scores(r, model, BETA))
const mkt = evalSet(avecCotes, (r) => scoresMarche(r))
console.log('\n=== hors échantillon — 2026, cotes complètes ===')
console.log(aff('empreinte (calibrée)', emp))
console.log(aff('marché (log 1/cote)', mkt))

/* ③ interactions, logit conditionnel sur paires / triples */
const FEATS = {
  'même entraîneur': (x, y) => (x.t && y.t && x.t === y.t ? 1 : 0),
  'même jockey': (x, y) => (x.j && y.j && x.j === y.j ? 1 : 0),
  "écart d'âge ≤ 2": (x, y) => (x.a != null && y.a != null && Math.abs(x.a - y.a) <= 2 ? 1 : 0),
  'même sexe': (x, y) => (x.s && y.s && x.s === y.s ? 1 : 0),
  'les deux déferrés': (x, y) => (x.d && y.d && /[DP]/.test(String(x.d)) && /[DP]/.test(String(y.d)) ? 1 : 0),
  'les deux avec un 0': (x, y) => {
    const dq = (p) => parseMusique(p.m).slice(0, 8).filter((r) => r.place === 0).length
    return dq(x) > 0 && dq(y) > 0 ? 1 : 0
  },
  'cordes voisines': (x, y) => (x.cd != null && y.cd != null && Math.abs(x.cd - y.cd) === 1 ? 1 : 0),
  'même discipline de musique': (x, y) => (x.discMus && x.discMus === y.discMus ? 1 : 0),
}

/* pour un δ donné, LL(paires) = const + δ·Σf_vrai − Σ log(A0 + A1·e^δ)
   où A0 = Σ exp(s_i+s_j) sur les paires f=0, A1 sur les paires f=1. */
function prep(list, fen) {
  const out = []
  for (const r of list) {
    const s = scores(r, model, BETA)
    const idxN = new Map(r.ps.map((x, i) => [x.n, i]))
    const [a, b] = [idxN.get(r.arrivee[0]), idxN.get(r.arrivee[1])]
    let A0 = 0, A1 = 0
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const e = Math.exp(s[i] + s[j])
      if (fen(r.ps[i], r.ps[j])) A1 += e
      else A0 += e
    }
    out.push({ A0, A1, fv: fen(r.ps[a], r.ps[b]) ? 1 : 0 })
  }
  return out
}
const llDelta = (prepList, d) => {
  let ll = 0
  for (const x of prepList) ll += d * x.fv - Math.log(Math.max(1e-300, x.A0 + x.A1 * Math.exp(d)))
  return ll / prepList.length
}

console.log('\n=== interaction de COUPLE : P{i,j} renormalisée sur toutes les paires ===')
console.log('  δ > 0 = attraction, δ < 0 = répulsion. t = gain hors échantillon / erreur-type.')
console.log('  ' + 'variable'.padEnd(30) + 'δ train'.padStart(9) + '   logL train'.padStart(14) + '   logL test'.padStart(12) + '   gain test'.padStart(11) + '      t')
const baseTrP = evalSet(train, (r) => scores(r, model, BETA))
const baseTeP = evalSet(avecCotes, (r) => scores(r, model, BETA))
console.log('  ' + '(aucune)'.padEnd(30) + '—'.padStart(9) + baseTrP.ll.toFixed(4).padStart(14) + baseTeP.ll.toFixed(4).padStart(12) + '      0.0000'.padStart(11) + '      —')

for (const [nom, fen] of Object.entries(FEATS)) {
  const ptr = prep(train, fen)
  let bd = { d: 0, ll: -Infinity }
  for (let d = -1.5; d <= 1.5001; d += 0.05) {
    const ll = llDelta(ptr, d)
    if (ll > bd.ll) bd = { d, ll }
  }
  const pte = prep(avecCotes, fen)
  /* LL test par course, pour l'erreur-type */
  const gains = pte.map((x) => bd.d * x.fv - Math.log(Math.max(1e-300, x.A0 + x.A1 * Math.exp(bd.d))) +
    Math.log(Math.max(1e-300, x.A0 + x.A1)))
  const moy = gains.reduce((a, b) => a + b, 0) / gains.length
  const sd = Math.sqrt(gains.reduce((a, b) => a + (b - moy) ** 2, 0) / Math.max(1, gains.length - 1))
  const tstat = sd > 0 ? moy / (sd / Math.sqrt(gains.length)) : 0
  console.log('  ' + nom.padEnd(30) + bd.d.toFixed(2).padStart(9) + (llDelta(ptr, bd.d) - llDelta(ptr, 0)).toFixed(4).padStart(14) +
    (baseTeP.ll + moy).toFixed(4).padStart(12) + (moy >= 0 ? '   +' : '   ') + moy.toFixed(4) + '     ' + tstat.toFixed(2).padStart(6))
}

/* ④ calibration ---------- */
console.log('\n=== calibration : probabilité annoncée du trio le mieux noté ===')
const bins = Array.from({ length: 5 }, () => ({ n: 0, ok: 0, pmoy: 0 }))
const binsM = Array.from({ length: 5 }, () => ({ n: 0, ok: 0, pmoy: 0 }))
for (const r of avecCotes) {
  for (const [sDe, B] of [[(x) => scores(x, model, BETA), bins], [(x) => scoresMarche(x), binsM]]) {
    const s = sDe(r)
    if (!s) continue
    let bp = 0, bt = null
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) for (let k = j + 1; k < s.length; k++) {
      const p = Math.exp(logP_trio(s, i, j, k))
      if (p > bp) { bp = p; bt = [r.ps[i].n, r.ps[j].n, r.ps[k].n] }
    }
    const b = Math.min(4, Math.floor(bp * 5))
    B[b].n++
    B[b].pmoy += bp
    if (bt && bt.every((x) => r.arrivee.slice(0, 3).includes(x))) B[b].ok++
  }
}
const showBins = (nom, B) => {
  console.log('  ' + nom)
  for (let i = 0; i < 5; i++) {
    const b = B[i]
    if (!b.n) continue
    console.log('    ' + (i * 20) + '-' + ((i + 1) * 20) + '%   n=' + String(b.n).padStart(4) +
      '   annoncé ' + f3(b.pmoy / b.n).padStart(6) + '   réalisé ' + f3(b.ok / b.n).padStart(6))
  }
}
showBins('empreinte', bins)
showBins('marché', binsM)

/* ⑤ par discipline ---------- */
console.log('\n=== par discipline (test 2026) ===')
for (const d of [...new Set(avecCotes.map((r) => r.disc))]) {
  const list = avecCotes.filter((r) => r.disc === d)
  if (list.length < 20) continue
  const e = evalSet(list, (r) => scores(r, model, BETA))
  const m = evalSet(list, (r) => scoresMarche(r))
  console.log('  ' + d.padEnd(11) + 'n=' + String(list.length).padStart(4) +
    '   empreinte g ' + f3(e.g).padStart(6) + ' c ' + f3(e.p).padStart(6) + ' t ' + f3(e.t).padStart(6) +
    '   | marché g ' + f3(m.g).padStart(6) + ' c ' + f3(m.p).padStart(6) + ' t ' + f3(m.t).padStart(6))
}

/* ⑥ LE TEST DÉCISIF : l'empreinte ajoute-t-elle quelque chose AU MARCHÉ ?
 * s_i = a·score_empreinte_i + b·(−log cote_i).  a = 0 → le marché seul.
 * Si a > 0 retenu sur train et que la log-vraisemblance de test monte,
 * alors il existe un signal hors marché. Sinon, il n'y en a pas. */
console.log('\n=== empreinte + marché (logit conditionnel, a et b sur train) ===')
const avecMarcheTrain = train.filter((r) => scoresMarche(r))
const gridA = []
for (let a = 0; a <= 2.0001; a += 0.25) for (let b = 0; b <= 2.0001; b += 0.25) gridA.push([a, b])
const sMixte = (r, a, b) => {
  const sEmp = scores(r, model, BETA)
  const sMkt = scoresMarche(r)
  if (!sMkt) return null
  return sEmp.map((v, i) => a * v + b * sMkt[i])
}
const evalMixte = (list, a, b) => {
  let g = 0, p = 0, t = 0, ll = 0, n = 0
  for (const r of list) {
    const s = sMixte(r, a, b)
    if (!s) continue
    n++
    const idxN = new Map(r.ps.map((x, i) => [x.n, i]))
    const [A, B, C] = [idxN.get(r.arrivee[0]), idxN.get(r.arrivee[1]), idxN.get(r.arrivee[2])]
    ll += logP_trio(s, A, B, C)
    const ord = s.map((v, i) => ({ v, i })).sort((x, y) => y.v - x.v).map((x) => x.i)
    if (ord[0] === A) g++
    if ((ord[0] === A || ord[0] === B) && (ord[1] === A || ord[1] === B)) p++
    const top3 = new Set(ord.slice(0, 3))
    if (top3.has(A) && top3.has(B) && top3.has(C)) t++
  }
  return n ? { n, g: g / n, p: p / n, t: t / n, ll: ll / n } : null
}
let bestMix = { a: 0, b: 1, ll: -Infinity }
const allMix = []
for (const [a, b] of gridA) {
  const x = evalMixte(avecMarcheTrain, a, b)
  if (x) { allMix.push({ a, b, ll: x.ll }); if (x.ll > bestMix.ll) bestMix = { a, b, ll: x.ll } }
}
allMix.sort((x, y) => y.ll - x.ll)
console.log('  5 meilleurs réglages sur train :')
for (const x of allMix.slice(0, 5)) console.log('    a=' + x.a.toFixed(2) + '  b=' + x.b.toFixed(2) + '  logL train ' + x.ll.toFixed(4))
console.log('  choisi sur train : a(empreinte) = ' + bestMix.a + '   b(marché) = ' + bestMix.b + '   n train ' + avecMarcheTrain.length)
for (const [nom, a, b] of [
  ['marché seul', 0, 1],
  ['empreinte seule', 1, 0],
  ['mixte choisi', bestMix.a, bestMix.b],
]) {
  const x = evalMixte(avecCotes, a, b)
  if (x) console.log('  ' + nom.padEnd(18) + 'n=' + String(x.n).padStart(4) + '   gagnant ' + f3(x.g).padStart(6) +
    '   couple ' + f3(x.p).padStart(6) + '   trio ' + f3(x.t).padStart(6) + '   logL ' + x.ll.toFixed(4))
}
