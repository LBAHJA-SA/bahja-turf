/* =============================================================================
 * tools/test-moteur-couple.mjs — LES TESTS DU MOTEUR COUPLE / TRIO
 *
 *   node tools/test-moteur-couple.mjs
 *
 * Deux étages :
 *   A. les FONCTIONS de src/lib/moteur-couple.js, vérifiées contre une
 *      Énumération BRUTE de TOUS les ordres possibles (n = 4 et n = 5),
 *      probabilité Plackett-Luce de chaque permutation.
 *   B. les NORMALISATIONS : sommes des probabilités = 1 sur chaque espace.
 *
 * Aucun accès réseau. Sortie : PASS/FAIL global, effectifs, écarts numériques.
 * ============================================================================= */
import {
  ETAT, PTS_PLACE, parseMusique, etatPartant, admissible,
  calculerMoteur, pOrdre, percentiles, scoresDe,
} from '../src/lib/moteur-couple.js'

let ok = 0
const echecs = []
const check = (cond, nom, detail = '') => {
  if (cond) ok++
  else echecs.push(`${nom} ${detail}`)
}
const proche = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol

/* ---------- harness ---------- */
const ETAT_PLACE = () => ({ num: 0, nom: 'X', musique: '1a2a3a', age: 6 })
void ETAT_PLACE

/* énumération brute : probabilité Plackett-Luce d'un ordre donné */
const PL = (perm, w) => {
  let reste = w.reduce((a, b) => a + b, 0)
  let p = 1
  for (const i of perm) { p *= w[i] / reste; reste -= w[i] }
  return p
}
const permsOf = (arr) => arr.length === 1 ? [[arr[0]]] :
  arr.flatMap((x, i) => permsOf([...arr.slice(0, i), ...arr.slice(i + 1)]).map((r) => [x, ...r]))

/* --- n = 5 : moteur vs énumération brute (pds monotone) --- */
const BETA = 1.6
const w5 = [0.9, 1.4, 1.9, 2.6, 3.3]          // monotone croissant
const partants5 = w5.map((x, i) => ({
  num: i + 1, nom: 'H' + (i + 1), musique: '1a2a3a', age: 2 + i,
}))
const mode5 = { KEYS: ['age'], universal: { age: 1 }, tables: {} }
const moteur5 = calculerMoteur({ partants: partants5, course: { discipline: 'PLAT', distance: 1600, nbPartants: 5 }, modele: mode5, beta: BETA, poids: 'empreinte' })
/* w moteur = exp(β·percentil(age)) = exp(β·i/4)  ;  comparé aux poids PL attendus */
const W5 = w5.reduce((a, b) => a + b, 0)
const wExp = w5.map((_, i) => Math.exp(BETA * i / 4))
const WExp = wExp.reduce((a, b) => a + b, 0)

/* vérification des poids eux-mêmes via l'énumération sur les w exponentiels */
const enum5 = { gagnant: [0, 0, 0, 0, 0], top2: {}, D: {}, union: {}, exact2: {}, A13: {}, A23: {} }
for (const perm of permsOf([0, 1, 2, 3, 4])) {
  const p = PL(perm, wExp)
  enum5.gagnant[perm[0]] += p
  const top2 = new Set([perm[0], perm[1]])
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) {
    const cle = a + '|' + b
    if (top2.has(a) && top2.has(b)) enum5.top2[cle] = (enum5.top2[cle] || 0) + p
  }
  // B (positions 1 et 3)
  const pri13 = new Set([perm[0], perm[2]])
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) {
    const cle = a + '|' + b
    if (pri13.has(a) && pri13.has(b)) enum5.A13[cle] = (enum5.A13[cle] || 0) + p
  }
  // C (positions 2 et 3)
  const pri23 = new Set([perm[1], perm[2]])
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) {
    const cle = a + '|' + b
    if (pri23.has(a) && pri23.has(b)) enum5.A23[cle] = (enum5.A23[cle] || 0) + p
  }
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) for (let c = b + 1; c < 5; c++) {
    const cle = a + '|' + b + '|' + c
    const pres = [perm[0], perm[1], perm[2]].filter((x) => x === a || x === b || x === c).length
    if (pres === 3) enum5.D[cle] = (enum5.D[cle] || 0) + p
    if (pres >= 2) enum5.union[cle] = (enum5.union[cle] || 0) + p
    if (pres === 2) enum5.exact2[cle] = (enum5.exact2[cle] || 0) + p
  }
}

