/**
 * BAHJA SPOT ENGINE — 6. SPOT TRIOS
 * =============================================================================
 * Même contrainte que les couples (12 trios publiés au maximum), même règle :
 *   - Trio sans ordre (TIERCE/TRIO liste des combinaisons triées par numéro)
 *   - Ordre des positions : NON disponible dans /combinaisons (l'API donne des
 *     ensembles, pas des permutations). On ne l'invente pas.
 *
 * Donc : on mesure la STRUCTURE (quels chevaux sont associés dans les trios les
 * plus joués), jamais la probabilité réelle d'un trio exact.
 */
import { prepareSnapshot, normalizeCombos, comboPresence } from './spot-normalizer.js'

const forType = (snapshot) => {
  const trio = normalizeCombos(snapshot, 'TRIO')
  if (trio.available) return { bloc: trio, type: 'TRIO' }
  return { bloc: normalizeCombos(snapshot, 'TIERCE'), type: 'TIERCE' }
}

export function spotTrios(snapshot) {
  snapshot = prepareSnapshot(snapshot)
  const { bloc, type } = forType(snapshot)
  const orderedBloc = normalizeCombos(snapshot, 'TRIO_ORDRE')
  const orderedAvailable = !!orderedBloc.available
  const horses = (snapshot.horses || []).filter((h) => h.statut === 'PARTANT')
  if (!bloc.available) {
    return {
      available: false,
      reason: 'aucun TRIO/TIERCE dans le snapshot',
      combos: [], horses: [],
    }
  }

  const presence = comboPresence(bloc)
  const coverage = bloc.expected ? bloc.returned / bloc.expected : null

  const combos = bloc.combos.map((c) => ({
    nums: c.nums,
    share: Number(c.share.toFixed(8)),
    enjeu: c.enjeu,
    rang: c.rang,
    ordered: false,
    ordered_available: false,
  }))

  const rows = horses.map((h) => {
    const p = presence.get(h.num) || { stake: 0, count: 0 }
    return {
      num: h.num,
      name: h.name,
      trio_share: Number(p.stake.toFixed(8)),
      trio_count: p.count,
      presence: bloc.returned ? Number((p.count / bloc.returned).toFixed(3)) : 0,
    }
  })
  const maxTrio = Math.max(...rows.map((r) => r.trio_share), 1e-9)
  for (const r of rows) r.trio_score = Number(((r.trio_share / maxTrio) * 100).toFixed(2))

  return {
    available: true,
    type,
    k: 3,
    total: bloc.total,
    returned: bloc.returned,
    expected: bloc.expected,
    complete: bloc.complete,
    truncated: bloc.truncated,
    coverage: coverage == null ? null : Number(coverage.toFixed(3)),
    biased: !bloc.complete,
    ordered_available: orderedAvailable,
    ordered: orderedAvailable
      ? {
        type: 'TRIO_ORDRE',
        returned: orderedBloc.returned,
        expected: orderedBloc.expected,
        complete: orderedBloc.complete,
        coverage: orderedBloc.expected
          ? Number((orderedBloc.returned / orderedBloc.expected).toFixed(3)) : null,
        combos: orderedBloc.combos.map((c) => ({
          nums: c.nums_raw || c.nums,
          enjeu: c.enjeu,
          rang: c.rang,
          share: Number(c.share.toFixed(8)),
        })),
        warning: orderedBloc.complete ? null
          : `${orderedBloc.returned}/${orderedBloc.expected} permutations publiées : `
            + 'la structure ordonnée est un échantillon du haut de masse.',
      }
      : null,
    warning: bloc.complete ? null
      : `Seules ${bloc.returned}/${bloc.expected} combinaisons sont publiées. `
        + 'Le signal vaut comme rang relatif, pas comme probabilité.',
    combos: combos.sort((a, b) => a.rang - b.rang),
    horses: rows.sort((a, b) => b.trio_score - a.trio_score),
  }
}
