// ⚠ PLUS AUCUNE API bahja-pmu ICI — c'est une AUTRE application.
//   Tout ce dont le Quinté a besoin vient de pro.casacourses.com (section
//   CASACOURSES plus bas) : programme, partants, distance, piste, arrivée,
//   formes, cotes Equidia. Les 3 routes `/api/synthese`, `/api/race` et
//   `/api/programme` ont été retirées le 05/10/2026, avec leur appelante
//   `chercherArrivee` que personne n'utilisait. Bahja-TURF ne parle plus
//   à bahja-pmu : les deux applications sont séparées.

/* ------------------------------ CARRIÈRE AUTOMATIQUE (pro.casacourses) --- */

// casacourses donne, pour chaque cheval, ses 5 dernières courses avec
// la DISTANCE et la PLACE. C'est exactement ce qui manque pour les filtres ① et ②.
// Le terrain, le type et le VH ne sont pas publiés : on les laisse `__`
// (inconnu = neutre, jamais pénalisé).
export const CC_BASE = 'https://pro.casacourses.com'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'

/** GET JSON avec un User-Agent de navigateur (certains sites refusent le node). */
export async function getJSON(u) {
  const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*' } })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.message) || `HTTP ${r.status}`)
  return j
}

const norm = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[^A-Z0-9]+/g, '')

/** Le code HIPPOS (PL, CH, …) à partir du nom d'hippodrome du backend. */
export function codeHippo(nom) {
  const n = String(nom || '').toLowerCase().trim()
  if (!n) return null
  for (const [k, v] of Object.entries(HIPPOS)) {
    if (v.nom.toLowerCase() === n) return k
  }
  for (const [k, v] of Object.entries(HIPPOS)) {
    const a = v.nom.toLowerCase().replace(/[^a-z]/g, '')
    if (a && (n.includes(a) || a.includes(n.replace(/[^a-z]/g, '')))) return k
  }
  return null
}

const _ccCache = {}
async function ccJSON(url) {
  if (_ccCache[url]) return _ccCache[url]
  const p = getJSON(url, 25000).catch((e) => ({ __err: e.message }))
  _ccCache[url] = p
  return p
}

/**
 * Carrière automatique d'une course.
 * @param courseId  « 2026-10-03_R1_C4 »
 * @param onProgress (msg, pct)
 * @returns { texte, forms: {num: [..]}, couverture: {chevaux, forms, hippoConnus} }
 */
export async function autoCarriere(courseId, onProgress = () => {}) {
  const [date = '', R = 'R1', C = 'C1'] = String(courseId).split('_')
  const prog = await ccJSON(`${CC_BASE}/api/programme?date=${date}`)
  if (!prog || prog.__err || !prog.meetings) {
    throw new Error(`programme indisponible (${(prog && prog.__err) || 'vide'})`)
  }

  // la bonne course : même R/C, sinon même nom, sinon même distance
  const toutes = prog.meetings.flatMap((m) => m.races.map((r) => ({ ...r, reunion: m.reunion_code })))
  let cible = toutes.find((r) => r.code === C && String(r.reunion || '').toUpperCase() === R)
  if (!cible) cible = toutes.find((r) => r.code === C && /quinte|global/i.test(JSON.stringify(r)))
  if (!cible) cible = toutes.find((r) => r.code === C)
  if (!cible) throw new Error(`course ${courseId} introuvable dans le programme`)

  onProgress(`course #${cible.id} — ${cible.name}`, 15)
  const detail = await ccJSON(`${CC_BASE}/api/race/${cible.id}?date=${cible.date || date}`)
  if (!detail || detail.__err || !detail.runners) {
    throw new Error(`détail indisponible (${(detail && detail.__err) || 'vide'})`)
  }

  // les 5 dernières courses de chaque cheval
  const forms = {}
  for (const r of detail.runners) {
    const n = parseInt(r.number, 10)
    if (!Number.isFinite(n)) continue
    forms[n] = { horse: r.horse_name, runs: (r.forms || []).slice(0, 5).map((f) => ({
      date: f.date, nom: f.track, dist: f.distance || null,
      place: f.place == null ? null : (parseInt(f.place, 10) || 0),
      racetype: f.racetype, weight: f.weight,
    })) }
  }

  // une requête de programme par date, pour retrouver l'hippodrome.
  // On prend le programme de casacourses LUI-MÊME : les noms y sont
  // identiques à ceux des `forms`, donc la correspondance est exacte.
  const dates = [...new Set(Object.values(forms).flatMap((f) => f.runs.map((r) => r.date).filter(Boolean)))]
    .sort().reverse()
  onProgress(`${dates.length} dates à résoudre…`, 30)

  const table = {}
  let fait = 0
  const parallel = 6
  for (let i = 0; i < dates.length; i += parallel) {
    await Promise.all(dates.slice(i, i + parallel).map(async (dt) => {
      try {
        const pr = await ccJSON(`${CC_BASE}/api/programme?date=${dt}`)
        for (const m of (pr.meetings || [])) {
          const code = codeHippo(m.track) || codeHippo((m.label || '').replace(/^\S+\s+/, ''))
          if (!code) continue
          for (const c of (m.races || [])) table[norm(c.name)] = code
        }
      } catch (e) { /* date sans programme : on garde les distances seules */ }
    }))
    fait = Math.min(dates.length, i + parallel)
    onProgress(`hippodromes ${fait}/${dates.length}`, 30 + (fait / dates.length) * 65)
  }

  // on construit les lignes
  const blocs = []
  let hippoConnus = 0, nbForms = 0
  for (const [n, f] of Object.entries(forms).sort((a, b) => +a[0] - +b[0])) {
    const runs = f.runs.map((r) => {
      nbForms++
      const code = table[norm(r.nom)]
      if (code) hippoConnus++
      const sens = code ? (HIPPOS[code].sens || 'D') : 'D'
      //   distance · code · sens · terrain · type · VH · place
      return `${r.dist || '____'} ${code || '__'} ${sens} __ __ __ ${r.place ?? 0}`
    })
    blocs.push(`${n} ${f.horse} | ${runs.join(' | ')}`)
  }
  onProgress('lignes prêtes', 100)

  return {
    texte: blocs.join('\n'),
    forms,
    couverture: { chevaux: blocs.length, forms: nbForms, hippoConnus, datesTestees: dates.length },
  }
}

/* ------------------------------------------- SOURCE DIRECTE (le site) --- */

// Le site n'envoie aucun en-tête CORS : en dev on passe par le proxy Vite
// (/pt -> https://www.pronostics-turf.info). En prod il faut un reverse-proxy.
// /api/pt : la presse. MÊME chemin en local et en ligne (voir vite.config.js)
  const PT_BASE = '/api/pt'

/**
 * Extrait la Récapitulative du HTML : { synthese[], fois[], arrivee, datePage, ordrePosition }.
 *
 * ⚠ ATTENTION À L'ORDRE (bug du 04/10/2026).
 *   Le tableau du site est en 2 colonnes visuelles et l'ordre des <tr> du HTML
 *   n'est PAS forcément l'ordre des positions P1, P2, P3… : sur l'Arc du 04/10
 *   on lisait  1 14 9 11 16 8 10 12 15 7 5 2 4 6 3  au lieu de
 *              1 14 9 16 11 8 15 10 7 12 5 2 3 4 13 6.
 *   La position vraie est dans le <img alt="Pronostic N"> de la 1re cellule.
 *   On la lit et on REMET les lignes dans l'ordre — sinon les blocs G1-G5
 *   sont découpés sur un faux classement, et la méthode ne veut plus rien dire.
 */
