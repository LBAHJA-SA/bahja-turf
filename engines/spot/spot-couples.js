/**
 * BAHJA SPOT ENGINE — 5. SPOT COUPLES
 * =============================================================================
 * ⚠️ CONTRAINTE MESURÉE (audit 01/12/2026) : /combinaisons ne renvoie que
 * **12 combinaisons** par type de pari, les plus lourdement jouées.
 * Sur un champ de 15 partants, C(15,2) = 105 paires : on voit 12 paires (11 %).
 *
 * CONSÉQUENCE MATHÉMATIQUE, qu'on ne masque pas :
 *   P(A ∩ B) mesuré sur les 12 paires visibles est BIAISÉ VERS LE HAUT
 *   (les paires très jouées sont sur-représentées). Un Lift calculé ainsi
 *   n'est PAS le Lift du marché complet.
 *
 * On le calcule donc avec `biased: true`, `coverage` affiché, et on n'utilise
 * le signal qu'en RANG RELATIF (« ce cheval est-il présent dans les paires les
 * plus jouées ? »), jamais comme probabilité.
 */

import { prepareSnapshot, normalizeCombos, comboPresence } from './spot-normalizer.js'

export function spotCouples(snapshot) {
  snapshot = prepareSnapshot(snapshot)
  const bloc = normalizeCombos(snapshot, 'COUPLE_GAGNANT')
  const place = normalizeCombos(snapshot, 'COUPLE_PLACE')
  const horses = (snapshot.horses || []).filter((h) => h.statut === 'PARTANT')
  const byNum = new Map(horses.map((h) => [h.num, h]))

  if (!bloc.available) {
    return {
      available: false,
      reason: 'aucune combinaison COUPLE_GAGNANT dans le snapshot',
      combos: [], horses: [],
    }
  }

  const total = bloc.total || 1
  const coverage = bloc.expected ? bloc.returned / bloc.expected : null

  // Lift borné : P(A) et P(B) viennent des masses Simple (complètes), P(A∩B)
  // des 12 paires visibles (partielles). On marque le biais explicitement.
  const combos = bloc.combos.map((c) => {
    const [a, b] = c.nums
    const ha = byNum.get(a)
    const hb = byNum.get(b)
    const pa = ha?.share_gagnant || 0
    const pb = hb?.share_gagnant || 0
    const pab = c.share
    const lift = pa > 0 && pb > 0 ? pab / (pa * pb) : null
    return {
      nums: c.nums,
      share: Number(pab.toFixed(8)),
      enjeu: c.enjeu,
      rang: c.rang,
      lift: lift == null ? null : Number(lift.toFixed(4)),
      lift_biased: true,
      observed_in_top: c.rang <= bloc.returned,
    }
  })

  const presenceG = comboPresence(bloc)

  // score par cheval : part de la masse visible des paires qui le contiennent
  const rows = horses.map((h) => {
    const inG = presenceG.get(h.num) || { stake: 0, count: 0 }
    const inP = comboPresence(place).get(h.num) || { stake: 0, count: 0 }
    return {
      num: h.num,
      name: h.name,
      pair_share: Number(inG.stake.toFixed(8)),
      pair_count: inG.count,
      pair_share_place: Number(inP.stake.toFixed(8)),
      in_visible_pairs: inG.count,
      // « présence structurelle » : nb de paires visibles / total visible
      presence: bloc.returned ? Number((inG.count / bloc.returned).toFixed(3)) : 0,
    }
  })

  const maxPair = Math.max(...rows.map((r) => r.pair_share), 1e-9)
  for (const r of rows) r.pair_score = Number(((r.pair_share / maxPair) * 100).toFixed(2))

  return {
    available: true,
    k: 2,
    total,
    returned: bloc.returned,
    expected: bloc.expected,
    complete: bloc.complete,
    truncated: bloc.truncated,
    coverage: coverage == null ? null : Number(coverage.toFixed(3)),
    biased: !bloc.complete,
    warning: bloc.complete ? null
      : `Seules ${bloc.returned}/${bloc.expected} paires sont publiées : `
        + 'le Lift est biaisé vers le haut et ne vaut que comme rang relatif.',
    combos: combos.sort((a, b) => a.rang - b.rang),
    horses: rows.sort((a, b) => b.pair_score - a.pair_score),
  }
}
