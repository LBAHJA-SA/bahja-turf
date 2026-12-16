// ============================================================================
//  JOB QUOTIDIEN — enregistre la Synthèse, le ticket et le résultat
//
//    node tools/daily.mjs            → cycle complet (aujourd'hui + clôture d'hier)
//    node tools/daily.mjs --watch    → toutes les 20 min
//    node tools/daily.mjs --install  → affiche la commande planificateur Windows
//
//  Données écrites :
//    data/synthese.json   la Synthèse + le ticket + l'arrivée, jour par jour
//    data/carriere.json   les carrières saisies (clé = date)
//    data/daily.log       journal
//
//  ⭐ CE JOB NE PUBLIE PAS DE CODE — mais il PUBLIE LES DONNÉES.
//    Il écrit public/data/*, puis appelle `tools\publier-archive.mjs`
//    (pas de commit à la main, pas de surprise : ce script est la seule porte
//    de sortie des données, et son commit est limité à ces chemins).
//    Le site est ainsi à jour deux fois par jour sans intervention.
//    Pour sauter ce pas : BAHJA_SANS_PUBLICATION=1
// ============================================================================
import fs, { existsSync } from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  buildGrid, classerPartants, classerPhysique, remplirGrille, parseCarriere, scorePhysique, filtres,
  autoCarriere, chargerCourseCC, computeStats,
} from '../src/lib/quinte.js'
/* ⭐ 08/11/2026 — LE SIÈGE PLAT : le 9ᵉ cheval, hors quota, en Plat seulement.
 *   Le moteur n'est pas touché (§11.49) : le ticket de 8 est construit comme
 *   avant, puis on ajoute le 4ᵉ cité par la presse. Mesuré : 8,9 % → 24,4 %
 *   de 5/5 en Plat, témoin (n'importe quel cheval de plus) = 0.
 *   `node tools\diag-discipline-ticket.mjs` rejoue la mesure. */
import { siegePlat, avecSiegePlat } from '../src/lib/siege-plat.js'
import { chargerCotes, chargerEquidia, lireCourse } from './cotes.mjs'
import { fusionnerImport } from './merge-archive.mjs'
/* repli turf-france pour la CLÔTURE : casacourses ne publie pas toujours
 * l'arrivée (09/10 : CLOSED mais has_results=false) alors que la page la
 * lit sur turf-france. Sans ce repli, le disque ne ferme jamais et
 * diverge du navigateur — le « deux archives » du 10/10. */
import { chargerDetailReu } from '../backend/ARTICLE/turfFrance.js'

const DATA = path.resolve('data')
const F_SYN = path.join(DATA, 'synthese.json')
const F_CAR = path.join(DATA, 'carriere.json')
const F_LOG = path.join(DATA, 'daily.log')
const F_COT = path.join(DATA, 'cotes.json')
const PUB = path.resolve('public', 'data')
/* Les ENTREES figees au moment ou la ticket a ete posee : sans elles, on ne
 * peut pas rejouer une ticket (le marche bouge, les carrieres arrivent). */
const REPLAY = path.resolve('data', 'replay')
const ICI = path.dirname(fileURLToPath(import.meta.url))
const RACINE = path.resolve(ICI, '..')

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const log = (...a) => {
  const line = `[${new Date().toISOString()}] ` + a.join(' ')
  console.log(line.replace(/^\[[^\]]+\]\s*/, ''))
  try { fs.mkdirSync(DATA, { recursive: true }); fs.appendFileSync(F_LOG, line + '\n') } catch (e) {}
}
const lire = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { return def } }
const ecrire = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2), 'utf8') }

/* ⭐ 09/12/2026 — `--date=AAAA-MM-JJ` : rejouer un jour précis au lieu de
 * l'horloge. Nécessaire parce que le site bascule sur la Synthèse du
 * LENDEMAIN le soir même (§16.2) : sans ce levier, le run de 17 h collecte le
 * jour courant, et la Synthèse du lendemain n'entre dans l'archive qu'à 17 h
 * le lendemain — donc jamais avant le départ. */
const DATE_FORCEE = (() => {
  const a = process.argv.slice(2).find((x) => x.startsWith('--date='))
  return a ? a.slice('--date='.length) : null
})()

function aujourdhui(d) {
  if (d === undefined) d = DATE_FORCEE ? new Date(DATE_FORCEE + 'T12:00:00') : new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function hier(d) {
  const x = d === undefined ? (DATE_FORCEE ? new Date(DATE_FORCEE + 'T12:00:00') : new Date()) : new Date(d)
  x.setDate(x.getDate() - 1)
  return aujourdhui(x)
}
function decale(base, n) { const d = new Date(base); d.setDate(d.getDate() + n); return aujourdhui(d) }
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

/* --------------------------------------------------------------- sources --- */

async function getJSON(u) {
  const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'application/json' } })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error((j && j.error) || `HTTP ${r.status}`)
  return j
}

/* ---------------------------------------------------------------------------
 * ⚠ GARDE-FOU DATE — pose le 04/10/2026 apres un bug reel.
 *
 * pronostics-turf.info ne publie QUE la course en cours, et il bascule
 * souvent des l'aube pour le lendemain. Sans controle, une collecte ecrivait
 * la Synthese du 04/10 SOUS LA DATE DU 03/10 : l'archive devenait fausse
 * et la page affichait le mauvais jour.
 * ------------------------------------------------------------------------- */
const MOIS_FR = ['janvier', 'février', 'fevrier', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'aout', 'septembre', 'octobre', 'novembre', 'décembre', 'decembre']

/** La date affichee par la page, lue dans son propre HTML → « JJ-MM-AAAA ». */
export function dateDansPage(html) {
  const sansAccent = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const CANON = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
    'août', 'septembre', 'octobre', 'novembre', 'décembre']
  const num = {}
  CANON.forEach((m, i) => { num[sansAccent(m)] = i + 1 })
  const variantes = [...new Set(MOIS_FR.map(sansAccent))]
  const pat = new RegExp('\\b(\\d{1,2})\\s+(' + variantes.join('|') + ')\\b', 'gi')
  const h = String(html)
  // on ne retient que les années plausibles : sinon « 2000 » vient d'un width
  const candAnnee = [...h.matchAll(/\b(20[2-9]\d)\b/g)].map((m) => m[1])
  const annee = candAnnee.includes(String(new Date().getFullYear()))
    ? String(new Date().getFullYear())
    : (candAnnee[0] || String(new Date().getFullYear()))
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

/** « 2026-10-03 » ou « 03-10-2026 » ou « 03/10 » → « 03-10 ». */
export function enJJMM(x) {
  const t = String(x).trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(8, 10) + '-' + t.slice(5, 7)
  const m = t.match(/^(\d{1,2})[-/](\d{1,2})/)
  return m ? m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : t.slice(0, 5)
}

/** Récapitulative de la presse, lue directement sur le site.
 *
 *  Le site a un Crawl-delay de 10 s et BLOQUE l'IP au bout de quelques
 *  appels répétés (31 octets, §13.3 règle 3). Le 05/10/2026 le job s'est fait
 *  couper de cette façon. Donc :
 *
 *    1. trois tentatives directes, avec pause croissante (20 / 60 / 180 s)
 *    2. si le site nous bloque encore → le PROPRE proxy de production
 *       `/api/pt/`, qui part de l'IP de Vercel et n'est pas bloqué
 *
 *  Rien n'est écrit tant qu'on n'a pas une vraie Récapitulative.
 */