export function parseRecapHtml(html) {
  const i = String(html).toUpperCase().indexOf('RECAPITULATIVE')
  if (i < 0) return null
  const seg = String(html).slice(i, i + 9000)

  const brutes = []
  for (const m of seg.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cellules = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
      .map((x) => x[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').replace(/\s+/g, ' ').trim())
    if (cellules.length < 3) continue
    // la 1re cellule porte l'image « Pronostic N » : elle dit la POSITION
    const alt = (m[1].match(/<img[^>]*alt=["']?([^"'>]+)["']?/i) || [])[1] || ''
    const position = parseInt((alt.match(/(\d+)/) || [])[1], 10)
    const num = Number(cellules[1])
    const fois = Number(cellules[2])
    if (!Number.isFinite(num)) continue
    brutes.push({ position: Number.isFinite(position) ? position : null, num, fois: Number.isFinite(fois) ? fois : null })
    if (brutes.length >= 20) break
  }
  if (!brutes.length) return null

  // ⚠ le bon ordre est celui des POSITIONS de la presse, pas celui du HTML
  const avecPos = brutes.filter((x) => x.position != null)
  const trie = avecPos.length >= 2 && avecPos.length >= brutes.length - 1
  const rows = (trie ? avecPos.sort((a, b) => a.position - b.position) : brutes)
    .map((x) => ({ num: x.num, fois: x.fois }))

  const am = String(html).match(/R[ée]sultat\s+QUINTE[^:]*:\s*([\d\s\-–]{5,40})/i)
  return {
    synthese: rows.map((r) => r.num),
    fois: rows.map((r) => r.fois),
    arrivee: am ? am[1].trim() : null,
    datePage: dateDansPage(String(html)),
    ordrePosition: trie,
  }
}

const MOIS_FR = ['janvier', 'février', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet',
  'août', 'aout', 'septembre', 'octobre', 'novembre', 'décembre', 'decembre']

/**
 * ⚠ La date que le site affiche, lue dans son propre HTML.
 * pronostics-turf.info ne montre QUE la course en cours — et il bascule
 * souvent dès l'aube pour le lendemain. Sans cette vérification, on affiche
 * la Synthèse du 04/10 sous la date du 03/10.
 */
export function dateDansPage(html) {
  const sansAccent = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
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
  if (iso) return iso[3] + '-' + iso[2] + '-' + iso[1]
  const fr = h.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/)
  if (fr) return String(fr[1]).padStart(2, '0') + '-' + String(fr[2]).padStart(2, '0') + '-' + fr[3]
  return null
}

/** La date demandee est-elle bien celle que le site affiche ? */
export function siteCorrespondALaDate(datePage, dateDemandee) {
  if (!datePage || !dateDemandee) return true
  return enJJMM(datePage) === enJJMM(dateDemandee)
}

/** Normalise « 2026-10-04 » ou « 04-10-2026 » ou « 04/10 » en « 04-10 ». */
export function enJJMM(x) {
  const t = String(x).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(8, 10) + '-' + t.slice(5, 7)
  const m = t.match(/^(\d{1,2})[-/](\d{1,2})/)
  return m ? m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : t.slice(0, 5)
}
/** Archive locale sur disque (data/synthese.json), ecrite par le collecteur. */
export async function fetchArchiveDisque() {
  const r = await fetch('/data/synthese.json', { headers: { Accept: 'application/json' } })
  if (!r.ok) throw new Error('archive HTTP ' + r.status)
  return r.json()
}

/* ============================================================== EQUIDIA ===
 * LE MARCHÉ, en direct.
 *
 * equidia.fr rend sa page Angular complète : tout l'état du marché est collé
 * dans <script id="serverApp-state">. La clé `courses/…/pari_simple` donne, pour
 * chaque partant, `rapp_evol` (la cote), `rapp_ref` (celle d'ouverture) et
 * `tendance_signe` (+ / − / =).
 *
 *   https://www.equidia.fr/courses/2026-10-05/R1/C1
 *
 * pro.casacourses.com ne donne `odd` que sur les courses TERMINÉES. Equidia
 * donne la cote du jour : c'est la seule source libre trouvée qui a le marché
 * AVANT le départ. Le site n'envoyant aucun en-tête CORS, on passe par le
 * proxy Vite `/eq` (voir vite.config.js).
 * ========================================================================= */
export const EQ_BASE = '/api/eq'

/** Extrait le JSON du marché d'une page Equidia. Renvoie { num: {...} }. */
export function parseCotesEquidia(html, date, r, c) {
  const m = String(html).match(/<script id="serverApp-state" type="application\/json">([\s\S]*?)<\/script>/)
  if (!m) return {}
  const txt = m[1]
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  let etat
  try { etat = JSON.parse(txt) } catch (e) { return {} }
  const brut = etat[`courses/${date}/R${r}/C${c}/pari_simple`] || []
  const out = {}
  for (const x of brut) {
    if (!x.rapp_evol || x.rapp_evol <= 0) continue
    out[x.num_partant] = {
      num: x.num_partant,
      nom: x.cheval?.nom_cheval || '',
      cote: x.rapp_evol,
      ouverture: x.rapp_ref ?? null,
      tendance: x.tendance_signe || '=',
      favori: !!x.favori,
      heure: x.heure_rap_evol || null,
    }
  }
  return out
}

/** Les cotes d'une course (`2026-10-05_R1_C1`). {} si le proxy est indisponible. */
export async function fetchCotes(courseId) {
  const m = String(courseId || '').match(/^(\d{4}-\d{2}-\d{2})_R(\d+)_C(\d+)$/)
  if (!m) return {}
  const [, d, r, c] = m
  try {
    const rep = await fetch(`${EQ_BASE}/courses/${d}/R${r}/C${c}`, { headers: { Accept: 'text/html' } })
    if (!rep.ok) return {}
    return parseCotesEquidia(await rep.text(), d, r, c)
  } catch (e) { return {} }
}

/* ═════════════════════════════════════════════ LES CONDITIONS DE LA COURSE ═══
 * 24/10/2026 — la page affichait « — non publié » sur 6 lignes sur 10.
 *
 * ⭐ POURQUOI : pro.casacourses.com ne publie PAS `track_type`,
 *    `track_condition`, `prize`, `weather_temp` (mesuré sur le Quinté du
 *    24/10, PRIX DE BEAUNE R1C3 Compiègne : ces clés sont absentes, pas
 *    vides). Ce n'était donc pas un bug de lecture : la source n'a pas la
 *    donnée. Il fallait aller la chercher ailleurs — et surtout ne pas
 *    l'inventer (AGENTS.md §7).
 *
 * ⭐ OÙ ELLE EST (vérifié course par course le 24/10/2026) :
 *
 *    | champ        | source        | clé                              |
 *    |--------------|---------------|----------------------------------|
 *    | piste        | Equidia       | `lib_piste_course`  (« Herbe »)  |
 *    | allocations  | Equidia       | `montant_total_allocation`       |
 *    | tirelire     | Equidia       | `is_tirelire`                    |
 *    | météo        | Equidia       | `reunion.meteo_temperature` …    |
 *    | catégorie    | Equidia       | `categ_course` (« HANDICAP »)    |
 *    | conditions   | Equidia       | `conditions_txt_course`          |
 *    | terrain      | turf-france   | `reu.php?view=program` → « Terrain : … » |
 *
 *    ⚠ Le TERRAIN n'est PAS chez Equidia (cherché dans tout l'état : seules
 *      les `apt_terrain` par cheval existent, ce n'est pas le terrain du
 *      jour). turf-france le publie par course, dans la 9ᵉ cellule de la
 *      ligne du programme — c'est déjà ce que lit `backend/ANALYSE/turfFrance.js`.
 *
 *    ⚠ La CORDE d'une course d'obstacle n'existe pas (pas de départ en
 *      ligne) : on la laisse « non publié » plutôt que d'y mettre la piste,
 *      comme le faisait l'ancien code (`Corde: c.track_type`).
 *
 * Les deux appels partent EN MÊME TEMPS et ne jettent jamais : si une source
 * tombe, on garde ce que l'autre a donné.
 * ========================================================================= */

const TF_BASE = '/api/tf'

/** Le terrain du jour pour R{r}C{c}, lu dans la page programme de turf-france. */
export function terrainTf(html, r, c) {
  const h = String(html).replace(/&amp;/g, '&')
  for (const m of h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const lien = m[1].match(/view=detail&date=\d{4}-\d{2}-\d{2}&reunion=R(\d+)&course=C(\d+)/)
    if (!lien || Number(lien[1]) !== Number(r) || Number(lien[2]) !== Number(c)) continue
    const cells = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map((x) => x[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim())
    const t = ((cells[8] || '').match(/Terrain\s*:\s*([^0-9]+)/i) || [])[1]
    return t ? t.trim() : ''
  }
  return ''
}

/** Les conditions publiées par Equidia (piste, allocation, tirelire, météo…). */
export function parseConditionsEquidia(html, date, r, c) {
  const m = String(html).match(/<script id="serverApp-state" type="application\/json">([\s\S]*?)<\/script>/)
  if (!m) return {}
  const txt = m[1]
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  let etat
  try { etat = JSON.parse(txt) } catch (e) { return {} }
  const co = etat[`v2/courses/${date}/R${r}/C${c}`]
  if (!co) return {}
  const re = co.reunion || {}
  const out = {}
  if (co.lib_piste_course) out.lib_piste = co.lib_piste_course
  if (co.categ_course) out.categorie = co.categ_course
  if (co.conditions_txt_course) out.comment = co.conditions_txt_course
  if (co.lib_parcours_course) out.parcours = co.lib_parcours_course
  if (typeof co.is_tirelire === 'boolean') out.tirelire = co.is_tirelire

  /* « 98.000,00 euros » → « 98 000 € » (le format de la source est illisible) */
  const brut = String(co.montant_total_allocation || '')
  if (brut) {
    const n = Number(brut.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, ''))
    const euro = /euro|€/i.test(brut)
    out.allocation = n ? n.toLocaleString('fr-FR') + (euro ? ' €' : '') : brut
  }

  const t = re.meteo_temperature
  if (t != null && t !== '') {
    const neb = re.meteo_nebulosite_libelle_court || ''
    out.meteo = String(t).replace('.', ',') + '°C' + (neb ? ' · ' + neb : '')
  }
  return out
}

/** Toutes les conditions d'une course (`2026-10-24_R1_C3`). {} si rien. */
export async function fetchConditions(courseId) {
  const m = String(courseId || '').match(/^(\d{4}-\d{2}-\d{2})_R(\d+)_C(\d+)$/)
  if (!m) return {}
  const [, d, r, c] = m
  const [eq, tf] = await Promise.all([
    fetch(`${EQ_BASE}/courses/${d}/R${r}/C${c}`, { headers: { Accept: 'text/html' } })
      .then((x) => (x.ok ? x.text() : '')).then((h) => (h ? parseConditionsEquidia(h, d, r, c) : {}))
      .catch(() => ({})),
    fetch(`${TF_BASE}/php/reu.php?view=program&date=${d}`, { headers: { Accept: 'text/html' } })
      .then((x) => (x.ok ? x.text() : '')).then((h) => (h ? terrainTf(h, r, c) : ''))
      .catch(() => ''),
  ])
  const out = { ...eq }
  if (tf) out.terrain = tf
  return out
}

/* ⭐ LE BADGE MARCHÉ — le rang de cote de chaque partant (16/10/2026).
 *
 * §11.22 : le marché n'entre PAS dans la sélection (c'est le rang de presse qui
 * choisit) — il informe. Mais il informe FORT. Mesuré sur 96 Quintés à presse
 * réelle (tools/fiabilite.mjs), parmi les chevaux CITÉS PAR LA PRESSE, ceux que
 * le marché place dans ses 3 premières cotes finissent dans les 5 premiers :
 *
 *     top 3 du marché ....... 52,1 %   |   6e-12e ............ 34,0 / 28,7 %
 *     4e-5e du marché ....... 42,7 %   |   13e et au-delà .... 13,1 %
 *     tous les cités ........ 32,9 %
 *
 * Le badge le dit sur la boule, le panneau de mesure montre la table entière.
 * Rien de tout cela ne change QUI entre dans la grille : c'est un repère.
 * Chiffres : tools/fiabilite.mjs → data/fiabilite.json (jamais saisis à la main).
 */
export function rangsMarche(cotes) {
  if (!cotes) return {}
  const nums = Object.keys(cotes).map(Number).filter((n) => coteDe(cotes, n) != null)
  nums.sort((a, b) => coteDe(cotes, a) - coteDe(cotes, b) || a - b)
  return Object.fromEntries(nums.map((n, i) => [n, i + 1]))
}

/** Les 4 bandes du badge — les seuils sortent de la mesure, pas de l'intuition. */
export function bandeMarche(rang) {
  if (rang == null) return null
  if (rang <= 3) return 'fort'
  if (rang <= 5) return 'bon'
  if (rang <= 12) return 'moyen'
  return 'faible'
}

export const BANDE_MARCHE = {
  fort: { lib: 'top 3 du marché', court: 'M≤3', couleur: '#34d399', fond: 'rgba(52,211,153,.18)' },
  bon: { lib: '4e-5e du marché', court: 'M≤5', couleur: '#38bdf8', fond: 'rgba(56,189,248,.16)' },
  moyen: { lib: '6e-12e du marché', court: 'M6-12', couleur: '#fbbf24', fond: 'rgba(251,191,36,.16)' },
  faible: { lib: '13e et au-delà', court: 'M13+', couleur: '#fb7185', fond: 'rgba(244,63,94,.18)' },
}

/* ⭐ LA FORME DU MARCHÉ — 28/10/2026 (tools/bassmat.mjs).
 *
 * Le seul découpage qui change la LECTURE des cases, et il est mesuré : dans
 * un marché fermé le 4e de G2 (P8) donne 22,7 % de top-5 ; dans un marché
 * normal 29,7 % ; ouvert 26,7 %. Les autres cases ne bougent pas de plus de
 * 4 points. Les seuils ci-dessous sont ceux qui ont servi à découper
 * l'archive : les changer oblige à relancer `node tools\bassmat.mjs`.
 *
 *   fermé  : favori ≤ 3,2  ET ≤ 5 chevaux sous 10/1
 *   ouvert : favori ≥ 4,4  OU ≥ 9 chevaux sous 10/1
 *   normal : entre les deux
 *
 * `cle` = null s'il n'y a pas assez de cotes pour décider (6 minimum).
 */
export const SEUILS_FORME = { favFerme: 3.2, sous10Ferme: 5, favOuvert: 4.4, sous10Ouvert: 9 }

export const FORME_MARCHE = {
  ferme: { lib: 'marché fermé', court: 'fermé', detail: 'un favori net, peu de chevaux sous 10/1', couleur: '#38bdf8' },
  normal: { lib: 'marché normal', court: 'normal', detail: 'ni écrasé, ni ouvert', couleur: '#fbbf24' },
  ouvert: { lib: 'marché ouvert', detail: 'pas de favori net, beaucoup de chevaux sous 10/1', court: 'ouvert', couleur: '#fb7185' },
}

export function formeMarche(cotes) {
  const nums = Object.keys(cotes || {}).map(Number).filter((n) => coteDe(cotes, n) != null)
  if (nums.length < 6) return null
  const tri = nums.slice().sort((a, b) => coteDe(cotes, a) - coteDe(cotes, b) || a - b)
  const fav = coteDe(cotes, tri[0])
  const nSous10 = nums.filter((n) => coteDe(cotes, n) < 10).length
  const cle = (fav <= SEUILS_FORME.favFerme && nSous10 <= SEUILS_FORME.sous10Ferme) ? 'ferme'
    : (fav >= SEUILS_FORME.favOuvert || nSous10 >= SEUILS_FORME.sous10Ouvert) ? 'ouvert'
      : 'normal'
  return { cle, ...FORME_MARCHE[cle], fav, nSous10, nb: nums.length, favori: tri[0] }
}

/** La fiabilité mesurée du moteur — tools/fiabilite.mjs. La page la lit telle quelle. */
export async function fetchFiabilite() {
  try {
    const r = await fetch('/data/fiabilite.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/** LES ÉCARTS des places P1..P20 — tools/ecarts.mjs. */
export async function fetchEcarts() {
  try {
    const r = await fetch('/data/ecarts.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/** ⭐ LES DEUX EMPREINTES — tools/empreinte.mjs (19/10/2026).
 *  La bassmat du PODIUM et celle du QUINTÉ, par case du carnet (P1..P20) :
 *  les motifs par groupe, les empreintes exactes, et la courbe « k cases
 *  pour tout tenir ». La page l'affiche telle quelle. */
export async function fetchEmpreinte() {
  try {
    const r = await fetch('/data/empreinte.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/** ⭐ LA BASSMAT DU BLOC — tools/bloc-pm.mjs (21/10/2026).
 *  La CASE (P1..P20) croisée avec la BANDE DU MARCHÉ (M≤3 · M≤5 · M6-12 ·
 *  M13+) : la seule table qui dit QUI prendre À L'INTÉRIEUR d'un bloc — dans
 *  G1, la case P2 en bande « moyen » arrive-t-elle plus souvent que la case P3
 *  en bande « fort » ? Elle porte aussi la mesure : les règles de remplissage
 *  essayées et leur score (podium entier · quinté entier). La page l'affiche
 *  telle quelle — aucun chiffre saisi à la main. */
export async function fetchBlocPm() {
  try {
    const r = await fetch('/data/bloc-pm.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/** ⭐ G5 ET LES 8 CHEVAUX — tools/huit.mjs (28/10/2026).
 *
 *  « G5 est-il nécessaire ? » et « à 8 chevaux, quelle répartition ? ».
 *  Le fichier porte la nécessité au sens du plafond (38,5 % des quintés
 *  contiennent un cheval de P13+), le taux du siège, et le classement des 121
 *  répartitions de 8 chevaux, avec le ticket robuste sur les deux corpus. */
export async function fetchHuit() {
  try {
    const r = await fetch('/data/huit.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/** ⭐ LA BASSMAT DE LA COURSE — tools/bassmat.mjs (28/10/2026).
 *
 *  La seule table qui se lit pour UNE course : la forme de son marché, ce que
 *  donne chaque case (P1..P20) globalement ET par forme, la composition
 *  attendue du podium et du quinté, l'audit des décisions (case gardée contre
 *  case jetée), la calibration et la courbe « combien de cases ».
 *  Aucun chiffre n'est saisi à la main : la page l'affiche tel quel. */
export async function fetchBassmat() {
  try {
    const r = await fetch('/data/bassmat.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/** LE CHOIX DANS G1 ET G2 - tools/choix-g1g2.mjs (16/10/2026).
 *  Où sont les 1-2-3 écartés, ce que vaut le choix contre la quota (§11.16 :
 *  les quotas ne bougent pas), et les 29 règles de choix mesurées une à une. */
export async function fetchChoix() {
  try {
    const r = await fetch('/data/choix.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/** ⭐ LE TYPE DE DÉPART DU TROT — tools/departs.mjs (05/11/2026).
 *  Pour les statistiques ATTELÉ : autostart / volté / monté. */
export async function fetchDeparts() {
  try {
    const r = await fetch('/data/departs.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}


/* =========================================================== CASACOURSES ===
 * ⚠ SEULE SOURCE de données de Bahja-TURF. pro.casacourses.com répond en
 *   CORS '*' et donne TOUT : partants, distance, piste, arrivée, formes,
 *   cotes. L'ancienne API bahja-pmu n'est plus appelée (voir la tête du
 *   fichier) — les deux applications sont séparées.
 *
 *   programme  : /api/programme?date=JJ-MM-AAAA  -> meetings[].races[]
 *   course      : /api/race/{id}?date=JJ-MM-AAAA  -> runners[], results[]
 * ========================================================================= */
const CC_API = CC_BASE + '/api'

/** devise réelle par course (le détail annonce « DH » partout — c'est faux) */
const currencies = {}

export async function fetchProgrammeCC(date) {
  const j = await getJSON(`${CC_API}/programme?date=${date}`)
  return j.meetings || []
}

/** Redirection Quinté d'Equidia (R/C + date), via le proxy /eq (navigateur).
 *  null si illisible. La DATE est renvoyée avec : ne croire la redirection
 *  que si elle est datée du JOUR demandé (le matin elle pointe encore hier).
 *  14/10/2026 : second départage quand la Synthèse manque. */
export async function redirectionQuinteEQ(date) {
  const urls = [`${EQ_BASE}/programme-courses/${date}`, `${EQ_BASE}/courses/${date}/R1/C1`]
  for (const u of urls) {
    try {
      const rep = await fetch(u, { headers: { Accept: 'text/html' } })
      if (!rep.ok && rep.status >= 500) continue
      const html = await rep.text()
      const m = String(html).match(/<script id="serverApp-state" type="application\/json">([\s\S]*?)<\/script>/)
      if (!m) continue
      const txt = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
      const j = JSON.parse(txt)
      const redir = (j && j.quinte && j.quinte.redirection) || ''
      const mm = String(redir).match(/\/courses\/(\d{4}-\d{2}-\d{2})\/R(\d+)\/C(\d+)/)
      if (mm) return { date: mm[1], r: mm[2], c: mm[3] }
    } catch (e) { /* URL suivante */ }
  }
  return null
}

/* ⚠ 11/11/2026 — LE PMU, AUTORITÉ SUR « QUELLE COURSE EST LE QUINTÉ ».
 * ─────────────────────────────────────────────────────────────
 * Le PMU garde le programme même pour les courses passées, et chaque course
 * porte la liste de ses paris : celle qui a le pari `QUINTE_PLUS` EST le
 * Quinté. C'est une lecture, pas un devinement.
 *
 * ⚠ le PMU n'a AUCUN en-tête CORS (§23.1) : le navigateur passe par le
 *   relais `/api/pmu` (api/pmu.js + le middleware de dev), le job (node)
 *   appelle l'adresse directement. */
const PMU_BASE = typeof window === 'undefined'
  ? 'https://online.turfinfo.api.pmu.fr'
  : '/api/pmu'

/** La course Quinté d'une date d'après le PMU — null si le PMU ne répond pas. */
export async function quintePMU(date) {
  const d = String(date || '')
  const jjmm = `${d.slice(8, 10)}${d.slice(5, 7)}${d.slice(0, 4)}`
  if (!/^\d{8}$/.test(jjmm)) return null
  try {
    const j = await getJSON(`${PMU_BASE}/rest/client/61/programme/${jjmm}`)
    const reus = (j && j.programme && j.programme.reunions) || []
    for (const re of reus) {
      /* ⚠ on ne garde que la FRANCE : le programme PMU liste aussi des
       * réunions étrangères (Chili, États-Unis…) qui peuvent porter un
       * Quinté local. Le Quinté qu'on joue est français (§10). */
      const pays = (re.pays && (re.pays.code || re.pays.libelle)) || ''
      if (!/^FR/i.test(String(pays))) continue
      for (const c of re.courses || []) {
        const paris = (c.paris || []).map((p) => p.codePari || p.typePari || '')
        if (paris.includes('QUINTE_PLUS') || paris.includes('QUINTE')) {
          return {
            r: Number(re.numOfficiel) || 0,
            c: Number(c.numOrdre) || 0,
            hippo: (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelle)) || '',
            pays: (re.pays && (re.pays.code || re.pays.libelle)) || '',
            nom: c.libelle || '',
            distance: Number(c.distance) || null,
            discipline: c.discipline || '',
            partants: Number(c.nombreDeclaresPartants) || 0,
          }
        }
      }
    }
  } catch (e) { /* PMU muet : on garde l'ancien chemin */ }
  return null
}

/** Retrouve chez casacourses la course que le PMU désigne (réunion + n°).
 *  ⭐ 13/11/2026 — casacourses liste AUSSI la réunion marocaine du jour
 *  (Casablanca R1 C4 · id `pmu-…`) en parallèle de la réunion française du
 *  même numéro (Vincennes R1 C4). L'ancien départage (`startsWith('pmu-')`)
 *  ne départageait PLUS rien : les DEUX réunions sont préfixées `pmu-` et la
 *  première du programme (Casablanca) gagnait → la carte affichait le Quinté
 *  Maroc le 13/11/2026.
 *  Départage DÉTERMINISTE : ① l'hippodrome du PMU (VINCENNES) prime sur tout ;
 *  ② le pays FR quand le PMU dit FRA ; ③ le préfixe `pmu-` en dernier recours. */
export function courseDuPMU(ms, pmu) {
  if (!pmu || !pmu.r || !pmu.c) return null
  const norm = (s) => String(s || '').toUpperCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '')
  const cible = norm(pmu.hippo)
  const pmuFR = /^FR/i.test(String(pmu.pays || ''))
  let best = null
  for (const m of ms || []) {
    for (const r of m.races || []) {
      const parPMU = Number(r.pmu_reunion) === pmu.r && Number(r.pmu_course) === pmu.c
      const parCode = String(m.reunion_code || '') === 'R' + pmu.r && String(r.code || '') === 'C' + pmu.c
      if (!parPMU && !parCode) continue
      const hippo = norm(m.track)
      const hippoMatch = !!cible && !!hippo && (hippo === cible || hippo.includes(cible) || cible.includes(hippo))
      const paysMatch = pmuFR && String(m.country || '').toUpperCase() === 'FR'
      const prefere = String(m.id || '').startsWith('pmu-')
      const score = (hippoMatch ? 100 : 0) + (paysMatch ? 10 : 0) + (prefere ? 1 : 0)
      if (!best || score > best.score) best = { m, r, prefere, score }
    }
  }
  return best
}

/** La course Quinté d'une date (available_bet_types contient sorec_quinte). */
/** La course Quinté FRANÇAISE d'une date (available_bet_types contient sorec_quinte).
 *  ⚠ le Maroc sort aussi avec sorec_quinte : on le jette sur meeting.country. */
export async function chercherQuinteCC(date) {
  const ms = await fetchProgrammeCC(date)
  const synthe = new Set(SYNTHESE_A_ATTENDRE)

  /* ── 0. ⭐ LE PMU DIT QUELLE COURSE EST LE QUINTÉ (11/11/2026) ─────────
   * On le demande AVANT tout devinement, et sa réponse prime.
   *
   * POURQUOI (mesuré sur les 37 dates archivées) : casacourses ne garde les
   * paris que LE JOUR MÊME. Le soir — et pour toute course passée —
   * `available_bet_types` est VIDE, et l'ancien repli (deviner la course par
   * la COUVERTURE de la Synthèse de presse) choisissait parfois la MAUVAISE
   * course :  10/10 (Caen R1 C4 2450 m au lieu de C3) · 11/05 (Vincennes R1 C1
   * 2100 m au lieu de C3) · 11/10 (Fontainebleau R1 C4 1200 m au lieu de
   * Vincennes R2 C3). La Synthèse cite 16 numéros et TOUTE course de 16
   * partants porte les numéros 1..16 : la couverture vaut donc 1 pour la
   * mauvaise course comme pour la bonne — le départage par la dotation ne
   * restaure rien.
   *
   * Le PMU, lui, garde le programme : la course qui porte le pari QUINTE_PLUS
   * EST le Quinté. Aucune couverture, aucune dotation, aucun devinement. */
  const pmu = await quintePMU(date)
  if (pmu) {
    const cand = courseDuPMU(ms, pmu)
    if (cand) return { m: cand.m, r: cand.r, ratio: 1 }
  }

  // ⚠ la page Quinté ne joue QUE la France (AGENTS.md §10) : exit l'Italie,
  //   l'Espagne et les USA que casacourses mélange dans le programme.
  /* ⭐ 13/11/2026 — LE QUINTÉ MAROC PORTE AUSSI `sorec_quinte`.
   *   Le soir (le Quinté français est couru, ses paris sont effacés), le SEUL
   *   candidat `sorec_quinte` restant était Casablanca (PRIX ARIKA, 11
   *   partants) : il s'imposait avec ~11/17 de la Synthèse, et la carte
   *   affichait le Quinté Maroc — 13/11/2026 : conditions fausses, partants
   *   faux, ticket gelé dessus.
   *   RÈGLE : le Maroc est JETÉ dans TOUS les chemins, même s'il est le seul
   *   candidat. Un meeting tagué MA dont l'hippodrome n'est PAS marocain
   *   (cas Reims, 14/10/2026) passe quand même : on juge l'HIPPODROME, pas
   *   le drapeau. */
  const piste = (s) => String(s || '').toUpperCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^A-Z]/g, '')
  const MA = new Set(['KHEMISSET', 'CASABLANCA', 'MARRAKECH', 'MEKNES', 'RABAT', 'ELJADIDA', 'SETTAT', 'KHOURIBGA', 'BENGUERIR', 'SAFI', 'KENITRA', 'FES', 'OUJDA', 'TANGER', 'AGADIR'])
  const estMarocain = (m) => MA.has(piste(m && m.track))
  const estEligibleFrance = (m) =>
    String((m && m.country) || '').toUpperCase() === 'FR' || !estMarocain(m)
  const fr = ms.filter(estEligibleFrance)

  // ── 1. le cas nominal : la course annonce sorec_quinte — FRANCE UNIQUEMENT.
  //   ⚠ 14/10/2026 : casacourses étiquette Reims (le Quinté, FR) en country
  //   MA. L'ancien filtre FR jetait le vrai Quinté et ne gardait que
  //   Cabourg → conditions + ticket faux. On juge donc l'hippodrome, pas le
  //   drapeau (voir estEligibleFrance).
  const tous = []
  for (const m of ms) {
    for (const r of m.races || []) {
      if ((r.available_bet_types || []).includes('sorec_quinte')) tous.push({ m, r })
    }
  }
  const eligibles = tous.filter((c) => estEligibleFrance(c.m))
  if (eligibles.length) {
    if (synthe.size) {
      let best = null
      for (const c of eligibles) {
        const nums = new Set((c.r.runners || []).map((x) => Number(x.number)))
        let cover = 0
        for (const x of synthe) if (nums.has(x)) cover++
        const ratio = cover / synthe.size
        if (!best || ratio > best.ratio) best = { ...c, ratio }
      }
      if (best.ratio > 0) return best
    }
    try {
      const redir = await redirectionQuinteEQ(date)
      if (redir && redir.date === date) {
        const cand = eligibles.find((c) => String(c.m.reunion_code || '') === 'R' + redir.r)
        if (cand) return { ...cand, ratio: 0 }
      }
    } catch (e) { /* repli ci-dessous */ }
    const p1 = eligibles.find((c) => (c.m.reunion_code || 'R9') <= 'R2') || eligibles[0]
    return { ...p1, ratio: 0 }
  }
  /* ⭐ 13/11/2026 — PLUS AUCUN candidat français (le Quinté a couru, ses
   *    paris sont effacés — le soir, c'est systématique). L'ancien code
   *    REPLIAIT sur `tous`, c'est-à-dire sur le Maroc : la carte affichait
   *    Casablanca. On ne replie plus JAMAIS : on passe au 1bis (couverture
   *    de la Synthèse sur toutes les réunions de France). */

  /* ── 2. ⚠ REPLI DE COUVERTURE (13/11/2026 élargi).
   *      available_bet_types VIDE (le soir, le Quinté français est couru et
   *      ses paris sont effacés) : on identifie le Quinté par la Synthèse de
   *      la presse — elle ne cite QUE le Quinté.
   *      ⭐ PLUS DE LIMITE R1/R2 : le Quinté est en R1 presque toujours, mais
   *      s'il n'y est pas, le candidat « le moins couvert » l'emportait sur
   *      du silence. On passe R1/R2 d'abord (l'Arc, R1 C5, reste prioritaire),
   *      puis TOUTES les réunions de France (id pmu-*, ≥ 10 partants).
   *      Le Maroc n'entre JAMAIS ici (fr est déjà filtré). */
  const pool = fr
    .filter((m) => (m.id || '').startsWith('pmu-'))
    .sort((a, b) => (a.reunion_code || 'R99').localeCompare(b.reunion_code || 'R99', 'en', { numeric: true }))
  if (!pool.length) return null

  // R1 puis R2 d'abord, puis le reste — dans l'ordre des réunions.
  const r12 = pool.filter((m) => /^R[12]$/.test(m.reunion_code || ''))
  const reste = pool.filter((m) => !/^R[12]$/.test(m.reunion_code || ''))
  const ordonnes = [...r12, ...reste]

  let best = null
  for (const m of ordonnes) {
    const premierePasse = r12.includes(m)
    for (const r of m.races || []) {
      if ((r.starters || 0) < 10) continue
      let det = null
      try { det = await getJSON(`${CC_API}/race/${r.id}?date=${date}`) } catch (e) { continue }
      const nums = new Set((det.runners || []).map((x) => Number(x.number)))
      let cover = 0
      for (const x of synthe) if (nums.has(x)) cover++
      const ratio = synthe.size ? cover / synthe.size : 0
      const dotations = Number(String(det.prize || '').replace(/[^0-9]/g, '')) || 0
      // couverture d’abord, puis la plus grosse dotation
      const score = ratio * 1e12 + dotations
      if (!best || score > best.score) {
        best = { m, r: { ...r, runners: det.runners }, det, ratio, score }
        // couverture parfaite ET gros prix : on peut s’arrêter
        if (ratio === 1 && dotations > 1e6) return best
      }
    }
    /* la passe R1/R2 a tranché avec une couverture parfaite : inutile
     * d'élargir (et de multiplier les appels) */
    if (premierePasse && best && /^R[12]$/.test(best.m.reunion_code || '') && best.ratio === 1) return best
  }
  return best
}

/** Détail d'une course casacourses, au format attendu par le reste du moteur. */
export async function fetchRaceCC(id, date) {
  const j = await getJSON(`${CC_API}/race/${id}?date=${date}`)
  if (!currencies[id]) {
    // le détail annonce « DH » même pour une course française :
    // on récupère la vraie devise dans le programme.
    try {
      for (const m of await fetchProgrammeCC(date)) {
        const r = (m.races || []).find((x) => x.id === id)
        if (r?.pursecurrency) currencies[id] = r.pursecurrency
      }
    } catch (e) { /* on garde la devise du détail */ }
  }
  const participants = (j.runners || [])
    .filter((r) => r.status !== false || r.number)
    .map((r) => ({
      num: Number(r.number),
      nom: r.horse_name || '',
      sexe: r.horse_gender || '',
      age: r.horse_age ?? null,
      jockey: r.jockey_name || '',
      entraineur: r.horse_trainer || '',
      poids: r.weight ?? null,
      cote: r.odd_numeric ?? null,
      musique: r.performance || '',
      forme: 0,
      depart: Number(r.number),
    }))
  const arrivee = (j.results || []).slice(0, 5).map((x) => Number(x.number)).filter(Boolean)
  return {
    courseId: j.id,
    arrivee: arrivee.length >= 5 ? arrivee : null,
    participants,
    discipline: j.type || '',
    distance: j.distance || null,
    nbPartants: j.runner_count || participants.length,
    hippodrome: j.track_name || '',
    terrain: j.track_condition || null,
    piste: j.track_type || '',
    prix: j.prize || j.name || '',
    pays: j.country || '',
    devisee: (currencies[id] || j.currency_symbol || ''),
    forme: (j.runners || []).map((r) => r.performance || ''),
    raw: j,
  }
}

/** La clé Equidia « 2026-10-05_R1_C1 ».
 *  ⚠ casacourses ne donne NI la réunion NI le numéro de course sur la course :
 *    la réunion est `meeting.reunion_code`, et le numéro de course = la place
 *    de la course dans `meeting.races` (l'ordre y est 1, 2, 3…). */
export function cleEquidia(date, m, r) {
  if (!m || !r) return null
  /* ⚠ 07/10/2026 : `meeting.reunion_code` est VIDE chez casacourses (le
   *    programme affiche « RR2 », « RR1 »…). Avec une réunion vide on
   *    construisait `…_R_C3` — une clé fausse, et l'erreur « course
   *    indisponible ». On tente donc trois sources, dans cet ordre :
   *      ① la course elle-même (`r.pmu_course`) — la plus fiable ;
   *      ② la réunion (`m.reunion_code`), si elle est renseignée ;
   *      ③ la position dans `m.races` (1-indexée). */
  const cnum = String(r.pmu_course || '').replace(/\D/g, '')
  const reunion = String(m.reunion_code || '').replace(/\D/g, '')
  if (cnum) return `${date}_R${reunion || 1}_C${cnum}`
  const idx = (m.races || []).findIndex((x) => x && x.id === r.id)
  if (idx < 0) return null
  return `${date}_R${reunion || 1}_C${idx + 1}`
}

/** Programme + course Quinté en un seul appel : c'est le chemin de la page. */
export async function chargerCourseCC(date, synthese = []) {
  SYNTHESE_A_ATTENDRE = Array.isArray(synthese) ? synthese.filter(Number.isFinite) : []
  try {
    const q = await chercherQuinteCC(date)
    if (!q) return null
    const det = await fetchRaceCC(q.r.id, date)
    const cle = cleEquidia(date, q.m, q.r)
    /* ⭐ 24/10/2026 — les conditions que casacourses ne publie pas (piste,
     *   terrain, allocations, tirelire, météo) sont complétées ici, une fois,
     *   pour les DEUX chemins de la page (chargement du jour et archive).
     *   `fetchConditions` ne jette jamais : au pire `raw` reste comme avant. */
    const cond = await fetchConditions(cle).catch(() => ({}))
    return { ...det, cle, cover: q.ratio, raw: { ...det.raw, ...cond } }
  } catch (e) {
    return null
  }
}

let SYNTHESE_A_ATTENDRE = []

/* ------------------------------------------------------------- SITE --- */

/** Récapitulative du jour, lue directement sur le site (via le proxy /pt). */
export async function fetchRecapSite() {
  const r = await fetch(`${PT_BASE}/`, { headers: { Accept: 'text/html' } })
  if (!r.ok) throw new Error(`site HTTP ${r.status}`)
  const html = await r.text()
  const p = parseRecapHtml(html)
  if (!p) throw new Error('Récapitulative introuvable dans la page')
  return p
}

/**
 * Le classement qui remplit les quotas.
 *  ⚠ 05/10/2026 : la FORME n’élimine PLUS (ni 4, ni 2, ni 1 point).
 *  La musique est le plus souvent hors-contexte (ni même distance, ni même
 *  piste, ni même sens) : c’est du bruit, pas une preuve. 4 faux négatifs
 *  en 4 courses (11e 2e, 7e 5e, 17e 4e, 8e 3e). AGENTS.md §6 : on écarte sur
 *  le PHYSIQUE, jamais sur la forme.
 *  Restent éliminatoires : ① distance (+4000), ③ niveau (+1000).
 *  Le flag forme reste calculé et archivé (dataset) — il ne classe plus.
 */
export function clePhysique(x) {
  const ech = [x.f?.[0]?.ok ? 0 : 4, 0, x.f?.[2]?.ok ? 0 : 1]
  return (ech[0] + ech[1] + ech[2]) * 1000 - (x.s?.global ?? 0)
}

export function classerPhysique(liste) {
  return [...liste].sort((a, b) => clePhysique(a) - clePhysique(b))
}

/* -------------------------------------------------------------- GRILLE --- */

/** Le groupe d’une CASE (slot) : 1-4 → G1, 5-8 → G2, 9-10 → G3, 11-12 → G4, 13+ → G5.
 *  « P » = NUMÉRO DE CASE (colonnes : P1,P2 | P3,P4 | …), PAS le rang presse.
 *  Mêmes chiffres que les rangs presse — mais quand la parité dérive,
 *  c’est le slot qui commande (ex. 04/10 : le 16 est case P4 → G1).
 */
export function groupeDeSlot(slot) {
  if (slot <= 4) return 'G1'
  if (slot <= 8) return 'G2'
  if (slot <= 10) return 'G3'
  if (slot <= 12) return 'G4'
  return 'G5'
}

/* ⚠ QUOTAS — la méthode écrite (§11.2 / §11.9) : G1 2 ou 3 · G2 2 ou 3 · G3 1 ·
 * G4 1 · G5 0 ou 1. Le seul travail permis est le CHOIX du cheval À L'INTÉRIEUR
 * d'un bloc. Toute modification des quotas est une décision de l'utilisateur.
 *
 * ⭐ 28/10/2026 — 3-2-1-1-1 = 8 CHEVAUX (§11.40, DÉCISION DE L'UTILISATEUR).
 *   « 3-2-1-1-1 هذه هي الاقوى، المشكل في الاختيارات فقط »
 *   « اريد تمانية خيول فقط »
 *
 * Retour au ticket de 8 de la méthode, G5 compris. Le moteur applique donc
 * G1 3 · G2 2 · G3 1 · G4 1 · G5 1.
 *
 * Ce que la mesure dit, et qu'il faut lire avec la décision (96 Quintés à
 * presse réelle, tools/huit.mjs — métriques denses du §11.25) :
 *
 *   répartition        podium entier   quinté entier   ≥4 du quinté
 *   4-3-1-1-0 (9)         57,3 %          22,9 %          72,9 %
 *   3-2-1-1-1 (8)         38,5 %           8,3 %          43,8 %
 *   4-2-1-1-0 (8)         47,9 %          12,5 %          56,3 %
 *
 * → le 9ᵉ cheval valait +14,6 points de quinté. À 8 chevaux, la meilleure
 *   répartition mesurée est 4-2-1-1-0 (12,5 %) ; 3-2-1-1-1 est retenue par
 *   décision de l'utilisateur, pas par le chiffre. Les deux restent dans la
 *   latitude écrite par la méthode (§11.9 : G1 2 ou 3 · G2 2 ou 3 · G5 0 ou 1).
 *
 * Le CHOIX dans les blocs ne bouge pas : G1-G3 au carnet (place de presse),
 * G4 au marché (§11.23/§11.40). Mesure bloc par bloc : tools/choix32111.mjs.
 *
 * ⭐ 29/10/2026 — LA REVUE DU MOIS (§11.46) : 3-3-1-1-0.
 * La bassmat de l'archive d'octobre (26 Quintés, tools/bassmat-mois.mjs) :
 * 47 arrivants coupés, dont **24 « sièges morts »** — la place du bloc était
 * prise par un cheval qui n'est pas arrivé. Et G5 y est total : **8 sièges
 * morts sur 19 posés, 0 sauvé**. Le siège de G5 passe donc à G2, dont le 4e
 * arrive 26 % du temps.
 *
 *                      podium entier   quinté entier   ≥4 du quinté
 *   le mois (26) — HORS ÉCHANTILLON, jamais utilisé pour choisir
 *     3-2-1-1-1           26,9 %          3,8 %          30,8 %
 *     3-3-1-1-0           30,8 %          7,7 %          34,6 %
 *   les 96 courses — le corpus qui a choisi la règle d'avant
 *     3-2-1-1-1           37,5 %         11,5 %          40,6 %
 *     3-3-1-1-0           40,6 %         12,5 %          47,9 %
 *
 * Même ticket de 8 chevaux : G5 rend son siège, G2 le prend. Aucune boîte
 * (P1-P4 / P5-P8 / P9-P10 / P11-P12 / P13+) ne bouge.
 * `node tools\mois-moteur.mjs` rejoue la comparaison sur les deux corpus.
 *
 * ⚠ Historique, pour ne pas refaire l'erreur :
 *   · §11.26 avait retenu 3-3-1-1-0 avec des chiffres faux : tools/test-quotas.mjs
 *     RÉIMPLÉMENTE le remplissage (sans computeStats) et annonçait 11,5 % pour
 *     3-2-1-1-1 là où le VRAI remplirGrille en donne 8,3 %.
 *   · 21/10/2026 avait retenu 4-3-1-1-0 (9 chevaux) : +14,6 points de quinté
 *     pour un cheval de plus. Le retour à 8 n'est pas une conclusion de la
 *     mesure, c'est la décision de l'utilisateur.
 *   · 28/10/2026 (§11.40) : retour à 3-2-1-1-1 par décision de l'utilisateur.
 *     Le 29/10, la mesure du MOIS (hors échantillon) + le corpus la renversent
 *     tous les deux dans le même sens : le siège de G5 ne tient rien.
 *
 * ⭐ 29/10/2026 — DÉCISION DE L'UTILISATEUR, DÉFINITIVE (§11.49) :
 *     « الكوطة التي لا يجب تغييرها بالمرة هي 3 2 1 1 1 تعتمد كدستور »
 *     → 3-2-1-1-1 est CONSTITUTIONNEL. On ne le re-mesure plus, on ne le
 *       propose plus, on ne le remplace plus. Tout quota qui n'est pas
 *       3-2-1-1-1 est retiré du produit. Le seul travail autorisé est le
 *       CHOIX À L'INTÉRIEUR du bloc : QUI des 4 cases de G1, QUI des 4 de G2,
 *       QUI des 2 de G3, QUI des 2 de G4, QUI dans G5.
 *       C'est `CHOIX_DU_BLOC` qui porte ce choix, pas `quota`.
 * ⭐ 11/12/2026 — RESTAURÉ À 8 CHEVAUX SUR ORDRE DU PROPRIÉTAIRE :
 *     le ticket d'archive (§11.31 : 3-3-1-2-1, 10-11 numéros) « échoue même
 *     avec onze numéros » (11/12 DEAUVILLE : 3/5 PERDU) → retour à la
 *     répartition 8 du §11.26 : G1=3 · G2=3 · G3=1 · G4=1 · G5=0. */
export const GROUPES = [
  { id: 'G1', label: 'G1 · P1-P4', min: 1, max: 4, quota: 3, alt: 3 },
  { id: 'G2', label: 'G2 · P5-P8', min: 5, max: 8, quota: 3, alt: 3 },
  { id: 'G3', label: 'G3 · P9-P10', min: 9, max: 10, quota: 1, alt: 1, obligatoire: true },
  { id: 'G4', label: 'G4 · P11-P12', min: 11, max: 12, quota: 1, alt: 1 },
  { id: 'G5', label: 'G5 · P13-P20', min: 13, max: 20, quota: 0, alt: 0 },
]

/** Le « ticket fixé » : le moteur remplit les quotas, on ne modifie pas à la main. */
export function quotasEffectifs() {
  return GROUPES.map((g) => ({ id: g.id, n: g.quota }))
}

/**
 * Construit la grille : une case par position de presse P1..P(max),
 * répartie dans les groupes G1..G5. `cases` = numéros de chevaux.
 * Retourne aussi `parNum` : place de presse → numéro.
 */
/**
 * Construit la grille.
 *  - `synthese` : numéros dans l'ordre de la Récapitulative de la presse (P1..Pn)
 *  - `runners`   : tous les partants réels — ceux que la presse n'a pas cités
 *                  sont ajoutés à la suite (P(n+1)..), triés par numéro.
 *                  C'est le cas de n°10 aujourd'hui : jamais cité, mais partant.
 */
export function buildGrid(synthese, runners = []) {
  /* ⭐ 16/10/2026 — la presse cite parfois des NON-PARTANTS (retirés) et des
   * cases vides (un littéral `0`). Les garder fabriquait des chevaux fantômes
   * en plein ticket : `0` au 09/10, `18` au 10/10 — des chevaux qui ne courent
   * pas, donc des sièges perdus et des blocs faussés (marché « incomplet »).
   * On ne garde que les partants réels, et on ignore toute valeur ≤ 0. */
  const partants = new Set((runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const synthe = (synthese || [])
    .filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))

  const numAtPlace = {}
  const placeOfNum = {}
  const citePresse = new Set()

  synthe.forEach((num, i) => {
    numAtPlace[i + 1] = num
    placeOfNum[num] = i + 1
    citePresse.add(num)
  })

  // partants absents de la Récapitulative : P(n+1), P(n+2)…
  const manquants = (runners || [])
    .filter((n) => Number.isFinite(n) && placeOfNum[n] == null)
    .sort((a, b) => a - b)
  manquants.forEach((num, k) => {
    const p = synthe.length + 1 + k
    numAtPlace[p] = num
    placeOfNum[num] = p
  })

  // ordre presse complet : rang 1, 2, 3… (manquants inclus)
  const ordrePresse = []
  for (let p = 1; numAtPlace[p] != null; p++) ordrePresse.push({ place: p, num: numAtPlace[p] })
  // ligne du haut = parité du n° de P1, dans l’ordre presse ; bas = l’autre
  const par = (x) => ((x % 2) + 2) % 2
  const pariteHaut = par(numAtPlace[1])
  const haut = ordrePresse.filter((c) => par(c.num) === pariteHaut)
  const bas = ordrePresse.filter((c) => par(c.num) !== pariteHaut)
  // slots : colonne k = slots P(2k-1) en haut, P(2k) en bas
  const slotParNum = {}
  haut.forEach((c, i) => { slotParNum[c.num] = 2 * i + 1 })
  bas.forEach((c, i) => { slotParNum[c.num] = 2 * i + 2 })
  const groupes = GROUPES.map((g) => {
    const cases = []
    for (let p = g.min; p <= g.max; p++) {
      const num = Object.keys(slotParNum).find((k) => slotParNum[k] === p)
      if (num != null) cases.push({ place: placeOfNum[num], num: Number(num), presse: citePresse.has(Number(num)), slot: p })
    }
    return { ...g, cases, quota: Math.min(g.quota, cases.length) }
  })

  const total = groupes.reduce((s, g) => s + g.quota, 0)
  return {
    groupes, parNum: placeOfNum, numAtPlace, slotParNum, synthe, total,
    max: synthe.length + manquants.length,
    manquants,
  }
}

/* ------------------------------------------------- MOTEUR DE SÉLECTION --- */

// points d'une place dans la musique : plus la place est bonne, plus ça vaut
const PTS = { 0: 0, 1: 10, 2: 7, 3: 5, 4: 3, 5: 2, 6: 1, 7: 1, 8: 1, 9: 1 }
const poids = (i) => 1 / (1 + i * 0.55)

/** Découpe la musique `2p4p1p(25)2p1p` → [{pos, disc, year}] (récent → ancien) */
export function decodeMusique(mus) {
  const runs = []
  let year = 26
  const s = String(mus || '')
  let i = 0
  while (i < s.length) {
    const ch = s[i]
    if (ch >= '0' && ch <= '9') {
      let num = ''
      while (i < s.length && s[i] >= '0' && s[i] <= '9') { num += s[i]; i++ }
      if (s[i] === '(') { year = parseInt(num, 10); i++; continue }
      const disc = (s[i] || '').toLowerCase()
      i++
      if (/[a-z]/.test(disc)) runs.push({ pos: parseInt(num, 10), disc, year: 2000 + year })
      continue
    }
    i++
  }
  return runs
}

/** Lettres de discipline reconnues dans une musique pour UNE course donnée.
 *  ⚠ 05/10/2026 : l'attelé s'écrit `a` (pas `t`) — sans ça, TOUTE la forme
 *  d'un Quinté+ de trot valait 0. `m` = monté. Tolérances incluses.
 */
export function lettresDiscipline(discipline) {
  const d = String(discipline || '').toUpperCase()
  if (/ATTEL/.test(d)) return ['a', 't']
  if (/MONT/.test(d)) return ['m']
  if (/HAIE|HURDLE/.test(d)) return ['h']
  if (/STEEPLE|CHASE/.test(d)) return ['s']
  if (/TROT/.test(d)) return ['a', 't', 'm']
  return ['p']
}

/** Score de forme 0..10, pondéré vers le récent, en ne gardant que la discipline du jour. */
export function scoreForme(musique, discipline = 'PLAT') {
  const cibles = lettresDiscipline(discipline)
  const runs = decodeMusique(musique)
  const keep = runs.filter((r) => cibles.includes(r.disc))
  if (!keep.length) return { score: 0, n: 0, serie: [], purite: 0 }
  let num = 0, den = 0
  keep.slice(0, 6).forEach((r, i) => {
    num += poids(i) * (r.pos > 9 ? 0 : (PTS[r.pos] ?? 0))
    den += poids(i)
  })
  return {
    score: +(num / den).toFixed(2),
    n: keep.length,
    serie: keep.map((r) => (r.pos > 9 ? 'X' : r.pos)),
    purite: Math.round((keep.length / Math.max(runs.length, 1)) * 100),
  }
}

/**
 * Score global d'un cheval — SANS la carrière détaillée.
 * Le backend donne : musique, jockey, entraîneur, poids, valeur, âge, stats.
 * Il ne donne PAS : distances, terrains, types des courses passées.
 * Donc ce moteur est un PROVISOIRE : il remplit les quotas, il ne décide pas seul.
 */
export function scoreCheval(p, discipline) {
  const f = scoreForme(p.musique, discipline)
  const car = p.nombreCourses || 0
  const taux = car ? (p.nombreVictoires || 0) / car : 0
  const podiums = car ? ((p.nombrePlacesSecond || 0) + (p.nombrePlacesTroisieme || 0)) / car : 0

  // poids : un cheval qui porte est plus penalise
  const poidsNorm = Math.max(0, Math.min(1, ((p.poids || 55) - 50) / 12))
  // valeur : plus haute = mieux, on recentre sur 35..44
  const valNorm = Math.max(0, Math.min(1, ((p.valeur || 38) - 34) / 10))

  const global = +(f.score * 0.5 + taux * 100 * 0.18 + podiums * 100 * 0.14
    + valNorm * 100 * 0.10 + (100 - poidsNorm * 100) * 0.08).toFixed(2)

  return { ...f, taux: +taux.toFixed(3), podiums: +podiums.toFixed(3), global, poidsNorm, valNorm }
}

/** Range tous les partants par score décroissant. */
export function classerPartants(participants, discipline) {
  return participants
    .map((p) => ({ p, s: scoreCheval(p, discipline) }))
    .sort((a, b) => b.s.global - a.s.global)
}

/** La cote d'un numéro. Accepte { num: {cote} } comme { num: 4.2 }. */
function coteDe(cotes, num) {
  if (!cotes) return null
  const v = typeof cotes.get === 'function' ? cotes.get(num) : cotes[num]
  if (v == null) return null
  const n = typeof v === 'object' ? (v.cote ?? v.odds ?? null) : v
  const x = Number(n)
  return Number.isFinite(x) && x > 0 ? x : null
}

/**
 * Remplit la grille : on prend les meilleurs de chaque groupe jusqu'au quota.
 * G3 est obligatoire : si son score est faible, on le prend quand même.
 * Renvoie la liste des numéros retenus + le détail.
 *
 * ── QUI ENTRE ? — §11.23 (19/10/2026) ────────────────────────────────────
 * Le CHOIX dans chaque bloc vient de `CHOIX_DU_BLOC` :
 *
 *     G1 carnet · G2 carnet · G3 carnet · G4-G5 marché
 *
 * « carnet » = la PLACE DE PRESSE P1..P20 de la case ; « marché » = la cote.
 *
 * ⭐ POURQUOI LA QUEUE PASSE AU MARCHÉ. Mesure du 19/10/2026 sur les 96
 * Quintés à presse RÉELLE et cotes finales de data/quintes.json — le VRAI
 * buildGrid, le VRAI remplirGrille (tools/experience-g5.mjs ≡ ecrire ci-dessous
 * reproduit le ticket du moteur sur 96/96 courses) :
 *
 *     règle                        PAYANTE  couvre+4    5/5     x/5
 *     G1-G3 carnet · G4-G5 marché   37,5 %    17,7 %   11,5 %   2,06   ← RETENU
 *     le carnet partout             38,5 %    19,8 %    8,3 %   2,05
 *     G1 car · G2 mar · G3-G5 car   38,5 %    17,7 %    7,3 %   1,97   (d'avant)
 *     la cote partout               28,1 %    14,6 %    6,3 %   1,82
 *
 * Le 5/5 — ce que paie le Quinté — passe de 7,3 % à 11,5 % (+4,2 points), le
 * x/5 de 1,97 à 2,06 ; en échange la métrique §11.18 PAYANTE (le 1-2-3
 * complet) perd 1 point (38,5 → 37,5), ce qui est dans le bruit. Bootstrap
 * 4 000 tirages appariés contre la règle d'avant : le 5/5 est meilleur dans
 * 89,8 % des tirages.
 *
 * ⚠ La cote n'entre QUE dans la queue. « La cote partout » est mauvaise
 * (28,1 % de PAYANTE) : le haut du carnet reste le seul ordre qui suit
 * l'arrivée (§11.16). G4 et G5 sont les deux blocs que la presse cite le
 * moins — c'est là que le marché la bat.
 *
 * ⚠ La « surprise » de §11.17 (prendre le moins cité des écartés du bloc) a
 * été re-mesurée : elle PERD. Elle reste hors du moteur.
 * Sans cotes — ou cotes incomplètes dans le bloc visé — c'est `carnet` qui
 * décide (la place de presse), jamais la carrière : §11.16.
 *
 * ⭐ R8 (0,9 force P + 0,1 marché) est RETIRÉ DE LA SÉLECTION : 31 % contre
 * 38,5 % sur la même mesure, et §11.19 dit que `stats` n'ordonne QUE le
 * ticket. Règles précédentes (R1→R8) : tools/lab-g3.mjs + historique git.
 * Le score physique n'a aucun pouvoir de tri à l'intérieur d'un bloc (§11.16).
 *
 * ⚠ LE MARCHÉ BOUGE. Les cotes sont relues en continu (toutes les 60 s) :
 * la grille ci-dessus est un instantané. Le ticket à jouer est celui affiché
 * sur la page au moment du départ.
 *
 * ── LE 5e ARGUMENT : `stats` = computeStats(archive) ──────────────────────
 * Depuis le 20/10/2026 il n'ordonne PLUS le ticket : l'ordre suit LA PRESSE
 * (`ordonnerParPresse`, §11.32). Mesure, 96 Quintés : ordonner par les
 * statistiques de podium plaçait les 3 premiers DANS LES TROIS PREMIÈRES CASES
 * 0 fois sur 96 ; l'ordre de la presse le fait 5 fois. `stats` reste accepté
 * (affichage, compatibilité) et `ordonnerParStats` reste exporté.
 */
export function remplirGrille(grille, classement, discipline, cotes = null, stats = null, choixDuBloc = null) {
  const parNum = new Map(classement.map((x) => [x.p.num, x]))
  // le classement arrive DÉJÀ trié : physique (filtres éliminatoires, §5) si
  // une carrière est disponible, sinon ordre du carnet. On respecte cet ordre.
  const rang = new Map(classement.map((x, i) => [x.p.num, i]))
  const ticket = []
  const detail = []

  /* ⭐ 15/10/2026 — CONSTAT MESURÉ (14 courses) : le problème est la
   * SÉLECTION dans le quota, PAS le quota. G1 : max 3 arrivants/4 (6×),
   * jamais 4. G2 : max 3/4 une fois (15/10). 16 ratés G1/G2, TOUS dans
   * le quota (12 prenables cote ou stats, 4 par l'autre lecture). Aucun
   * 9e siège ne se justifie : même à 9, le 15/10 restait incomplet
   * (3 manquants). Le travail est 100% : QUI entre. */
  /* ⭐ 16/10/2026 — R8 « FORCE P » (0,9 force + 0,1 marché) : RETIRÉ DE LA
   * SÉLECTION. §11.19 l'exige : `stats` ne change PAS quels chevaux entrent —
   * seulement l'ORDRE du ticket (`ordonnerParStats`). Mesuré sur 96 Quintés à
   * presse réelle : R8 = 31 % de 1-2-3, le choix ci-dessous = 38,5 % : le R8
   * n'apportait rien et violait la règle. `aStats` reste calculé pour
   * l'information et n'entre plus dans le choix. */
  const aStats = (stats?.parPlace || []).some((st) => st && st.n >= 2)

  /* ⭐ 19/10/2026 — LE CHOIX DANS LE BLOC. Les quotas ne bougent pas (§11.16) :
   * c'est QUI on prend à l'intérieur du bloc qui change.
   * Mesure complète dans le commentaire de `remplirGrille` (§11.23).
   *
   *     G1-G3 carnet · G4-G5 marché   →   5/5 11,5 % · x/5 2,06   ← règle du bloc
   *     le carnet partout             →   5/5  8,3 % · x/5 2,05
   *     (règle d'avant)               →   5/5  7,3 % · x/5 1,97
   *     la cote partout               →   5/5  6,3 % · x/5 1,82
   *
   * Le haut du carnet est le seul ordre qui suit l'arrivée ; la queue (G4,
   * G5) est la zone que la presse cite le moins — le marché y est meilleur.
   * `carnet` = la place de presse P1..P20 de la case (et non son `slot`,
   * qui est le numéro de colonne du carnet papier — mesuré moins bon).
   *
   * ⭐ 21/10/2026 (§11.34) — G5 a quota 0 : plus de siège à remplir, le marché
   * n'y décide plus rien. G1 prend ses 4 et G2 ses 3 : aucun choix là où il
   * coûte le plus cher. Ticket 4-3-1-1-0 = 9 chevaux.
   *
   * ⭐ 20/10/2026 (soir) — G4 PASSE AU CARNET (§11.32). Mesure sur le TRIO,
   * c'est-à-dire les 3 premiers ENSEMBLE dans le ticket (pas place par place) :
   * 372 combinaisons énumérées (62 répartitions de 8 × 6 règles de choix),
   *   G1-G4 carnet → trio 47,9 % (P96, moitiés 47,9 / 47,9) · 50,0 % (R18)    ← retenu
   *   G4 au marché → trio 46,9 % (moitiés 47,9 / 45,8) · 44,4 % (R18)         (avant)
   * Prix payé : le quinté complet passe de 16,7 % à 12,5 % sur P96.
   * C'est le seul point de la grille où les deux métriques divergent : le
   * carnet couvre mieux le trio, le marché signe mieux les quintés. */
  /* ⭐ 07/12/2026 — SIGNAL MARCHÉ (test archive 1069 courses, quinté complet, hors échantillon, 3-3-1-2-1 & 3-3-1-1-0)
   * Cote directe (marché) vs carnet, par groupe :
   *   3-3-1-1-0 : G1 carnet G2-5 direct => 1er 12,73/49,44/3,474  2e 12,71/52,52/3,510 (meilleur que carnet partout sur les 2 moitiés)
   *   3-3-1-2-1 : direct partout => 1er 22,28/69,48/3,871  2e 22,99/70,84/3,901 (meilleur que carnet partout sur les 2 moitiés)
   * PLAT profite le plus (2e moitié 14,55% -> 19,25% en 5/5). OBSTACLE petit échantillon.
   * Règle appliquée : G1 reste carnet (ancre presse), G2-G5 au marché quand cote dispo, sinon repli carnet. */
  const CHOIX_DU_BLOC = { G1: 'carnet', G2: 'marche', G3: 'marche', G4: 'marche', G5: 'marche' }
  /* ⭐ 29/10/2026 — LE MOTEUR DEVIENT DYNAMIQUE (§11.52). Instruction :
   * « je veux que le moteur soit dynamique dans ses choix ». Mesuré : suivre
   * la DÉRIVE du dernier mois (26 courses) PERD sur les deux corpus ; le seul
   * dynamisme qui ne perd RIEN est l'ÉCHANGE FORT dans G3 et G5 :
   *
   *   le carnet garde son ordre, SAUF si la cote de CETTE course dit qu'un
   *   cheval du bloc est ≥ 2 fois plus court que celui du dessus → il passe.
   *
   * Mesure (tools/choix-interne.mjs, ④ et ⑥) :
   *   A (96 Quintés)   x/5 3,29 → 3,31 · 5/5 11,46 % → 12,5 % · podium 37,5 % → 38,54 %
   *   B (26 octobre)   x/5 3,00 → 3,04 · 5/5 = · podium =
   *   jamais négatif sur aucune des quatre métriques, sur les deux corpus.
   * G1 et G2 restent au carnet pur : le haut du carnet n'est pas négociable. */
  /* ⭐ 28/10/2026 — G4 repasse au MARCHÉ, et le commentaire ci-dessus redevient
   * vrai (il disait « G4-G5 marché » alors que la table portait G4 carnet).
   * Mesure à 3-2-1-1-1, 95 Quintés à presse réelle (tools/choix32111.mjs) :
   *
   *   G4 au carnet   quinté 8,4 %   moitiés 8,5 / 8,3
   *   G4 au marché   quinté 11,6 %  moitiés 12,8 / 10,4   ← bootstrap 95,5 %
   *
   * C'est le seul bloc dont l'échange tient dans les deux moitiés ET au
   * bootstrap. G1-G3 restent au carnet (aucune alternative ne gagne), G5
   * reste au marché. */

  for (const g of grille.groupes) {
    const cases = g.cases.map((c) => ({ ...c, s: parNum.get(c.num)?.s || null, ok: parNum.get(c.num)?.ok ?? null }))

    // repli si le classement n'a pas de position exploitable :
    // 3/3 avant 2/3 avant 1/3, puis le score global.
    const tries = cases.slice().sort((a, b) => {
      const ra = rang.get(a.num), rb = rang.get(b.num)
      if (ra != null && rb != null && ra !== rb) return ra - rb
      const oa = a.ok, ob = b.ok
      if (oa != null && ob != null && oa !== ob) return ob - oa
      if (oa != null && ob == null) return -1
      if (oa == null && ob != null) return 1
      const sa = a.s?.global, sb = b.s?.global
      if (sa != null && sb != null) return sb - sa
      if (sa != null) return -1
      if (sb != null) return 1
      return a.place - b.place
    })

    const quota = g.obligatoire ? Math.max(1, g.quota) : g.quota

    /* le choix du bloc : le carnet (rang de presse) ou la cote du marché.
     * ⚠ Sans cote complète sur le bloc, `marche` retombe sur `carnet` (la
     * place de presse) — jamais sur la carrière : §11.16. */
    const surLeMarche = cases.every((c) => coteDe(cotes, c.num) != null)
    /* ⭐ 20/10/2026 — `choixDuBloc` (6ᵉ argument) permet de MESURER une autre
     * règle de choix sans toucher à la production : tools/sept.mjs énumère les
     * 16 combinaisons carnet/marché et les note. Sans argument, la règle
     * ci-dessus s'applique — le comportement de la page ne change pas. */
    const choix = ((choixDuBloc || CHOIX_DU_BLOC)[g.id]) || 'carnet'
    const effectif = choix === 'marche' && !surLeMarche ? 'carnet' : choix
    const retenus = new Set()
    let ordre
    if (effectif === 'marche') {
      ordre = cases.slice()
        .sort((a, b) => coteDe(cotes, a.num) - coteDe(cotes, b.num) || a.place - b.place)
    } else if (effectif === 'carnet') {
      ordre = cases.slice().sort((a, b) => a.place - b.place)
    } else if (effectif === 'echange20') {
      /* ⭐ 29/10/2026 (§11.52) — L'ÉCHANGE FORT : le carnet, mais tout cheval
       * dont la cote est ≥ 2 fois plus courte que celle du cheval placé devant
       * lui dans le bloc passe devant. Ne se déclenche que quand le marché de
       * CETTE course a réellement bougé un cheval. Sans cote complète : carnet. */
      ordre = cases.slice().sort((a, b) => a.place - b.place)
      if (surLeMarche) {
        for (let i = 0; i < ordre.length; i++) {
          let best = i
          for (let j = i + 1; j < ordre.length; j++) {
            const ci = coteDe(cotes, ordre[best].num) ?? 999
            const cj = coteDe(cotes, ordre[j].num) ?? 999
            if (cj * 2 <= ci) best = j
          }
          if (best !== i) {
            const x = ordre[i]; ordre[i] = ordre[best]; ordre[best] = x
          }
        }
      }
    } else {
      ordre = tries
    }
    ordre.slice(0, quota).forEach((c) => retenus.add(c.place))

    detail.push({
      ...g,
      surprise: null,
      surLeMarche,
      choix: effectif,
      stats: aStats,
      cases: cases.map((c) => ({
        ...c,
        cote: coteDe(cotes, c.num),
        pris: retenus.has(c.place),
        surprise: false,
      })),
    })
    cases.forEach((c) => { if (retenus.has(c.place)) ticket.push(c.num) })
  }

  // ── L'ORDRE DU TICKET — UNE SEULE CASE PRÉDIT, LES 7 AUTRES NON (§11.33) ──
  // 20/10/2026 : l'utilisateur a refusé l'ordre total (« cet ordre est
  // trompeur »). Il a raison : seul le 1er du ticket a un pouvoir mesuré
  // (27,1 % de victoires, contre 4,2 % pour le 8e). Entre le 2e et le 5e, les
  // taux sont plats (10,4 / 11,5 / 10,4 / 8,3) — aucun ordre n'y est mesurable.
  // Donc : la 1re case = le cheval le mieux cité par la presse, le reste = un
  // BLOC trié par numéro. On n'invente pas de 2e, 3e, 4e, 5e.
  const uniques = [...new Set(ticket)]
  return { ticket: ordonnerTicket(uniques, grille), detail }
}

/**
 * ⭐ L'ORDRE DU TICKET — 20/10/2026 (§11.33).
 *
 * **Une case prédit, les sept autres sont un bloc.**
 *
 * Mesure (`tools/discrimination.mjs`, 96 Quintés, 8 chevaux du ticket) :
 *
 *   rang   gagne    dans les 3   dans les 5
 *   1er    27,1 %      53,1 %       65,6 %      ← le seul écart net
 *   2e     10,4 %      40,6 %       53,1 %
 *   3e     11,5 %      37,5 %       50,0 %      ← plat
 *   4e     10,4 %      26,0 %       38,5 %      ← plat
 *   5e      8,3 %      20,8 %       40,6 %
 *   8e      4,2 %      19,8 %       32,3 %
 *
 * Entre le 2e et le 4e, l'écart est dans le bruit : afficher 2·3·4 comme s'ils
 * étaient prédits, c'est mentir. On ne garde donc QUE la 1re case (le P1 de la
 * presse, dans le ticket par construction) et on rend les autres par numéro.
 *
 * AUC de l'ordre complet : 0,61 (hasard 0,50) — un pouvoir de tri réel mais
 * faible, insuffisant pour annoncer une place 2, 3, 4 ou 5.
 */
export function ordonnerTicket(ticket, grille) {
  const nums = [...new Set(ticket || [])]
  if (nums.length < 2) return nums
  const p = grille?.parNum || {}
  const rang = (n) => (p[n] != null ? p[n] : 999)
  const tete = nums.slice().sort((a, b) => (rang(a) - rang(b)) || a - b)[0]
  return [tete, ...nums.filter((n) => n !== tete).sort((a, b) => a - b)]
}

/**
 * ⭐ L'ORDRE DE LA TICKET — ⚠ 20/10/2026 : PAR LES STATISTIQUES DU PODIUM.
 *
 *   stats    = computeStats(archive) → parPlace[r] : `r` = la CASE P du carnet,
 *              `podiums` = combien de fois la case a fini 1er, 2e ou 3e,
 *              `n` = combien de fois elle a fini dans les cinq.
 *   grille   = buildGrid → slotParNum (le P de chaque numéro).
 *
 * La règle est celle de l'utilisateur (20/10/2026) :
 *
 *     « le ticket de 8 doit être ordonné selon les statistiques du podium »
 *
 * Donc l'ordre est la PROBABILITÉ DE PODIUM de chaque case, décroissante :
 * la 1re case du ticket va au cheval dont la case P fait le plus souvent
 * 1er-2e-3e, la 2e au suivant, etc. On ne cherche plus à deviner « 4e » ou
 * « 5e » : le Quinté se joue sur le podium, l'ordre suit le podium.
 *
 * Le taux est CONDITIONNEL (podiums / n_top5) : c'est la seule base où les
 * cases sont comparables entre elles (§2.2 — dénominateur nommé).
 *
 * ⚠ Une case avec n < 2 n'a pas de statistique : elle passe derrière, dans
 * l'ordre du carnet. Même principe que « physique > forme » : le fait bat la
 * supposition.
 *
 * L'ancienne règle (07/10 → 19/10) donnait à chaque cheval SA place de
 * prédilection (argmax de [1er, 2e, 3e, 4e, 5e]) puis remplissait les cases
 * 1, 2, 3, 4, 5. Elle est mesurée contre celle-ci dans tools/ordre.mjs.
 */
export function ordonnerParStats(ticket, grille, stats, cotes = null) {
  const nums = [...new Set(ticket || [])]
  if (nums.length < 2) return nums

  const parPlace = stats?.parPlace || []
  const ps = grille?.slotParNum || {}
  const pDeNum = (num) => ps[num] ?? 999

  /* ── LA FORCE D'UNE CASE : SA PROBABILITÉ DE PODIUM ────────────────────
   * podium_conditionnel = podiums / n_top5. `top3` (déjà calculé) est le même
   * nombre arrondi ; on prend le rapport exact pour départager les ex æquo. */
  const forcePodium = (num) => {
    const st = parPlace[pDeNum(num) - 1]
    if (!st || !st.n || st.n < 2) return null
    const pod = st.podiums != null
      ? st.podiums
      : (st.p?.[0] ?? 0) + (st.p?.[1] ?? 0) + (st.p?.[2] ?? 0)
    return pod / st.n
  }

  /* ── LE DÉPARTAGE : LE CARNET (le P le plus petit) ──────────────────────
   * Pas la cote : l'ordre doit être le même avec et sans marché (§11.19). */
  return nums
    .map((n) => ({ n, f: forcePodium(n), rang: pDeNum(n) }))
    .sort((a, b) => {
      const fa = a.f, fb = b.f
      if (fa == null && fb == null) return a.rang - b.rang
      if (fa == null) return 1
      if (fb == null) return -1
      if (fb !== fa) return fb - fa
      return a.rang - b.rang
    })
    .map((x) => x.n)
}

/* ------------------------------------------------ LE TICKET & LES PARTANTS --- */

/**
 * ⚠ 16/10/2026 — UN CHEVAL QUI NE PART PAS NE PEUT PAS ÊTRE AU TICKET.
 *
 * Le ticket est figé le matin sur la liste des DÉCLARÉS. Si un cheval est
 * retiré dans la journée, le ticket garde un numéro FANTÔME : le 16/10 le
 * ticket du Quinté de Vincennes portait un `16` et la course n'avait plus
 * que 15 partants. Le gel n'est jamais une raison de garder un non-partant.
 *
 * `ticketValide(rec)` = le ticket d'une archive, privé des numéros qui ne
 * sont pas dans `rec.runners`. On ne COMPLÈTE pas : l'archive dit ce qui a
 * été joué, pas ce qu'on aurait dû jouer (§7 : on n'invente rien).
 * Quand la liste des partants manque, on ne juge pas — on rend le ticket.
 */
export function ticketValide(rec) {
  const t = (rec?.ticket || []).map(Number).filter(Number.isFinite)
  const r = (rec?.runners || []).map(Number).filter(Number.isFinite)
  if (!t.length || !r.length) return t
  /* On ne juge QUE si la liste des partants est cohérente avec l'arrivée :
   * une liste tronquée ferait sortir des chevaux qui ont bel et bien couru. */
  const arr = (rec?.arrivee || []).map(Number).filter(Number.isFinite)
  if (arr.length && !arr.every((n) => r.includes(n))) return t
  return t.filter((n) => r.includes(n))
}

/**
 * `ticketArchive8(rec)` = le ticket d'archive AFFICHÉ, ramené à 8 chevaux
 * (quotas du carnet 3-3-1-1-0) sans jamais réécrire l'archive.
 *
 * Les tickets d'avant le 11/12/2026 portent 9 ou 10 numéros (anciens quotas).
 * On garde les chevaux des groupes selon les quotas actuels (G1 3 · G2 3 ·
 * G3 1 · G4 1 · G5 0), dans l'ordre du ticket archivé. Un ticket déjà à
 * 8 chevaux ou moins est rendu tel quel. Aucun numéro n'est inventé.
 */
export function ticketArchive8(rec) {
  const base = ticketValide(rec)
  if (base.length <= 8) return base
  const QUOTAS = { G1: 3, G2: 3, G3: 1, G4: 1, G5: 0 }
  const gardes = new Set()
  for (const g of (rec?.groupes || [])) {
    const q = QUOTAS[String(g?.id || '').toUpperCase()] ?? 0
    if (q <= 0) continue
    const pris = [...new Set((g?.pris || []).map(Number).filter(Number.isFinite))]
    for (const n of pris.slice(0, q)) if (base.includes(n)) gardes.add(n)
  }
  if (gardes.size === 8) {
    const out = base.filter((n) => gardes.has(n))
    if (out.length === 8) return out
  }
  return base.slice(0, 8)
}

function normDStat(d) {
  const s = String(d || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '')
  if (s.startsWith('PLAT')) return 'PLAT'
  if (s.startsWith('HAI')) return 'HAIE'
  if (s.startsWith('STEEP')) return 'STEEPLECHASE'
  if (s.startsWith('MON')) return 'MONTE'
  if (s.startsWith('ATT') || s.startsWith('TROT')) return 'ATTELE'
  if (s.startsWith('OBST')) return 'OBSTACLE'
  return s || 'AUTRE'
}

/**
 * `statsParDiscipline(records)` → Map discipline → computeStats(records de cette discipline).
 * Sert à choisir le ticket selon le type de course (archive/statistiques).
 */
export function statsParDiscipline(records) {
  const by = {}
  for (const r of (records || [])) {
    if (!r || !r.discipline) continue
    const d = normDStat(r.discipline)
    ;(by[d] ||= []).push(r)
  }
  const m = new Map()
  for (const [d, rs] of Object.entries(by)) m.set(d, computeStats(rs))
  return m
}

/** Normalise le nom d'hippodrome pour la cl? DNA (m?me logique que l'UI). */
export function normHippo(v) {
  return String(v || '').trim().toUpperCase()
}

/**
 * Stats par hippodrome (DNA du terrain). Cl? = nom hippodrome normalis?.
 * Option: si on passe discipline, on filtre par discipline aussi (hip+disc).
 */
export function statsParHippodrome(records, discipline = null) {
  const by = {}
  for (const r of (records || [])) {
    if (!r) continue
    const h = normHippo(r.hippodrome || r.race?.hippodrome)
    if (!h) continue
    if (discipline) {
      const d = normDStat(r.discipline)
      const want = normDStat(discipline)
      if (d !== want) continue
    }
    ;(by[h] ||= []).push(r)
  }
  const m = new Map()
  for (const [h, rs] of Object.entries(by)) m.set(h, { stats: computeStats(rs), n: rs.length })
  return m
}

/** R?sout les meilleurs stats pour un ticket: hippodrome (DNA) > discipline > global. */
export function resolveStats({ statsByDiscipline, statsByHippo, discipline, hippodrome, minHip = 12 }) {
  const hip = normHippo(hippodrome)
  if (hip && statsByHippo) {
    const hit = statsByHippo.get(hip)
    if (hit && (hit.n || 0) >= minHip && hit.stats) return hit.stats
  }
  if (statsByDiscipline) {
    const byD = statsByDiscipline.get(normDStat(discipline)) || statsByDiscipline.get(discipline)
    if (byD) return byD
  }
  return null
}

/**
 * `ticketArchive53(rec, statsByDiscipline)` = ticket d'archive AFFICHÉ (8 chevaux),
 * structure 5+3 par type de course, sans réécrire l'archive.
 *
 * Règle (demande propriétaire) :
 * - 5 chevaux de P1-P8 + 3 chevaux de P9-P16 (structure 5+3).
 * - Pas de P forcé, pas d'ordre de presse, pas de cote.
 * - Le type de course impose les positions d'arrivée : les 3 places de la bande P9-P16
 *   sont placées aux positions d'arrivée où cette bande arrive le plus souvent (statistique
 *   par position 1..5 dans la même quintuple, par type). Les 5 places P1-P8 occupent le reste.
 * - Dans chaque position, on prend le cheval (non utilisé) de la bande assignée dont la
 *   probabilité pour CETTE position d'arrivée est la plus forte (stat type de course).
 * - Résultat : les chevaux P9-P16 peuvent occuper des positions hautes (1er/2e/3e) si la
 *   statistique du type de course le montre — ils ne sont pas relégués en fin de ticket.
 */
/** Score d'arrivée attendu (petit = attendu plus tôt) pour un rang P, selon stats discipline. */
export function scoreArriveeP(rangP, stats) {
  const pp = (stats && Array.isArray(stats.parPlace)) ? stats.parPlace : null
  const st = pp ? pp[rangP - 1] : null
  if (!st) return 100 + rangP
  const t5 = (Number(st.top5) || 0) / 100
  const dist = Array.isArray(st.p) ? st.p : null
  let e = 0
  for (let k = 1; k <= 5; k++) { const pk = dist ? ((Number(dist[k - 1]) || 0) / 100) : 0.2; e += k * t5 * pk }
  e += 6 * (1 - t5)
  return e
}

/** Réordonne une liste de numéros par ordre d'arrivée attendu (stats type course). */
export function ordonnerParArrivee(nums, synthese, statsByDiscipline, discipline, hippodrome = null, statsByHippo = null) {
  const stats = resolveStats({ statsByDiscipline, statsByHippo, discipline, hippodrome }) || (statsByDiscipline ? (statsByDiscipline.get(normDStat(discipline)) || statsByDiscipline.get(discipline)) : null)
  const pos = new Map((synthese || []).map((n, i) => [Number(n), i + 1]))
  return (nums || []).slice().sort((a, b) => {
    const ra = pos.get(Number(a)) || 999
    const rb = pos.get(Number(b)) || 999
    return (scoreArriveeP(ra, stats) - scoreArriveeP(rb, stats)) || (ra - rb)
  })
}

/** Sélection + ordre d'arrivée attendu, structure 5 P1-8 + 3 P9-16 (ou ratio adapté). */
export function ticketArrivee53(synthese, statsByDiscipline, discipline, nA = 5, nB = 3, ignored = null, hippodrome = null, statsByHippo = null) {
  const syn = (synthese || []).map(Number).filter(Number.isFinite)
  if (!syn.length) return []
  const ign = new Set([...(ignored || [])].map(Number))
  const stats = resolveStats({ statsByDiscipline, statsByHippo, discipline, hippodrome }) || (statsByDiscipline ? (statsByDiscipline.get(normDStat(discipline)) || statsByDiscipline.get(discipline)) : null)
  const pp = (stats && Array.isArray(stats.parPlace)) ? stats.parPlace : null
  const probPos = (r, k) => {
    const st = pp ? pp[r - 1] : null
    if (!st) return 0
    const t5 = (Number(st.top5) || 0) / 100
    const dist = Array.isArray(st.p) ? st.p : null
    const pk = dist ? ((Number(dist[k - 1]) || 0) / 100) : 0.2
    return t5 * pk
  }
  const scoreA = (r) => scoreArriveeP(r, stats)
  const bandA = []; for (let p = 1; p <= Math.min(8, syn.length); p++) { const n = syn[p - 1]; if (!ign.has(n)) bandA.push({ p, n }) }
  const bandB = []; for (let p = 9; p <= Math.min(16, syn.length); p++) { const n = syn[p - 1]; if (!ign.has(n)) bandB.push({ p, n }) }
  const shareB = []
  for (let k = 1; k <= 5; k++) {
    const sA = bandA.reduce((a, x) => a + probPos(x.p, k), 0)
    const sB = bandB.reduce((a, x) => a + probPos(x.p, k), 0)
    const tot = sA + sB
    shareB.push({ k, share: tot > 0 ? sB / tot : 0 })
  }
  const slotsCount = nA + nB
  const bSlots = shareB.slice().sort((a, b) => (b.share - a.share) || (b.k - a.k)).slice(0, Math.max(0, Math.min(nB, 5))).map(x => x.k)
  const isB = new Set(bSlots)
  const used = new Set(); const out = []
  for (let k = 1; k <= Math.min(5, slotsCount); k++) {
    const band = isB.has(k) ? bandB : bandA
    let best = null
    for (const c of band) { if (used.has(c.n)) continue; const pr = probPos(c.p, k); if (!best || pr > best.pr || (pr === best.pr && scoreA(c.p) < scoreA(best.p))) best = { ...c, pr } }
    if (!best) { const other = isB.has(k) ? bandA : bandB; for (const c of other) { if (used.has(c.n)) continue; const pr = probPos(c.p, k); if (!best || pr > best.pr || (pr === best.pr && scoreA(c.p) < scoreA(best.p))) best = { ...c, pr } } }
    if (best) { used.add(best.n); out.push(best.n) }
  }
  const rest = [...bandA, ...bandB].filter((c) => !used.has(c.n)).sort((a,b) => scoreA(a.p)-scoreA(b.p) || a.p-b.p)
  for (const c of rest) { if (out.length >= slotsCount) break; out.push(c.n); used.add(c.n) }
  for (const n of syn) { if (out.length >= slotsCount) break; if (ign.has(n) || used.has(n)) continue; out.push(n); used.add(n) }
  return out.slice(0, slotsCount)
}

export function ticketArchive53(rec, statsByDiscipline, statsByHippo = null) {
  const synthese = (rec?.synthese || []).map(Number).filter(Number.isFinite)
  if (!synthese.length) return []
  const stats = resolveStats({ statsByDiscipline, statsByHippo, discipline: rec?.discipline, hippodrome: rec?.hippodrome || rec?.race?.hippodrome }) || (statsByDiscipline ? (statsByDiscipline.get(normDStat(rec?.discipline)) || statsByDiscipline.get(rec?.discipline)) : null)
  const pp = (stats && Array.isArray(stats.parPlace)) ? stats.parPlace : null

  const probPos = (r, k) => { // proba que le rang P=r finisse à la position k (1..5)
    const st = pp ? pp[r - 1] : null
    if (!st) return 0
    const t5 = (Number(st.top5) || 0) / 100
    const dist = Array.isArray(st.p) ? st.p : null
    const pk = dist ? ((Number(dist[k - 1]) || 0) / 100) : 0.2
    return t5 * pk
  }
  // score global d'arrivée (petit = attendu plus tôt) pour les slots de réserve
  const scoreArrivee = (r) => {
    const st = pp ? pp[r - 1] : null
    if (!st) return 100 + r
    const t5 = (Number(st.top5) || 0) / 100
    const dist = Array.isArray(st.p) ? st.p : null
    let e = 0
    for (let k = 1; k <= 5; k++) { const pk = dist ? ((Number(dist[k - 1]) || 0) / 100) : 0.2; e += k * t5 * pk }
    e += 6 * (1 - t5)
    return e
  }

  // Bandes (structure 8 chevaux = 5 de P1-8 + 3 de P9-16)
  const bandA = [] // P1-P8
  for (let p = 1; p <= Math.min(8, synthese.length); p++) bandA.push({ p, n: synthese[p - 1] })
  const bandB = [] // P9-P16
  for (let p = 9; p <= Math.min(16, synthese.length); p++) bandB.push({ p, n: synthese[p - 1] })

  // ⭐ Identité réelle (preuve archive): le gagnant vient souvent de P5-P12 ("zone bonheur"), pas d'un ticket 100% P1-P4.
  // Donc: 2 de P1-P4 + 3 de P5-P8 + 3 de P9-P16 (mix), choisis par score d'arrivée stat (pas par rang presse).
  const A1 = bandA.filter(x => x.p >= 1 && x.p <= 4).sort((a,b)=>scoreArrivee(a.p)-scoreArrivee(b.p)||a.p-b.p)
  const A2 = bandA.filter(x => x.p >= 5 && x.p <= 8).sort((a,b)=>scoreArrivee(a.p)-scoreArrivee(b.p)||a.p-b.p)
  const B  = bandB.slice().sort((a,b)=>scoreArrivee(a.p)-scoreArrivee(b.p)||a.p-b.p)

  const used = new Set()
  const out = []
  const take = (arr, n) => { for (const c of arr) { if (out.length >= 8 || n <= 0) break; if (used.has(c.n)) continue; used.add(c.n); out.push(c.n); n-- } }
  take(A1, 2)
  take(A2, 3)
  take(B, 3)
  // compléter si bande incomplète (course courte) en gardant le mix
  const rest = [...A2, ...A1, ...B, ...bandA, ...bandB].filter((c) => !used.has(c.n))
    .sort((a, b) => (scoreArrivee(a.p) - scoreArrivee(b.p)) || (a.p - b.p))
  for (const c of rest) { if (out.length >= 8) break; if (used.has(c.n)) continue; used.add(c.n); out.push(c.n) }
  for (const n of synthese) { if (out.length >= 8) break; if (!out.includes(n)) out.push(n) }
  return out.slice(0, 8)
}

export function ticketAffiche(ticket, rempli, complet = true) {
  const base = (ticket || []).map(Number).filter(Number.isFinite)
  if (!rempli || !Array.isArray(rempli.detail)) return base
  const dansGrille = new Set()
  for (const g of rempli.detail) for (const c of g.cases) dansGrille.add(c.num)
  const garde = base.filter((n) => dansGrille.has(n))
  /* `complet = false` : la course est courue, le ticket est un CONSTAT — on
   * retire les fantômes et on s'arrête là (§7 : on n'invente rien). */
  if (!complet || garde.length >= base.length) return garde
  for (const g of rempli.detail) {
    const deja = garde.filter((n) => g.cases.some((c) => c.num === n)).length
    let reste = (g.quota || 0) - deja
    if (reste <= 0) continue
    for (const c of g.cases) {
      if (reste <= 0) break
      if (!c.pris || garde.includes(c.num)) continue
      garde.push(c.num); reste--
    }
  }
  return garde
}

/* ------------------------------------------------------- CARRIÈRE (B) --- */

// Hippodromes : code → { nom, sens (D/G), surface }
export const HIPPOS = {
  PL: { nom: 'ParisLongchamp', sens: 'D', surf: 'Gazon' },
  CH: { nom: 'Chantilly', sens: 'D', surf: 'Gazon' },
  DV: { nom: 'Deauville', sens: 'D', surf: 'Gazon' },
  SC: { nom: 'Saint-Cloud', sens: 'G', surf: 'Gazon' },
  CO: { nom: 'Compiègne', sens: 'G', surf: 'Gazon' },
  FB: { nom: 'Fontainebleau', sens: 'G', surf: 'Gazon' },
  LM: { nom: 'Le Mans', sens: 'G', surf: 'Gazon' },
  CF: { nom: 'Clairefontaine', sens: 'D', surf: 'Gazon' },
  VI: { nom: 'Vichy', sens: 'D', surf: 'Gazon' },
  DI: { nom: 'Dieppe', sens: 'D', surf: 'Gazon' },
  AN: { nom: 'Angers', sens: 'D', surf: 'Gazon' },
  BL: { nom: 'Bordeaux-Le Bouscat', sens: 'D', surf: 'Gazon' },
  LL: { nom: "Le Lion-d'Angers", sens: 'G', surf: 'Gazon' },
  CA: { nom: 'Cagnes-sur-Mer', surf: 'PSF' },
  SB: { nom: 'Strasbourg', sens: 'D', surf: 'Gazon' },
  LG: { nom: 'La Gacilly', sens: 'D', surf: 'Gazon' },
  GB: { nom: 'Goodwood', sens: 'D', surf: 'Gazon' },
  AS: { nom: 'Ascot', sens: 'D', surf: 'Gazon' },
  BN: { nom: 'Bordeaux (LNH)', sens: 'G', surf: 'Gazon' },
  SA: { nom: 'Saint-Lô', sens: 'D', surf: 'Gazon' },
  AR: { nom: 'Argentan', sens: 'G', surf: 'Gazon' },
  SE: { nom: 'Sées', sens: 'D', surf: 'Gazon' },
  LV: { nom: 'Le Lion (alt)', sens: 'G', surf: 'Gazon' },
}

// terrains : mot-clé → { ok: bool, poids }
const TERRAINS = {
  bon: 1, 'bon souple': 1, 'très souple': 1, souple: 1, 'bon leger': 1, 'bon léger': 1,
  collant: 0.5, mouille: 0.5, lourd: 0.5, 'tres lourd': 0.4, psf: 0.6, 'fibres synthetique': 0.6,
}

const TYPES = ['hand', 'handicap', 'cl.1', 'cl1', 'cl.2', 'cl2', 'classe 2', 'cl.3', 'cl3',
  'classe 3', 'maid', 'maiden', 'listed', 'list', 'mp', 'group', 'grp', 'cond',
  'conditions', 'am', 'pjc', 'inéd', 'ined']

/**
 * Parse une ligne de carrière compacte :
 *   "2400 PL D Bon Hand 39.5 2"
 *   "3200 GB D Bon léger Hand 10.7 0"
 * Retourne { dist, hippo, sens, terrain, type, vh, rang } ou null.
 */
export function parseRun(txt) {
  const s = String(txt || '').trim()
  if (!s) return null
  const low = s.toLowerCase()

  const mDist = s.match(/(\d{3,5})\s*(m)?/)
  if (!mDist) return null
  const dist = parseInt(mDist[1], 10)

  let reste = s.slice(mDist.index + mDist[0].length).trim()
  const tok = reste.split(/\s+/)

  // sens : D ou G isolé
  let sens = null, i = 0
  for (; i < tok.length; i++) {
    const t = tok[i].toUpperCase()
    if (t === 'D' || t === 'G') { sens = t; i++; break }
  }
  reste = tok.slice(i).join(' ')

  // type : premier mot-clé de type rencontré
  let type = null, idx = -1
  const lt = reste.toLowerCase()
  for (const key of TYPES) {
    const p = lt.indexOf(key)
    if (p >= 0 && (idx < 0 || p < idx)) { idx = p; type = key }
  }
  const terrain = type && idx >= 0 ? reste.slice(0, idx).trim() : reste.trim()

  // derniers nombres = VH puis rang
  const nums = (reste.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => parseFloat(x.replace(',', '.')))
  const rang = nums.length ? nums[nums.length - 1] : null
  const vh = nums.length >= 2 ? nums[nums.length - 2] : null

  // code hippodrome
  let hippo = null
  for (const tk of reste.split(/\s+/)) {
    const k = tk.toUpperCase().replace(/[^A-Z]/g, '')
    if (k && HIPPOS[k]) { hippo = k; break }
  }
  if (!hippo) {
    for (const [k, v] of Object.entries(HIPPOS)) {
      if (reste.toLowerCase().includes(v.nom.toLowerCase().slice(0, 5))) { hippo = k; break }
    }
  }

  return {
    dist,
    hippo,
    sens: sens || (hippo ? HIPPOS[hippo].sens : null),
    terrain: terrain || null,
    type,
    vh,
    rang,
  }
}

/** Parse le bloc complet : une ligne par cheval. */
export function parseCarriere(texte) {
  const out = {}
  for (const ligne of String(texte || '').split(/\r?\n/)) {
    const l = ligne.trim()
    if (!l || l.startsWith('#')) continue
    const [tete, ...runs] = l.split('|').map((x) => x.trim())
    const num = parseInt(String(tete).match(/(\d{1,2})/)?.[1] ?? '', 10)
    if (!Number.isFinite(num)) continue
    out[num] = runs.filter(Boolean).map(parseRun).filter(Boolean)
  }
  return out
}

/* --------------------------------------- SCORE PHYSIQUE (les 6 critères) --- */

const WT = { FORME: 0.22, DIST: 0.22, NIVEAU: 0.13, PISTE: 0.18, TERRAIN: 0.13, CORDE: 0.12 }

export function scorePhysique(p, carriere, course) {
  const distJour = course.dist || 2500
  const surfJour = (course.surf || 'Gazon').toLowerCase()
  const sensJour = course.sens || 'D'

  // ① FORME UTILE — 05/10/2026 : seulement les courses à ±400 m du jour.
  //  Une musique hors-contexte (sprint pour un stayer, PSF pour du gazon)
  //  est du bruit : elle ne mesure pas la condition POUR CETTE course.
  //  Repli : toute la musique si moins de 2 courses utiles.
  const utiles = (carriere || []).filter((r) => r.dist && Math.abs(r.dist - distJour) <= 400)
  const baseForme = utiles.length >= 2 ? utiles : (carriere || [])
  const utile = utiles.length >= 2
  let forme, serie
  const rs = baseForme.map((r) => r.rang).filter((x) => x != null)
  if (rs.length) {
    let n = 0, d = 0
    rs.slice(0, 6).forEach((r, k) => { n += poids(k) * (r > 9 ? 0 : (PTS[r] ?? 0)); d += poids(k) })
    forme = n / d
    serie = rs.map((r) => (r > 9 ? 'X' : r))
  } else {
    const f = scoreForme(p.musique, course.discipline || 'PLAT')
    forme = f.score; serie = f.serie
  }

  const formeUtile = utile ? `${utiles.length}/${(carriere || []).length} utiles` : (rs.length ? `repli global` : `musique`)

  // ② DISTANCE — écart avec la distance du jour
  const ds = (carriere || []).map((r) => r.dist).filter(Boolean)
  let dist = forme * 0 + (ds.length ? (() => {
    let n = 0, d = 0
    ;(carriere || []).forEach((r, k) => {
      const D = Math.abs(r.dist - distJour)
      n += poids(k) * (D <= 100 ? 10 : D <= 200 ? 8 : D <= 400 ? 5 : D <= 600 ? 3 : 0)
      d += poids(k)
    })
    return n / d
  })() : 0)

  // ③ PISTE — hippodrome + sens
  const piste = (carriere || []).length ? (() => {
    let n = 0, d = 0
    ;(carriere || []).forEach((r, k) => {
      const h = r.hippo ? HIPPOS[r.hippo] : null
      const lieu = h ? (h.nom === course.hippo ? 10 : ['Deauville', 'Chantilly', 'Saint-Cloud', 'Fontainebleau', "Le Lion-d'Angers", 'Bordeaux-Le Bouscat', 'Vichy', 'Dieppe', 'Angers'].some((x) => h.nom.includes(x)) ? 7 : 5) : 5
      const sens = r.sens ? (r.sens === sensJour ? 10 : 6) : (h ? (h.sens === sensJour ? 10 : 6) : 5)
      n += poids(k) * Math.round(lieu * 0.6 + sens * 0.4); d += poids(k)
    })
    return n / d
  })() : 5

  // ④ NIVEAU — VH du jour vs VH des 2 dernières courses saisies
  const vhs = (carriere || []).map((r) => r.vh).filter((x) => x != null)
  const niveau = vhs.length >= 2 ? (() => {
    const moy = (vhs[0] + vhs[1]) / 2
    const ecart = (p.valeur || moy) - moy
    return ecart <= -1 ? 10 : ecart <= 0.5 ? 8 : ecart <= 2 ? 5 : ecart <= 4 ? 3 : 1
  })() : (vhs.length ? 6 : 5)

  // ⑤ TERRAIN — l'état du jour contre ceux des courses passées
  const terrain = (carriere || []).length ? (() => {
    let n = 0, d = 0
    ;(carriere || []).forEach((r, k) => {
      const t = (r.terrain || '').toLowerCase()
      let q = 8
      if (/psf|synth/.test(t)) q = (surfJour === 'psf') ? 10 : 4
      else if (/collant|lourd|mouill|très lourd/.test(t)) q = 5
      n += poids(k) * q; d += poids(k)
    })
    return n / d
  })() : (surfJour === 'psf' ? 5 : 8)

  // ⑥ CORDE — n° de départ. §4 : ≤6 → 10 · ≤11 → 8 · ≤15 → 5 · ≥16 → 3.
  //
  // ⚠ CORRIGÉ le 05/10/2026. On lisait `p.corde`, mais casacourses renvoie le
  // numéro de départ sous le nom `depart` (ligne ~420). `p.corde` était donc
  // TOUJOURS undefined et le critère valait 6/10 pour les 14 partants : les 12 %
  // de la note ne séparaient personne. Les deux noms sont acceptés.
  const c = p.corde ?? p.depart ?? null
  const corde = c == null ? 6 : (c <= 6 ? 10 : c <= 11 ? 8 : c <= 15 ? 5 : 3)

  const global = +(forme * WT.FORME + dist * WT.DIST + niveau * WT.NIVEAU
    + piste * WT.PISTE + terrain * WT.TERRAIN + corde * WT.CORDE).toFixed(2)

  return {
    forme: +forme.toFixed(2), formeUtile, dist: +dist.toFixed(2), niveau,
    piste: +piste.toFixed(2), terrain: +terrain.toFixed(2), corde,
    global, serie,
  }
}

/** Les 3 filtres (voir AGENTS.md §5) — recalibrés sur la course du jour. */
export function filtres(p, carriere, course) {
  const distJour = course.dist || 2500
  const seuil = Math.max(2000, distJour - 300)
  const n = (carriere || []).filter((r) => r.dist >= seuil).length
  const f1 = { ok: n >= 2, txt: `${n}/5 courses ≥ ${seuil}m` }

  const s = scorePhysique(p, carriere, course)
  const f2 = { ok: s.forme >= 3.5, txt: `score ${s.forme} (${s.formeUtile || '/'}) [${s.serie.join(' ')}]` }

  const vhs = (carriere || []).map((r) => r.vh).filter((x) => x != null)
  const ecart = vhs.length >= 2 ? (p.valeur || 0) - (vhs[0] + vhs[1]) / 2 : 0
  const f3 = { ok: ecart <= 1.5, txt: `aujourd'hui ${p.valeur} vs ${((vhs[0] + vhs[1]) / 2 || 0).toFixed(1)} = ${ecart > 0 ? '+' : ''}${ecart.toFixed(1)}` }

  return [f1, f2, f3]
}

/**
 * Synchronise l'archive du disque (data/synthese.json — écrite par le collecteur
 * ou par tools/seed-archive.mjs) vers le localStorage.
 * Le disque apporte la Synthèse et les partants ; le local garde l'arrivée et le
 * ticket quand le disque ne les a pas encore.
 */
export async function syncDepuisDisque() {
  let db
  try {
    const r = await fetch('/data/synthese.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return 0
    db = await r.json()
  } catch (e) { return 0 }
  if (!db || typeof db !== 'object') return 0

  const all = lireTout()
  let n = 0
  for (const [date, rec] of Object.entries(db)) {
    if (!rec || !date) continue
    const local = all[date] || {}
    /* ⚠ PURGE : ce navigateur a peut-être gardé une `ticketPoseLe` d'une
     *   session antérieure (écrite par un test, ou Stunden avant que le
     *   disque ne soit corrigé). Le disque fait foi : s'il ne dit rien,
     *   l'heure est inconnue et on l'efface — sinon les deux serveurs
     *   afficheraient deux heures différentes pour la même course. */
    if (local.ticketPoseLe && !rec.ticketPoseLe) delete local.ticketPoseLe

    // ⚠ Si la Synthèse a changé, le ticket calculé dessus n'est plus valable.
    const synthAvant = (local.synthese || []).join(',')
    const synthApres = (rec.synthese || []).join(',')
    const synthChange = synthAvant && synthApres && synthAvant !== synthApres

    all[date] = {
      ...local,
      ...rec,
      arrivee: rec.arrivee || local.arrivee || null,
      // ⚠ LE TICKET VIENT DU DISQUE quand il y en a un. Le local peut être
      //   plus ancien (un ordre de ticket calculé avec une petite archive,
      //   avant que le moteur ou les stats n'aient changé). La règle du
      //   premier figé porte sur la SÉLECTION, pas sur l'ordre : si le
      //   disque a un ticket, c'est lui. Sinon on garde le local.
      ticket: rec.ticket || local.ticket || null,
      // ⚠ LE DISQUE EST FAIT SOURCE DE VÉRITÉ pour l'heure du gel.
      //   On ne retombe JAMAIS sur la valeur locale : une heure écrite
      //   autrefois dans ce navigateur (ou une heure inventée par un test)
      //   survivrait sinon pour toujours, et les deux serveurs afficheraient
      //   deux POSÉ LE différents pour la même course. Si le disque ne dit
      //   rien, l'heure est INCONNUE — on affiche « — », on ne comble pas.
      ticketSource: rec.ticketSource || local.ticketSource || null,
      ticketPoseLe: rec.ticketPoseLe || null,
      ticketMode: rec.ticketMode || local.ticketMode || null,
      savedAt: local.savedAt || rec.collecte || null,
      syntheseChangee: synthChange ? true : (local.syntheseChangee || false),
    }

    /* 🔒 16/10/2026 — UN FANTÔME NE SURVIT PAS À LA SYNCHRO.
     *   Un ticket figé la veille porte parfois un numéro qui n'est PLUS
     *   partant (le cheval a été retiré après le gel) : 16 au 16/10,
     *   18 au 10/10, 17 au 08/10. On le corrige ici, une fois pour toutes :
     *     · course pas encore courue → on EFFACE le gel : il se refera juste ;
     *     · course courue            → on ne garde que les partants réels. */
    const q = all[date]
    if (q && (q.ticket || []).length && (q.runners || []).length) {
      const val = ticketValide(q)
      if (val.length !== q.ticket.length) {
        if ((q.arrivee || []).length === 0) {
          q.ticket = null; q.ticketSource = null; q.ticketPoseLe = null; q.ticketMode = null
        } else {
          q.ticket = val
        }
      }
    }
    n++
  }
  ecrireTout(all)
  return n
}

/** La carrière saisie par l'utilisateur, conservée par date. */
const LS_CARRIERE = 'bahja-quinte-carriere-'
export async function saveCarriere(date, data) {
  try { localStorage.setItem(LS_CARRIERE + date, JSON.stringify(data || {})) } catch (e) { /* quota */ }
  return data
}
export async function loadCarriere(date) {
  try { return JSON.parse(localStorage.getItem(LS_CARRIERE + date) || '{}') } catch (e) { return {} }
}

/** Toutes les carrières du navigateur, groupées par date.
 *  Sert à produire `data/carriere.json`, lu par tools/daily.mjs. */
export function toutesCarrieres() {
  const out = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(LS_CARRIERE)) continue
      out[k.slice(LS_CARRIERE.length)] = JSON.parse(localStorage.getItem(k) || '{}')
    }
  } catch (e) { /* rien */ }
  return out
}

/** Déclenche le téléchargement de data/carriere.json (un clic, pas de copier/coller). */
export function telechargerCarriere() {
  const data = toutesCarrieres()
  const nDates = Object.keys(data).length
  const nChev = Object.values(data).reduce((a, d) => a + Object.keys(d || {}).length, 0)
  if (!nDates) return { ok: false, msg: 'Aucune carrière enregistrée.' }
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'carriere.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  return { ok: true, msg: `carriere.json téléchargé — ${nDates} date(s), ${nChev} chevaux. Pose-le dans C:\\bahja-TURF\\data\\` }
}

/** Déclenche le téléchargement de l'archive locale (un clic).
 *  10/10/2026 — REMÈDE AU « DEUX ARCHIVES » : le navigateur collecte des
 *  courses que le disque rate (08/10 jamais collecté, 09/10 fermé à la
 *  main via turf-france). Sans retour, les deux divergent pour toujours
 *  et aucun test local ne reproduit la page — d'où des tickets qui ne
 *  « correspondent à rien ». Le fichier téléchargé se pose dans
 *  C:\bahja-TURF\data\archive-import.json et le job le fusionne tout
 *  seul au cycle suivant (tools/merge-archive.mjs). */
export function telechargerArchive() {
  const data = lireTout()
  const dates = Object.keys(data)
  if (!dates.length) return { ok: false, msg: 'Archive vide — rien à envoyer.' }
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'archive-import.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  const fermees = dates.filter((d) => (data[d].arrivee || []).length).length
  return { ok: true, msg: `archive-import.json téléchargé — ${dates.length} course(s) dont ${fermees} avec résultat. Pose-le dans C:\\bahja-TURF\\data\\` }
}

// Stockage local (localStorage) : quelques centaines d'octets par course,
// largement sous la limite de 5 Mo. Pas d'IndexedDB : moins de pièges.

const LS_KEY = 'bahja-quinte-archive-v1'
const LS_MAX = 400   // on garde les 400 dernières courses

function lireTout() {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return {}
    const o = JSON.parse(raw)
    return o && typeof o === 'object' ? o : {}
  } catch (e) { return {} }
}

function ecrireTout(obj) {
  try {
    const cles = Object.keys(obj).sort().reverse()
    const trimmed = {}
    for (const k of cles.slice(0, LS_MAX)) trimmed[k] = obj[k]
    localStorage.setItem(LS_KEY, JSON.stringify(trimmed))
    return true
  } catch (e) {
    return false  // quota dépassée : on ne bloque pas l'affichage
  }
}

/** Enregistre (ou met à jour) la Synthèse d'une date. Ne écrase jamais l'arrivée. */
export async function saveArchive(date, payload) {
  const all = lireTout()
  const ex = all[date] || {}
  all[date] = {
    ...ex,
    date,
    found: payload.found,
    race: payload.race || ex.race || null,
    source: payload.source || ex.source || null,
    synthese: payload.synthese || ex.synthese || [],
    savedAt: new Date().toISOString(),
    arrivee: ex.arrivee || null,
    ticket: ex.ticket || null,
  }
  ecrireTout(all)
  return all[date]
}

export async function getArchive(date) {
  return lireTout()[date] || null
}

export async function listArchive() {
  return Object.values(lireTout()).sort((a, b) => (a.date < b.date ? 1 : -1))
}

export async function deleteArchive(date) {
  const all = lireTout()
  delete all[date]
  return ecrireTout(all)
}

/** Attache l'arrivée + la discipline + le ticket à un enregistrement. */
export async function attachResult(date, extra) {
  const all = lireTout()
  if (!all[date]) return null
  all[date] = { ...all[date], ...extra }
  ecrireTout(all)
  return all[date]
}

export async function clearArchive() {
  try { localStorage.removeItem(LS_KEY) } catch (e) { /* ignore */ }
  return true
}

/** Sauvegarde le ticket d'une date (pour le suivi ultérieur).
 *  🔒 GEL DU PREMIER TICKET : si un ticket existe déjà, on ne l'écrase JAMAIS.
 *  Le premier ticket figé reste — même si le marché bouge après.
 *
 *  ⚠ `ticketPoseLe` = L'HEURE DU PREMIER AFFICHAGE, pas l'heure du serveur.
 *    `new Date()` ici est l'horloge du navigateur de l'utilisateur : c'est
 *    exactement ce qu'on veut (le moment où il a vu le ticket pour la
 *    première fois). Une fois écrit, cette heure ne bouge plus. */
/* Niveaux de gel : page < auto < final < manuel. Un niveau n'écrase que les
 * niveaux strictement inférieurs — jamais l'inverse (09/10/2026 : le re-gel
 * FINAL du job passe devant le gel de la page, mais rien ne passe devant
 * le FINAL ; le manuel reste intouchable, §13.3). */
const RANG_SOURCE = { page: 0, auto: 1, final: 2, manuel: 3 }
export async function attachTicket(date, ticket, source = 'page') {
  const all = lireTout()
  if (!all[date]) return null
  const precedent = all[date].ticketSource || null
  const dejaPose = !!(all[date].ticket && all[date].ticket.length)
  if (dejaPose && (RANG_SOURCE[precedent] ?? 0) >= (RANG_SOURCE[source] ?? 0)) return all[date]
  if (!ticket || !ticket.length) return all[date]
  all[date] = {
    ...all[date],
    ticket: [...ticket],
    ticketSource: source,
    ticketPoseLe: new Date().toISOString(),
  }
  ecrireTout(all)
  return all[date]
}

/** Export JSON complet (sauvegarde manuelle). */
export async function exportArchive() {
  const all = Object.values(lireTout())
  return JSON.stringify({ genere: new Date().toISOString(), nb: all.length, records: all }, null, 2)
}

/** Import d'un export JSON. */
export async function importArchive(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json
  const recs = (data && data.records) || []
  const all = lireTout()
  for (const r of recs) if (r && r.date) all[r.date] = r
  ecrireTout(all)
  return recs.length
}

/* --------------------------------------------------------------- STATS --- */

/**
 * ⭐ LA STATISTIQUE DEMANDÉE : la chance que PLUSIEURS positions de presse
 * entrent EN MÊME TEMPS dans le podium (1er + 2e + 3e) de la même course.
 *
 *   joint(positions, records)
 *     → tous dans le top 3  ?
 *     → tous dans le top 5  ?
 *     → au moins un dans le top 3 ?
 *
 * Exemple : joint([1,4,5]) = « P1, P4 et P5 sont sur le même podium ».
 */
export function joint(positions, records) {
  const p = [...new Set((positions || []).map(Number).filter((x) => x >= 1 && x <= 20))].sort((a, b) => a - b)
  if (!p.length) return null
  let n = 0, t3 = 0, t5 = 0, un = 0
  for (const rec of records || []) {
    if (!rec.arrivee || rec.arrivee.length < 3) continue
    const synthe = (rec.synthese || []).filter(Number.isFinite)
    // 15/10 : cases du carnet (buildGrid), comme partout — PAS les rangs presse.
    const grille = buildGrid(synthe, rec.runners || [])
    const places = p.map((x) => {
      const num = grille.numAtPlace[x]
      return num != null ? rec.arrivee.indexOf(num) + 1 : 99
    })
    // une position absente de la grille (99) = non partant : la course ne compte pas.
    // un cheval partant mais arrivé 6e ou au-delà (0 après le +1) = un ÉCHEC,
    // pas une course à écarter : c'est justement ce qu'on veut mesurer.
    if (places.some((x) => x === 99)) continue
    n++
    if (places.every((x) => x <= 3)) t3++
    if (places.every((x) => x <= 5)) t5++
    if (places.some((x) => x <= 3)) un++
  }
  return {
    positions: p, n,
    top3: n ? Math.round(t3 / n * 100) : 0,
    top5: n ? Math.round(t5 / n * 100) : 0,
    un: n ? Math.round(un / n * 100) : 0,
    brut: { t3, t5, un },
  }
}

/** Tous les sous-ensembles de 2 et 3 positions, tries : ce qui marche le mieux. */
export function combosJoint(records, tailleMax = 3) {
  const out = []
  const N = 20
  const combinaisons = (arr, k) =>
    k === 0 ? [[]] : arr.flatMap((v, i) => combinaisons(arr.slice(i + 1), k - 1).map((c) => [v, ...c]))
  const positions = Array.from({ length: N }, (_, i) => i + 1)
  for (let k = 2; k <= tailleMax; k++) {
    for (const c of combinaisons(positions, k)) {
      const r = joint(c, records)
      if (r && r.n) out.push(r)
    }
  }
  return out.sort((a, b) => b.top3 - a.top3 || b.n - a.n)
}

/**
 * ⭐ §3 — LES QUATRE TESTS INDÉPENDANTS (« l'empreinte », méthode historique).
 *
 *   trio : (P1, P2, P3) ORDONNÉ   — les trois entrent-ils ENSEMBLE ?
 *   p12  : (P1, P2)               — la paire P1-P2
 *   p13  : (P1, P3)               — la paire P1-P3
 *   p23  : (P2, P3)               — la paire P2-P3
 *
 * ⚠ RÈGLE FONDAMENTALE (cahier des charges, §3) : ces quatre tests restent
 *   DISTINCTS. On ne les fusionne JAMAIS dans une moyenne unique, et on ne
 *   remplace pas la méthode par « la moyenne des trois premiers chevaux ».
 *   Chacun a son N, ses cas non évaluables, ses résultats et sa période.
 *   Ce sont des COMPTEURS : ils ne choisissent rien (§20.2).
 */
export const TESTS_EMPREINTE = [
  { id: 'trio', label: 'Trio ordonné P1-P2-P3', positions: [1, 2, 3] },
  { id: 'p12', label: 'Paire ordonnée P1-P2', positions: [1, 2] },
  { id: 'p13', label: 'Paire ordonnée P1-P3', positions: [1, 3] },
  { id: 'p23', label: 'Paire ordonnée P2-P3', positions: [2, 3] },
]

/**
 * P(1er) P(2e) P(3e) P(4e) P(5e) par position de presse P1..P20,
 * calculé sur l'archive locale (chaque record = un Quinté avec son arrivée).
 *
 * ⚠ 16/10/2026 — correction des dénominateurs (§2.1/2.2 du cahier des
 *   charges). Historiquement :
 *     · `p[]` et `top3` = CONDITIONNELS (base = n_top5 : les courses où le
 *       cheval de cette position finit dans les 5 premiers) ;
 *     · `top5`         = GLOBAL (base = courses_valides).
 *   Les deux dénominateurs ne sont PAS les mêmes — l'interface doit le dire.
 *   On ajoute donc les champs explicites (courses_valides, n_top5, victoires,
 *   podiums, p_*_conditionnel, p_*_global) SANS toucher aux champs lus par le
 *   moteur (`n`, `p`, `top3`, `top5`) : `ordonnerParStats` ne change pas.
 */
export function computeStats(records) {
  const MAX = 20
  const tab = Array.from({ length: MAX + 1 }, () => [0, 0, 0, 0, 0])
  const courses = []
  const detailCourses = []
  /* ⭐ Trio : combinaisons de positions P qui forment le top 3.
   *   Pour chaque course valide, on prend les 3 premiers arrivants,
   *   on les mappe à leur position P, on trie, et on compte. */
  const trioCombos = {}
  /* ⭐ Quinté : combinaisons de positions P qui forment le top 5.
   *   Même principe, sur les 5 premiers arrivants. */
  const quinteCombos = {}
  /* ⭐ Vainqueur / Couplé / Quarté : mêmes stats que Trio/Quinté. */
  const winnerCombos = {}
  const coupleCombos = {}
  const quarteCombos = {}

  /* §3 — l'empreinte : 4 tests indépendants, chacun ses compteurs + sa période. */
  const emp = {}
  for (const t of TESTS_EMPREINTE) emp[t.id] = { n: 0, nonEvaluables: 0, t3: 0, t5: 0, un: 0, dates: [] }
  /* §2.3 — cohérence des données : doublons + chevaux absents de la Synthèse. */
  const diag = { coursesExaminees: 0, coursesRetenues: 0, coursesEcartees: 0, doublons: 0, chevauxAbsents: 0, doublonsDetail: [], absentsDetail: [] }

  for (const rec of records || []) {
    if (!rec.arrivee || !rec.arrivee.length) continue
    diag.coursesExaminees++
    // ⚠ 05/10 : on lisait numAtPlace[numéro] (le cheval EN place n)
    //   au lieu du rang presse DU cheval. Résultat : rangs faux, et les courses
    //   dont un arrivant dépassait la Synthèse étaient JETÉES (04/10 : 4 valeurs).
    // ⚠ 15/10 : LE P EST LA CASE DU CARNET (§11.13 : ligne du haut = parité
    //   du 1er cité, dans l'ordre presse — PAS « pairs en haut toujours »).
    //   L'ancien code mettait les pairs en haut TOUJOURS : les jours à P1
    //   impair, chaque cheval lisait la statistique d'UN AUTRE P (15/10 :
    //   stats-P1 = le 12, grille-P1 = le 3 ; sélection et stats se contredisaient
    //   en G1/G2). Ici on prend slotParNum de buildGrid : sélection, stats,
    //   ordre et affichage parlent du MÊME P. Manquants inclus, comme la grille.
    const synthe = (rec.synthese || []).filter(Number.isFinite)
    const grille = buildGrid(synthe, rec.runners || [])
    const placeOfNum = { ...grille.slotParNum }

    /* §2.3 — doublons dans l'arrivée + chevaux de l'arrivée absents de la grille. */
    const vus = new Set()
    const doublons = []
    for (const n of rec.arrivee) { if (vus.has(n)) doublons.push(n); else vus.add(n) }
    if (doublons.length) { diag.doublons++; diag.doublonsDetail.push({ date: rec.date || null, nums: doublons }) }
    const absents = rec.arrivee.slice(0, 5).filter((n) => placeOfNum[n] == null)
    if (absents.length) { diag.chevauxAbsents++; diag.absentsDetail.push({ date: rec.date || null, nums: absents }) }

    const pl = rec.arrivee.slice(0, 5).map((n) => placeOfNum[n]).filter((r) => r != null)
    if (pl.length < 5) { diag.coursesEcartees++; continue }
    diag.coursesRetenues++
    courses.push(pl)
    detailCourses.push({ synthe, pl, date: rec.date || null })
    /* ⭐ Vainqueur : la position P du 1er. */
    if (pl.length >= 1) {
      const w = [pl[0]]
      const kW = w.join('-')
      if (!winnerCombos[kW]) winnerCombos[kW] = { combo: w, count: 0, dates: [] }
      winnerCombos[kW].count++
      if (rec.date) winnerCombos[kW].dates.push(rec.date)
    }
    /* ⭐ Couplé : les 2 premiers, comptés au désordre, affichés dans l'ordre d'arrivée. */
    if (pl.length >= 2) {
      const cArr = pl.slice(0, 2)
      const kC = cArr.slice().sort((a, b) => a - b).join('-')
      if (!coupleCombos[kC]) coupleCombos[kC] = { combo: cArr.slice().sort((a, b) => a - b), arrivals: [], count: 0, dates: [] }
      coupleCombos[kC].count++
      coupleCombos[kC].arrivals.push(cArr.slice())
      if (rec.date) coupleCombos[kC].dates.push(rec.date)
    }
    /* ⭐ Trio : enregistrer la combinaison des 3 premiers (positions P). */
    const trio = pl.slice(0, 3).slice().sort((a, b) => a - b)
    if (trio.length === 3) {
      const key = trio.join('-')
      if (!trioCombos[key]) trioCombos[key] = { combo: trio, count: 0, dates: [] }
      trioCombos[key].count++
      if (rec.date) trioCombos[key].dates.push(rec.date)
    }
    /* ⭐ Quarté : les 4 premiers, comptés au désordre, affichés dans l'ordre d'arrivée. */
    if (pl.length >= 4) {
      const qArr = pl.slice(0, 4)
      const kQ4 = qArr.slice().sort((a, b) => a - b).join('-')
      if (!quarteCombos[kQ4]) quarteCombos[kQ4] = { combo: qArr.slice().sort((a, b) => a - b), arrivals: [], count: 0, dates: [] }
      quarteCombos[kQ4].count++
      quarteCombos[kQ4].arrivals.push(qArr.slice())
      if (rec.date) quarteCombos[kQ4].dates.push(rec.date)
    }
    /* ⭐ Quinté : la combinaison des 5 premiers (positions P), dans l'ordre
     *   d'arrivée (1er, 2e, 3e, 4e, 5e). La clé est l'ordre d'arrivée : deux
     *   courses dont les mêmes positions finissent dans un ordre différent
     *   sont deux combinaisons distinctes (sinon on afficherait la mauvaise
     *   arrivée pour l'une d'elles). */
    const quinte = pl.slice(0, 5)
    if (quinte.length === 5) {
      const keyQ = quinte.join('-')
      if (!quinteCombos[keyQ]) quinteCombos[keyQ] = { combo: quinte.slice(), count: 0, dates: [] }
      quinteCombos[keyQ].count++
      if (rec.date) quinteCombos[keyQ].dates.push(rec.date)
    }
    pl.forEach((r, i) => { if (r <= MAX) tab[r][i]++ })

    /* §3 — l'empreinte : le rang d'arrivée de chaque CASE du carnet.
     * Même P que partout (slotParNum) ; une case sans partant = non évaluable
     * pour CE test, un partant arrivé 6e ou au-delà = un ÉCHEC (99). */
    const rangParSlot = {}
    pl.forEach((slot, i) => { rangParSlot[slot] = i + 1 })
    const numAtSlot = {}
    for (const k of Object.keys(grille.slotParNum)) numAtSlot[grille.slotParNum[k]] = Number(k)
    for (const t of TESTS_EMPREINTE) {
      const e = emp[t.id]
      const rangs = t.positions.map((x) => (numAtSlot[x] == null ? null : (rangParSlot[x] ?? 99)))
      if (rangs.some((x) => x == null)) { e.nonEvaluables++; continue }
      e.n++
      if (rangs.every((x) => x <= 3)) e.t3++
      if (rangs.every((x) => x <= 5)) e.t5++
      if (rangs.some((x) => x <= 3)) e.un++
      if (rec.date) e.dates.push(rec.date)
    }
  }

  const coursesValides = courses.length
  const parPlace = []
  for (let r = 1; r <= MAX; r++) {
    const t = tab[r]
    const tot = t.reduce((a, b) => a + b, 0)          // = n_top5
    const victoires = t[0]
    const podiums = t[0] + t[1] + t[2]
    const pct1 = (x, d) => (d > 0 ? +(x / d * 100).toFixed(1) : null)
    parPlace.push({
      place: r,
      // ── champs historiques — le moteur les lit : NE PAS CHANGER ──────────
      n: tot,
      p: tot && Array.isArray(t) ? t.map((v) => +(v / tot * 100).toFixed(0)) : [0, 0, 0, 0, 0],
      // le podium : 1er + 2e + 3e réunis — CONDITIONNEL (base n_top5).
      top3: tot ? +((t[0] + t[1] + t[2]) / tot * 100).toFixed(0) : 0,
      // GLOBAL (base courses_valides) — l'autre dénominateur.
      top5: coursesValides ? +(tot / coursesValides * 100).toFixed(0) : 0,
      // ── §2.2 champs explicites, dénominateurs NOMMÉS ─────────────────────
      courses_valides: coursesValides,
      n_top5: tot,
      victoires,
      podiums,
      p_victoire_conditionnel: pct1(victoires, tot),
      p_victoire_global: pct1(victoires, coursesValides),
      p_podium_conditionnel: pct1(podiums, tot),
      p_top5_global: pct1(tot, coursesValides),
    })
  }

  // par groupe
  const parGroupe = GROUPES.map((g) => {
    let n = 0, c1 = 0, c23 = 0, c45 = 0
    for (const pl of courses) {
      const h = pl.map((r, i) => ({ r, p: i + 1 })).filter((x) => x.r >= g.min && x.r <= g.max)
      if (!h.length) continue
      n++
      for (const x of h) { if (x.p === 1) c1++; else if (x.p <= 3) c23++; else c45++ }
    }
    const tot = c1 + c23 + c45
    /* §2.4 — chaque indicateur a SON dénominateur, explicite.
     *   présence_course  : courses où ≥1 cheval du groupe est dans le top 5
     *                      / courses_valides
     *   part_victoires   : 1res places du groupe / total des 1res places
     *                      (= 1 par course → courses_valides)
     *   part_podiums     : podiums du groupe / total des podiums (= 3/course)
     *   part_places_4_5  : 4e+5e du groupe / total des 4e+5e (= 2/course)
     *   ⚠ NE PAS comparer `presence_course` à la distribution des places :
     *     le premier compte des COURSES, les autres comptent des PLACES. */
    const denPres = coursesValides
    const denVic = coursesValides
    const denPod = coursesValides * 3
    const denP45 = coursesValides * 2
    const pct = (x, d) => (d > 0 ? Math.round(x / d * 100) : null)
    return {
      id: g.id, label: g.label, min: g.min, max: g.max,
      n, total: tot,
      // ── champs historiques (compat) ──────────────────────────────────────
      part1: tot ? Math.round(c1 / tot * 100) : 0,
      part23: tot ? Math.round(c23 / tot * 100) : 0,
      part45: tot ? Math.round(c45 / tot * 100) : 0,
      present: coursesValides ? Math.round(n / coursesValides * 100) : 0,
      // ── §2.4 champs explicites, dénominateurs NOMMÉS ─────────────────────
      presence_course: pct(n, denPres),
      part_victoires: pct(c1, denVic),
      part_podiums: pct(c1 + c23, denPod),
      part_places_4_5: pct(c45, denP45),
      denom_presence: denPres,
      denom_victoires: denVic,
      denom_podiums: denPod,
      denom_places_4_5: denP45,
    }
  })

  // le vainqueur
  const vainqueur = { 'P1-P4': 0, 'P5-P8': 0, 'P9-P10': 0, 'P11+': 0 }
  for (const pl of courses) {
    const w = pl[0]
    if (w <= 4) vainqueur['P1-P4']++
    else if (w <= 8) vainqueur['P5-P8']++
    else if (w <= 10) vainqueur['P9-P10']++
    else vainqueur['P11+']++
  }

  // D'où vient CHAQUE place du quinté : le 1er, puis la 2e, la 3e, la 4e, la 5e.
  const BORNES = [
    { label: 'P1-P4', min: 1, max: 4 },
    { label: 'P5-P8', min: 5, max: 8 },
    { label: 'P9-P10', min: 9, max: 10 },
    { label: 'P11+', min: 11, max: MAX },
  ]
  const parPosition = BORNES.map((b) => {
    const compte = { 'P1-P4': 0, 'P5-P8': 0, 'P9-P10': 0, 'P11+': 0 }
    let total = 0
    for (const pl of courses) {
      for (let i = 0; i < 5; i++) {
        const w = pl[i]
        if (!w) continue
        if (w >= b.min && w <= b.max) { compte[b.label]++; total++ }
      }
    }
    return {
      id: b.label,
      total,
      ...Object.fromEntries(BORNES.map((x) => [x.label,
        total ? Math.round(compte[x.label] / total * 100) : 0])),
    }
  })

  // la même chose, place par place (1er, 2e, 3e, 4e, 5e)
  const parPlaceBloc = [1, 2, 3, 4, 5].map((p) => {
    const compte = {}
    let n = 0
    for (const pl of courses) {
      const w = pl[p - 1]
      if (!w) continue
      n++
      const b = BORNES.find((x) => w >= x.min && w <= x.max) || BORNES[3]
      compte[b.label] = (compte[b.label] || 0) + 1
    }
    return {
      place: p, n,
      compte,
      pct: Object.fromEntries(BORNES.map((x) => [x.label,
        n ? Math.round((compte[x.label] || 0) / n * 100) : 0])),
    }
  })

  // ⭐ le podium : en combien de courses au moins UN des trois premiers
  //    sort de ce bloc. C'est la bonne lecture — « 3/2 = 150 % » ne veut rien dire.
  // ⭐ + détail P dans chaque bloc : P1 a fait combien de podiums ? P2 ? …
  //   (un même podium peut compter pour 2 P : on compte chaque P séparément).
  const podiumBloc = BORNES.map((b) => {
    let n = 0
    for (const pl of courses) {
      let trouve = false
      for (let i = 0; i < 3; i++) {
        const w = pl[i]
        if (w && w >= b.min && w <= b.max) { trouve = true; break }
      }
      if (trouve) n++
    }
    const detail = []
    for (let p = b.min; p <= Math.min(b.max, MAX); p++) {
      let c = 0
      for (const pl of courses) {
        for (let i = 0; i < 3; i++) {
          if (pl[i] === p) { c++; break }
        }
      }
      detail.push({ p, n: c })
    }
    return { id: b.label, n, pct: courses.length ? Math.round(n / courses.length * 100) : 0, detail }
  })

  /* ⭐ DROUGHT PAR CASE — R5 (10/10/2026, principe de l'utilisateur :
   * « chaque P attend son tour »). drought[s] = courses fermées
   * CONSÉCUTIVES sans arrivée à la case s, en partant de la plus récente.
   * L'ordre compte : on trie par date desc quand toutes les courses ont
   * une date, sinon on garde l'ordre d'entrée (tous les appelants
   * passent du plus récent au plus ancien : listArchive, fichiers triés).
   * Même périmètre que `tab` (courses à 5 arrivants mappés) : pas de fuite. */
  const ordonnées = detailCourses.every((d) => d.date)
    ? detailCourses.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    : detailCourses
  const drought = {}
  for (let s = 1; s <= MAX; s++) {
    let d = 0
    for (const dc of ordonnées) {
      if ((dc.pl || []).includes(s)) break
      d++
    }
    drought[s] = d
  }

  /* §3 — l'empreinte : les 4 tests, exposés SÉPARÉMENT (jamais fusionnés).
   * Chaque test : nb de configurations, nb de courses, cas non évaluables,
   * résultats observés (tous top3 / tous top5 / ≥1 top3) et période couverte. */
  const empreinte = TESTS_EMPREINTE.map((t) => {
    const e = emp[t.id]
    const dates = e.dates.slice().sort()
    const pctE = (x, d) => (d > 0 ? Math.round(x / d * 100) : null)
    return {
      id: t.id, label: t.label, positions: t.positions,
      configurations: 1,
      n: e.n,
      nonEvaluables: e.nonEvaluables,
      top3: pctE(e.t3, e.n),
      top5: pctE(e.t5, e.n),
      un: pctE(e.un, e.n),
      brut: { t3: e.t3, t5: e.t5, un: e.un },
      debut: dates[0] || null,
      fin: dates[dates.length - 1] || null,
    }
  })

  /* §2.3 — cohérence des données, exposée telle quelle. */
  const diagnostic = {
    coursesExaminees: diag.coursesExaminees,
    coursesRetenues: diag.coursesRetenues,
    coursesEcartees: diag.coursesEcartees,
    doublons: diag.doublons,
    chevauxAbsents: diag.chevauxAbsents,
    doublonsDetail: diag.doublonsDetail,
    absentsDetail: diag.absentsDetail,
  }

  // ⭐ Vainqueur / Couplé / Trio / Quarté / Quinté
  const sortDesc = (a, b) => b.count - a.count || a.combo.join('-').localeCompare(b.combo.join('-'))
  const winnerList = Object.values(winnerCombos).sort(sortDesc)
  const coupleList = Object.values(coupleCombos).sort(sortDesc)
  const trioList = Object.values(trioCombos).sort((a, b) => b.count - a.count)
  const quarteList = Object.values(quarteCombos).sort(sortDesc)
  const quinteList = Object.values(quinteCombos).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count
    for (let i = 0; i < a.combo.length; i++) {
      if (a.combo[i] !== b.combo[i]) return a.combo[i] - b.combo[i]
    }
    return 0
  })
  return { nb: courses.length, parPlace, parGroupe, vainqueur, BORNES, parPosition, parPlaceBloc, podiumBloc, courses, detailCourses, drought, empreinte, diagnostic, winnerList, coupleList, trioList, quarteList, quinteList }
}

/**
 * ⭐ LA BONNE QUESTION : « si je prends P1, P6 et P9, qu'est-ce que ça vaut ? »
 *
 *   top5      : au moins un de mes chevaux dans les 5 premiers
 *   podium    : au moins un dans les 3 premiers
 *   moyen     : combien de mes chevaux dans le top 5, en moyenne
 *   gagnant   : combien de fois mon 1er choix tombe le premier
 *
 * `detailCourses` = [{ synthe, pl }] où pl = les 5 CASES du carnet à l'arrivée.
 */
export function combo(detailCourses, positions) {
  const set = new Set((positions || []).filter((p) => p >= 1 && p <= 20))
  if (!detailCourses?.length || !set.size) {
    return { n: 0, k: set.size, top5: 0, podium: 0, moyen: 0, gagnant: 0, combo: 0 }
  }
  let top5 = 0, podium = 0, total = 0, gagnant = 0
  const C = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return Math.round(r) }
  for (const c of detailCourses) {
    const touches = c.pl.filter((p) => set.has(p))
    if (touches.length) {
      top5++
      if (touches.some((p) => p <= 3)) podium++
      if (c.pl[0] && set.has(c.pl[0])) gagnant++
    }
    total += touches.length
  }
  const n = detailCourses.length
  return {
    n, k: set.size,
    top5: Math.round(top5 / n * 100),
    podium: Math.round(podium / n * 100),
    moyen: +(total / n).toFixed(2),
    gagnant: Math.round(gagnant / n * 100),
    combo: C(set.size, 5),
  }
}

/* ----------------------------------------------------------------- UI --- */

export function aujourdhui() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/* Bloc ajoute a src/lib/quinte.js : retrouver UNE course precise (R + C) sur casacourses. */
export const CCODE = {
  1: 'PLAT', 2: 'HAIE', 3: 'STEEPLECHASE', 4: 'ATT', 5: 'PLAT', 6: 'TROT',
}

/**
 * Retrouve la course (reunion, course) d une date sur pro.casacourses.com.
 * Indispensable : sans ce repli l'Article tombait toujours sur la course
 * de démo (Angers R1-C8). Bahja-TURF ne dépend d'aucun autre backend.
 *
 * fetchId a la forme 2026-10-04_R1_C5
 */
export async function chercherCourseCC(fetchId) {
  const m = String(fetchId).match(/(\d{4}-\d{2}-\d{2})_R(\d+)_C(\d+)/)
  if (!m) return null
  const [, date, rNum, cNum] = m

  const ms = await fetchProgrammeCC(date)
  // R1 = la 1re reunion PMU ; on prend celle qui porte ce numero
  const reunion = ms
    .filter((x) => (x.id || '').startsWith('pmu-'))
    .sort((a, b) => (a.reunion_code || 'R99').localeCompare(b.reunion_code || 'R99', 'en', { numeric: true }))
    .find((x) => String(x.reunion_code || '').replace(/\D/g, '') === String(rNum))
  if (!reunion) return null

  const race = (reunion.races || []).find(
    (x) => String(x.code || '').replace(/\D/g, '') === String(cNum)
  )
  if (!race) return null

  const det = await fetchRaceCC(race.id, date)
  return { ...det, meeting: { num: Number(rNum), hippodrome: reunion.track, country: reunion.country || 'FR' } }
}

/* ================================================ BASSMAT — LA VARIANTE (29/10/2026) ===
 *
 * §11.43 : la bassmat PEUT remplir les blocs (le ticket change 51 fois sur 96)
 * mais elle choisit moins bien que le carnet (19,3 % contre 3,0 % sur les 166
 * désaccords). Elle n'entre donc PAS dans le moteur.
 *
 * `ticketBassmat` ne sert qu'à MONTRER la variante dans l'onglet : « voilà ce
 * que la bassmat prendrait à la place ». Le coût mesuré est lu dans
 * `data/bassmat-choix.json`, jamais écrit à la main.
 *
 * Le taux d'une case est celui de la FORME DU MARCHÉ du jour dès qu'elle a
 * n ≥ 15 courses dans ce seau, sinon le taux global — exactement la règle de
 * l'onglet (§11.35).
 */
export function ticketBassmat(detail, bassmat, formeCle = null) {
  if (!detail || !bassmat || !Array.isArray(bassmat.cases)) return null
  const parCase = new Map(bassmat.cases.map((c) => [c.p, c]))

  const tauxDe = (p) => {
    const c = parCase.get(p)
    if (!c) return { pc5: null, n: 0, source: 'inconnu' }
    const f = formeCle && c.parForme ? c.parForme[formeCle] : null
    if (f && f.n >= 15 && f.pc5 != null) return { pc5: f.pc5, n: f.n, source: formeCle }
    return { pc5: c.pc5 ?? null, n: c.n ?? 0, source: 'global' }
  }

  const groupes = []
  const ticket = []
  const echanges = []
  for (const g of detail) {
    const quota = Math.min(
      g.obligatoire ? Math.max(1, g.quota) : g.quota,
      g.cases.length,
    )
    /* l'ordre de la bassmat : le taux de la case pour la forme du jour */
    const ordre = g.cases.slice().sort((a, b) => {
      const ta = tauxDe(a.place).pc5
      const tb = tauxDe(b.place).pc5
      if (ta == null && tb == null) return a.place - b.place
      if (ta == null) return 1
      if (tb == null) return -1
      return tb - ta || a.place - b.place
    })
    const prisBassmat = new Set(ordre.slice(0, quota).map((c) => c.num))
    const cases = g.cases.map((c) => ({
      ...c,
      taux: tauxDe(c.place),
      prisProd: !!c.pris,
      prisBassmat: prisBassmat.has(c.num),
    }))
    const entre = cases.filter((c) => c.prisBassmat && !c.prisProd)
    const sort = cases.filter((c) => !c.prisBassmat && c.prisProd)
    if (entre.length || sort.length) {
      echanges.push({
        bloc: g.id,
        entre: entre.map((c) => ({ num: c.num, place: c.place, taux: c.taux.pc5 })),
        sort: sort.map((c) => ({ num: c.num, place: c.place, taux: c.taux.pc5 })),
      })
    }
    groupes.push({ id: g.id, quota, cases })
    cases.filter((c) => c.prisBassmat).forEach((c) => ticket.push(c.num))
  }
  return { ticket, groupes, echanges }
}

/* ⭐ 29/10/2026 — LA BASSMAT JUGE LE TICKET, À CHAQUE COURSE (§11.47).
 *
 * Demande de l'utilisateur : « البصمة خاصها تحكم على الموتور فكل كينتي ».
 *
 * Ce que ce calcul fait, et rien de plus : il annonce, AVANT la course, ce que
 * le ticket vaut selon les fréquences du passé.
 *
 *     attendu5 = Σ pc5(case du cheval) / 100     ← « ce ticket vaut 3,4 sur 5 »
 *     attendu3 = Σ pc3(case du cheval) / 100     ← « … et 1,9 sur le podium »
 *     faible   = le cheval du ticket que la bassmat attend le MOINS
 *     fautes   = dans un bloc où le quota coupe, la case JETÉE vaut-elle mieux
 *                que la case GARDÉE ? (l'écart est le prix de la faute)
 *
 * ⚠ CE QU'IL NE FAIT PAS : il ne choisit pas. Mesuré sur 76 + 26 courses
 *   (tools/verdict-course.mjs) : le juge est CALIBRÉ (3,37 prédits / 3,50
 *   réalisés, puis 3,30 / 3,27) mais il ne CLASSE pas les tickets — la
 *   composition qu'il préfère tombe à 6,6 % de 5/5 contre 11,8 %. C'est un
 *   thermomètre, pas un sélecteur : il juge la valeur, le moteur choisit.
 */
export function jugerTicket(detail, bassmat, formeCle = null) {
  if (!detail || !bassmat || !Array.isArray(bassmat.cases)) return null
  const parCase = new Map(bassmat.cases.map((c) => [c.p, c]))

  const tauxDe = (p) => {
    const c = parCase.get(p)
    if (!c) return { pc5: null, pc3: null, n: 0, source: 'inconnu' }
    const f = formeCle && c.parForme ? c.parForme[formeCle] : null
    if (f && f.n >= 15 && f.pc5 != null) return { pc5: f.pc5, pc3: f.pc3 ?? null, n: f.n, source: formeCle }
    return { pc5: c.pc5 ?? null, pc3: c.pc3 ?? null, n: c.n ?? 0, source: 'global' }
  }

  let a5 = 0
  let a3 = 0
  let n5 = 0
  let faible = null
  const fautes = []
  let source = 'global'

  for (const g of detail) {
    const pris = g.cases.filter((c) => c.pris)
    if (!pris.length) continue
    for (const c of pris) {
      const t = tauxDe(c.place)
      if (t.pc5 == null) continue
      a5 += t.pc5 / 100
      if (t.pc3 != null) a3 += t.pc3 / 100
      n5++
      source = t.source
      if (!faible || t.pc5 < faible.pc5) faible = { num: c.num, place: c.place, pc5: t.pc5 }
    }
    /* la faute : la case jetée vaut mieux que la case gardée la plus faible */
    const jete = g.cases.filter((c) => !c.pris)
    if (jete.length) {
      const tp = pris.map((c) => ({ c, t: tauxDe(c.place) })).filter((x) => x.t.pc5 != null)
      const tj = jete.map((c) => ({ c, t: tauxDe(c.place) })).filter((x) => x.t.pc5 != null)
      if (tp.length && tj.length) {
        const garde = tp.reduce((m, x) => (x.t.pc5 < m.t.pc5 ? x : m))
        const jeteMax = tj.reduce((m, x) => (x.t.pc5 > m.t.pc5 ? x : m))
        if (jeteMax.t.pc5 > garde.t.pc5 + 0.5) {
          fautes.push({
            bloc: g.id,
            garde: { num: garde.c.num, place: garde.c.place, pc5: garde.t.pc5 },
            jete: { num: jeteMax.c.num, place: jeteMax.c.place, pc5: jeteMax.t.pc5 },
            ecart: Math.round(10 * (jeteMax.t.pc5 - garde.t.pc5)) / 10,
          })
        }
      }
    }
  }

  if (!n5) return null
  return {
    attendu5: Math.round(10 * a5) / 10,
    attendu3: Math.round(10 * a3) / 10,
    faible, fautes, source, n: n5,
  }
}

/** Le coût mesuré de la variante — `data/bassmat-choix.json` (tools/bassmat-choix.mjs). */export async function fetchBassmatChoix() {
  try {
    const r = await fetch('/data/bassmat-choix.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}

/* ============================================ LA BASSMAT DU MOIS (29/10/2026) ===
 *
 * §11.45 : la bassmat de référence est calculée sur 96 Quintés de février à
 * juillet — elle décrit un régime de course. Celle-ci prend **l'archive du
 * mois** : les courses réellement jouées, avec le ticket réellement posé, et
 * elle répond à la seule question qui compte après coup : **où le ticket a
 * perdu, et qui était pris à la place**.
 *
 * Écrite par `tools/bassmat-mois.mjs` — jamais un chiffre à la main.
 */
export async function fetchBassmatMois() {
  try {
    const r = await fetch('/data/bassmat-mois.json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return r.json()
  } catch (e) { return null }
}
