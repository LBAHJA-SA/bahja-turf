/* frontend/GENERATEUR_COURSES/synthese.js — helpers locaux (page indépendante)
 * Copie minimale: normalisation discipline + lecture archive.
 * Ne pas importer depuis une autre page.
 */

export function normDiscipline(d) {
  const s = String(d || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '')
  if (s.startsWith('ATT')) return 'ATTEL\u00c9'
  if (s.startsWith('PLAT')) return 'PLAT'
  if (s.startsWith('HAI')) return 'HAIE'
  if (s.startsWith('STEEP')) return 'STEEPLE'
  if (s.startsWith('MON') || s === 'MONTE') return 'MONT\u00c9'
  if (s.startsWith('TROT')) return 'ATTEL\u00c9'
  if (s.startsWith('OBST')) return 'OBSTACLE'
  return 'AUTRE'
}

let CACHE_DB = null
let CACHE_DB_LE = 0
export async function fetchArchiveDb() {
  const maintenant = Date.now()
  if (CACHE_DB && maintenant - CACHE_DB_LE < 120000) return CACHE_DB
  try {
    const r = await fetch('/data/synthese.json', { headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (!r.ok) return null
    const db = await r.json()
    CACHE_DB = db
    CACHE_DB_LE = Date.now()
    return db
  } catch {
    return null
  }
}

export function aujourdhui() {
  const d = new Date()
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year').value
  const m = parts.find((p) => p.type === 'month').value
  const j = parts.find((p) => p.type === 'day').value
  return `${y}-${m}-${j}`
}
