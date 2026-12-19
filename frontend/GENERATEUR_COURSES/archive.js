/* Archive local (indépendant) — base de correction.
 * Stockage: localStorage + fichier JSON téléchargeable.
 * Lecture: /data/generateur-courses-archive.json (si présent) fusionné avec localStorage.
 */
const KEY = 'generateur-courses-archive-v1'
const PUBLIC_URL = '/data/generateur-courses-archive.json'

export function lireArchiveLocale() {
  try {
    const raw = localStorage.getItem(KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export function ecrireArchiveLocale(items) {
  localStorage.setItem(KEY, JSON.stringify(items))
}

export async function chargerArchive() {
  let distant = []
  try {
    const r = await fetch(PUBLIC_URL, { cache: 'no-store' })
    if (r.ok) {
      const j = await r.json()
      distant = Array.isArray(j) ? j : (Array.isArray(j?.items) ? j.items : [])
    }
  } catch { /* pas de fichier public */ }
  const local = lireArchiveLocale()
  const map = new Map()
  for (const it of distant) { const k = cleItem(it); if (k) map.set(k, it) }
  for (const it of local) { const k = cleItem(it); if (k) map.set(k, { ...map.get(k), ...it }) }
  return [...map.values()].sort((a, b) => String(b.savedAt || b.date || '').localeCompare(String(a.savedAt || a.date || '')))
}

export function cleItem(it) {
  if (!it) return ''
  return it.id || `${it.date || ''}|R${it.rnum ?? ''}|C${it.cnum ?? ''}|${(it.synthese || []).join('-')}`
}

export function ajouterArchive(item) {
  const items = lireArchiveLocale()
  const k = cleItem(item)
  const idx = items.findIndex((x) => cleItem(x) === k)
  if (idx >= 0) items[idx] = { ...items[idx], ...item, savedAt: new Date().toISOString() }
  else items.unshift({ ...item, id: k, savedAt: new Date().toISOString() })
  ecrireArchiveLocale(items)
  return items
}

export function supprimerArchive(id) {
  const items = lireArchiveLocale().filter((x) => cleItem(x) !== id && x.id !== id)
  ecrireArchiveLocale(items)
  return items
}

export function telechargerArchive(items) {
  const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'generateur-courses-archive.json'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
