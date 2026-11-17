/* =============================================================================
 *  src/lib/moteur-couple.js — LE MOTEUR COUPLE / TRIO
 *
 *  Reconstruction complète de la logique de génération du générateur Couple/Trio.
 *  Périmètre : COUCHES 0 à 3. Le marché n'entre JAMAIS dans le calcul du moteur ;
 *  il n'intervient que dans la COUCHE 4 (comparaison/affichage), calculée à part.
 *
 *  COUCHE 0 — états des participants
 *    ABSENT | NON_PARTANT | DISQUALIFIE | NON_PLACE | PLACE
 *    La population du calcul = les participants ADMISSIBLES uniquement
 *    (ni NON_PARTANT, ni ABSENT). Jamais de confusion entre donnée absente,
 *    non-partant, disqualification d'une course passée et non-placé.
 *
 *  COUCHE 1 — Winner      w_i = exp(β·s_i)   P(i gagne) = w_i / W
 *  COUCHE 2 — Couple      C(n,2) couples, calcul réels, ORDER / NO-ORDER
 *  COUCHE 3 — Trio        4 configurations × ORDER / NO-ORDER :
 *    A. P1 + P2  — le COUPLE en positions 1 et 2
 *    B. P1 + P3  — le COUPLE en positions 1 et 3 (le 2e quelconque)
 *    C. P2 + P3  — le COUPLE en positions 2 et 3 (le 1er quelconque)
 *    D. P1+P2+P3 — la TRIADE, somme directe des 6 permutations
 *
 *  Plackett-Luce, JAMAIS une somme de scores, JAMAIS un produit simplifié
 *  des probabilités individuelles, JAMAIS D remplacée par une moyenne des
 *  relations binaires.
 *  Identité vérifiée par les tests : A + B + C = exactement2 + 3·D
 *    →  réunion des trois relations binaires = A + B + C − 2·D
 *       = P(au moins 2 des 3 dans le top 3)
 *
 *  δ_ij (interaction) reste à 0 tant qu'aucune interaction n'est validée
 *  sur un échantillon indépendant.
 *
 *  Fichier PUR : aucun accès réseau, aucun DOM. Importé par la page et par
 *  les outils de mesure (`tools/…`).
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

/** Codes « non classé » rencontrés dans les musiques réelles (audit 04/11/2026 :
 *  53 908 musiques, 462 343 courses lues — `Q` citée 1 051 fois, `J` 150).
 *  Avant l'audit, ces courses étaient SILENCIEUSEMENT perdues par le parser. */
export const CODES_NON_CLASSE = new Set(['D', 'A', 'T', 'R', 'Q', 'J'])
/** Catégories EXACTES (révisées le 04/11/2026) :
 *  D DISQUALIFIÉ · A ARRÊTÉ · T TOMBÉ · R RETIRÉ · Q DISTANCÉ · J NON_CLASSÉ.
 *  « 0 » en musique = NON_PLACE (aucune place d'arrivée) — il NE fait PAS partie
 *  des codes de course et n'a jamais été une disqualification. */
export const TYPES_NON_NUMERIQUES = {
  D: 'DISQUALIFIE',
  A: 'ARRETE',
  T: 'TOMBE',
  R: 'RETIRE',
  Q: 'DISTANCE',
  J: 'NON_CLASSE',
}
export const LETTRE_DISC = { a: 'ATTELE', m: 'MONTE', p: 'PLAT', h: 'HAIE', s: 'STEEPLE', c: 'CROSS' }

export function parseMusique(m) {
  const out = []
  const re = /([0-9]{1,2}|D|A|T|R|Q|J)([ampshc])/gi
  let x
  while ((x = re.exec(String(m || '')))) {
    const code = x[1].toUpperCase()
    const numerique = /^[0-9]+$/.test(code)
    const place = numerique ? Number(code) : null
    out.push({
      code,
      place,
      lettre: x[2].toLowerCase(),
      type: numerique ? (place >= 1 ? 'CLASSE' : 'NON_PLACE') : TYPES_NON_NUMERIQUES[code],
      positionne: numerique && place >= 1,
      disqualifie: code === 'D',
      nonClasse: !numerique,
    })
  }
  return out
}

