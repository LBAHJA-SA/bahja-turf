/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/GENERATEUR/synthese.js — مولّد باحجا تورف : قراءة السانس
 *
 *  ⭐ 13/11/2026 — هذه الصفحة مستقلة بذاتها تمامًا :
 *  لا تستورد أي شيء من `src/lib/quinte.js` ولا من أي صفحة أخرى.
 *  تقرأ السانس مباشرة من موقع الصحافة (pronostics-turf.info) عبر
 *  البروكسي `/api/pt` — وفي حال تعذّر ذلك، تقولها ولا تُختلق شيئًا.
 * ════════════════════════════════════════════════════════════════════════ */

const PT_BASE = '/api/pt'

/** التاريخ المحلي بصيغة AAAA-MM-JJ (نفس حساب الجهاز). */
export function aujourdhui() {
  const d = new Date()
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year').value
  const m = parts.find((p) => p.type === 'month').value
  const j = parts.find((p) => p.type === 'day').value
  return `${y}-${m}-${j}`
}

/** « 2026-10-04 » ou « 04-10 » → « 04-10 » (للمقارنة بين تاريخين). */
function enJJMM(x) {
  const t = String(x).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(8, 10) + '-' + t.slice(5, 7)
  const m = t.match(/^(\d{1,2})[-/](\d{1,2})/)
  return m ? m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : t.slice(0, 5)
}

/** هل التاريخ المعروض على الموقع هو نفسه المطلوب؟ */
export function dateCorrespondALaDate(datePage, demandee) {
  if (!demandee) return false
  // Date illisible : on refuse. Le site peut avoir deja bascule sur le lendemain.
  if (!datePage) return false
  /* ⭐ 15/12/2026 — COMPARAISON COMPLÈTE (audit externe) : quand les deux
   * dates portent l'année, on compare le jour, le mois ET l'année (avant :
   * JJ-MM seulement — un même jour/mois d'une autre année « correspondait »).
   * Repli JJ-MM si l'année est absente d'un côté. */
  const pleine = (t) => {
    const s = String(t || '').trim()
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) return iso[3] + '-' + iso[2] + '-' + iso[1]
    const fr = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/)
    if (fr) return fr[1].padStart(2, '0') + '-' + fr[2].padStart(2, '0') + '-' + fr[3]
    return ''
  }
  const a = pleine(datePage)
  const b = pleine(demandee)
  if (a && b) return a === b
  return enJJMM(datePage) === enJJMM(demandee)
}

const MOIS_FR = ['janvier', 'février', 'fevrier', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'aout', 'septembre', 'octobre', 'novembre', 'décembre', 'decembre']

/** التاريخ الذي يعرضه الموقع داخل صفحته (مثل « le Vendredi 13 Novembre 2026 »). */
function dateDansPage(html) {
  const sansAccent = (x) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const CANON = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
    'août', 'septembre', 'octobre', 'novembre', 'décembre']
  const num = {}
  CANON.forEach((m, i) => { num[sansAccent(m)] = i + 1 })
  const variantes = [...new Set(MOIS_FR.map(sansAccent))]
  const pat = new RegExp('\\b(\\d{1,2})\\s+(' + variantes.join('|') + ')\\b', 'gi')
  const h = String(html)
  const annee = (h.match(/\b(20\d{2})\b/) || [])[1] || String(new Date().getFullYear())
  const jjmm = (j, m) => String(j).padStart(2, '0') + '-' + String(m).padStart(2, '0')
  for (const m of h.matchAll(pat)) {
    const j = parseInt(m[1], 10)
    const mois = num[sansAccent(m[2])]
    if (j >= 1 && j <= 31 && mois) return jjmm(j, mois) + '-' + annee
  }
  const iso = h.match(/\b(\d{4})-(\d{2})-(\d{2})\b/)
  return iso ? iso[3] + '-' + iso[2] + '-' + iso[1] : ''
}

/**
 * تقرأ « la Récapitulative » : { synthese[], fois[], arrivee, datePage }.
 * مواضع الصحافة تُقرأ من <img alt="Pronostic N"> — لا من ترتيب الأسطر.
 */
