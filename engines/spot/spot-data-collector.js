/**
 * BAHJA SPOT ENGINE — 1. PMU DATA COLLECTOR
 * =============================================================================
 * Reçoit le marché PMU et le stocke en snapshots APPEND-ONLY (jamais écrasés).
 *
 * RÈGLES FIGÉES PAR L'AUDIT DU 01/12/2026 (mesuré sur l'API réelle) :
 *   - /participants ............ complet (tous les partants, statut, ordreArrivee)
 *   - /combinaisons ............ TRONQUÉ à 12 combinaisons par type de pari
 *   - /masse-enjeu ............. masse totale + "evolution" par type de pari
 *   - nombre de paris .......... INEXISTANT -> jamais appelé "popularité"
 *
 * Aucune donnée n'est inventée : une liste tronquée est marquée `complete:false`
 * avec `expected` (C(n,k)) et `returned`, pour que les moteurs sachent sur quoi
 * ils calculent.
 */
import fs from 'node:fs'
import path from 'node:path'

const API = 'https://online.turfinfo.api.pmu.fr/rest/client/61/programme'

export const PARI = {
  SIMPLE_GAGNANT: { k: 1, family: 'Simple' },
  SIMPLE_PLACE: { k: 1, family: 'Simple' },
  COUPLE_GAGNANT: { k: 2, family: 'Couple' },
  COUPLE_PLACE: { k: 2, family: 'Couple' },
  DEUX_SUR_QUATRE: { k: 2, family: '2sur4' },
  TIERCE: { k: 3, family: 'Tierce' },
  TRIO: { k: 3, family: 'Trio' },
  SUPER_QUATRE: { k: 4, family: 'Super4' },
  QUARTE_PLUS: { k: 4, family: 'Quarte' },
  QUINTE_PLUS: { k: 5, family: 'Quinte' },
  MULTI: { k: 4, family: 'Multi' },
  PICK5: { k: 5, family: 'Pick5' },
}

export const nCr = (n, k) => {
  if (k > n || k < 0) return 0
  let out = 1
  for (let i = 0; i < k; i += 1) out = (out * (n - i)) / (i + 1)
  return Math.round(out)
}

const getJson = async (url, tries = 3) => {
  let last
  for (let i = 0; i < tries; i += 1) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (bahja-turf spot collector)' },
        signal: AbortSignal.timeout(25000),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      last = e
      await new Promise((res) => setTimeout(res, 400 * (i + 1)))
    }
  }
  throw last
}

const clean = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase()

export const isoDate = (d) => {
  const x = String(d || '').replace(/[^\d]/g, '')
  if (x.length !== 8) throw new Error(`date invalide: ${d}`)
  return `${x.slice(4, 8)}-${x.slice(2, 4)}-${x.slice(0, 2)}`
}

export const pmuDate = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-')
  return `${d}${m}${y}`
}

/** Lit une course complète : programme + partants + combinaisons + masses. */
export async function fetchRace(isoDay, reunion, course) {
  const d = pmuDate(isoDay)
  const base = `${API}/${d}/R${reunion}/C${course}`
  const [prog, participants, combinaisons, mass] = await Promise.all([
    getJson(base),
    getJson(`${base}/participants`),
    getJson(`${base}/combinaisons`),
    getJson(`${base}/masse-enjeu`).catch(() => []),
  ])
  return { prog, participants, combinaisons, mass }
}