/** Barème : 0 point pour non classé (PTS(0) valait 4 — 53,5 % des partants ont
 *  au moins un « 0 » dans leurs 5 dernières). */
export const PTS_PLACE = (p) =>
  (p === 1 ? 10 : p === 2 ? 8 : p === 3 ? 6 : p === 4 ? 4 : p === 5 ? 3 : p >= 6 && p <= 9 ? 1.5 : 0)

/** État d'un participant AU MOMENT DU CALCUL.
 *  PLACE = admissible à un classement (le résultat réel est inconnu avant la course).
 *  rang = 0 / rang absent en musique → NON_PLACE (jamais "disqualifié" par défaut).
 *  DISQUALIFIE n'est prononcé que pour un code D dans la MUSICALE (course passée),
 *  ou un statut du départ explicite. VIGILANCE n'est jamais classé comme tel. */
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
    return ETAT.NON_PLACE           // rang = 0 → n'a pas été classé, PAS disqualifié
  }
  const mus = String(p?.musique || '').trim()
  const rien = !mus && p?.age == null && (p?.gain == null || !Number(p?.gain)) &&
    (p?.nombreCourses == null || !Number(p?.nombreCourses)) && p?.cote == null
  if (rien) return ETAT.ABSENT
  return ETAT.PLACE
}

/** Un participant est-il ADMISSIBLE au calcul des probabilités ? */
export const admissible = (p) => {
  const e = etatPartant(p)
  return e !== ETAT.NON_PARTANT && e !== ETAT.ABSENT
}