export function parseRecap(html) {
  const i = String(html).toUpperCase().indexOf('RECAPITULATIVE')
  if (i < 0) return null
  const seg = String(html).slice(i, i + 20000)
  const brutes = []
  for (const m of seg.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cellules = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
      .map((x) => x[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim())
    if (cellules.length < 3) continue
    const alt = (m[1].match(/<img[^>]*alt=["']?([^"'>]+)["']?/i) || [])[1] || ''
    const position = parseInt((alt.match(/(\d+)/) || [])[1], 10)
    const num = Number(cellules[1])
    const fois = Number(cellules[2])
    if (!Number.isFinite(num)) continue
    brutes.push({ position: Number.isFinite(position) ? position : null, num, fois: Number.isFinite(fois) ? fois : null })
    if (brutes.length >= 20) break
  }
  if (!brutes.length) return null
  /* ⭐ 15/12/2026 — VALIDATION STRICTE (audit externe) : numéros entiers
   * valides et sans doublon ; positions presse COMPLÈTES (1..n, toutes
   * présentes) ou rien — plus de repli silencieux sur l'ordre des lignes
   * quand les positions sont partielles/absentes. Tableau incomplet
   * (< 8 lignes) refusé aussi. En cas de refus, fetchRecap lève une erreur
   * et la page bascule sur l'archive (source ②) : rien n'est inventé. */
  if (brutes.length < 8) return null
  const numsBruts = brutes.map((x) => x.num)
  if (numsBruts.some((n) => !Number.isInteger(n) || n < 1 || n > 99)) return null
  if (new Set(numsBruts).size !== numsBruts.length) return null
  if (brutes.some((x) => x.position == null)) return null
  const positionsTriees = brutes.map((x) => x.position).sort((a, b) => a - b)
  if (!positionsTriees.every((p, idx) => p === idx + 1)) return null
  const rows = brutes.slice().sort((a, b) => a.position - b.position)
    .map((x) => ({ num: x.num, fois: x.fois }))
  const am = String(html).match(/R[ée]sultat\s+QUINTE[^:]*:\s*([\d\s\-–]{5,40})/i)
  return {
    synthese: rows.map((r) => r.num),
    fois: rows.map((r) => r.fois),
    arrivee: am ? am[1].trim() : null,
    datePage: dateDansPage(String(html)) || '',
  }
}

/** تقرأ السانس من موقع الصحافة — رمي للخطأ عند أي تعذّر (لا شيء مختلَق). */
export async function fetchRecap() {
  /* 09/12/2026 — BORNE DE TEMPS : sans elle, une source lente laissait la page
   * sur « Chargement de la Synthèse… » à l'infini et l'archive n'était jamais
   * lue. 8 s suffisent : au-delà, l'archive est la bonne réponse. */
  const r = await fetch(`${PT_BASE}/`, { headers: { Accept: 'text/html' }, signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`الموقع HTTP ${r.status}`)
  const p = parseRecap(await r.text())
  if (!p) throw new Error('السانس غير موجودة في الصفحة')
  return p
}

/** تسوية نوع السباق إلى مجموعة واحدة — الأرشيف يستخدم نصوصًا مختلطة. */
export function normDiscipline(d) {
  const s = String(d || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z]/g, '')
  if (s.startsWith('ATT')) return 'ATTELÉ'
  if (s.startsWith('PLAT')) return 'PLAT'
  if (s.startsWith('HAI')) return 'HAIE'
  if (s.startsWith('STEEP')) return 'STEEPLE'
  if (s.startsWith('MON') || s === 'MONTE') return 'MONTÉ'
  /* ⚠ 08/12/2026 — L'ARCHIVE ÉCRIT `TROT` ET `OBSTACLE` (libellés grossiers).
   * Sans ces deux lignes, 616 courses sur 1072 tombaient dans « AUTRE » : le
   * filtre de discipline ne les voyait pas, dont 503 des 529 trot-attelé.
   * `TROT` = 503 attelé + 4 monté → on le range avec l'attelé (99 %).
   * La discipline exacte reste lue dans data/disciplines.json (voir plus bas). */
  if (s.startsWith('TROT')) return 'ATTELÉ'
  if (s.startsWith('OBST')) return 'OBSTACLE'
  return 'AUTRE'
}

/** تقرأ أرشيف السانس المشترك — تُعيد null عند تعذر قراءته. */
/* ⭐ 08/12/2026 — LA DISCIPLINE EXACTE (data/disciplines.json).
 * L'archive du site garde des libellés grossiers (`TROT`, `OBSTACLE`) : on les
 * remplace à la lecture par la discipline réelle du JSON PMU (ATTELE · MONTE ·
 * PLAT · HAIE · STEEPLECHASE), sans jamais réécrire l'archive.
 * Une date absente de la carte garde son libellé d'origine — on n'invente rien. */
let CACHE_DISCIPLINES = null
async function chargerDisciplines() {
  if (CACHE_DISCIPLINES) return CACHE_DISCIPLINES
  /* ⭐ 15/12/2026 — un ÉCHEC de chargement ne se met JAMAIS en cache
   * (audit externe) : avant, un {} transitoire restait « la carte » pour
   * toute la vie de la page. Maintenant seul un chargement réussi est
   * caché ; l'échec rend {} pour cet appel et sera retenté au prochain. */
  try {
    const r = await fetch('/data/disciplines.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return {}
    CACHE_DISCIPLINES = await r.json()
    return CACHE_DISCIPLINES
  } catch { return {} }
}

/* ⭐ 16/12/2026 — CACHE MÉMOIRE 2 MINUTES (plainte « GENERER très lent ») :
 * profilage local — le calcul du moteur prend < 100 ms ; la lenteur venait
 * des re-téléchargements à chaque pression (archive 1,9 Mo en `no-store`).
 * Le cache évite les re-téléchargements rapprochés ; au-delà de 2 minutes
 * (ou premier appel), on re-télécharge frais comme avant. */
let CACHE_DB = null
let CACHE_DB_LE = 0
export async function fetchArchiveDb() {
  const maintenant = Date.now()
  if (CACHE_DB && maintenant - CACHE_DB_LE < 120000) return CACHE_DB
  try {
    /* `no-store` (09/12/2026) : la page garde l'archive en mémoire au montage.
     * Servie depuis le cache du navigateur, elle peut être ANTÉRIEURE à
     * l'arrivée du jour — c'est ce qui a affiché « RÉSULTAT OFFICIEL (non
     * disponible) » alors que le fichier déployé contenait l'arrivée. */
    const r = await fetch('/data/synthese.json', { headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (!r.ok) return null
    const db = await r.json()
    const map = await chargerDisciplines()
    let out = db
    if (map && Object.keys(map).length) {
      out = {}
      for (const [k, e] of Object.entries(db || {})) out[k] = map[k] ? { ...e, discipline: map[k] } : e
    }
    CACHE_DB = out
    CACHE_DB_LE = Date.now()
    return out
  } catch {
    return null
  }
}

/** أحدث تاريخ في الأرشيف من نوع معين (نوع مُسوّى عبر normDiscipline) — يعود null إن لم يوجد. */
export async function latestDateAvecDiscipline(discipline) {
  const db = await fetchArchiveDb()
  if (!db) return null
  const dates = Object.entries(db)
    .filter(([, e]) => e && normDiscipline(e.discipline) === discipline && Array.isArray(e.synthese) && e.synthese.length)
    .map(([d]) => d)
    .sort()
  return dates.length ? dates[dates.length - 1] : null
}

/**
 * ⭐ احتياطي عند تعذّر الموقع (أو تاريخه ≠ المطلوب) : قراءة /data/synthese.json
 * — قراءة فقط للعرض، ولا يُكتب شيء، ولا يُستورد أي كود من صفحة Quinté.
 * تعيد null إن لم تكن هناك سانس محفوظة لهذا التاريخ.
 */
export async function fetchArchive(date) {
  try {
    const db = await fetchArchiveDb()
    const e = db && db[date]
    if (!e || !Array.isArray(e.synthese) || !e.synthese.length) return null
    return {
      synthese: e.synthese,
      runners: Array.isArray(e.runners) ? e.runners.filter((n) => Number.isFinite(n) && n > 0) : [],
      nbPartants: Number.isFinite(e.nbPartants) ? e.nbPartants : null,
      discipline: normDiscipline(e.discipline),
    }
  } catch {
    return null
  }
}
