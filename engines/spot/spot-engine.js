/**
 * BAHJA SPOT ENGINE — 9. ORCHESTRATEUR V1 → V4
 * =============================================================================
 * Quatre versions, quatre jeux d'entrées, AUCUN mélange :
 *
 *   SPOT-V1  PROXY_ENJEUX                    (la popularité n'existe pas : proxy)
 *   SPOT-V2  + placé, divergence, dérive      (l'argent vu sous 3 angles)
 *   SPOT-V3  + structure couples/trios         (ce que le marché associe)
 *   SPOT-V4  + outsiders                       (les peu joués soutenus)
 *
 * Les poids sont ESTIMÉS sur la moitié d'entraînement et FIGÉS avant de noter
 * la moitié de test. Aucune information de résultat n'entre dans les features.
 */
import { spotStakes } from './spot-stakes.js'
import { spotCouples } from './spot-couples.js'
import { spotTrios } from './spot-trios.js'
import { spotOutsiders } from './spot-outsiders.js'
import { spotGenerator } from './spot-generator.js'
import { prepareSnapshot } from './spot-normalizer.js'

export const VERSIONS = {
  'SPOT-V1': ['share', 'z_share'],
  'SPOT-V2': ['share', 'z_share', 'z_place', 'z_div', 'z_drift'],
  'SPOT-V3': ['share', 'z_share', 'z_place', 'z_div', 'z_drift', 'pair', 'trio'],
  'SPOT-V4': ['share', 'z_share', 'z_place', 'z_div', 'z_drift', 'pair', 'trio', 'outsider'],
}

/* --------------------------------------------------------------- features */
const FEATURE_CACHE = new WeakMap()

export function buildFeatures(snapshot) {
  const snap = prepareSnapshot(snapshot)
  const cached = FEATURE_CACHE.get(snap)
  if (cached) return cached
  const stakes = spotStakes(snap)
  const couples = spotCouples(snap)
  const trios = spotTrios(snap)
  const outsiders = spotOutsiders(snap, stakes, couples, trios)

  const pairBy = new Map((couples.horses || []).map((h) => [h.num, h]))
  const trioBy = new Map((trios.horses || []).map((h) => [h.num, h]))
  const outBy = new Map((outsiders.horses || []).map((h) => [h.num, h]))

  const horses = stakes.horses.map((h) => {
    const pc = pairBy.get(h.num)
    const tc = trioBy.get(h.num)
    const oc = outBy.get(h.num)
    return {
      num: h.num,
      name: h.name,
      share: h.share,
      z_share: h.z_share,
      z_place: h.z_place,
      z_div: h.z_div,
      z_drift: h.z_drift,
      pair: (pc?.pair_score ?? 0) / 100,
      trio: (tc?.trio_score ?? 0) / 100,
      outsider: oc?.is_outsider ? Math.min(1, oc.score) : 0,
      outsider_reasons: oc?.reasons || [],
      cote: (snap.horses || []).find((x) => x.num === h.num)?.cote ?? null,
    }
  })

  const feats = { stakes, couples, trios, outsiders, horses }
  FEATURE_CACHE.set(snap, feats)
  return feats
}

const dot = (row, weights) => {
  let s = 0
  for (const [key, w] of Object.entries(weights)) s += (row[key] || 0) * w
  return s
}

/** Classement SPOT pour une version et un jeu de poids figés. */
export function rankRace(snapshot, version, weights) {
  const feats = buildFeatures(snapshot)
  const keys = VERSIONS[version]
  const w = weights || Object.fromEntries(keys.map((k) => [k, 1]))
  const ranked = feats.horses
    .map((h) => ({ ...h, spot_score: Number(dot(h, w).toFixed(6)) }))
    .sort((a, b) => b.spot_score - a.spot_score)
  return { ...feats, ranked }
}

/** Baseline marché : classement à la cote d'ouverture (aucune algorithme). */
export function rankMarket(snapshot) {
  return (prepareSnapshot(snapshot).horses || [])
    .filter((h) => h.statut === 'PARTANT' && h.cote != null)
    .sort((a, b) => a.cote - b.cote)
    .map((h) => ({ num: h.num, name: h.name, cote: h.cote }))
}