/** En mode MARCHÉ : seul un cheval ayant une cote valide entre dans W. */
export const admissibleMarche = (p) => {
  if (!admissible(p)) return false
  const c = Number(p?.cote ?? p?.coteLive ?? p?.cote_pmu)
  return Number.isFinite(c) && c > 0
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
export const distKey = (d) => {
  const n = Number(d) || 0
  if (!n) return null
  return n <= 1400 ? 'SPRINT' : n <= 1900 ? 'MILE' : n <= 2450 ? 'MOYEN' : 'LONG'
}

export function empreinteFeats(p, disc) {
  const mus = parseMusique(p?.musique)
  const lettre = Object.entries(LETTRE_DISC).find(([, v]) => v === disc)?.[0] || null
  const moyenne = (arr) => {
    let s = 0, w = 0
    arr.forEach((r, i) => {
      const wi = 1 / (1 + i * 0.55)
      s += PTS_PLACE(r.place) * wi
      w += wi
    })
    return w ? s / w : null
  }
  const last8 = mus.slice(0, 8)
  const b3 = mus.slice(0, 3).filter((r) => r.place > 0)
  return {
    forme: moyenne(mus.slice(0, 5)),
    formeDisc: lettre ? moyenne(mus.filter((r) => r.lettre === lettre).slice(0, 5)) : null,
    placeRate: last8.length ? last8.filter((r) => r.place >= 1 && r.place <= 3).length / last8.length : null,
    /* disq = uniquement les DISQUALIFICATIONS (code D) — plus jamais toutes les
       absences de classement mélangées : celles-ci sont désormais `nonClasse`. */
    disq: last8.length ? last8.filter((r) => r.disqualifie).length / last8.length : null,
    nonClasse: last8.length ? last8.filter((r) => r.nonClasse).length / last8.length : null,
    best: b3.length ? 1 / Math.min(...b3.map((r) => r.place)) : null,
    age: p?.age == null ? null : Number(p.age),
    jeune: p?.age == null ? null : -Math.abs(Number(p.age) - 6),
    deferre: p?.deferre && /[DP]/.test(String(p.deferre)) ? 1 : 0,
  }
}

export function percentiles(values) {
  const ix = values.map((v, i) => ({ v, i })).filter((x) => x.v != null && Number.isFinite(x.v))
  ix.sort((a, b) => a.v - b.v)
  const out = new Array(values.length).fill(0.5)
  const n = ix.length
  if (!n) return out
  let i = 0
  while (i < n) {
    let j = i
    while (j + 1 < n && ix[j + 1].v === ix[i].v) j++
    const pr = n === 1 ? 0.5 : (i + j) / 2 / (n - 1)
    for (let k = i; k <= j; k++) out[ix[k].i] = pr
    i = j + 1
  }
  return out
}

export function tableDe(course, modele) {
  const disc = discKey(course?.discipline)
  const bd = distKey(course?.distance)
  const bn = course?.nbPartants && course.nbPartants < 10 ? 'PETIT' : 'GRAND'
  const t = modele?.tables || {}
  return (
    (disc && bd && t[`${disc}|${bd}|${bn}`]) ||
    (disc && t[`${disc}|${bn}`]) ||
    (disc && bd && t[`${disc}|${bd}`]) ||
    (disc && t[disc]) ||
    modele?.universal || null
  )
}

const KEYS_DEFAUT = ['forme', 'formeDisc', 'placeRate', 'disq', 'nonClasse', 'best', 'age', 'jeune', 'deferre']

/** s_i = Σ θ_k · x_ik, x_i = percentiles À L'INTÉRIEUR de la course. */
export function scoresDe(partants, course, modele) {
  const KEYS = modele?.KEYS || KEYS_DEFAUT
  const disc = discKey(course?.discipline)
  const table = tableDe(course, modele)
  const F = partants.map((p) => empreinteFeats(p, disc))
  const P = {}
  for (const k of KEYS) P[k] = percentiles(F.map((f) => f[k]))
  const s = partants.map((_, i) => {
    let v = 0
    for (const k of KEYS) v += (table?.[k] || 0) * P[k][i]
    return v
  })
  return { s, F, P, table, disc }
}

export const poidsDe = (s, beta) => Math.exp(beta * s)

/* ------------------------------------------------------------ Couche 2 --- */

/** P(i 1er, j 2e). */
export const pOrdre = (w, W, i, j) => (w[i] / W) * (w[j] / (W - w[i]))

/** P(i 1er, j 3e) — le 2e est quelconque (somme sur tous les intermédiaires m). */
const p13 = (w, W, n, i, j) => {
  let acc = 0
  for (let m = 0; m < n; m++) {
    if (m === i || m === j) continue
    acc += (w[m] / (W - w[i])) * (w[j] / (W - w[i] - w[m]))
  }
  return (w[i] / W) * acc
}

/** P(i 2e, j 3e) — le 1er est quelconque. */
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
 * Mode : 'marche' (défaut, décision 04/11/2026 : AVEC LES SEULS MARCHÉS — aucun poids appris)
 *      | 'empreinte' (conservé pour référence et comparaison, non déployé)
 *
 * marche : w_i = 1/cote_i   — ni β, ni θ, ni feature. La population = partants
 * avec cote valide, et UNIQUEMENT ceux-là.
 */
export function calculerMoteur({ partants, course = {}, modele, beta = 1.75, delta = 0, poids = 'marche' }) {
  if (delta !== 0) {
    throw new Error('delta (interaction) doit rester 0 tant qu’une interaction n’est pas validée sur un échantillon indépendant')
  }

  const entries = partants.map((p, i) => ({ p, i, etat: etatPartant(p) }))
  /* marché : hors-marche = SANS_MARCHE (jamais dans W) */
  if (poids === 'marche') {
    for (const e of entries) {
      if (e.etat === ETAT.NON_PARTANT || e.etat === ETAT.ABSENT) continue
      const c = Number(e.p?.cote ?? e.p?.coteLive ?? e.p?.cote_pmu)
      if (!Number.isFinite(c) || c <= 0) e.etat = ETAT.SANS_MARCHE
    }
  }
  const admissibles = entries.filter((e) => e.etat !== ETAT.NON_PARTANT && e.etat !== ETAT.ABSENT && e.etat !== ETAT.SANS_MARCHE)
  const n = admissibles.length

  let s = null, table = null, disc = null
  let w
  if (poids === 'empreinte') {
    const scored = scoresDe(admissibles.map((e) => e.p), course, modele)
    s = scored.s; table = scored.table; disc = scored.disc
    w = s.map((v) => Math.exp(beta * v))
  } else {
    disc = discKey(course?.discipline)
    w = admissibles.map((e) => {
      const c = Number(e.p?.cote ?? e.p?.coteLive ?? e.p?.cote_pmu)
      return 1 / c
    })
  }
  const W = w.reduce((a, b) => a + b, 0)
  const num = (k) => admissibles[k].p.num ?? k + 1

  /* ---- Couche 1 : Winner ---- */
  const pGagne = w.map((x) => x / W)

  /* ---- Couche 2 : Couple, TOUS les C(n,2), ORDER et NO-ORDER ---- */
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
        /* A — P1 + P2 (positions 1 et 2) */
        pIJ: aIJ, pJI: aJI,           // ORDER
        p: aIJ + aJI,                 // NO-ORDER
        asymP1P2: aJI > 0 ? aIJ / aJI : null,
        /* B — P1 + P3 (positions 1 et 3) */
        p13_ij: bIJ, p13_ji: bJI,      // ORDER
        p13: bIJ + bJI,               // NO-ORDER
        asymP1P3: bJI > 0 ? bIJ / bJI : null,
        /* C — P2 + P3 (positions 2 et 3) */
        p23_ij: cIJ, p23_ji: cJI,     // ORDER
        p23: cIJ + cJI,               // NO-ORDER
        asymP2P3: cJI > 0 ? cIJ / cJI : null,
        /* diagnostics demandés */
        part: aIJ + aJI,              // part du couple dans la course (Σ = 1)
        poidsTotalCourse: W,          // poids total de la course
        delta: 0,
      })
    }
  }
  couples.sort((a, b) => b.p - a.p)

  /* ---- Couche 3 : Trio, 4 configurations ---- */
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
        /* les trois relations binaires à l'intérieur de la triade */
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
        /* identité Plackett-Luce : A + B + C = exactement2 + 3·D */
        const unionBinaires = A + B + Cc - 2 * D
        const partiellement = A + B + Cc - 3 * D
        const complet = D
        trios.push({
          i: num(i), j: num(j), k: num(k), ii: i, jj: j, kk: k,
          pairs,                                   // les 3 relations binaires
          A, B, C: Cc,
          D,                                      // NO-ORDER : les 3 dans le top 3
          permutations: perms,                     // ORDER : les 6 ordres possibles
          unionBinaires,                         // P(au moins 2 des 3 dans le top 3)
          partiellement,                         // P(exactement 2 des 3 dans le top 3)
          complet,                               // P(les 3 dans le top 3)
          delta: 0,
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
      score: ok && s ? s[sIdx] : null, poids: ok ? w[sIdx] : null,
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
      source: poids === 'marche' ? 'marché (1/cote, sans aucun poids appris)' : 'empreinte (référence)',
      W, beta, delta, disc,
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

/* ------------------------------------------------------------ Couche 4 --- */
/* Comparatif UNIQUEMENT : probabilité implicite du marché, rapport descriptif.
 *  JAMAIS intégré au score. Aucun cheval n'est éliminé par sa cote. */

export function probaMarcheNormalisee(cote, toutesLesCotes) {
  const brutes = toutesLesCotes.map((c) => (Number(c) > 0 ? 1 / Number(c) : 0))
  const S = brutes.reduce((a, b) => a + b, 0)
  if (!S) return null
  const c = Number(cote)
  return c > 0 ? (1 / c) / S : null
}
export const rapportDescriptif = (pMoteur, pMarche) =>
  pMarche > 0 ? pMoteur / pMarche : null
