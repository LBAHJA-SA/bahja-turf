/**
 * BAHJA SPOT ENGINE — 8. SPOT GENERATOR
 * =============================================================================
 * Traduit un classement SPOT en tickets par type de pari, avec une règle
 * explicite : le générateur ne réutilise PAS les combinaisons du marché — il
 * les reconstruit à partir du classement. Les combinaisons du marché servent
 * de SIGNAL, jamais de ticket à copier (sinon on parie ce que tout le monde a
 * déjà joué, et le rapport s'effondre).
 */

const pairs = (nums) => {
  const out = []
  for (let i = 0; i < nums.length; i += 1) {
    for (let j = i + 1; j < nums.length; j += 1) out.push([nums[i], nums[j]])
  }
  return out
}

const trios = (nums) => {
  const out = []
  for (let i = 0; i < nums.length; i += 1) {
    for (let j = i + 1; j < nums.length; j += 1) {
      for (let k = j + 1; k < nums.length; k += 1) out.push([nums[i], nums[j], nums[k]])
    }
  }
  return out
}

/**
 * @param {Array} ranking classement SPOT (du plus fort au plus faible)
 * @param {object} opts { coupleSize, trioSize, pool }
 */
export function spotGenerator(ranking, { coupleSize = 5, trioSize = 8, pool = 8 } = {}) {
  const nums = ranking.map((r) => (typeof r === 'number' ? r : r.num))
  const ranked = ranking.map((r) => (typeof r === 'number' ? { num: r } : r))
  const head = nums.slice(0, pool)

  // les combinaisons les plus hautes sont celles qui prennent le plus de
  // chevaux du haut du classement ; on ordonne par somme des rangs inversés
  const weight = new Map(ranked.map((r, i) => [r.num, 1 / (i + 1)]))

  const scoreOf = (combo) => combo.reduce((s, n) => s + (weight.get(n) || 0), 0)

  const coupleTicket = pairs(head)
    .map((c) => ({ nums: c, score: Number(scoreOf(c).toFixed(4)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, coupleSize)

  const trioTicket = trios(head)
    .map((c) => ({ nums: c, score: Number(scoreOf(c).toFixed(4)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, trioSize)

  return {
    winner: nums[0] ?? null,
    top3: nums.slice(0, 3),
    top5: nums.slice(0, 5),
    couple: {
      size: coupleTicket.length,
      pairs: coupleTicket,
      couples: coupleTicket.map((c) => c.nums),
      rule: 'combinaisons reconstruites depuis le classement SPOT, pool '
        + `${Math.min(pool, nums.length)}, ordonnées par somme des rangs inverses`,
    },
    trio: {
      size: trioTicket.length,
      combos: trioTicket.map((c) => c.nums),
      rule: 'même règle que le couple, appliquée aux trios non ordonnés',
    },
    ordered_trio: nums.slice(0, 3),
  }
}
