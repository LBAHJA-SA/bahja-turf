/**
 * BAHJA SPOT ENGINE — 3. SPOT POPULARITY
 * =============================================================================
 * ⚠️ RÉSULTAT D'AUDIT (01/12/2026) : l'API PMU ne publie PAS le nombre de paris
 * (tickets) par cheval. Elle publie des ENJEUX (masse d'argent).
 *
 * La règle du projet est explicite : « si PMU ne fournit pas le nombre de choix
 * brut, on ne l'appelle pas Popularity, on garde la part d'argent comme variable
 * indépendante ». Ce module applique la règle à la lettre :
 *
 *   available = false   -> aucune population de tickets n'est inventée.
 *   proxy               -> disponible UNIQUEMENT sur demande explicite
 *                          (`allowProxy: true`) et TOUJOURS étiqueté
 *                          "PROXY_ENJEUX", jamais "popularité".
 */
import { prepareSnapshot } from './spot-normalizer.js'

export const POPULARITY_STATUS = {
  available: false,
  source: 'PMU /combinaisons + /participants',
  reason:
    "L'API PMU n'expose pas le nombre de paris (tickets). Seule la masse "
    + "d'enjeux est disponible. La popularité au sens strict (nombre de "
    + "joueurs) est donc INDISPONIBLE et n'est pas simulée.",
  consequence:
    "SPOT-V1 est évalué sur la part d'enjeux (PROXY_ENJEUX), pas sur la "
    + "popularité. Les résultats V1 mesurent donc un proxy, et sont libellés "
    + "comme tels partout.",
}

/**
 * Renvoie la part d'enjeux comme proxy ordonné.
 * @param {object} snapshot snapshot normalisé
 * @param {object} opts { allowProxy } — false par défaut
 */
export function spotPopularity(snapshot, { allowProxy = false } = {}) {
  if (!allowProxy) {
    return {
      ...POPULARITY_STATUS,
      horses: [],
      note: "Appeler avec { allowProxy: true } pour obtenir le proxy d'enjeux.",
    }
  }
  snapshot = prepareSnapshot(snapshot)
  const horses = (snapshot.horses || [])
    .filter((h) => h.statut === 'PARTANT')
    .map((h) => ({
      num: h.num,
      share: h.share_gagnant || 0,
      rank: h.rank_gagnant ?? null,
    }))
    .sort((a, b) => b.share - a.share)

  const total = horses.reduce((s, h) => s + h.share, 0) || 1
  return {
    available: false,
    proxy: 'PROXY_ENJEUX',
    source: POPULARITY_STATUS.source,
    reason: POPULARITY_STATUS.reason,
    horses: horses.map((h) => ({ ...h, proxy_share: Number((h.share / total).toFixed(6)) })),
    structure: {
      leader_gap: horses.length >= 2 ? Number((horses[0].share - horses[1].share).toFixed(6)) : null,
      top3_share: Number(horses.slice(0, 3).reduce((s, h) => s + h.share, 0).toFixed(6)),
    },
  }
}