async function syntheseDuSite() {
  /* ⭐ 10/12/2026 — SAISIE UTILISATEUR.
   *  Le site sert désormais une page anti-robot ; quand l'utilisateur fournit
   *  lui-même la Synthèse (il est la source de vérité, §9), on la prend telle
   *  quelle et on ignore le site. Les gardes ne sont PAS contournés : la
   *  Synthèse doit correspondre à la course du jour et ne peut pas citer plus
   *  de numéros qu'il n'y a de partants (invariant du 09/12). */
  const FORCEE = process.env.BAHJA_SYNTHESE_FORCEE
  if (FORCEE && String(FORCEE).trim()) {
    const num = String(FORCEE).split(/[^0-9]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0)
    if (num.length >= 2) {
      log(`     synthese fournie par l utilisateur (${num.length} numeros) - site ignore`)
      return { synthese: num, fois: num.map(() => null), datePage: '' }
    }
  }
  const PATIENCES = [0, 20000, 60000]
  let dernier = null
  for (const [i, ms] of PATIENCES.entries()) {
    if (ms) { log(`     site bloque, nouvelle tentative dans ${Math.round(ms / 1000)} s`); await new Promise((r) => setTimeout(r, ms)) }
    try {
      const r = await fetch('https://www.pronostics-turf.info/', { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9' } })
      if (!r.ok) throw new Error(`site HTTP ${r.status}`)
      const html = await r.text()
      if (html.length < 2000) throw new Error(`page trop courte (${html.length} o) — le site bloque`)
      const s = lireSynthese(html)
      if (i) log(`     site repond a la tentative ${i + 1} — ${s.synthese.length} numeros`)
      return s
    } catch (e) { dernier = e; log(`     tentative ${i + 1} : ${e.message}`) }
  }

  // le site nous coupe : on passe par notre propre proxy, sur l'IP de Vercel
  const REPLIS = ['https://bahja-turf.vercel.app/api/pt/']
  for (const url of REPLIS) {
    try {
      log(`     repli : on passe par le proxy de production (${url})`)
      const r = await fetch(url, { headers: { 'User-Agent': UA } })
      if (!r.ok) throw new Error(`proxy HTTP ${r.status}`)
      const html = await r.text()
      if (html.length < 2000) throw new Error(`proxy a rendu ${html.length} o`)
      const s = lireSynthese(html)
      log(`     repli OK : ${s.synthese.length} numeros via le proxy de production`)
      return s
    } catch (e) { log(`     repli KO : ${e.message}`) }
  }

  /* le site rend une page anti-robot aux requêtes simples : dernier recours,
   * un relais qui EXÉCUTE la page et nous rend son texte (voir RELAIS_RENDU). */
  try {
    log('     repli : relais de rendu (r.jina.ai)')
    /* le relais répond 403 quand il voit un UA navigateur : on réessaie nu */
    let txt = ''
    for (const entetes of [{ 'User-Agent': UA, Accept: 'text/plain' }, { Accept: 'text/plain' }]) {
      const r = await fetch(RELAIS_RENDU + 'https://www.pronostics-turf.info/', {
        headers: entetes, signal: AbortSignal.timeout(45000),
      })
      if (r.ok) { txt = await r.text(); break }
      log(`     relais HTTP ${r.status} - nouvel essai`)
    }
    if (!txt) throw new Error('relais muet')
    const s = lireSyntheseMarkdown(txt)
    log(`     relais OK : ${s.synthese.length} numeros (date ${s.datePage || 'illisible'})`)
    return s
  } catch (e) { log(`     relais KO : ${e.message}`) }

  throw dernier || new Error('site inaccessible')
}/** ⭐ 10/12/2026 — LE SITE SERT UN CONTRÔLE ANTI-ROBOT.
 *
 *  Depuis le 10/12 (après 07:59 UTC), `www.pronostics-turf.info` renvoie une
 *  page « Vérification de sécurité » (6 158 o, 0 Récapitulative) à TOUTE requête
 *  simple — y compris depuis une autre IP (api.allorigins.win la reçoit aussi).
 *  Seul un client qui exécute le JavaScript passe. Le job ne peut donc plus lire
 *  la Synthèse par `fetch`, et la nuit du 10/12 aucune donnée n'aurait été
 *  archivée.
 *
 *  Repli : un relais qui REND la page (`r.jina.ai`) et dont on relit le texte.
 *  Son markdown garde le tableau de la Récapitulative sous la forme
 *  `pronostic-K.gif)<cheval> <fois cité>` : on reconstruit la même liste.
 *
 *  ⚠ On ne prend JAMAIS un nombre inventé : si le relais ne donne pas au moins
 *  deux chevaux, on lève une erreur, comme avant. */
const RELAIS_RENDU = 'https://r.jina.ai/'

function lireSyntheseMarkdown(txt) {
  const i = String(txt).toUpperCase().indexOf('RECAPITULATIVE')
  if (i < 0) throw new Error('Récapitulative absente du rendu')
  const seg = String(txt).slice(i, i + 8000)
  const rows = []
  for (const m of seg.matchAll(/pronostic-(\d+)\.gif\)\s*(\d+)\s*(\d+)/gi)) {
    rows.push({ col: Number(m[1]), num: Number(m[2]), fois: Number(m[3]) })
  }
  rows.sort((a, b) => a.col - b.col)
  if (rows.length < 2) throw new Error('tableau vide dans le rendu')
  return {
    synthese: rows.map((r) => r.num),
    fois: rows.map((r) => r.fois),
    datePage: dateDansPage(String(txt)),
  }
}

/** Extrait la Récapitulative d'une page déjà téléchargée. */
function lireSynthese(html) {
  const i = html.toUpperCase().indexOf('RECAPITULATIVE')
  if (i < 0) throw new Error('Récapitulative absente de la page')
  const rows = []
  for (const m of html.slice(i, i + 9000).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
      .map((x) => x[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').replace(/\s+/g, ' ').trim())
    const nums = cells.slice(1).map(Number).filter(Number.isFinite)   // 1re cellule = <img alt="Pronostic N">
    if (nums.length >= 2) rows.push({ num: nums[0], fois: nums[1] })
    if (rows.length >= 20) break
  }
  if (!rows.length) throw new Error('tableau vide')
  return { synthese: rows.map((r) => r.num), fois: rows.map((r) => r.fois), datePage: dateDansPage(html) }
}

/* ⚠ 10/10/2026 — casacourses N'A PAS toutes les réunions (aujourd'hui il ne
 * sort que Pontchâteau R12 alors que le Quinté est à CAEN R1 C4 → ticket
 * null le matin). Equidia, lui, publie la redirection `quinte` dans le JSON
 * de toute page : on identifie la course (R/C) puis on la recharge. */
async function cleQuinteEquidia(date) {
  const candidats = [
    `https://www.equidia.fr/programme-courses/${date}`,
    `https://www.equidia.fr/courses/${date}/R1/C1`,
  ]
  for (const u of candidats) {
    try {
      const rep = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html' } })
      if (rep.status >= 500) continue
      const html = await rep.text()
      const m = html.match(/<script id="serverApp-state" type="application\/json">([\s\S]*?)<\/script>/)
      if (!m) continue
      const txt = m[1]
        .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
      const j = JSON.parse(txt)
      const redir = j?.quinte?.redirection || ''
      const mm = redir.match(/\/courses\/\d{4}-\d{2}-\d{2}\/R(\d+)\/C(\d+)/)
      if (mm) return { r: mm[1], c: mm[2] }
    } catch { /* candidat suivant */ }
  }
  return null
}

async function trouverCourseEquidia(date) {
  const cle = await cleQuinteEquidia(date)
  if (!cle) { log(`     equidia : pas de clé Quinté pour ${date}`); return null }
  const { r, c } = cle
  const courseId = `${date}_R${r}_C${c}`
  let etat = null
  try { etat = await chargerEquidia(date, r, c) } catch (e) { log(`     equidia KO : ${e.message}`); return null }
  if (!etat) { log(`     equidia : page illisible`); return null }
  const v = etat[`v2/courses/${date}/R${r}/C${c}`]
  if (!v) { log(`     equidia : fiche course absente`); return null }
  const course = v.course || v
  const partants = (course.partants || []).map((p) => ({
    num: Number(p.num_partant),
    horse: p.cheval?.nom_cheval || '',
    corde: Number(p.num_partant),
  }))
  if (!partants.length) { log(`     equidia : pas de partants`); return null }
  const hippo = v.reunion?.lib_reunion || v.reunion?.hippodrome?.name || '?'
  const reelle = (course.real_heure_course || '').match(/T(\d{2}:\d{2})/)
  const heure = reelle ? reelle[1] : (course.heure_depart_course || null)
  log(`     equidia : ${hippo} C${c} · ${partants.length} partants · ${course.distance}m · départ ${heure} (Paris)`)
  return {
    date,
    courseId,
    heure,
    heureZone: 'paris',
    arrivee: null,
    participants: partants,
    discipline: course.discipline || 'PLAT',
    distance: Number(course.distance) || 0,
    nbPartants: partants.length,
    hippodrome: hippo,
    cover: null,
    source: 'equidia',
  }
}

export async function trouverCourse(date, synthese, courseIdForce) {
  let det = null
  try { det = await chargerCourseCC(date, synthese) } catch (e) { log(`     casacourses KO : ${e.message}`) }
  const parts = det?.participants || []
  if (!parts.length) {
    /* plan B (10/10/2026) : la réunion du Quinté peut manquer chez
     * casacourses (CAEN absent aujourd'hui → ticket null le matin). On
     * bascule sur equidia — jamais de données inventées : si equidia ne
     * donne rien non plus, on retourne null et le moteur dit « pas de
     * ticket » plutôt que de fabriquer un ordre fantaisiste. */
    return trouverCourseEquidia(date)
  }
  // autoCarriere veut un id « AAAA-MM-JJ_Rn_Cm » : on le reconstruit
  const fid = det.raw?.reunion_code && det.raw?.code ? `${date}_${det.raw.reunion_code}_${det.raw.code}` : (det.courseId || null)
  log(`     casacourses : ${det.hippodrome} ${det.raw?.code || '? '} · ${det.nbPartants} partants · ${det.distance}m · cover ${det.cover}`)
  /* ⭐ LA ZONE DE L'HEURE EST TRANSPORTÉE (18/10/2026) : casacourses est un
   *    site MAROCAIN, son `time_hm` est l'heure du Maroc (UTC+1) — il annonce
   *    14:15 la course que Paris annonce à 15:15. On le dit ici pour que la
   *    conversion ne soit faite qu'une fois, au bon endroit (`finaliserJour`). */
  const hCC = det.raw?.time_hm || det.raw?.time || det.heure || null
  if (hCC) log(`     heure casacourses ${hCC} (heure du Maroc, UTC+1) -> depart ${hh(departEnGMT(hCC, 'maroc'))} GMT`)
  return {
    date,
    courseId: fid,
    heure: hCC,
    heureZone: 'maroc',
    arrivee: det.arrivee,
    participants: parts,
    discipline: det.discipline,
    distance: det.distance,
    nbPartants: det.nbPartants,
    hippodrome: det.hippodrome,
    cover: det.cover,
  }
}
/* ------------------------------------------------------------- le ticket --- */

export async function construireTicket(synthese, course, carriere, courseId, opts = {}) {
  if (!course) return null
  const grid = buildGrid(synthese, course.participants.map((p) => p.num))
  const courseJour = {
    dist: course.distance || 2500,
    surf: /ATTELE|TROT/i.test(course.discipline || '') ? 'PSF' : 'Gazon',
    sens: 'D',
    discipline: course.discipline || 'PLAT',
    hippo: course.hippodrome || '',
  }

  let mode = 'defaut'
  // ① la carrière saisie par l'utilisateur (data/carriere.json)
  let cars = carriere
  // ② sinon on va la chercher automatiquement (pro.casacourses)
  if ((!cars || !Object.keys(cars).length) && courseId) {
    try {
      const a = await autoCarriere(courseId, () => {})
      cars = parseCarriere(a.texte)
      mode = 'auto'
      log(`     carriere auto : ${a.couverture.chevaux} chevaux, ${a.couverture.hippoConnus}/${a.couverture.forms} hippodromes`)
    } catch (e) {
      log(`     carriere auto impossible (${e.message}) — on garde l'ordre de la Synthese`)
    }
  }

  let classement
  let detailScores = []
  if (cars && Object.keys(cars).length) {
    const sc = []
    for (const p of course.participants) {
      const runs = cars[p.num]
      if (!runs || !runs.length) continue
      const s = scorePhysique(p, runs, courseJour)
      const f = filtres(p, runs, courseJour)
      sc.push({ p, s, f, ok: f.filter((x) => x.ok).length })
    }
    if (sc.length) {
      classement = classerPhysique(sc)
      mode = mode === 'auto' ? 'auto' : 'physique'
      // ⚠ dataset de réglage : TOUT par cheval (scores + critères + filtres).
      //   Sans ça, impossible de comprendre un 3/5 après coup — ni de régler un jour.
      detailScores = sc.map((x) => ({ num: x.p.num, nom: x.p.horse || x.p.nom || '', global: x.s?.global ?? null, forme: x.s?.score ?? x.s?.forme ?? null, dist: x.s?.dist ?? null, piste: x.s?.piste ?? null, niveau: x.s?.niveau ?? null, terrain: x.s?.terrain ?? null, corde: x.s?.corde ?? null, filtres: (x.f || []).map((f) => !!f.ok), ok: x.ok ?? null }))
    }
  }
  if (!classement) { classement = classerPartants(course.participants, courseJour.discipline); mode = 'defaut' }

  // 📈 LE MARCHÉ — equidia.fr. S'il a la cote de tous les partants, c'est
  //    elle qui remplit les quotas (les quota meilleures cotes).
  //    Sinon on retombe sur le classement physique.
  //    ⚠ 10/10/2026 : `opts.frais` (re-gel FINAL) FORCE la relecture du
  //    marché — sinon chargerCotes renvoie le cache du matin et le FINAL
  //    ne change jamais rien (le marché devient un décor).
  const cotes = opts.sansMarche ? {} : await chargerCotes(courseId, { force: !!opts.frais })
  if (Object.keys(cotes).length >= 4) mode += '+marche'

  // 📊 l'ORDRE du ticket vient des probabilités de place de l'archive.
  //    On ne compte que les courses DÉJÀ clôturées (avec une arrivée).
  const archiveLue = JSON.parse(fs.readFileSync(F_SYN, 'utf8'))
  const stats = computeStats(Object.values(archiveLue).filter((x) => x.arrivee?.length))

  const r = remplirGrille(grid, classement, courseJour.discipline, cotes, stats)
  /* ⭐ 11/12/2026 — LE TICKET D'ARCHIVE REVIENT À 8 NUMÉROS EXACTS (ordre du
   *   propriétaire : « elle échoue même avec onze numéros »). Les quotas
   *   restaurés 3-3-1-1-0 font le ticket ; le siège Plat n'est plus ajouté
   *   au ticket archivé (il reste dans le module pour mesure/page).
   *   Avant : ticket de 8 intouché + le 4ᵉ cité en Plat comme 9ᵉ. */
  const ticket = (r.ticket || []).slice()
  const prisSet = new Set(ticket)
  const surprises = []
  return {
    ticket, mode, surprises,
    groupes: r.detail.map((g) => ({ id: g.id, pris: g.cases.filter((c) => c.pris).map((c) => c.num) })),
    scores: detailScores.map((d) => ({ ...d, pris: prisSet.has(d.num) })),
    /* ⭐ LES ENTREES, pour pouvoir REJOUER la ticket plus tard (§13.3.4).
     * Sans ça, on ne peut pas reproduire un résultat : le marché bouge, les
     * carrières arrivent, les stats changent. Avec ça, n'importe quel changement
     * du moteur se voit immédiatement sur une course déjà jouée. */
    inputs: {
      synthese: grid.synthe,
      nums: course.participants.map((p) => p.num),
      courseJour,
      classement: classement.map((x) => ({ num: x.p.num, s: x.s || null, ok: x.ok ?? null })),
      cotes, stats, cars: cars || null,
      discipline: courseJour.discipline,
    },
  }
}

/* ------------------------------------------------------------------ cycle --- */


/** Clôture d'une date passée : on récupère le RÉSULTAT, jamais la Synthèse. */
/* ⭐ 09/12/2026 — LE REPLI PMU, LE SEUL ORDRE OFFICIEL QUI RESTE.
 *
 * Ce jour-là, casacourses ET equidia ont rendu une course SANS arrivée
 * (`has_results=false` / JSON sans `ordre_arrivee`) alors que la course était
 * courue depuis 13:55. Le programme PMU, lui, publiait
 * `statut = ARRIVEE_DEFINITIVE_COMPLETE` avec l'ordre complet.
 *
 * Le programme PMU est la source OFFICIELLE de `ordreArrivee` : il passe en
 * DERNIER recours (après casacourses puis turf-france), jamais en premier.
 * On ne devine rien : sans statut d'arrivée, on retourne null.
 */
export async function arriveePMU(date, courseId) {
  const m = String(courseId || '').match(/_R(\d+)_C(\d+)$/)
  if (!m) return null
  const d = date.split('-').reverse().join('') // AAAA-MM-JJ -> DDMMYYYY
  try {
    const rep = await fetch(
      `https://online.turfinfo.api.pmu.fr/rest/client/1/programme/${d}`,
      { headers: { 'User-Agent': UA, Accept: 'application/json' } },
    )
    if (!rep.ok) return null
    const j = await rep.json()
    for (const re of j?.programme?.reunions || []) {
      if (Number(re.numOfficiel) !== Number(m[1])) continue
      for (const co of re.courses || []) {
        if (Number(co.numOrdre) !== Number(m[2])) continue
        if (!/ARRIVEE/i.test(String(co.statut || ''))) return null
        const arr = (co.ordreArrivee || [])
          .map((x) => Number(Array.isArray(x) ? x[0] : x))
          .filter((n) => Number.isFinite(n))
        return arr.length ? arr.slice(0, 5) : null
      }
    }
  } catch (e) { log(`  ${date}  PMU KO : ${e.message}`) }
  return null
}

async function cloturer(date) {
  const db = lire(F_SYN, {})
  const avant = db[date]
  if (!avant || !avant.synthese || !avant.synthese.length) { log(`  ${date}  rien à clôturer`); return null }
  let course = null
  try { course = await trouverCourse(date, avant.synthese, avant.courseId) } catch (e) { log(`  ${date}  course introuvable : ${e.message}`) }
  if (!course) return null
  /* repli turf-france (10/10/2026) : casacourses laisse des courses sans
   * arrivée (09/10 : status CLOSED mais has_results=false) que la page,
   * elle, ferme via turf-france. Sans ce repli, le disque accumule les
   * « pas encore disputée » et diverge du navigateur. La clé R/C vient
   * de casacourses lui-même : c'est la même course, rien d'inventé. */
  if (!course.arrivee && course.courseId) {
    const m = String(course.courseId).match(/_R(\d+)_C(\d+)$/)
    if (m) {
      try {
        const det = await chargerDetailReu(date, Number(m[1]), Number(m[2]), 'FRANCE')
        if (det && det.arrivee && det.arrivee.length) {
          course.arrivee = det.arrivee
          log(`  ${date}  arrivée turf-france : ${det.arrivee.join('-')}`)
        }
      } catch (e) { log(`  ${date}  turf-france KO : ${e.message}`) }
    }
  }
  /* Dernier recours : le programme PMU (§9). turf-france ne couvre que la
   * France et casacourses laisse parfois `arrivee: null` après la course. */
  if (!course.arrivee) {
    const arr = await arriveePMU(date, course.courseId || avant.courseId)
    if (arr) {
      course.arrivee = arr
      log(`  ${date}  arrivée PMU : ${arr.join('-')}`)
    }
  }
  if (!course.arrivee) { log(`  ${date}  pas encore disputée — on repassera`); return null }
  const rec = { ...avant,
    runners: course.participants.map((p) => p.num).sort((a, b) => a - b),
    nbPartants: course.nbPartants, discipline: course.discipline, distance: course.distance,
    hippodrome: course.hippodrome || avant.hippodrome || avant.race?.hippodrome || null,
    courseId: course.courseId, arrivee: course.arrivee, cloture: new Date().toISOString() }
  /* 🔒 LE GEL AU MOMENT DE LA CLÔTURE : si la ticket n'a pas été posée le jour
   *    J (le moteur n'était pas prêt / pas de carrière), on la fige MAINTENANT
   *    à partir du moteur avant d'écrire l'arrivée. Sinon la course est
   *    classée SANS ticket (pas de x/5) — ce qui est arrivé le 06/10.
   *    Si un ticket existe déjà (choix du job du matin), ON NE Y TOUCHE PAS. */
  if (!Array.isArray(avant.ticket) || !avant.ticket.length) {
    try {
      const t = await construireTicket(
        avant.synthese, course, lire(F_CAR, {})[date] || null, avant.courseId || course.courseId
      )
      const fige = figerTicket(avant, t)
      if (fige.ticket && fige.ticket.length) {
        rec.ticket = fige.ticket
        rec.ticketMode = fige.ticketMode
        rec.groupes = fige.groupes
        rec.ticketSource = fige.ticketSource
        rec.surprises = fige.surprises
        rec.ticketPoseLe = fige.ticketPoseLe
        for (const l of fige.log || []) log(l)
        log(`  ${date}  ticket figé à la clôture : ${fige.ticket.join(' ')}  (${fige.ticketMode})`)
      } else {
        log(`  ${date}  pas de ticket à la clôture (moteur indisponible)`)
      }
    } catch (e) {
      log(`  ${date}  construction du ticket impossible : ${e.message}`)
    }
  }
  db[date] = rec
  const tri = {}
  for (const k of Object.keys(db).sort().reverse()) tri[k] = db[k]
  ecrire(F_SYN, tri)
  try { fs.mkdirSync(PUB, { recursive: true }); fs.writeFileSync(path.join(PUB, 'synthese.json'), JSON.stringify(tri, null, 2)) } catch (e) {}
  let bilan = ''
  if (rec.ticket) {
    const t = new Set(rec.ticket)
    const p = rec.arrivee.filter((n) => t.has(n)).length
    bilan = `  ->  ${p}/5` + (p < 5 ? `   manquants : ${rec.arrivee.filter((n) => !t.has(n)).join(', ')}` : '')
  } else bilan = `   (pas de ticket)  arrivee ${rec.arrivee.join('-')}`
  log(`  ${date}  arrivee ${rec.arrivee.join('-')}${bilan}`)
  return rec
}

/* ------------------------------------------------------------- le gel --- */

/**
 * ⭐ LE GEL DE LA TICKET (§13.3.4)
 *
 * `avant` = la ligne d'archive telle qu'elle est deja ecrite sur le disque.
 * `t`     = ce que le moteur donne AUJOURD'HUI (null si la course est introuvable).
 *
 * Renvoie la ligne a ecrire, plus les messages a journaliser. Regle unique :
 *
 *   - pas de ticket encore -> on pose celui du moteur, et on note l'heure.
 *   - ticket deja pose     -> ON NE Y TOUCHE PAS. `ticketMoteur` rappelle ce que
 *                             le moteur dirait aujourd'hui, pour comparaison.
 *   - ticket `manuel`      -> intouchable, comme toujours.
 *
 * Ce qui est interdit, et qui se produisait : reecrire la ticket parce que le
 * marche vient d'arriver. Le 05/10/2026 la ticket est passee de 5/5 (00 h 32)
 * a 4/5 (08 h 45) sans que personne ne decide quoi que ce soit.
 *
 * @returns {{ticket:number[]|null, ticketMode:string|null, groupes:any,
 *            ticketSource:string|null, surprises:number[], ticketPoseLe:string|null,
 *            ticketMoteur:number[]|null, log:string[]}}
 */
export function figerTicket(avant, t, opts = {}) {
  const dejaPose = Array.isArray(avant.ticket) && avant.ticket.length > 0
  const out = {
    ticket: avant.ticket || null,
    ticketMode: avant.ticketMode || null,
    groupes: avant.groupes || null,
    ticketSource: avant.ticketSource || null,
    surprises: avant.surprises || [],
    ticketPoseLe: avant.ticketPoseLe || null,
    ticketMoteur: avant.ticketMoteur || null,
    ticketMatin: avant.ticketMatin || null,
    log: [],
  }
  if (t) out.ticketMoteur = t.ticket

  /* ⭐ LE REGEL D'AVANT-COURSE (09/10/2026) : UNE fois, pas plus.
   *   Le gel du matin fige un marché de nuit (01:55, 02:33…) qui n'a aucune
   *   valeur. 2 h avant le départ (10/10/2026), on RE-gèle UNE fois avec
   *   le marché du moment — puis c'est verrouillé comme le reste.
   *   Écrasable : rien / auto / page. Intouchable : manuel / final. */
  const ecrasable = !out.ticketSource || out.ticketSource === 'auto' || out.ticketSource === 'page'
  if (opts.final && dejaPose && t && ecrasable && out.ticketSource !== 'manuel' && out.ticketSource !== 'final') {
    if (!out.ticketMatin) out.ticketMatin = avant.ticket
    out.ticket = t.ticket
    out.ticketMode = t.mode
    out.groupes = t.groupes
    out.ticketSource = 'final'
    out.surprises = t.surprises || []
    out.ticketPoseLe = new Date().toISOString()
    out.log.push(`     ticket FINAL : ${t.ticket.join(' ')}  (${t.mode})`)
    out.log.push(`     ticket matin conserve : ${(out.ticketMatin || []).join(' ')}`)
    return out
  }

  if (!dejaPose && t) {
    out.ticket = t.ticket
    out.ticketMode = t.mode
    out.groupes = t.groupes
    out.ticketSource = opts.final ? 'final' : 'auto'
    out.surprises = t.surprises || []
    out.ticketPoseLe = new Date().toISOString()
  }

  const same = t && JSON.stringify(t.ticket) === JSON.stringify(avant.ticket)
  if (out.ticketSource === 'manuel') {
    out.log.push('     ticket manuel conserve')
  } else if (out.ticketSource === 'final' && !opts.final) {
    out.log.push(`     ticket FINAL conserve : ${(out.ticket || []).join(' ')}`)
  } else if (dejaPose && t && !same) {
    out.log.push(`     ticket conserve    : ${(avant.ticket || []).join(' ')}`)
    out.log.push(`     moteur aujourd'hui : ${t.ticket.join(' ')}  (${t.mode}) - NON ecrase`)
  } else if (/marche/.test(out.ticketMode || '')) {
    out.log.push(`     marche lu - surprises ${(out.surprises || []).join(' ') || '-'}`)
  }
  return out
}

/* Heure actuelle à Paris (fuseau du Quinté), en minutes depuis minuit. */
function minutesParis(d = new Date()) {
  const p = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Paris' }))
  return p.getHours() * 60 + p.getMinutes()
}

/* ⭐ TOUT S'AFFICHE EN GMT (09/10/2026, instruction utilisateur).
 *   Les heures de course arrivent en heure de Paris : on convertit pour
 *   l'affichage. Le gel 2 h avant (fuseau de la course) se LIT en GMT. */
function minutesGMT(d = new Date()) {
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

function parisVersGMT(minParis, d = new Date()) {
  const decalage = (new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Paris' })) - d) / 60000
  return Math.round(minParis - decalage)
}

/* ⭐ LES 3 INSTANTS DU MARCHÉ (09/10/2026, instruction utilisateur).
 *   Pour savoir QUEL timing donne les meilleurs tickets, on photographie
 *   le marché 3 fois par course : à l'ouverture (04:30, tâche dédiée),
 *   à H-3 et à H-2 (runs --final qui passent par là).
 *   Stockage : data/cotes.json[courseId].snapshots.{ouverture,h_moins_3,
 *   h_moins_2} = {heure, cotes}. La racine `cotes` suit TOUJOURS le dernier
 *   marché lu (compat : chargerCotes + repli page inchangés) — seuls les
 *   snapshots s'accumulent, jamais écrasés. */
export async function snapshotMarche(date, label) {
  const db = lire(F_SYN, {})
  const avant = db[date]
  if (!avant || !avant.synthese || !avant.synthese.length) { log(`  ${date}  snapshot ${label} : pas de Synthèse`); return null }
  let courseId = avant.courseId || null
  if (!courseId) {
    try {
      const course = await trouverCourse(date, avant.synthese, null)
      courseId = course?.courseId || null
    } catch (e) { /* ci-dessous */ }
  }
  const m = String(courseId || '').match(/^(\d{4}-\d{2}-\d{2})_R(\d+)_C(\d+)$/)
  if (!m) { log(`  ${date}  snapshot ${label} : courseId illisible`); return null }
  const [, d, r, c] = m
  let etat = null
  try { etat = await chargerEquidia(d, r, c) } catch (e) { log(`  ${date}  snapshot ${label} : equidia KO (${e.message})`); return null }
  if (!etat) { log(`  ${date}  snapshot ${label} : page Equidia illisible`); return null }
  const cotes = lireCourse(etat, d, r, c)
  if (cotes.length <= 4) { log(`  ${date}  snapshot ${label} : marché insuffisant (${cotes.length})`); return null }
  const cache = lire(F_COT, {})
  const prec = cache[courseId] || {}
  if (prec.snapshots?.[label]?.cotes?.length > 4) { log(`  ${date}  snapshot ${label} : déjà pris à ${(prec.snapshots[label].heure || '').slice(11, 16)} GMT`); return prec.snapshots[label] }
  const snap = { heure: new Date().toISOString(), cotes }
  cache[courseId] = {
    ...prec,
    source: 'equidia.fr',
    favori: cotes.find((x) => x.favori)?.num ?? prec.favori ?? null,
    snapshots: { ...(prec.snapshots || {}), [label]: snap },
    cotes,
  }
  ecrire(F_COT, cache)
  try { fs.mkdirSync(PUB, { recursive: true }); fs.copyFileSync(F_COT, path.join(PUB, 'cotes.json')) } catch (e) {}
  log(`  ${date}  snapshot ${label} : ${cotes.length} cotes @ ${snap.heure.slice(11, 16)} GMT`)
  return snap
}

function enMinutes(hhmm) {
  const m = String(hhmm || '').match(/(\d{1,2})[:hH]?(\d{2})/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Des minutes depuis minuit -> « 11:15 » (l'heure telle qu'on la LIT). */
function hh(m) {
  const x = ((Math.round(m) % 1440) + 1440) % 1440
  return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0')
}

/* ⭐ LE DÉPART EN GMT (18/10/2026) — 1 h d'erreur corrigée.
 *   `trouverCourse` a DEUX sources, et elles ne parlent PAS du même fuseau :
 *
 *     ① casacourses (site MAROCAIN) : « time_hm » est l'heure du Maroc = UTC+1
 *        FIXE. Mesuré le 18/10/2026 : 14:15 chez lui = 15:15 chez Equidia
 *        (`real_heure_course = 2026-10-18T15:15:00+02:00`) = 13:15 GMT.
 *        Avant, on lui appliquait la conversion de Paris : le job croyait le
 *        départ à 12:15 GMT et gelait donc 3 h avant au lieu de 2 h.
 *     ② equidia (site FRANÇAIS) : l'heure de PARIS, heure d'été comprise.
 *
 *   Sans zone (une ligne d'archive ancienne), on suppose Paris : c'est l'ancien
 *   comportement, jamais une invention. */
function departEnGMT(heure, zone) {
  const m = enMinutes(heure)
  if (m == null) return null
  return zone === 'maroc' ? m - 60 : parisVersGMT(m)
}

/** Re-gel d'avant-course : UNE fois, 2 h avant le départ.
 *  10/10/2026 (instruction utilisateur) : la ticket se fige 2 h avant —
 *  le temps d'aller la jouer. Au premier run ≥ départ-120 on gèle avec le
 *  marché du moment (sur la grille 30 min : entre 2h00 et 1h30 avant),
 *  puis c'est verrouillé (final > auto). Avant : trop tôt, le marché de
 *  nuit ne vaut rien. Après départ-10 : trop tard, injouable.
 *  Hors fenêtre, course déjà courue, déjà final ou manuel : on ne touche à
 *  rien et on le dit. */
async function finaliserJour(date) {
  const db = lire(F_SYN, {})
  const avant = db[date]
  if (!avant || !avant.synthese || !avant.synthese.length) { log(`  ${date}  rien à finaliser (pas de Synthèse)`); return null }
  if (avant.arrivee && avant.arrivee.length) { log(`  ${date}  déjà courue (${avant.arrivee.join('-')}) — pas de re-gel`); return null }
  if (avant.ticketSource === 'final') { log(`  ${date}  déjà FINAL (${(avant.ticket || []).join(' ')}) — verrouillé`); return null }
  if (avant.ticketSource === 'manuel') { log(`  ${date}  ticket manuel — intouchable`); return null }

  let heure = avant.heure || null
  let course = null
  try {
    course = await trouverCourse(date, avant.synthese, avant.courseId)
    if (course && !heure) heure = course.heure || null
  } catch (e) { log(`  ${date}  course introuvable : ${e.message}`); return null }
  if (!course) return null
  /* ⚠ le départ est en GMT, donc « maintenant » aussi : les deux se comparent
     dans le MÊME fuseau (c'est le sens de « tout s'affiche en GMT »). */
  const depart = departEnGMT(heure, course?.heureZone || 'paris')
  if (depart == null) { log(`  ${date}  heure de départ inconnue — pas de re-gel`); return null }
  const now = minutesGMT()
  /* Les 2 snapshots intermédiaires : fenêtres de 30 min (cadence des runs),
   * bornes incluses — un run tombe toujours dedans. Un seul snapshot par
   * label (le premier qui passe) : après, c'est verrouillé comme le reste. */
  if (now >= depart - 195 && now <= depart - 165) await snapshotMarche(date, 'h_moins_3')
  if (now >= depart - 135 && now <= depart - 105) await snapshotMarche(date, 'h_moins_2')
  if (now < depart - 120 || now > depart - 10) {
    log(`  ${date}  hors fenêtre (départ ${hh(depart)} GMT, il est ${hh(minutesGMT())} GMT — gel à ${hh(depart - 120)} GMT au plus tôt)`)
    return null
  }

  const cars = lire(F_CAR, {})
  const t = await construireTicket(avant.synthese, course, cars[date] || null, avant.courseId || course.courseId, { frais: true })
  if (!t) { log(`  ${date}  moteur indisponible — pas de re-gel`); return null }
  const f = figerTicket(avant, t, { final: true })
  for (const l of f.log) log(l)
  if (f.ticketSource !== 'final') { log(`  ${date}  re-gel refusé (source ${avant.ticketSource})`); return null }

  const rec = {
    ...avant, date,
    ticket: f.ticket, ticketMode: f.ticketMode, groupes: f.groupes,
    ticketSource: f.ticketSource, surprises: f.surprises, ticketPoseLe: f.ticketPoseLe,
    ticketMatin: f.ticketMatin, ticketMoteur: f.ticketMoteur,
    scores: (t.scores && t.scores.length ? t.scores : avant.scores) || null,
    collecte: new Date().toISOString(),
  }
  db[date] = rec
  const tri = {}
  for (const k of Object.keys(db).sort().reverse()) tri[k] = db[k]
  ecrire(F_SYN, tri)
  try { fs.mkdirSync(PUB, { recursive: true }); fs.writeFileSync(path.join(PUB, 'synthese.json'), JSON.stringify(tri, null, 2)) } catch (e) {}
  log(`  ${date}  FINAL gelé à ${hh(minutesGMT())} GMT (départ ${hh(depart)} GMT)`)
  return rec
}

/** Journée du jour : lit la Synthèse sur le site, construit le ticket, enregistre. */
async function collecterJour(date) {
  const db = lire(F_SYN, {})
  const cars = lire(F_CAR, {})
  const avant = db[date] || {}
  let syn = null, source = '', placeholder = false
  let datePageLisible = true
  try {
    const s = await syntheseDuSite()
    if (!s.synthese.length) throw new Error('vide')
    // ⚠ LE SITE NE MONTRE QUE LA COURSE EN COURS. S'il affiche déjà celle de
    //   demain, sa Synthèse n'a rien à faire sous la date d'aujourd'hui.
    datePageLisible = !!(s.datePage && String(s.datePage).trim())
    if (datePageLisible) {
      if (enJJMM(s.datePage) !== enJJMM(date)) {
        throw new Error(`le site affiche la course du ${s.datePage}, pas du ${date}`)
      }
    } else {
      // Date illisible : on n'accepte qu'après preuve que la synthèse correspond
      // bien à la course Quinté PMU du jour (match runners). Sinon on refuse.
      log(`  ${date}  date de page illisible - vérification par la course du jour...`)
    }
    syn = s.synthese; source = 'pronostics-turf.info'
    log(`  ${date}  site : ${syn.length} numeros - ${syn.join(' ')}`)
  } catch (e) {
    log(`  ${date}  site indisponible (${e.message})`)
    // Ordre de priorite STRICT : site > archive. Plus de 3e source :
    // Bahja-TURF ne parle a aucun autre backend. Si le site bloque, on garde
    // l'archive (elle a ete collectee sur le site) - sinon rien n'est ecrit.
    if (avant.synthese && avant.synthese.length) { syn = avant.synthese; source = avant.source; log('     -> archive existante conservee') }
    else { log(`  ${date}  ECHEC : site indisponible et archive vide - rien ecrit`); return null }
  }
  if (!syn || !syn.length) { log(`  ${date}  page vide - rien ecrit`); return null }

  let course = null
  try { course = await trouverCourse(date, syn, avant.courseId) } catch (e) { log(`     course introuvable : ${e.message}`) }

  // Si la date de la page était illisible, on n'accepte la synthèse que si elle
  // correspond bien à la course Quinté PMU du jour (preuve par runners/course).
  if (!datePageLisible && source === 'pronostics-turf.info') {
    if (!course || course.date !== date) {
      log(`  ${date}  REFUS : date de page illisible et course du jour non confirmée - rien ecrit`)
      // garder l'archive existante si elle existe
      if (avant.synthese && avant.synthese.length) {
        log('     -> archive existante conservee')
        return avant
      }
      return null
    }
    log(`  ${date}  course du jour confirmée (${course.courseId}) - synthèse acceptée`)
  }

  /* ⭐ 09/12/2026 — LA PREUVE PAR LES PARTANTS, PAS SEULEMENT PAR LA DATE.
   *
   * Le 09/12 à 19 h 24, la date de page était illisible et la course du jour
   * existait bien (`course.date === date`) : le garde a donc accepté une
   * Synthèse de 16 numéros pour une course de 14 partants. C'était celle du
   * LENDEMAIN, déjà publiée par le site. La ligne du 09/12 s'est retrouvée
   * avec l'ordre d'une autre course.
   *
   * Une Synthèse ne peut pas citer plus de chevaux qu'il n'y a de partants :
   * c'est un invariant, pas une préférence. Au-delà, c'est une AUTRE course.
   * (`hors` n'est que journalisé : un non-partant cité par la presse ne doit
   * pas faire perdre la Synthèse du jour.)
   */
  if (course && source === 'pronostics-turf.info' && Number(course.nbPartants) > 0) {
    const peloton = new Set((course.participants || []).map((p) => Number(p.num)))
    const hors = syn.filter((n) => peloton.size && !peloton.has(Number(n)))
    if (syn.length > Number(course.nbPartants)) {
      log(`  ${date}  REFUS : synthèse de ${syn.length} numéros pour ${course.nbPartants} partants` +
        (hors.length ? ` (hors peloton : ${hors.join(', ')})` : '') + ' - c est une autre course')
      if (avant.synthese && avant.synthese.length) {
        log('     -> archive existante conservee')
        return avant
      }
      return null
    }
    if (hors.length) log(`     note : ${hors.length} numero(s) hors peloton (${hors.join(', ')}) - conserves tels quels`)
  }

  /* ⭐ 16/12/2026 — UNE SYNTHÈSE « proprietaire » NE SE REMPLACE JAMAIS.
   * Le propriétaire envoie la Synthèse du lendemain (souvent le soir) ;
   * le site bascule ensuite sur le lendemain — un run du soir peut alors
   * écraser la bonne liste par celle d'une autre course (vécu les 14 et
   * 17/12 : liste du lendemain ou tronquée sous la mauvaise date).
   * Si l'entrée archivée vient du propriétaire, SA liste fait foi : ce
   * run la conserve telle quelle (le reste du cycle suit son cours). */
  if (avant.source === 'proprietaire' && Array.isArray(avant.synthese) && avant.synthese.length) {
    syn = avant.synthese
    source = 'proprietaire'
    log(`     ${date}  synthèse proprietaire conservée (${syn.length} numéros) - pas d'écrasement par le site`)
  }

  const dejaPose = Array.isArray(avant.ticket) && avant.ticket.length > 0
  const forcerMoteur = process.argv.includes('--moteur')

  /* ⭐⭐ LE MOTEUR NE TOURNE QU'UNE SEULE FOIS PAR DATE.
   *
   * Objectif : des resultats stables, pour qu'un changement du moteur se voie
   * exactement sur la course ou il casse. Si la ticket etait recalculee a
   * chaque run, le marche qui bouge, la carriere qui arrive et les stats qui
   * changent masqueraient le probleme — on ne saurait plus ou est le defaut.
   *
   * Donc : si une ticket est deja posee, on NE LA RECALCULE PAS. Elle reste.
   * `--moteur` force le calcul quand on veut comparer (page, mise au point). */
  let t = null
  if (dejaPose && !forcerMoteur) {
    log(`     moteur NON relance — ticket deja pose le ${(avant.ticketPoseLe || avant.collecte || '').slice(0, 16).replace('T', ' ')} (--moteur pour comparer)`)
  } else {
    t = await construireTicket(syn, course, cars[date] || null, avant.courseId || course?.courseId)
  }

  /* UN TICKET DEJA POSE N EST JAMAIS ECRASE.
   *
   * Regle simple, §13.3.4 : la PREMIERE ticket que le moteur donne pour cette
   * date EST celle de l'archive. Les runs suivants ne font que la comparer.
   *
   * Ce qui se passait avant (05/10/2026) : la condition portait sur
   * `/marche/.test(t.mode)`, donc CHAQUE run ou le marche etait complet
   * reecrivait la ticket. Trois fois dans la meme matinee :
   *
   *     00 h 32   9 11  8  5 13  3  7  4   ->  5/5   *
   *     05 h 39   9 12  8  5  6  3  7  1   ->  3/5
   *     08 h 45   9 12 13  3  7  8  5  1   ->  4/5   <- celle de l'archive
   *
   * n°11 (2e de l'arrivee, 3e case du carnet) sortait de G1 quand le marche
   * est arrive : 8@7,1 est meilleur que 11@8,7. Le 5/5 du matin est mort.
   *
   * Le marche continue de bouger (§11.17) et la PAGE continue de le suivre :
   * c'est elle qu'on joue. Mais l'archive dit ce que le moteur a donne, et
   * `ticketMoteur` garde la derniere lecture pour qu'on puisse comparer.
   *
   * → `figerTicket()`, teste par tools\test-gel.mjs.
   */
  /* La ticket n'est posee qu'une fois : on garde alors une photo EXACTE de
   * ce que le moteur a vu (marche compris). C'est ce qui permet a
   * `tools\rejouer.mjs` de reproduire la ticket meme apres que tout a bouge.
   * Voir §13.3.4. */
  if (!dejaPose && t) {
    try {
      fs.mkdirSync(REPLAY, { recursive: true })
      fs.writeFileSync(path.join(REPLAY, `${date}.json`),
        JSON.stringify({ date, ticket: t.ticket, mode: t.mode, le: new Date().toISOString(), inputs: t.inputs }, null, 2), 'utf8')
      log(`     entrees figees : ${path.relative(RACINE, path.join(REPLAY, `${date}.json`))}`)
    } catch (e) { log(`     entrees non figees : ${e.message}`) }
  }

  const f = figerTicket(avant, t)
  const { ticket, ticketMode, groupes, ticketSource, surprises, ticketPoseLe, ticketMoteur } = f
  for (const l of f.log) log(l)
  const rec = { ...avant,
    date, found: !placeholder, placeholder, source, synthese: syn,
    runners: course ? course.participants.map((p) => p.num).sort((a, b) => a - b) : (avant.runners || []),
    nbPartants: course ? course.nbPartants : (avant.nbPartants || null),
    discipline: course ? course.discipline : avant.discipline,
    hippodrome: course ? course.hippodrome : (avant.hippodrome || avant.race?.hippodrome || null),
    distance: course ? course.distance : avant.distance,
    courseId: course ? course.courseId : avant.courseId,
    arrivee: (course && course.arrivee) || avant.arrivee || null,
    ticket, ticketMode, groupes, ticketSource, surprises, ticketPoseLe, ticketMoteur,
    cloture: (course && course.arrivee && !avant.arrivee) ? new Date().toISOString() : (avant.cloture || null),
    scores: (t && t.scores && t.scores.length ? t.scores : avant.scores) || null,
    collecte: new Date().toISOString() }
  db[date] = rec
  const tri = {}
  for (const k of Object.keys(db).sort().reverse()) tri[k] = db[k]
  ecrire(F_SYN, tri)
  try { fs.mkdirSync(PUB, { recursive: true }); fs.writeFileSync(path.join(PUB, 'synthese.json'), JSON.stringify(tri, null, 2)) } catch (e) {}
  // 📈 le marché, pour la page (repli hors-ligne si le proxy /eq est coupé)
  try { fs.mkdirSync(PUB, { recursive: true }); fs.copyFileSync(path.join(DATA, 'cotes.json'), path.join(PUB, 'cotes.json')) } catch (e) {}
  log(`     ${rec.nbPartants || '?'} partants - ticket [${rec.ticketSource || rec.ticketMode}] ${(rec.ticket || []).join(' ') || '-'}`)
  // La course est finie : on ferme la ligne du jour sur-le-champ. Avant, la
  // ligne du jour restait sans ARRIVEE ni BILAN jusqu'au run du lendemain
  // (cloture() ne ferme que HIER) — l'archive etait donc fausse la soiree.
  if (rec.arrivee && rec.ticket) {
    const set = new Set(rec.ticket)
    const pris = rec.arrivee.filter((n) => set.has(n)).length
    log(`     course finie : arrivee ${rec.arrivee.join('-')}  ->  ${pris}/5` +
      (pris < 5 ? `   manquants : ${rec.arrivee.filter((n) => !set.has(n)).join(', ')}` : '  ★ 5/5'))
  } else if (course && !course.arrivee) {
    log('     pas encore disputee - ARRIVEE et BILAN vides pour le moment')
  }
  return rec
}

/** Archive le programme + le detail de chaque course du jour dans
 *  public/data/reu/ — c'est la source ② de la page /r/:slug, et la SEULE qui
 *  marche en production (le proxy /tf y existe aussi, mais il ne doit pas etre
 *  la seule porte de sortie). Sans ce fichier, l'Article affiche « course
 *  indisponible » sur bahja-turf.vercel.app.
 *  ⚠ ne fait jamais tomber le job : on log, on passe. */
function archiverLesCourses(date) {
  return new Promise((res) => {
    log(' archive-reu (page /r/:slug)')
    const p = spawn(process.execPath, [path.join(ICI, 'archive-reu.mjs'), date], {
      stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true,
    })
    const fini = (code) => {
      const f = path.join(PUB, 'reu', `${date}_R1_C1_FRANCE.json`)
      if (existsSync(f)) log(`     archive-reu ok (code ${code})`)
      else log('     archive-reu : aucun fichier — l Article tombera sur /tf')
      res()
    }
    p.on('close', fini)
    p.on('error', (e) => { log(`     archive-reu impossible : ${e.message}`); res() })
  })
}

/** Publie le site (Vercel) : c'est ce qui fait que « ce qui marche en local
 *  marche en ligne ». Sans ce pas, le job collecte et le site reste figé.
 *
 *  `deploy.mjs` compare l'empreinte des SOURCES avec `data/deploy.json` :
 *  si rien n'a changé il sort sans rien publier. Il construit (`npm run build`)
 *  avant cette comparaison — d'où le build inutile quand rien n'a bougé, ~10 s.
 *
 *  ⚠ ne fait jamais tomber le job : c'est le dernier pas, après l'écriture
 *  de public/data/* ; un échec de deploy ne peut pas casser l'archive. */
/** Publie les DONNÉES du site : l'archive, le marché et les fiches de courses.
 *  Le site les lit par le réseau (`fetch('/data/…')`) : elles doivent vivre
 *  dans le dépôt, sinon la page affiche la version du dernier envoi de code.
 *  C'est `publier-archive.mjs` qui s'en occupe — il commite UNIQUEMENT ses
 *  chemins, donc le travail en cours sur le disque ne part jamais.
 *
 *  ⚠ ne fait jamais tomber le job : la collecte est déjà écrite, un échec de
 *  publication (réseau, droits git) finit au journal, pas en exception. */
function publierDonnees() {
  return new Promise((res) => {
    if (process.env.BAHJA_SANS_PUBLICATION === '1') {
      log(' publication des donnees : sautee (BAHJA_SANS_PUBLICATION=1)')
      return res()
    }
    const p = spawn(process.execPath, [path.join(ICI, 'publier-archive.mjs'), '--auto'], {
      cwd: RACINE, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    })
    let sortie = ''
    p.stdout.on('data', (d) => { sortie += String(d) })
    p.stderr.on('data', (d) => { sortie += String(d) })
    p.on('close', (code) => {
      const dernier = (sortie.trim().split('\n').filter(Boolean).slice(-1)[0] || '').replace(/^\s+/, '')
      log(code === 0 ? `     ${dernier}` : `     donnees : ECHEC (code ${code}) ${dernier}`)
      res()
    })
    p.on('error', (e) => { log('     donnees : impossible : ' + e.message); res() })
  })
}

function publier() {
  return new Promise((res) => {
    if (process.env.BAHJA_SANS_DEPLOY === '1') { log(' publication : sautee (BAHJA_SANS_DEPLOY=1)'); return res() }
    log(' publication (Vercel)')
    const p = spawn(process.execPath, [path.join(ICI, 'deploy.mjs')], {
      cwd: RACINE, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true,
    })
    p.on('close', (code) => {
      log(code === 0
        ? '     deploy ok'
        : `     deploy ECHEC (code ${code}) — le site est perime ; relancer : node tools\\deploy.mjs`)
      res()
    })
    p.on('error', (e) => { log(`     deploy impossible : ${e.message}`); res() })
  })
}

/* ⭐ 19/10/2026 — LE TRIO · COUPLÉ SE RECALCULE AVEC L'ARCHIVE (§15).
 * Le nouvel onglet lit `public/data/trio.json` : sans ce pas, ses taux
 * resteraient ceux d'hier. ⚠ `tools/trio.mjs` mesure le corpus
 * `data/corpus/fusion.json` : ses chiffres ne bougent donc que quand ce
 * corpus grandit (tools/fusion.mjs). Le pas est volontairement AVANT
 * `publierDonnees()` pour que le fichier écrit soit commité.
 * Un échec ne casse jamais le cycle (le fichier d'hier reste en place). */
function mesurerTrio() {
  return new Promise((res) => {
    log(' trio · couplé (tools/trio.mjs)')
    const p = spawn(process.execPath, [path.join(ICI, 'trio.mjs')], {
      cwd: RACINE, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    })
    let sortie = ''
    p.stdout.on('data', (d) => { sortie += String(d) })
    p.stderr.on('data', (d) => { sortie += String(d) })
    p.on('close', (code) => {
      const dernier = (sortie.trim().split('\n').filter(Boolean).slice(-1)[0] || '').replace(/^\s+/, '')
      log(code === 0 ? `     ${dernier || 'trio : a jour'}` : `     trio : ECHEC (code ${code}) ${dernier}`)
      res()
    })
    p.on('error', (e) => { log('     trio : impossible : ' + e.message); res() })
  })
}

/* ⭐ 23/10/2026 — LA RÉUNION DU MAROC (§13). `tools/maroc.mjs` lit la SOREC
 * (`e-sorec.ma`) et écrit `data/maroc.json` + `public/data/maroc.json`.
 *
 * ⚠ POURQUOI CE PAS EST DANS LE JOB : e-sorec est INJOIGNABLE depuis Vercel
 *   (504 en edge, 502 en Node, mesuré le 23/10/2026). Le poste, lui, le lit
 *   très bien. Sans ce fichier, Casablanca / Settat n'existent pas en ligne.
 *   Comme mesurerTrio() : un échec ne casse jamais le cycle, et le fichier de
 *   la veille reste en place. */
function publierMaroc() {
  return new Promise((res) => {
    log(' réunion du Maroc (tools/maroc.mjs)')
    const p = spawn(process.execPath, [path.join(ICI, 'maroc.mjs')], {
      cwd: RACINE, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    })
    let sortie = ''
    p.stdout.on('data', (d) => { sortie += String(d) })
    p.stderr.on('data', (d) => { sortie += String(d) })
    p.on('close', (code) => {
      const dernier = (sortie.trim().split('\n').filter(Boolean).slice(-1)[0] || '').replace(/^\s*\[maroc\]\s*/, '')
      log(code === 0
        ? `     ${dernier || 'maroc : a jour'}`
        : `     maroc : ECHEC (code ${code}) ${dernier}`)
      res()
    })
    p.on('error', (e) => { log('     maroc : impossible : ' + e.message); res() })
  })
}

/* 24/10/2026 - LES RESULTATS DU MAROC (`tools/maroc-resultats.mjs`).
 * La page `/resultats` montre l'arrivee ET les prix de la SOREC. e-sorec
 * n'etant joignable que depuis le Maroc, la page en ligne lit l'archive
 * `public/data/maroc-resultats.json` : c'est ce pas qui la remplit (les 7
 * derniers jours a chaque passage). Comme publierMaroc() : un echec ne casse
 * jamais le cycle, et le fichier de la veille reste en place. */
function publierResultatsSorec() {
  return new Promise((res) => {
    log(' resultats du Maroc (tools/maroc-resultats.mjs)')
    const p = spawn(process.execPath, [path.join(ICI, 'maroc-resultats.mjs')], {
      cwd: RACINE, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    })
    let sortie = ''
    p.stdout.on('data', (d) => { sortie += String(d) })
    p.stderr.on('data', (d) => { sortie += String(d) })
    p.on('close', (code) => {
      const dernier = (sortie.trim().split('\n').filter(Boolean).slice(-1)[0] || '').replace(/^\s*\[sorec\]\s*/, '')
      log(code === 0
        ? `     ${dernier || 'resultats SOREC : a jour'}`
        : `     resultats SOREC : ECHEC (code ${code}) ${dernier}`)
      res()
    })
    p.on('error', (e) => { log('     resultats SOREC : impossible : ' + e.message); res() })
  })
}

/* ⭐ 19/10/2026 — LES DEUX EMPREINTES (§15.8) se recalculent avec l'archive.
 * `tools/empreinte.mjs` relit `data/quintes.json` et réécrit
 * `data/empreinte.json` + `public/data/empreinte.json` (podium + quinté).
 * Comme mesurerTrio() : un échec ne casse jamais le cycle. */
function mesurerEmpreinte() {
  return new Promise((res) => {
    log(' empreintes podium · quinté (tools/empreinte.mjs)')
    /* 09/12/2026 — l'outil a été retiré du dépôt le 17/11 (« oubli et gel du
     * moteur précédent »). L'appeler quand même faisait échouer le cycle à
     * chaque run (code 1, `MODULE_NOT_FOUND`) et masquait les vraies pannes.
     * Tant qu'il n'est pas restauré, on le dit et on continue. */
    if (!existsSync(path.join(ICI, 'empreinte.mjs'))) {
      log('     empreintes : outil absent du dépôt — étape sautée')
      return res()
    }
    const p = spawn(process.execPath, [path.join(ICI, 'empreinte.mjs')], {
      cwd: RACINE, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    })
    let sortie = ''
    p.stdout.on('data', (d) => { sortie += String(d) })
    p.stderr.on('data', (d) => { sortie += String(d) })
    p.on('close', (code) => {
      const dernier = (sortie.trim().split('\n').filter(Boolean).slice(-1)[0] || '').replace(/^\s+/, '')
      log(code === 0 ? `     ${dernier || 'empreintes : a jour'}` : `     empreintes : ECHEC (code ${code}) ${dernier}`)
      res()
    })
    p.on('error', (e) => { log('     empreintes : impossible : ' + e.message); res() })
  })
}

async function cycle() {
  log('===== cycle =====')
  /* 10/10/2026 — on réunit les deux archives AVANT tout : si l'utilisateur
   * a posé data/archive-import.json (bouton « ⬇ archive.json » de la page),
   * on le fusionne puis on le range. Sinon la page et le disque divergent
   * pour toujours et aucun test local ne reproduit ce qu'il voit. */
  try {
    if (existsSync(path.join(DATA, 'archive-import.json'))) {
      log(' fusion import page (archive-import.json)')
      const f = fusionnerImport()
      for (const l of f.rapport || []) log(l)
    }
  } catch (e) { log(` fusion import impossible : ${e.message}`) }
  log(` cloture ${hier()}`)
  await cloturer(hier())
  log(` jour ${aujourdhui()}`)
  await collecterJour(aujourdhui())
  await archiverLesCourses(aujourdhui())
  /* 04/11/2026 - LE COLLECTEUR DE CARRIÈRE (gain · valeur · poids · corde · victoires).
   * Snapshot append-only, horodaté, avantCourse/aprèsCourse : la fuite
   * d'information vers le futur est ainsi rendue impossible sur l'analyse. */
  try {
    const code = await new Promise((res) => {
      const p = spawn(process.execPath, [path.join(ICI, 'collecte-carriere.mjs'), aujourdhui()], { stdio: 'inherit' })
      p.on('exit', res); p.on('error', () => res(1))
    })
    log(` collecte-carriere ${code === 0 ? 'ok' : 'KO (code ' + code + ') — le cycle continue'}`)
  } catch (e) { log(` collecte-carriere impossible : ${e.message}`) }
  await mesurerTrio()
  await mesurerEmpreinte()
  await publierMaroc()
  await publierResultatsSorec()
  await publierDonnees()
  await publier()
  const db = lire(F_SYN, {})
  const avec = Object.values(db).filter((r) => r.ticket && r.arrivee)
  let bon = 0
  for (const r of avec) { const t = new Set(r.ticket); if (r.arrivee.every((n) => t.has(n))) bon++ }
  log(` archive : ${Object.keys(db).length} courses - ${avec.length} avec resultat - ${bon} en 5/5`)
}


/* -------------------------------------------------------------------- CLI --- */

/* Un IMPORT ne lance jamais le cycle.
 *
 * tools\test-gel.mjs appelle figerTicket() pour tester le gel. Si l'import
 * declenchait le cycle, le test publierait l'archive sur Vercel -- c'est
 * arrive une fois. Le cycle ne part que si CE FICHIER est le lanceur. */
function estLanceur() {
  return !!process.argv[1] && path.resolve(process.argv[1]) === path.join(ICI, 'daily.mjs')
}

async function cli() {
const args = process.argv.slice(2)

if (args.includes('--install')) {
  const bat = path.resolve('tools', 'quinte-daily.bat')
  console.log('')
  console.log("Pour que l'archive se remplisse TOUT SEUL chaque jour :")
  console.log('')
  console.log('  1) le matin 08:45  (la Synth\u00e9se du jour est publi\u00e9e) :')
  console.log('     schtasks /Create /TN "Quinte AM" /TR "' + bat + '" /SC DAILY /ST 08:45')
  console.log('')
  console.log('  2) le soir 20:30   (on r\u00e9cup\u00e8re le r\u00e9sultat, on calcule le bilan) :')
  console.log('     schtasks /Create /TN "Quinte PM" /TR "' + bat + '" /SC DAILY /ST 20:30')
  console.log('')
  console.log('  3) ouverture 04:35     (photo du march\u00e9 \u00e0 l\u2019ouverture) :')
  console.log('     schtasks /Create /TN "Quinte Cotes" /TR "' + bat + ' --cotes" /SC DAILY /ST 04:35')
  console.log('')
  console.log('  4) avant-course     (on re-g\u00e8le le ticket avec le march\u00e9 du moment, UNE fois) :')
  console.log('     schtasks /Create /TN "Quinte Final" /TR "' + bat + ' --final" /SC DAILY /ST 08:00 /RI 30 /DU 13:00')
  console.log('     (toutes les 30 min ; le job ne g\u00e8le qu une fois, 2 h avant le d\u00e9part)')
  console.log('')
  console.log('  Pour tout effacer :')
  console.log('     schtasks /Delete /TN "Quinte AM" /F')
  console.log('     schtasks /Delete /TN "Quinte PM" /F')
  console.log('')
  console.log('  Ou alors, sans rien installer : double-clique sur')
  console.log('     ' + bat)
  console.log('')
  process.exit(0)
}

if (args.includes('--final')) {
  log('===== final (re-gel avant-course) =====')
  await finaliserJour(aujourdhui())
  /* ⚠ le re-gel RÉÉCRIT public/data/synthese.json : il doit partir au site
   *   TOUT DE SUITE — c'est le ticket qu'on joue (§11.17). Sans ce pas, le
   *   site garderait le ticket du matin jusqu'au run de 20 h 30. */
  await publierDonnees()
} else if (args.includes('--cotes')) {
  log('===== cotes (snapshot ouverture) =====')
  await snapshotMarche(aujourdhui(), 'ouverture')
  /* même raison : le snapshot change public/data/cotes.json */
  await publierDonnees()
} else if (args.includes('--watch')) {
  console.log('Mode watch : toutes les 20 minutes. Ctrl+C pour arreter.' + nl)
  await cycle()
  setInterval(async () => { try { await cycle() } catch (e) { log('echec : ' + e.message) } }, 20 * 60 * 1000)
} else {
  await cycle()
}
}

if (estLanceur()) await cli()
