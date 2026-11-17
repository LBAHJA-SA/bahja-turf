/* =============================================================================
 *  src/lib/moteur-couple.js — LE MOTEUR COUPLE / TRIO (marché seul)
 *
 *  Décision du 04/11/2026 (utilisateur) : le moteur précédent (« empreinte »)
 *  est FAIBLE et **n'est plus utilisé**. Moteur = le MARCHÉ, et rien d'autre.
 *  La version complète antérieure est conservée à titre historique dans
 *  tools\reference\moteur-couple.empreinte-legacy.js (non exécutable en
 *  production, non utilisée par aucune page).
 *
 *  COUCHE 0 — états
 *    ABSENT | NON_PARTANT | DISQUALIFIE | NON_PLACE | PLACE | SANS_MARCHE
 *    (décision utilisateur : on n'accepte JAMAIS un cheval sans cote — il n'entre
 *     jamais dans W, et n'obtient jamais de probabilité inventée)
 *
 *  COUCHE 1 — Winner   w_i = 1/cote_i   P(i gagne) = w_i / W
 *  COUCHE 2 — Couple   C(n,2), ORDER / NO-ORDER, Plackett-Luce on market weights
 *  COUCHE 3 — Trio     A. P1+P2  B. P1+P3  C. P2+P3  D. P1+P2+P3
 *                      chacun en ORDER et NO-ORDER, D = somme des 6 permutations
 *
 *  Fichier PUR : aucun accès réseau, aucun DOM, aucune prédiction hors marché.
 *  ============================================================================= */

export const ETAT = {
  ABSENT: 'ABSENT',
  NON_PARTANT: 'NON_PARTANT',
  DISQUALIFIE: 'DISQUALIFIE',
  NON_PLACE: 'NON_PLACE',
  PLACE: 'PLACE',
  /** marché indisponible pour ce partant (avant l'ouverture des cotes) :
   *  n'entre JAMAIS dans W, n'obtient JAMAIS d'éventuelle probabilité. */
  SANS_MARCHE: 'SANS_MARCHE',
}

/* ------------------------------------------------------------ Couche 0 --- */

/** État d'un participant AU MOMENT DU CALCUL.
 *  PLACE = admissible à un classement (le résultat réel est inconnu avant la course).
 *  rang = 0 → NON_PLACE (jamais disqualifie par defaut). */
export function etatPartant(p) {
  const np = p?.nonPartant ?? p?.non_partant ?? null
  const npBool = np === true || np === 1 || np === '1' || /^(true|yes|oui|o)$/i.test(String(np ?? '').trim())
  if (npBool || /NON[_\s-]?PARTANT/i.test(String(p?.statut || '')) || /NON_PARTANT/.test(String(p?.codeStatut || ''))) {
    return ETAT.NON_PARTANT
  }
  const st = String(p?.statut || '').toUpperCase()
  if (/DISQ|DISQUAL/.test(st)) return ETAT.DISQUALIFIE
  const rang = p?.rang ?? p?.place ?? p?.position ?? null
  if (rang != null) {
    const r = Number(rang)
    if (Number.isFinite(r) && r >= 1) return ETAT.PLACE
    return ETAT.NON_PLACE
  }
  const mus = String(p?.musique || '').trim()
  const rien = !mus && p?.age == null && (p?.gain == null || !Number(p?.gain)) &&
    (p?.nombreCourses == null || !Number(p?.nombreCourses)) && p?.cote == null
  if (rien) return ETAT.ABSENT
  return ETAT.PLACE
}

/** Un partant est admissible au moteur marché : en état PLACE/DISQUALIFIED,
 *  avec une cote valide (> 0). */
export const admissibleMarche = (p) => {
  if (etatPartant(p) === ETAT.NON_PARTANT || etatPartant(p) === ETAT.ABSENT) return false
  const c = Number(p?.cote ?? p?.coteLive ?? p?.cote_pmu)
  return Number.isFinite(c) && c > 0
}

export const coteDe = (p) => {
  const c = Number(p?.cote ?? p?.coteLive ?? p?.cote_pmu)
  return Number.isFinite(c) && c > 0 ? c : null
}