check(proche(enum5.gagnant.reduce((a, b) => a + b, 0), 1, 1e-9), 'enum5 gagnant normalisé')

/* gagnant */
for (let i = 0; i < 5; i++) {
  const c = moteur5.chevaux[i]
  check(proche(c.p, enum5.gagnant[i], 1e-9), `moteur5 gagnant cheval ${i + 1}`, `${c.p} vs ${enum5.gagnant[i]}`)
}

/* couples : ORDER / NO-ORDER + B + C */
const coupleOf = (i, j) => moteur5.couples.find((c) => (c.ii === i && c.jj === j) || (c.ii === j && c.jj === i))
for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) {
  const c = coupleOf(i, j)
  const eIJ = pOrdre(wExp, WExp, i, j)
  const eJI = pOrdre(wExp, WExp, j, i)
  check(proche(c.pIJ, eIJ, 1e-12) && proche(c.pJI, eJI, 1e-12), `couple ${i}-${j} ORDER`)
  check(proche(c.p, eIJ + eJI, 1e-12), `couple ${i}-${j} NO-ORDER`)
  check(proche(c.p, enum5.top2[i + '|' + j] || 0, 1e-9), `couple ${i}-${j} = énumération`, `${c.p} vs ${enum5.top2[i + '|' + j] || 0}`)
  check(proche(c.p13, enum5.A13[i + '|' + j] || 0, 1e-9), `couple ${i}-${j} P1+P3`, `${c.p13} vs ${enum5.A13[i + '|' + j] || 0}`)
  check(proche(c.p23, enum5.A23[i + '|' + j] || 0, 1e-9), `couple ${i}-${j} P2+P3`, `${c.p23} vs ${enum5.A23[i + '|' + j] || 0}`)
}

/* trios */
let sommeD = 0
for (const t of moteur5.trios) {
  const key = [t.ii, t.jj, t.kk].sort((a, b) => a - b).join('|')
  sommeD += t.D
  check(proche(t.D, enum5.D[key] || 0, 1e-9), `trio ${key} D`, `${t.D} vs ${enum5.D[key] || 0}`)
  check(proche(t.unionBinaires, enum5.union[key] || 0, 1e-9), `trio ${key} union`, `${t.unionBinaires} vs ${enum5.union[key] || 0}`)
  check(proche(t.partiellement, enum5.exact2[key] || 0, 1e-9), `trio ${key} exactement2`, `${t.partiellement} vs ${enum5.exact2[key] || 0}`)
  const sommePerms = t.permutations.reduce((a, x) => a + x.p, 0)
  check(proche(sommePerms, t.D, 1e-9), `trio ${key} 6 permutations = D`, `${sommePerms} vs ${t.D}`)
  check(proche(t.A + t.B + t.C, 3 * t.D + t.partiellement, 1e-9), `trio ${key} identité A+B+C = exactement2 + 3D`)
  check(proche(t.A + t.B + t.C - 2 * t.D, enum5.union[key] || 0, 1e-9), `trio ${key} union = A+B+C−2D`)
}
check(proche(sommeD, 1, 1e-9), 'Σ D sur toutes les triades = 1', String(sommeD))
check(proche(moteur5.couples.reduce((a, c) => a + c.p, 0), 1, 1e-9), 'Σ couples = 1')
check(proche(moteur5.couples.reduce((a, c) => a + c.p13, 0), 1, 1e-9), 'Σ couples B = 1')
check(proche(moteur5.couples.reduce((a, c) => a + c.p23, 0), 1, 1e-9), 'Σ couples C = 1')
check(proche(moteur5.controle.sommeP, 1, 1e-9), 'Σ P gagnant = 1')