/* ---------------------------------------------------------------- métriques */
export function metrics(races, rankFn, { outsiders = true } = {}) {
  const m = {
    n: 0, winner: 0, p1p2: 0, p1p3: 0, p2p3: 0,
    complete3: 0, top5: 0, fiveOfFive: 0, outsiderHits: 0, outsiderReal: 0, outsiderChance: 0,
  }
  for (const race of races) {
    const result = race.result || []
    if (result.length < 3) continue
    const ranked = rankFn(race)
    if (!ranked.length) continue
    m.n += 1
    const pick = ranked.map((r) => r.num)
    const top3 = new Set(result.slice(0, 3))
    const top5 = new Set(result.slice(0, 5))

    if (pick[0] === result[0]) m.winner += 1
    if (top3.has(pick[0]) && top3.has(pick[1])) m.p1p2 += 1
    if (top3.has(pick[0]) && top3.has(pick[2])) m.p1p3 += 1
    if (top3.has(pick[1]) && top3.has(pick[2])) m.p2p3 += 1
    if (pick.slice(0, 3).every((n) => top3.has(n))) m.complete3 += 1
    m.top5 += pick.slice(0, 5).filter((n) => top5.has(n)).length / 5
    if (pick.slice(0, 5).every((n) => top5.has(n))) m.fiveOfFive += 1

    const flagged = outsiders ? new Set((race.spotOutsiders || [])) : new Set()
    const nPart = race.partants
      || (race.horses || []).filter((h) => h.statut === 'PARTANT').length
      || 0
    for (const n of flagged) {
      m.outsiderReal += 1
      // taux attendu au hasard : un cheval quelconque fait partie du top-3
      // avec une probabilité 3 / nb de partants
      m.outsiderChance += nPart ? Math.min(3, nPart) / nPart : 0
      if (top3.has(n)) m.outsiderHits += 1
    }
  }
  const r = (x) => (m.n ? Number((x / m.n).toFixed(4)) : null)
  return {
    races: m.n,
    winner: r(m.winner),
    p1p2: r(m.p1p2),
    p1p3: r(m.p1p3),
    p2p3: r(m.p2p3),
    completeTop3: r(m.complete3),
    top5Coverage: r(m.top5),
    fiveOfFive: r(m.fiveOfFive),
    outsiderRecovery: m.outsiderReal
      ? Number((m.outsiderHits / m.outsiderReal).toFixed(4)) : null,
    outsiderChanceRate: m.outsiderReal
      ? Number((m.outsiderChance / m.outsiderReal).toFixed(4)) : null,
    outsiderLift: m.outsiderReal && m.outsiderChance
      ? Number(((m.outsiderHits / m.outsiderReal) / (m.outsiderChance / m.outsiderReal)).toFixed(3))
      : null,
    outsiderFlags: m.outsiderReal,
  }
}

/* ------------------------------------------------------------ estimation */
const mulberry32 = (seed) => () => {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * Estime les poids sur un jeu d'entraînement par recherche aléatoire à graine
 * fixe. Critère : winner + completeTop3 + 0.5 * couverture top5.
 * Les poids sont ensuite FIGÉS (aucun ajustement sur le test).
 */
export function fitWeights(trainRaces, version, { iterations = 400, seed = 20261201 } = {}) {
  const keys = VERSIONS[version]
  const rnd = mulberry32(seed)
  const score = (w) => {
    const m = metrics(trainRaces, (race) => rankRace(race, version, w).ranked, { outsiders: false })
    if (!m.races) return -1
    return (m.winner || 0) + (m.completeTop3 || 0) + 0.5 * (m.top5Coverage || 0)
  }
  let best = Object.fromEntries(keys.map((k) => [k, 1]))
  best = Object.fromEntries(keys.map((k) => [k, k === 'share' ? 0 : 1]))
  let bestScore = score(best)
  for (let i = 0; i < iterations; i += 1) {
    const cand = {}
    for (const k of keys) cand[k] = k === 'share' ? 0 : Number((rnd() * 2 - 1).toFixed(3))
    const s = score(cand)
    if (s > bestScore) { bestScore = s; best = cand }
  }
  return { weights: best, trainScore: Number(bestScore.toFixed(4)), frozen: true }
}

/** Applique toutes les versions à un jeu de courses (pour comparaison). */
export function runAll(races, weightsByVersion = {}) {
  const out = {}
  for (const v of Object.keys(VERSIONS)) {
    const w = weightsByVersion[v]
    out[v] = metrics(races, (race) => rankRace(race, v, w).ranked, { outsiders: v === 'SPOT-V4' })
  }
  out.MARKET_BASELINE = metrics(races, (race) => rankMarket(race), { outsiders: false })
  return out
}

export function ticketsFor(snapshot, version, weights) {
  const r = rankRace(snapshot, version, weights)
  return spotGenerator(r.ranked.map((x) => ({ num: x.num, score: x.spot_score })))
}
