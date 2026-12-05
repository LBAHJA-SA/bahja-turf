/**
 * BAHJA SPOT ENGINE — 4. SPOT STAKES
 * =============================================================================
 * Le seul moteur dont la donnée est COMPLÈTE (audit 01/12/2026) :
 *   SIMPLE_GAGNANT et SIMPLE_PLACE renvoient tous les partants.
 *
 * Il ne dit pas qui gagne : il dit OÙ EST L'ARGENT.
 *   share   : part de la masse d'un cheval dans son type de pari
 *   div     : écart gagnant − placé (argent qui croit au succès)
 *   drift   : cote fermeture / cote ouverture (argent qui arrive tard)
 *   rank    : rang de masse dans le type
 *
 * Aucun de ces chiffres n'est un pronostic : ils sont normalisés par le moteur
 * (spot-engine.js) avec les autres signaux.
 */

import { prepareSnapshot } from './spot-normalizer.js'

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0)
const std = (a) => {
  if (a.length < 2) return 0
  const m = mean(a)
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length)
}

export function spotStakes(snapshot) {
  snapshot = prepareSnapshot(snapshot)
  const horses = (snapshot.horses || []).filter((h) => h.statut === 'PARTANT')
  if (!horses.length) return { available: false, horses: [] }

  const shares = horses.map((h) => h.share_gagnant || 0)
  const places = horses.map((h) => h.share_place || 0)
  const divs = horses.map((h) => (h.share_gagnant || 0) - (h.share_place || 0))
  const drifts = horses.map((h) => (h.drift == null ? 1 : h.drift))

  const mS = mean(shares); const sdS = std(shares) || 1
  const mP = mean(places); const sdP = std(places) || 1
  const mD = mean(divs); const sdD = std(divs) || 1
  // drift : une cote qui BAISSE (drift < 1) = argent qui arrive -> signal positif
  const mR = mean(drifts); const sdR = std(drifts) || 1

  const rows = horses.map((h) => {
    const share = h.share_gagnant || 0
    const place = h.share_place || 0
    const div = share - place
    const drift = h.drift == null ? mR : h.drift
    return {
      num: h.num,
      name: h.name,
      share: Number(share.toFixed(6)),
      share_place: Number(place.toFixed(6)),
      div: Number(div.toFixed(6)),
      drift: Number(drift.toFixed(4)),
      rank_gagnant: h.rank_gagnant ?? null,
      rank_place: h.rank_place ?? null,
      z_share: Number(((share - mS) / sdS).toFixed(3)),
      z_place: Number(((place - mP) / sdP).toFixed(3)),
      z_div: Number(((div - mD) / sdD).toFixed(3)),
      z_drift: Number(((mR - drift) / sdR).toFixed(3)), // inversé : cote qui baisse = +
    }
  })

  const complete = !!snapshot.bet_types?.SIMPLE_GAGNANT?.complete
  return {
    available: rows.length > 0,
    complete,
    source: 'SIMPLE_GAGNANT / SIMPLE_PLACE',
    horses: rows.sort((a, b) => b.share - a.share),
    structure: {
      leader_gap: rows.length >= 2
        ? Number((rows[0].share - rows[1].share).toFixed(6)) : null,
      top3_share: Number(rows.slice(0, 3).reduce((s, r) => s + r.share, 0).toFixed(6)),
      concentration: Number(rows.slice(0, 3).reduce((s, r) => s + r.share, 0).toFixed(6)),
      spread: Number((rows[0].share - rows[rows.length - 1].share).toFixed(6)),
    },
  }
}