/* --- Couche 0 : états --- */
const nonPartuno = { num: 1, nom: 'NP', musique: '1a2a3a', age: 6, nonPartant: true }
const ca = calculerMoteur({ partants: [nonPartuno, { num: 2, nom: 'H', musique: '1a2a3a', age: 5 }, { num: 3, nom: 'H', musique: '1a2a3a', age: 7 }, { num: 4, nom: 'H', musique: '1a2a3a', age: 8 }, { num: 5, nom: 'H', musique: '1a2a3a', age: 6 }], course: { discipline: 'PLAT', distance: 1600, nbPartants: 5 }, modele: { KEYS: ['age'], universal: { age: 1 }, tables: {} }, beta: BETA, poids: 'empreinte' })
check(ca.course.exclusNonPartants === 1, 'non-partant exclu du peloton')
check(ca.couples.every((c) => c.i !== 1 && c.j !== 1), 'aucun couple avec le non-partant')
check(ca.chevaux.find((c) => c.num === 1).p === 0, 'non-partant : P = 0')
check(proche(ca.couples.reduce((a, c) => a + c.p, 0), 1, 1e-9), 'après exclusion, Σ couples = 1')

const mLOL = parseMusique('5a5aQa7a')
check(mLOL.length === 4, 'parseMusique : 4 courses lues', mLOL.length)
check(mLOL[2].place === null && !mLOL[2].positionne && mLOL[2].nonClasse && mLOL[2].code === 'Q', 'parseMusique : Qa → DISTANCE, non classé')
check(parseMusique('1a2mDh3s').length === 4, 'parseMusique : codes D/A/T/R/Q/J comptés')
check(PTS_PLACE(0) === 0, 'PTS_PLACE(0) = 0')
check(PTS_PLACE(1) === 10 && PTS_PLACE(3) === 6 && PTS_PLACE(5) === 3, 'PTS_PLACE : barème')
check(etatPartant({ nonPartant: true }) === ETAT.NON_PARTANT, 'etatPartant : non-partant')
check(etatPartant({ statut: 'DISQ', musique: '1a2a3a', age: 6 }) === ETAT.DISQUALIFIE, 'etatPartant : DISQ')
check(etatPartant({ rang: 4, musique: '1a2a3a', age: 6 }) === ETAT.PLACE, 'etatPartant : rang ≥ 1 → PLACE')
check(etatPartant({ rang: 0, musique: '1a2a3a', age: 6 }) === ETAT.NON_PLACE, 'etatPartant : rang 0 → NON_PLACE (jamais disqualifié par défaut)')
check(etatPartant({ nonPartant: 'false', musique: '1a2a3a', age: 6 }) === ETAT.PLACE, 'etatPartant : nonPartant textuel "false" → PAS non-partant')
check(etatPartant({ nonPartant: 'true', musique: '1a2a3a', age: 6 }) === ETAT.NON_PARTANT, 'etatPartant : nonPartant textuel "true" → non-partant')
check(etatPartant({ num: 1 }) === ETAT.ABSENT, 'etatPartant : rien → ABSENT')
check(admissible({ num: 1, musique: '1a2a3a', age: 6 }), 'admissible : a des données')
check(!admissible({ nonPartant: true }), 'non admissible : non-partant')

/* --- mécanique --- */
check(moteur5.couples.length === 10, 'n=5 : C(5,2) = 10 couples', moteur5.couples.length)
check(moteur5.trios.length === 10, 'n=5 : C(5,3) = 10 triades', moteur5.trios.length)
const t0 = moteur5.trios[0]
check(t0.permutations.length === 6, 'triade : 6 permutations ORDER')
check(proche(t0.permutations.reduce((a, x) => a + x.p, 0), t0.D, 1e-9), 'triade : somme permutations = D')
check(t0.partiellement >= 0 && t0.unionBinaires >= t0.D, 'partiellement ≥ 0, union ≥ D')
let a0 = true
for (const c of moteur5.couples) if (!(c.delta === 0)) a0 = false
check(a0, 'delta actif nul sur toutes les paires')
let threw = false
try { calculerMoteur({ partants: partants5, course: {}, modele: mode5, delta: 0.2 }) } catch { threw = true }
check(threw, 'delta ≠ 0 refusé')

/* --- effectifs --- */
console.log('')
console.log('  tests passés : ' + ok)
if (echecs.length) {
  console.log('  ÉCHECS :')
  for (const e of echecs) console.log('   ✗ ' + e)
  process.exit(1)
}
console.log('  aucun échec')
console.log('')
process.exit(0)
