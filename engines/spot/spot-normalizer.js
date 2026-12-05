/**
 * BAHJA SPOT ENGINE — 2. NORMALIZER
 * =============================================================================
 * Transforme un snapshot brut en tableaux prêts pour les moteurs :
 *   - perHorse  : une ligne par cheval, avec la part d'enjeu DANS CHAQUE TYPE
 *   - pairs/trios : combinaisons visibles, avec rang et part
 *
 * Point capital : on ne mélange JAMAIS les types de pari. Un cheval peut être
 * très joué en Simple Gagnant et peu joué en Couplé — c'est précisément ce que
 * SPOT doit mesurer.
 */

const sum = (arr) => arr.reduce((s, x) => s + (Number(x) || 0), 0)

export function normalizeHorses(snapshot, { partantsOnly = true } = {}) {
  const horses = (snapshot.horses || [])
    .filter((h) => (partantsOnly ? h.statut === 'PARTANT' : true))
    .map((h) => ({ ...h }))

  const types = snapshot.bet_types || {}
  const simpleG = types.SIMPLE_GAGNANT
  const simpleP = types.SIMPLE_PLACE

  const totalG = simpleG?.total || sum((simpleG?.combos || []).map((c) => c.enjeu))
  const totalP = simpleP?.total || sum((simpleP?.combos || []).map((c) => c.enjeu))

  const stakeG = new Map((simpleG?.combos || []).map((c) => [c.nums[0], c.enjeu]))
  const stakeP = new Map((simpleP?.combos || []).map((c) => [c.nums[0], c.enjeu]))

  const rows = horses.map((h) => {
    const g = stakeG.get(h.num) || 0
    const p = stakeP.get(h.num) || 0
    return {
      ...h,
      stake_gagnant: g,
      stake_place: p,
      share_gagnant: totalG ? g / totalG : 0,
      share_place: totalP ? p / totalP : 0,
    }
  })

  // rangs (1 = le plus joué) dans chaque type, uniquement sur les partants
  const rankBy = (key) => {
    const order = [...rows].sort((a, b) => b[key] - a[key])
    const m = new Map()
    order.forEach((r, i) => m.set(r.num, i + 1))
    return m
  }
  const rankG = rankBy('stake_gagnant')
  const rankP = rankBy('stake_place')

  return rows
    .map((r) => ({
      ...r,
      rank_gagnant: rankG.get(r.num) ?? null,
      rank_place: rankP.get(r.num) ?? null,
      // dérive de cote (ouverture -> fermeture), indépendante des enjeux
      drift: r.cote && r.cote_ref ? Number((r.cote / r.cote_ref).toFixed(4)) : null,
    }))
    .sort((a, b) => b.share_gagnant - a.share_gagnant)
}

/** Combinaisons d'un type de pari, normalisées (part + rang + couverture). */
export function normalizeCombos(snapshot, type) {
  const bloc = snapshot.bet_types?.[type]
  if (!bloc) return { type, available: false, combos: [], total: 0 }
  const total = bloc.total || sum(bloc.combos.map((c) => c.enjeu))
  return {
    type,
    available: !!bloc.combos.length,
    k: bloc.k,
    total,
    returned: bloc.returned,
    expected: bloc.expected,
    complete: !!bloc.complete,
    truncated: !!bloc.truncated,
    combos: bloc.combos.map((c) => ({
      ...c,
      share: total ? c.enjeu / total : 0,
    })),
  }
}

/** Table "cheval -> présence dans les combinaisons visibles" (top-12 seulement). */
export function comboPresence(bloc) {
  const map = new Map()
  for (const c of bloc.combos || []) {
    for (const num of c.nums) {
      const cur = map.get(num) || { stake: 0, count: 0, shares: [] }
      cur.stake += c.share
      cur.count += 1
      cur.shares.push(c.share)
      map.set(num, cur)
    }
  }
  return map
}

/**
 * Prépare un snapshot pour les moteurs : les parts (share_*), les rangs et la
 * dérive sont CALCULÉS ici, ils ne sont pas stockés dans le .jsonl (qui garde
 * les enjeux bruts). Le cache est porté par le snapshot d'origine.
 */
const PREPARED = new WeakMap()

export function prepareSnapshot(snapshot) {
  if (!snapshot) return snapshot
  const cached = PREPARED.get(snapshot)
  if (cached) return cached
  const prepared = { ...snapshot, horses: normalizeHorses(snapshot) }
  PREPARED.set(snapshot, prepared)
  PREPARED.set(prepared, prepared)
  return prepared
}

export function snapshotShape(snapshot) {
  const types = snapshot.bet_types || {}
  const partants = (snapshot.horses || []).filter((h) => h.statut === 'PARTANT')
  const n = partants.length
  const out = {}
  for (const [type, bloc] of Object.entries(types)) {
    out[type] = {
      k: bloc.k,
      partants: n,
      returned: bloc.returned,
      expected: bloc.expected,
      complete: bloc.complete,
      truncated: bloc.truncated,
      ratio: bloc.expected ? Number((bloc.returned / bloc.expected).toFixed(3)) : null,
    }
  }
  return out
}