/* ------------------------------------------------------------ Couche 1 --- */

export const discKey = (discipline) => {
  const d = String(discipline || '').toUpperCase().trim()
  if (!d) return null
  if (/ATTELE|TROT/.test(d)) return 'ATTELE'
  if (/MONTE/.test(d)) return 'MONTE'
  if (/PLAT|GALOP/.test(d)) return 'PLAT'
  if (/STEEPLE/.test(d)) return 'STEEPLE'
  if (/HAIE/.test(d)) return 'HAIE'
  if (/CROSS/.test(d)) return 'CROSS'
  return null
}

/* ------------------------------------------------------------ Couche 2 --- */

/** P(i 1er, j 2e). */
export const pOrdre = (w, W, i, j) => (w[i] / W) * (w[j] / (W - w[i]))

/** P(i 1er, j 3e) — la 2e place est quelconque. */
const p13 = (w, W, n, i, j) => {
  let acc = 0
  for (let m = 0; m < n; m++) {
    if (m === i || m === j) continue
    acc += (w[m] / (W - w[i])) * (w[j] / (W - w[i] - w[m]))
  }
  return (w[i] / W) * acc
}

/** P(i 2e, j 3e) — la 1re place est quelconque. */
const p23 = (w, W, n, i, j) => {
  let acc = 0
  for (let m = 0; m < n; m++) {
    if (m === i || m === j) continue
    acc += (w[m] / W) * (w[i] / (W - w[m])) * (w[j] / (W - w[m] - w[i]))
  }
  return acc
}

/* ------------------------------------------------------------ Moteur ----- */

/**
 * Le moteur n'utilise QUE le marché.
 *   Σ(partials) n'inclut que les chevaux dont la cote est publique.
 *   SANS cote → état SANS_MARCHE : ni W, ni probabilité.
 */