/** Transforme la réponse brute en snapshot normalisé, horodaté. */
export function toSnapshot(raw, { isoDay, reunion, course, phase = 'FINAL', capturedAt } = {}) {
  const { prog = {}, participants = {}, combinaisons = {}, mass = [] } = raw || {}
  const parts = (participants.participants || []).filter(Boolean)
  const partants = parts.filter((p) => p.statut === 'PARTANT')
  const n = partants.length || parts.length

  const horses = parts.map((p) => ({
    num: Number(p.numPmu),
    name: p.nom || '',
    statut: p.statut || null,
    discipline: p.race || null,
    driver: p.driver || null,
    trainer: p.entraineur || null,
    ordreArrivee: p.ordreArrivee ?? null,
    cote: p.dernierRapportDirect?.typePari === 'SIMPLE_GAGNANT'
      ? Number(p.dernierRapportDirect.rapport) : null,
    cote_ref: p.dernierRapportReference?.typePari === 'SIMPLE_GAGNANT'
      ? Number(p.dernierRapportReference.rapport) : null,
    tendance: p.dernierRapportReference?.indicateurTendance || null,
    favori: !!p.dernierRapportDirect?.favoris,
  }))

  const bet_types = {}
  for (const bloc of combinaisons.combinaisons || []) {
    const type = bloc.pariType
    const k = PARI[type]?.k ?? (bloc.listeCombinaisons?.[0]?.combinaison?.length || 0)
    const rows = (bloc.listeCombinaisons || []).map((c, i) => ({
      nums: (c.combinaison || []).map(Number).sort((a, b) => a - b),
      // ordre d'origine (permutation), conservé pour les paris ORDRE uniquement
      nums_raw: (c.combinaison || []).map(Number),
      enjeu: Number(c.totalEnjeu) || 0,
      rang: i + 1,
    }))
    const expected = k > 0 ? nCr(n, k) : 0
    bet_types[type] = {
      k,
      family: PARI[type]?.family || null,
      total: Number(bloc.totalEnjeu) || 0,
      combos: rows,
      returned: rows.length,
      expected,
      complete: expected > 0 && rows.length >= expected,
      truncated: expected > 0 && rows.length < expected,
      updated_at: bloc.updateTime || null,
    }
  }

  const masses = {}
  for (const m of mass || []) {
    masses[m.typePari] = {
      total: Number(m.totalEnjeu) || 0,
      evolution: Number(m.evolution) || 0,
      maj: m.majTotalEnjeu || null,
    }
  }

  const result = horses
    .filter((h) => h.ordreArrivee != null && Number(h.ordreArrivee) > 0)
    .sort((a, b) => Number(a.ordreArrivee) - Number(b.ordreArrivee))
    .map((h) => h.num)

  return {
    race_id: `${isoDay}_R${reunion}_C${course}`,
    date: isoDay,
    reunion: Number(reunion),
    course: Number(course),
    hippodrome: clean(prog.hippodrome?.libelleCourt || prog.hippodrome?.libelleLong || ''),
    pays: prog.pays?.code || prog.hippodrome?.pays?.code || 'FR',
    discipline: clean(prog.discipline || prog.categorieParticularite || ''),
    distance: Number(prog.distance) || null,
    partants: n,
    phase,
    captured_at: capturedAt || new Date().toISOString(),
    market_updated_at: masses.SIMPLE_GAGNANT?.maj || null,
    horses,
    bet_types,
    masses,
    result,
    audit: {
      wallet_exposed_ticket_counts: false,
      note: 'Le nombre de paris (tickets) n\'est pas exposé par l\'API PMU. '
        + 'Les enjeux sont conservés comme variable indépendante (STAKES), '
        + 'jamais renommés en popularité.',
    },
  }
}

/** Chemin du journal de snapshots : archives/spot-market/<DISCIPLINE>/<date>.jsonl */
export function snapshotPath(root, discipline, isoDay) {
  const disc = clean(discipline || 'TOUS').replace(/[^A-Z0-9]+/g, '_') || 'TOUS'
  return path.join(root, disc, `${isoDay}.jsonl`)
}

/**
 * Écrit un snapshot en AJOUT uniquement.
 * Un même race_id peut avoir plusieurs lignes : c'est l'historique, pas un écrasement.
 */
export function saveSnapshot(root, snapshot) {
  const file = snapshotPath(root, snapshot.discipline, snapshot.date)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${JSON.stringify(snapshot)}\n`, 'utf8')
  return file
}

/** Relit tous les snapshots d'un dossier (une ligne = un snapshot). */
export function readSnapshots(root, discipline) {
  const disc = clean(discipline || 'TOUS').replace(/[^A-Z0-9]+/g, '_') || 'TOUS'
  const dir = path.join(root, disc)
  if (!fs.existsSync(dir)) return []
  const out = []
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue
      try { out.push(JSON.parse(line)) } catch { /* ligne partielle ignorée */ }
    }
  }
  return out
}
