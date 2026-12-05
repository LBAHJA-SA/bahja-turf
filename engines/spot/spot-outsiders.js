/**
 * BAHJA SPOT ENGINE — 7. SPOT OUTSIDERS
 * =============================================================================
 * Objectif : trouver les chevaux PEU JOUÉS que le marché associe pourtant aux
 * chevaux très joués. Ce n'est pas « prendre le moins cher » : c'est mesurer
 * la contradiction entre masse individuelle et présence structurelle.
 *
 * Quatre familles de signaux, gardées SÉPARÉES (jamais fusionnées en un score
 * unique ici — la fusion se fait dans spot-engine.js, et seulement si V4 gagne) :
 *   1. low_stake        : part d'enjeu dans la moitié basse
 *   2. structure_support: apparaît dans des paires/trios contenant un top-3 masse
 *   3. late_money       : la cote s'est resserrée (drift < 0.85)
 *   4. place_tilt       : masse placé > masse gagnant (jugé « placé » par le marché)
 */

export function spotOutsiders(snapshot, stakes, couples, trios) {
  const horses = (stakes?.horses || [])
  if (!horses.length) return { available: false, horses: [] }

  const shares = horses.map((h) => h.share).sort((a, b) => a - b)
  const median = shares.length
    ? (shares.length % 2
      ? shares[(shares.length - 1) / 2]
      : (shares[shares.length / 2 - 1] + shares[shares.length / 2]) / 2)
    : 0

  const top3 = new Set(horses.slice(0, 3).map((h) => h.num))
  const pairByNum = new Map((couples?.horses || []).map((h) => [h.num, h]))
  const trioByNum = new Map((trios?.horses || []).map((h) => [h.num, h]))

  const rows = horses.map((h) => {
    const lowStake = h.share < median
    const pc = pairByNum.get(h.num)
    const tc = trioByNum.get(h.num)

    // association avec un top-3 masse : on compte les combinaisons visibles
    // qui contiennent ce cheval ET un cheval du top-3
    const partnersTop = new Set()
    for (const c of couples?.combos || []) {
      if (!c.nums.includes(h.num)) continue
      for (const n of c.nums) if (n !== h.num && top3.has(n)) partnersTop.add(n)
    }
    for (const c of trios?.combos || []) {
      if (!c.nums.includes(h.num)) continue
      for (const n of c.nums) if (n !== h.num && top3.has(n)) partnersTop.add(n)
    }

    const lateMoney = h.drift != null && h.drift < 0.85
    const placeTilt = h.share_place > h.share_gagnant

    const reasons = []
    if (lowStake) reasons.push('LOW_STAKE')
    if (partnersTop.size > 0) reasons.push('STRUCTURE_SUPPORT')
    if (lateMoney) reasons.push('LATE_MONEY')
    if (placeTilt) reasons.push('PLACE_TILT')

    // Score : on ne récompense l'outsider que s'il est peu joué ET soutenu
    // structurellement ou par l'argent tardif. Le simple "peu joué" = 0.
    let score = 0
    if (lowStake) {
      score += 1.0 * (1 - h.share / (median || 1)) // profondeur de la sous-masse
      score += 0.8 * Math.min(3, partnersTop.size) / 3
      score += lateMoney ? 0.6 : 0
      score += placeTilt ? 0.2 : 0
    }
    return {
      num: h.num,
      name: h.name,
      share: h.share,
      drift: h.drift,
      pair_presence: pc?.presence ?? 0,
      trio_presence: tc?.presence ?? 0,
      partners_top3: [...partnersTop],
      reasons,
      score: Number(score.toFixed(3)),
      is_outsider: lowStake && (partnersTop.size > 0 || lateMoney),
    }
  })

  return {
    available: true,
    median_share: Number(median.toFixed(6)),
    definition:
      "peu joué (sous la médiane) ET (associé à un top-3 masse OU argent tardif)",
    horses: rows.sort((a, b) => b.score - a.score),
    recovered: rows.filter((r) => r.is_outsider).map((r) => r.num),
  }
}