export function calculerMoteur({ partants, course = {} }) {
  const entries = partants.map((p, i) => {
    if (etatPartant(p) === ETAT.NON_PARTANT || etatPartant(p) === ETAT.ABSENT) return { p, i, etat: etatPartant(p) }
    const cote = coteDe(p)
    return { p, i, etat: cote == null ? ETAT.SANS_MARCHE : ETAT.PLACE }
  })
  const admissibles = entries.filter((e) => e.etat !== ETAT.NON_PARTANT && e.etat !== ETAT.ABSENT && e.etat !== ETAT.SANS_MARCHE)
  const n = admissibles.length
  const disc = discKey(course?.discipline)

  const w = admissibles.map((e) => 1 / coteDe(e.p))
  const W = w.reduce((a, b) => a + b, 0)
  const num = (k) => admissibles[k].p.num ?? k + 1
  const pGagne = w.map((x) => x / W)

  /* ---- Couche 2 — Couple, TOUS C(n,2) ---- */
  const couples = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const aIJ = pOrdre(w, W, i, j)
      const aJI = pOrdre(w, W, j, i)
      const bIJ = p13(w, W, n, i, j)
      const bJI = p13(w, W, n, j, i)
      const cIJ = p23(w, W, n, i, j)
      const cJI = p23(w, W, n, j, i)
      couples.push({
        i: num(i), j: num(j), ii: i, jj: j,
        pIJ: aIJ, pJI: aJI, p: aIJ + aJI,
        asymP1P2: aJI > 0 ? aIJ / aJI : null,
        p13_ij: bIJ, p13_ji: bJI, p13: bIJ + bJI,
        asymP1P3: bJI > 0 ? bIJ / bJI : null,
        p23_ij: cIJ, p23_ji: cJI, p23: cIJ + cJI,
        asymP2P3: cJI > 0 ? cIJ / cJI : null,
        part: aIJ + aJI,
        poidsTotalCourse: W,
        delta: 0,
      })
    }
  }
  couples.sort((a, b) => b.p - a.p)

  /* ---- Couche 3 — Trio, 4 configurations ---- */
  const trios = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const perms = [
          [i, j, k], [i, k, j],
          [j, i, k], [j, k, i],
          [k, i, j], [k, j, i],
        ].map(([a, b, c]) => ({ ordre: [num(a), num(b), num(c)], p: pOrdre(w, W, a, b) * (w[c] / (W - w[a] - w[b])) }))
        const D = perms.reduce((acc, t) => acc + t.p, 0)
        const aIdx = [i, j, k]
        const pairs = [
          { i: num(aIdx[0]), j: num(aIdx[1]), ii: aIdx[0], jj: aIdx[1],
            A: pOrdre(w, W, aIdx[0], aIdx[1]) + pOrdre(w, W, aIdx[1], aIdx[0]),
            B: p13(w, W, n, aIdx[0], aIdx[1]) + p13(w, W, n, aIdx[1], aIdx[0]),
            C: p23(w, W, n, aIdx[0], aIdx[1]) + p23(w, W, n, aIdx[1], aIdx[0]) },
          { i: num(aIdx[0]), j: num(aIdx[2]), ii: aIdx[0], jj: aIdx[2],
            A: pOrdre(w, W, aIdx[0], aIdx[2]) + pOrdre(w, W, aIdx[2], aIdx[0]),
            B: p13(w, W, n, aIdx[0], aIdx[2]) + p13(w, W, n, aIdx[2], aIdx[0]),
            C: p23(w, W, n, aIdx[0], aIdx[2]) + p23(w, W, n, aIdx[2], aIdx[0]) },
          { i: num(aIdx[1]), j: num(aIdx[2]), ii: aIdx[1], jj: aIdx[2],
            A: pOrdre(w, W, aIdx[1], aIdx[2]) + pOrdre(w, W, aIdx[2], aIdx[1]),
            B: p13(w, W, n, aIdx[1], aIdx[2]) + p13(w, W, n, aIdx[2], aIdx[1]),
            C: p23(w, W, n, aIdx[1], aIdx[2]) + p23(w, W, n, aIdx[2], aIdx[1]) },
        ]
        const A = pairs.reduce((acc, x) => acc + x.A, 0)
        const B = pairs.reduce((acc, x) => acc + x.B, 0)
        const Cc = pairs.reduce((acc, x) => acc + x.C, 0)
        const unionBinaires = A + B + Cc - 2 * D
        const partiellement = A + B + Cc - 3 * D
        trios.push({
          i: num(i), j: num(j), k: num(k), ii: i, jj: j, kk: k,
          pairs, A, B, C: Cc, D, permutations: perms,
          unionBinaires, partiellement, complet: D, delta: 0,
        })
      }
    }
  }
  trios.sort((a, b) => b.D - a.D)

  const chevaux = entries.map((e) => {
    const sIdx = admissibles.findIndex((a) => a === e)
    const ok = sIdx >= 0
    return {
      num: e.p.num, nom: e.p.nom || e.p.horse || '', etat: e.etat, admissible: ok,
      score: null, poids: ok ? w[sIdx] : null,
      partPeloton: ok ? w[sIdx] / W : 0,
      p: ok ? pGagne[sIdx] : 0,
      rangP: null,
    }
  })
  const tri = chevaux.filter((c) => c.admissible).sort((a, b) => b.p - a.p)
  tri.forEach((c, k) => { c.rangP = k + 1 })

  return {
    course: {
      ...course, n, admissibles: n,
      exclusNonPartants: entries.filter((e) => e.etat === ETAT.NON_PARTANT).length,
      absents: entries.filter((e) => e.etat === ETAT.ABSENT).length,
      sansMarche: entries.filter((e) => e.etat === ETAT.SANS_MARCHE).length,
      W, disc,
      source: 'marché (1/cote) — aucun poids appris',
    },
    chevaux,
    gagnant: chevaux.filter((c) => c.admissible).sort((a, b) => b.p - a.p),
    couples,
    trios,
    controle: {
      sommeP: chevaux.reduce((acc, c) => acc + c.p, 0),
      sommeCouples: couples.reduce((acc, c) => acc + c.p, 0),
      sommeCouplesB: couples.reduce((acc, c) => acc + c.p13, 0),
      sommeCouplesC: couples.reduce((acc, c) => acc + c.p23, 0),
      sommeTriosD: trios.reduce((acc, t) => acc + t.D, 0),
      deltaActif: false,
    },
  }
}
