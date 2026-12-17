/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/GENERATEUR/moteur.js — المحرك (دستور في MOTEUR.md)
 *
 *  14/11/2026 — القاعدة :
 *  • المرشحون = الأنماط المؤرشفة (خماسيات سباقات حقيقية سابقة مجسَّدة بأرقام اليوم).
 *  • ترتيب المرشحين : **تكرار البوديوم في الأرشيف نزولًا** (الأكثر ظهورًا أولًا)،
 *    ثم التاريخ تنازليًا، ثم المفتاح (حتميًا).
 *  • لا نسخة من خماسي مؤرَشَف حرفيًا (لا تستنسخ).
 *  • كل الخليا بعد R تُملأ حتمًا — إن لم يكفِ نمط الأستثناء يُستهلك من النمط التالي
 *    (يمدّد مثل الأرشيف).
 *  • عدم التكرار : تذكرة لا تُكرر تذكرة سابقة في نفس التوليد.
 *  • البوديوم يتكرر حرًا — لا قيود عليه من حيث التكرار.
 * ════════════════════════════════════════════════════════════════════════ */

import { normDiscipline } from './synthese.js'

function mergeCounts(a = {}, b = {}) {
  const out = { ...(a || {}) }
  for (const [k, v] of Object.entries(b || {})) out[k] = (out[k] || 0) + (Number(v) || 0)
  return out
}

/** « Type de départ » du trot (autostart / volté / monté), depuis data/departs.json.
 *  Renvoie null si la course n'est pas couverte → on ne filtre RIEN (pas d'invention). */
export function typeTrotOf(e, courses) {
  if (!e || !courses) return null
  if (e.cle && courses[e.cle]) return courses[e.cle]
  if (e.courseId && courses[e.courseId]) return courses[e.courseId]
  const m = String(e.courseId || e.cle || '').match(/(\d{4}-\d{2}-\d{2})_R(\d+)_C(\d+)/)
  if (m) {
    const k = `${m[1]}_R${m[2]}_C${m[3]}`
    if (courses[k]) return courses[k]
  }
  return null
}

/** Vrai si la course est un Quinté ATTELE au départ AUTOSTART (d'après departs.json). */
export function estCourseAutostart(e, courses) {
  if (normDiscipline((e && e.discipline) || '') !== 'ATTELÉ') return false
  const t = typeTrotOf(e, courses)
  return !!t && t.depart === 'autostart'
}

export function attributionSlots(synthese, runners) {
  const partants = new Set((runners || []).filter((n) => Number.isFinite(n) && n > 0))
  /* ⭐ 15/12/2026 — garde + dédoublonnage (audit externe) : sans aucun
   * partant valide, `ordre[0]` plus bas plantait ; un numéro répété dans
   * la synthèse consommait une case fantôme et écrasait sa propre case. */
  const vus = new Set()
  const synthe = (synthese || []).filter((n) => {
    if (!Number.isFinite(n) || n <= 0 || vus.has(n)) return false
    if (partants.size !== 0 && !partants.has(n)) return false
    vus.add(n)
    return true
  })
  if (!synthe.length && !partants.size) return {}
  const ordre = [
    ...synthe.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  const p1 = ordre[0].num
  const par = (x) => ((x % 2) + 2) % 2
  const ph = par(p1)
  const h = ordre.filter((c) => par(c.num) === ph)
  const b = ordre.filter((c) => par(c.num) !== ph)
  const slot = {}
  h.forEach((c, i) => { slot[c.num] = 2 * i + 1 })
  b.forEach((c, i) => { slot[c.num] = 2 * i + 2 })
  return slot
}

export function weekOfMonth(dateStr) {
  const day = Number(String(dateStr).slice(8, 10))
  if (day <= 7) return 1
  if (day <= 14) return 2
  if (day <= 21) return 3
  return 4
}

/** أنماط P المؤرشفة : كل خماسي سباق مؤرَشَف = تركيبة خانات جاهزة بترتيب وصولها
 *  (1,2,3,4,5 كما في السباق نفسه). مرتبة حسب تكرار البوديوم نزولًا ثم بالنطاق التاريخي. */
function normHippo(v) {
  return String(v || '').trim().toUpperCase().replace(/\s+/g, ' ')
}
function memeHippo(a, b) {
  const A = normHippo(a), B = normHippo(b)
  return !!A && !!B && A === B
}

function memeDistance(a, b, tol = 200) {
  const A = Number(a), B = Number(b)
  if (!Number.isFinite(A) || !Number.isFinite(B) || A <= 0 || B <= 0) return false
  return Math.abs(A - B) <= tol
}

/** Patterns P (quinté) depuis l'archive.
 *  Contexte (fallback): hippodrome+discipline+distance -> hippodrome+discipline -> discipline+distance -> discipline -> tout.
 *  Classement: présence TOP5 (slots les plus présents dans les quintés du contexte). */
export function patternsFromArchive(db, discipline, week, courses, hippodrome = null, distance = null, dateMax = null) {
  const build = (onlyDisc, onlyHippo, onlyDist) => {
    const items = []
    for (const [k, e] of Object.entries(db || {})) {
      /* ⭐ 15/12/2026 — GARDE ANTI-FUITE TEMPORELLE (audit externe) : avec
       * `dateMax`, seules les courses STRICTEMENT antérieures sont lues.
       * La page ne le passe pas (son archive ne contient que le passé) ;
       * les outils de mesure passent déjà des bases tronquées — ceinture
       * et bretelles pour que le moteur garantisse lui-même l'absence de
       * fuite, au lieu de dépendre de l'appelant. */
      if (dateMax && k >= dateMax) continue
      if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
      if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
      if (onlyDisc === 'AUTOSTART') {
        if (!estCourseAutostart(e, courses)) continue
      } else if (onlyDisc && normDiscipline(e.discipline) !== onlyDisc) continue
      if (onlyHippo && !memeHippo(e.hippodrome, onlyHippo)) continue
      if (onlyDist != null && !memeDistance(e.distance, onlyDist)) continue
      if (week && weekOfMonth(k) !== week) continue
      const slots = attributionSlots(e.synthese, e.runners)
      const comboS = e.arrivee.slice(0, 5).map((n) => slots[n]).filter((s) => s != null)
      if (comboS.length !== 5) continue
      const key = comboS.slice().sort((a, b) => a - b).join('-')
      items.push({ slots: comboS, key, date: k })
    }
    /* ⭐ 15/12/2026 — FRÉQUENCES SUR TOUTES LES OCCURRENCES (audit externe).
     * Avant : `top5Freq` était compté sur la liste DÉDUPLIQUÉE — un pattern
     * vu trois fois pesait comme vu une fois, et deux arrivées de même
     * ensemble mais d'ordre différent fusionnaient en une seule clé.
     * Maintenant : fréquences de présence ET matrice case×place comptées
     * sur CHAQUE course archivée (chaque occurrence, dans son ordre
     * d'arrivée) ; seules les candidates de balayage restent dédupliquées
     * (occurrence la plus récente de chaque ensemble), classées par ces
     * fréquences réelles. La matrice voyage sur le tableau retourné
     * (`dedup.placeFreq`) pour que `genererMoteur` l'utilise telle quelle. */
    const top5Freq = {}
    const top3Freq = {}
    const winFreq = {}
    const seenFreq = {}
    const placeFreqAll = {}
    for (const p of items) {
      /* 15/12/2026 — présences et places sur CHAQUE occurrence (voir §18.23).
       * On ajoute win/top3/seen pour que le moteur choisisse le gagnant et le
       * trio avec les statistiques du TYPE DE COURSE (discipline), pas un
       * verrou P1-P4. */
      for (const s of new Set(p.slots)) seenFreq[s] = (seenFreq[s] || 0) + 1
      for (let j = 0; j < p.slots.length; j++) {
        const s = p.slots[j]
        top5Freq[s] = (top5Freq[s] || 0) + 1
        if (j < 3) top3Freq[s] = (top3Freq[s] || 0) + 1
        if (j === 0) winFreq[s] = (winFreq[s] || 0) + 1
        const t = placeFreqAll[s] || (placeFreqAll[s] = [0, 0, 0, 0, 0])
        if (j < 5) t[j]++
      }
    }
    const seen = new Set()
    const parDateDesc = items.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    const dedup = parDateDesc.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
    const score = (p) => p.slots.reduce((sum, s) => sum + (top5Freq[s] || 0), 0)
    dedup.sort((a, b) => score(b) - score(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)))
    dedup.placeFreq = placeFreqAll
    dedup.top5Freq = top5Freq
    dedup.top3Freq = top3Freq
    dedup.winFreq = winFreq
    dedup.seenFreq = seenFreq
    return dedup
  }

  const hip = hippodrome || null
  const dist = distance ?? null
  if (hip && discipline && dist != null) { const a = build(discipline, hip, dist); if (a.length >= 4) return a }
  if (hip && discipline) { const a = build(discipline, hip, null); if (a.length >= 6) return a }
  if (discipline && dist != null) { const a = build(discipline, null, dist); if (a.length >= 6) return a }
  if (discipline) { const b = build(discipline, null, null); if (b.length >= 6) return b }
  if (hip) { const c = build(null, hip, null); if (c.length) return c }
  return build(null, null, null)
}
/* Bandes hautes dynamiques : les slots ≥9 réellement présents aujourd'hui
 * découpés en 3 groupes contigus (jamais de bande impossible, quel que
 * soit le nombre de partants). Sert au quota P9 étalé de la BASE 1. */
function bandesHautes(maxSlot) {
  const highs = []
  for (let s = 9; s <= maxSlot; s++) highs.push(s)
  if (highs.length <= 3) return highs.map((s) => [s])
  const bands = [[], [], []]
  highs.forEach((s, i) => bands[Math.min(2, Math.floor(i * 3 / highs.length))].push(s))
  return bands.filter((b) => b.length)
}
function candidatesFromPatterns(patterns, ordre, absents) {
  const numBySlot = {}
  for (const c of ordre || []) if (c.slot != null) numBySlot[c.slot] = c.num
  const out = []
  for (const p of patterns) {
    const nums = p.slots.map((s) => numBySlot[s])
    if (nums.some((n) => !Number.isFinite(n))) continue
    if (new Set(nums).size !== 5) continue
    if (nums.some((n) => absents.has(n))) continue
    out.push({ nums, key: p.key, date: p.date, slots: p.slots })
  }
  return out
}

/** توليد كل السطور دفعة واحدة — حتمي 100%، كل سطر يُستهلك حصريًا بمؤشر واحد (مشترك).
 *  كل سطر يُملأ من الأرشيف حصريًا؛ إن لم يكفِ نمط واحد يتم استهلاكه من النمط التالي :
 *  المحرك يمدّد لبقية الخانات الميك ما دامت تفتقر إلى تعبئة.
 *  ولا يُكرر خماسيًا كاملًا: عند إتمام التذكرة تُنشئ مفتاح التذكرة وتُرفض النسخة المكررة. */
/* ⚠ 08/12/2026 — RETOUR EN ARRIÈRE (correction d'une erreur de mesure).
 *
 * J'avais remplacé le pool par « tout l'archive » en croyant que la discipline
 * ne servait à rien. C'était FAUX : l'archive du site écrit `TROT` et `OBSTACLE`,
 * et `normDiscipline` les renvoyait dans « AUTRE ». 616 courses sur 1072
 * (57 %) étaient donc invisibles au filtre de discipline — dont les 503
 * trot-attelé. Le test comparait un « pool discipline » de 27 courses à un
 * pool global de 1070 : il ne mesurait pas la discipline, il mesurait sa
 * propre erreur de libellé.
 *
 * La discipline est le filtre du MOTEUR (MOTEUR.md §②) et elle le reste.
 * La correction est ailleurs : les libellés. Voir `disciplineDe()` plus bas. */
/** Ordonne une combinaison selon la matrice CASE × PLACE du pool.
 *
 *  `placeFreq[case][j]` = nombre de fois où cette case est arrivée à la place
 *  j+1 dans l'archive. On teste les permutations (5! = 120) et on garde celle
 *  qui maximise le produit des probabilités — c'est le seul ordre qui suive
 *  les statistiques de place, au lieu de l'ordre du pattern.
 *
 *  Mesuré le 13/12/2026 sur 1076 courses : la part de P10+ monte avec la
 *  place (1er 14,3 % · 2e 19,0 % · 3e 24,2 % · 4e 27,6 % · 5e 31,0 %).
 *  L'ordre naturel du moteur ne le savait pas. */
function ordonnerParPlaces(nums, slotByNum, placeFreq) {
  const n = nums.length
  if (n < 2 || n > 6) return nums
  const proba = nums.map((num) => {
    const s = slotByNum[num]
    const c = (s != null && placeFreq[s]) || [0, 0, 0, 0, 0]
    const tot = c.slice(0, n).reduce((a, v) => a + v, 0)
    return c.slice(0, n).map((v) => (v + 0.5) / (tot + 0.5 * n))
  })
  let best = null
  let bs = -Infinity
  const permuter = (arr, debut) => {
    if (debut === arr.length) {
      let sc = 0
      for (let i = 0; i < arr.length; i++) sc += Math.log(proba[arr[i]][i])
      if (sc > bs) { bs = sc; best = arr.slice() }
      return
    }
    for (let i = debut; i < arr.length; i++) {
      const a = arr[debut]
      arr[debut] = arr[i]; arr[i] = a
      permuter(arr, debut + 1)
      const b = arr[debut]
      arr[debut] = arr[i]; arr[i] = b
    }
  }
  permuter(nums.map((_, i) => i), 0)
  return best ? best.map((i) => nums[i]) : nums
}

export async function genererMoteur({ ordre, discipline, disciplineCourse, ignored, lignes, db, departs, hippodrome, distance, pool = 'discipline', milieu = 1, milieuTrio = 1, quotaP9 = 1, cotes = null, marcheBase = 'fusion', marcheAlpha = 0.5, gagnants = null, gagnant1Combos = 5, gagnant2Combos = 3, gagnant2Min = 2, trioCombosMin = 1, trioCombosMax = 1, plafondP1P4 = 3, plafondP5P8 = 2, partBas = 5, ordrePlaces = 1, p10Place3 = 1, combosMinBase = 3, baseExtraP13 = 1, gagnantsDansBase = 1, dateMax = null, dateCourse = null, semaine = null, nonPartants = null }) {
  /* ⭐ 08/12/2026 — LE POOL EST LA DISCIPLINE (mesuré, hors échantillon).
   *
   * Avant, le pool était l'HIPPODROME (quand la discipline = TOUS), ou
   * hippodrome+discipline+distance. Mesure sur 1070 courses (quinté complet,
   * base = dates strictement antérieures, disciplines EXACTES lues dans le
   * JSON PMU) :
   *
   *   pool           5/5     4+      3+     x/5    base 4+
   *   hippodrome    0,6 %  24,8 %  77,6 %  3,01    46,2 %
   *   discipline    1,6 %  29,8 %  76,8 %  3,06    50,2 %   ← retenu
   *   disc+distance 0,8 %  25,4 %  76,5 %  3,01    46,9 %
   *   disc+hippo    1,4 %  22,6 %  77,3 %  3,00    44,1 %
   *   tout          1,5 %  31,8 %  78,6 %  3,09    53,4 %   (rejeté : voir §18.7)
   *
   * Et sur 99 courses à presse réelle : 4+ 21,2 % → 28,3 % · 3+ 79,8 % → 80,8 %
   * · x/5 3,03 → 3,10. Sur l'ATTELÉ, la discipline BAT le pool global
   * (40,5 % contre 31,0 %).
   *
   * Ajouter l'hippodrome ou la distance RÉTRÉCIT le pool sans jamais aider :
   * la discipline seule est le bon grain. La discipline de la course est
   * utilisée quand le sélecteur est sur TOUS — donc le sélecteur change
   * toujours les combinaisons. */
  const choisie = discipline && discipline !== 'TOUS' ? discipline : normDiscipline(disciplineCourse)
  const disc = choisie && choisie !== 'AUTRE' ? choisie : null
  /* `pool` sert à la MESURE (tools/exp-*.mjs) : la page ne le passe jamais et
   * prend donc la discipline. Les autres valeurs reproduisent les variantes
   * comparées, pour que les outils restent rejouables. */
  /* ⭐ 15/12/2026 — DATE DE LA COURSE (audit externe) : `dateCourse` (AAAA-MM-JJ)
   * fixe la borne temporelle effective (dateMax ?? dateCourse) — la page la
   * passe toujours, donc le moteur garantit lui-même de ne lire que des
   * courses strictement antérieures. */
  const dateMaxEff = dateMax ?? dateCourse
  /* ⭐ 15/12/2026 — SEMAINE DU MOIS ACTIVÉE (mesuré, §18.25) : quand la date
   * de la course est connue, le filtre semaine de patternsFromArchive
   * s'active par défaut (constitution §② « منهج كل أسبوع »). Mesure sur
   * 1068 courses (exp-combos-base) : union 73,4 → 83,5 % (+10 pts, mieux
   * dans les deux moitiés), BASE inchangée (48,7 → 48,6 % de 4+).
   * `semaine = 0` force la désactivation ; `semaine = 1..4` force une semaine. */
  const semaineEff = semaine === 0 ? null : (semaine ?? (dateCourse ? weekOfMonth(dateCourse) : null))
  let patterns
  if (pool === 'global') patterns = patternsFromArchive(db, null, semaineEff, departs, null, null, dateMaxEff)
  else if (pool === 'hippodrome') patterns = patternsFromArchive(db, null, semaineEff, departs, hippodrome || null, null, dateMaxEff)
  else if (pool === 'discHip') patterns = patternsFromArchive(db, disc, semaineEff, departs, hippodrome || null, distance ?? null, dateMaxEff)
  else if (pool === 'discDist') patterns = patternsFromArchive(db, disc, semaineEff, departs, null, distance ?? null, dateMaxEff)
  else patterns = patternsFromArchive(db, disc, semaineEff, departs, null, null, dateMaxEff)
  /* Fréquences réelles (toutes occurrences) attachées par
   * patternsFromArchive — capturées AVANT le réordonnancement « milieu »
   * qui reconstruit le tableau des patterns. */
  const poolPlaceFreq = patterns.placeFreq || null
  const poolTop5Freq = patterns.top5Freq || null
  const poolTop3Freq = patterns.top3Freq || null
  const poolWinFreq = patterns.winFreq || null
  const poolSeenFreq = patterns.seenFreq || null
  /* Repli si l'appelant fournit ses propres patterns sans statistiques. */
  const statSlot = (() => {
    if (poolWinFreq && poolTop3Freq && poolTop5Freq && poolSeenFreq) {
      return { win: poolWinFreq, top3: poolTop3Freq, top5: poolTop5Freq, seen: poolSeenFreq }
    }
    const st = { win: {}, top3: {}, top5: {}, seen: {} }
    for (const p of patterns || []) {
      for (const s of new Set(p.slots || [])) st.seen[s] = (st.seen[s] || 0) + 1
      ;(p.slots || []).slice(0, 5).forEach((s, j) => {
        st.top5[s] = (st.top5[s] || 0) + 1
        if (j < 3) st.top3[s] = (st.top3[s] || 0) + 1
        if (j === 0) st.win[s] = (st.win[s] || 0) + 1
      })
    }
    return st
  })()
  /* Taux par slot du TYPE DE COURSE (discipline) — sert au gagnant, au
   * 2e choix (P9+), à la 3e jambe du trio et à l'ordre par places. */
  const tauxSlot = (s, crit) => {
    if (s == null) return 0
    const raw = statSlot[crit] ? (statSlot[crit][s] || 0) : 0
    const seen = statSlot.seen[s] || 0
    return (raw + 0.5) / (seen + (crit === 'win' ? 20 : 10))
  }
  /* ⭐ 17/12/2026 — L'ORDRE SUIT LE TYPE DE COURSE : « P10+ en 3e » n'est
   * forcé que si la discipline de la course en met réellement en 3e place
   * (seuil 25 %, mesuré : ATTELÉ 19,4 % · PLAT 29,3 % · HAIE 27,6 % ·
   * STEEPLE 22,6 %). Avant : forcé pour toutes les disciplines. */
  let p10Total3 = 0
  let p10Sum10 = 0
  for (const s of Object.keys(poolPlaceFreq || {})) {
    const p3 = poolPlaceFreq[s] && poolPlaceFreq[s][2]
    if (!p3) continue
    p10Total3 += p3
    if (Number(s) >= 10) p10Sum10 += p3
  }
  const p10TroisTaux = p10Total3 > 0 ? p10Sum10 / p10Total3 : null

  /* ⭐ 10/12/2026 — LA 5ᵉ COMBINAISON SERT À COUVRIR LE MILIEU DU CARNET.
   *
   * Le propriétaire : « les résultats montrent des chevaux dans certaines places
   * P et le générateur les ignore ». C'était exact, et mesuré : les 5
   * combinaisons de production ne faisaient que 8,3 chevaux distincts, toutes
   * dans P1-P5 / P7-P9. Un arrivant de P9-P10 n'y entrait que 41,7 % du temps,
   * P11-P12 13,3 %, P13+ 10,1 % (1053 courses, hors échantillon).
   *
   * Mesure (tools/exp-combos2.mjs, 1053 courses, base = dates antérieures,
   * BASE 1 inchangée) :
   *
   *   règle                       combos 5/5   combos 4+   combos 3+   union 5/5
   *   5 patterns (avant)              2,1 %       31,2 %       76,9 %      24,2 %
   *   4 patterns + 1 couverture       1,8 %       31,4 %       78,0 %      41,4 %
   *   5 de couverture (rejeté)        0,9 %       26,2 %       78,3 %      47,3 %
   *
   * Pour k = 1 : on garde les 6 premiers patterns (les 2 de BASE 1 + les
   * 4 premières combinaisons) et on remplace la 5ᵉ combinaison (le 7ᵉ pattern)
   * par celle qui rapporte le plus de rangs P **pas encore couverts**
   * (bonus ×2,2), en privilégiant le milieu (P9+) quand deux candidates se valent.
   * BASE 1 ne bouge pas : elle consomme les 2 premiers patterns.
   *
   * ⚠ La 5ᵉ combinaison ne couvre PLUS le 5/5 exact : 2,1 % → 1,8 %
   *   (22 → 19 courses sur 1053, écart non significatif), en échange de quoi
   *   l'union des 5 combinaisons passe de 24 % à 41 % du quinté complet.
   *   Pour revenir à l'ancienne règle : milieu = 0.
   *
   * ⭐ 10/12/2026 — LE TRIO EST UNE PARTIE DU QUINTÉ (milieuTrio).
   * Le propriétaire : « le trio fait partie intégrante du quinté, et ni le
   * trio ni le quinté ne sont exempts des places P9–P18 — chaque discipline
   * séparément ». Le pool est déjà la discipline (§18.7) ; il manquait que
   * la couverture regarde le TRIO du pattern (ses 3 premiers slots, dans
   * l'ordre d'arrivée archivé), pas seulement ses 5 slots :
   * le bonus milieu passe de +10 par rang P9+ neuf du pattern à
   * +10 (pattern) + 10 (trio du pattern) quand milieuTrio = 1.
   *
   * Mesure hors échantillon, disciplines exactes, 1053 courses
   * (tools/exp-trio-disc.mjs, C6both vs C0prod) :
   *   combos 5/5 1,8 → 1,7 % · 4+ 31,2 → 30,9 % (−3 courses) · 3+ 77,8 → 77,6 %
   *   union 5/5 43,1 → 43,7 % · union P11-12 51,9 → 60,9 % · P13+ 26,5 → 28,9 %
   *   TRIO des combinaisons (podium P9+ dans un préfixe-3) :
   *     P9-10 25,9 → 35,9 % · P11-12 30,1 → 45,2 % · P13+ 13,0 → 16,7 %
   *   Par discipline (préfixe-3 P9+, C0 → C6) : ATTELÉ 9,6 → 24,4 % ·
   *     PLAT 28,0 → 34,4 % · HAIE 33,3 → 41,3 % · STEEPLE 51,6 → 58,1 %.
   * Fait d'archive (§⑩ de MOTEUR.md) : le podium contient un P9+ dans
   * 45,0 % (ATTELÉ) à 86,7 % (STEEPLE) des courses — 57,0 % au total.
   * Prix franc : −0,3 pt de 4+ (bootstrap apparié : pire dans 95,5 % des
   * tirages, écart −0,38 pt) — même arbitrage qu'au §18.8 : la couverture
   * du milieu du carnet, trio compris, contre ~3 courses de 4+ sur 1053.
   * Pour revenir à la règle §18.8 pure : milieuTrio = 0. */
  const k = Number(milieu) || 0
  const bonusTrio = Number(milieuTrio) || 0
  if (k > 0 && patterns.length >= 7) {
    const freq = poolTop5Freq || {}
    if (!poolTop5Freq) for (const p of patterns) for (const s of p.slots) freq[s] = (freq[s] || 0) + 1
    const debut = Math.max(2, 7 - k)
    const garde = patterns.slice(0, debut)
    const couverts = new Set()
    for (const p of garde) for (const s of p.slots) couverts.add(s)
    const restants = patterns.slice(debut)
    const choisis = []
    for (let j = 0; j < k; j++) {
      let best = null
      let bs = -Infinity
      for (const p of restants) {
        if (choisis.includes(p)) continue
        let sc = 0
        let milieu = 0
        let milieuTrioN = 0
        for (const s of p.slots) {
          sc += (freq[s] || 0) * (couverts.has(s) ? 1 : 2.2)
          if (s >= 9 && !couverts.has(s)) milieu++
        }
        for (const s of p.slots.slice(0, 3)) {
          if (s >= 9 && !couverts.has(s)) milieuTrioN++
        }
        sc += 10 * milieu + bonusTrio * 10 * milieuTrioN
        if (sc > bs) { bs = sc; best = p }
      }
      if (!best) break
      choisis.push(best)
      for (const s of best.slots) couverts.add(s)
    }
    const suite = restants.filter((p) => !choisis.includes(p))
    patterns = [...garde, ...choisis, ...suite]
  }

  /* ⭐ 13/12/2026 — MATRICE CASE × PLACE DU POOL (une seule fois).
   * `patterns[i].slots` est déjà dans l'ordre d'arrivée : slots[0] = 1er,
   * slots[4] = 5e. C'est donc la table exacte p(place | case) du contexte,
   * sans requête supplémentaire. Elle sert à ordonner chaque combinaison
   * (voir ordonnerParPlaces) — la part de P10+ monte avec la place :
   * 1er 14,3 % · 2e 19,0 % · 3e 24,2 % · 4e 27,6 % · 5e 31,0 %. */
  /* Matrice réelle (toutes occurrences, attachée par patternsFromArchive)
   * de préférence ; repli sur le calcul depuis les patterns dédupliqués
   * si l'appelant a fourni ses propres patterns. */
  const placeFreq = poolPlaceFreq || {}
  if (!poolPlaceFreq) {
    for (const p of patterns) {
      for (let j = 0; j < 5 && j < p.slots.length; j++) {
        const s = p.slots[j]
        if (s == null) continue
        const t = placeFreq[s] || (placeFreq[s] = [0, 0, 0, 0, 0])
        t[j]++
      }
    }
  }
  const ordrePlacesOn = Number(ordrePlaces) || 0
  /* ⭐ 16/12/2026 — NON-PARTANTS (NP) reconnus par le moteur (ordre du
   * propriétaire) : les numéros NP sont fusionnés aux absents — ils ne
   * peuvent donc entrer ni par les patterns (candidates filtrées), ni
   * par les graines/rotation, ni par le pool, ni par aucun repli.
   * Ils RESTENT dans `ordre` (leurs cases P restent stables par rapport
   * à l'archive — les retirer renuméroterait le carnet) ; seul le choix
   * les exclut. Un numéro tapé à la main reste possible (choix explicite). */
  const absents = new Set([...(ignored || []), ...Array.from(nonPartants || [])])
  const candidates = candidatesFromPatterns(patterns, ordre, absents)
  const slotByNum = {}
  for (const c of ordre || []) if (c.slot != null) slotByNum[c.num] = c.slot
  /* ⭐ 10/12/2026 — QUOTA P9 DU PROPRIÉTAIRE (quotaP9 = 1 par défaut).
   * Spec : TOUS les tickets font 8 numéros uniquement (« اجعل التذاكر من
   * تمانية ارقام فقط »), chacun = 5 chevaux P1-P8 + 3 chevaux P9-P18
   * ÉTALÉS sur toute la bande (un par sous-bande des slots présents,
   * jamais figés sur P9-P11) ; les lignes de 5 (autres appelants)
   * gardent la règle 1-3 P9+ par pattern. Fondement : les quintés réels
   * (moyenne 1,44 P9+/quinté ; décembre 2026 : 2,10, aucun sans P9+).
   * Appliquée sur instruction explicite du propriétaire, CONTRE la
   * mesure d'archive (tools/exp-quota-p9.mjs) — voir MOTEUR.md §⑩.
   * quotaP9 = 0 rétablit la consommation §18.8/§⑨ à l'identique. */
  const quotaP9On = Number(quotaP9) || 0
  const keys = Object.keys(lignes)
  const out = {}
  const usedKeys = new Set()   /* pas de doublon */
  let ptr = 0
  let fptr = 0
  let nCombo = 0   /* rang de la combinaison de 5 (les gagnants s'y répartissent) */
  /* ⭐ 17/12/2026 — COHÉRENCE LE GAGNANT · BASE TRIO · COMBINAISONS.
   * Le propriétaire : « le trio contredit les combinaisons ; pas de
   * cohérence entre le trio, le gagnant et les combinaisons générées ;
   * 10 doit être dans deux ou trois combinaisons, pas toutes ».
   *  · trio = [g1, g2, t3] où t3 est choisi DANS LA BASE 1 (un haut P9+ de
   *    préférence) par les statistiques du type de course (top5R puis winR).
   *  · chaque numéro du trio entre dans la BASE 1 par construction.
   *  · g1 présent dans les 5 combinaisons ; g2 dans 2 à 3 combinaisons
   *    (jamais 4 ou 5) — quota `gagnant2Min/Max` ; t3 dans la 1re
   *    combinaison seulement (`trioCombosMin/Max` = 1 par défaut, mesuré
   *    meilleur que 2 combinaisons : la 1re combinaison porte le trio complet
   *    [g1,g2,t3], et union 5/5 64,6 % · 1combo4 26,6 % contre 59,8/18,4
   *    avec 2 combinaisons sur 1068 courses).
   *  · ordre des combinaisons = matrice CASE × PLACE du pool disciplinaire. */
  const nbCombosTotal = keys.filter((k) => lignes[k] && lignes[k].cible === 5).length
  let trioNums = null
  const comboControle = new Map()
  const comboApparitions = {}

  /* ⭐ 13/12/2026 — LES COMBINAISONS S'APPUIENT SUR LA BASE 1 (3 minimum).
   *
   * Ordre du propriétaire : « الأرقام التي اختيرت في BASE 1 هي من يجب
   * الاعتماد عليها في التركيبات الخماسية لا غير، ممكن إضافة رقم اليها من
   * P13+ », précisé : pool = 5 numéros P1-P8 + 4 numéros P9+ (les 3 hauts
   * de la BASE + 1 P13+ ajouté). Le ticket BASE 1 lui-même reste 8
   * numéros (5+3, ordre « 8 cases » répété) : le 9e numéro n'existe que
   * dans le pool des combinaisons.
   *
   * ⭐ CORRECTION le même jour (retour du propriétaire) : la version
   * stricte (5 numéros sur 5 depuis le pool) a fait chuter l'union 5/5 de
   * 60,9 % à 8,0 % — « هذا غير مقبول بالمرة لأن التغيير يجب ان يكون لرقم
   * أو رقمين فقط وليس تغيير كل الأرقام الخمس » (inacceptable : le
   * changement doit porter sur un ou deux numéros, pas sur les cinq).
   * La règle corrigée (`combosMinBase`, défaut 3) : chaque combinaison
   * contient AU MOINS `combosMinBase` numéros du pool (BASE + l'ajout
   * P13+) et au plus (5 − combosMinBase) numéros libres — le changement
   * par rapport aux combinaisons libres porte donc sur 1-2 numéros.
   * `combosMinBase = 5` = version stricte rejetée ; `= 0` = libre (avant).
   * `baseExtraP13 = 0` = pool limité aux 8 de la BASE, sans ajout P13+.
   * Le numéro P13+ ajouté est choisi par fusion rang(cote)+rang(pool)
   * (le pool disciplinaire), jamais un numéro tapé ni ignoré. */
  const minBaseNum = Number(combosMinBase)
  const combosMinBaseEff = Number.isFinite(minBaseNum) ? Math.max(0, Math.min(5, Math.floor(minBaseNum))) : 3
  const gagnantsBaseOn = Number(gagnantsDansBase) || 0
  const extraP13Count = Math.max(0, Math.floor(Number(baseExtraP13)) || 0)
  let poolCombos = null
  /* ⭐ 13/12/2026 — ROTATION DU POOL (ordre du propriétaire : « التركيبات
   * لم تعتمد تدوير كل الأرقام الموجودة بالباز1 » — les combinaisons
   * n'ont pas fait tourner TOUS les numéros de la BASE). Compteur
   * d'apparitions de chaque numéro du pool dans les combinaisons déjà
   * générées : les graines de rotation (plus bas) prennent toujours les
   * numéros les moins utilisés, donc chaque numéro du pool finit par
   * apparaître dans au moins une combinaison. */
  const poolUsage = {}
  const calculerPoolCombos = () => {
    /* ⭐ 15/12/2026 — le pool = LA BASE 1 COMPLÈTE : les numéros générés
     * (`out.b1`) PLUS les numéros TAPÉS de la ligne b1. Avant : les tapés
     * étaient invisibles du pool — la rotation et le quota ≥3 les
     * ignoraient alors qu'ils font partie de la BASE affichée. */
    const tapesB1 = [...new Set(((lignes && lignes.b1 && lignes.b1.typed) || []).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0))]
    const base = [...new Set([...tapesB1, ...((out.b1 || []).filter((n) => Number.isFinite(n)))])]
    if (!base.length) return null
    const pool = new Set(base)
    /* BASE à 9 numéros : le P13+ ajouté est DÉJÀ dans la BASE (4e haut) —
     * le pool est la BASE elle-même, aucun ajout. L'ajout ne sert qu'aux
     * anciennes BASE à 8 (outils de mesure historiques). */
    if (extraP13Count > 0 && base.length < 9) {
      const freqS = {}
      const bestS = {}
      candidates.forEach((c, ci) => {
        for (const s of c.slots) {
          if (bestS[s] == null) bestS[s] = ci
          freqS[s] = (freqS[s] || 0) + 1
        }
      })
      const coteDe = (n) => {
        if (!cotes) return null
        const v = typeof cotes.get === 'function' ? cotes.get(n) : cotes[n]
        if (v == null) return null
        const x = Number(typeof v === 'object' ? (v.cote ?? v.odds ?? v.rapport) : v)
        return Number.isFinite(x) && x > 0 ? x : null
      }
      const cand13 = (ordre || [])
        .filter((c) => c.slot != null && c.slot >= 13 && !pool.has(c.num) && !absents.has(c.num))
        .map((c) => ({ ...c, cote: coteDe(c.num) }))
      const coteRank = {}
      const poolRank = {}
      cand13.filter((x) => x.cote != null).slice().sort((a, b) => a.cote - b.cote || a.slot - b.slot).forEach((x, i) => { coteRank[x.num] = i })
      cand13.slice()
        .sort((a, b) => ((bestS[a.slot] ?? Infinity) - (bestS[b.slot] ?? Infinity)) || ((freqS[b.slot] || 0) - (freqS[a.slot] || 0)) || (a.slot - b.slot))
        .forEach((x, i) => { poolRank[x.num] = i })
      cand13.sort((a, b) => {
        const sa = (coteRank[a.num] ?? 99) + (poolRank[a.num] ?? 99)
        const sb = (coteRank[b.num] ?? 99) + (poolRank[b.num] ?? 99)
        return (sa - sb) || ((a.cote ?? Infinity) - (b.cote ?? Infinity)) || (a.slot - b.slot)
      })
      for (const c of cand13.slice(0, extraP13Count)) pool.add(c.num)
    }
    return pool
  }

  /* ⭐ 15/12/2026 — clé = l'ENSEMBLE final (union triée), pas deux
   * segments triés séparément : avant, le même ensemble avec une frontière
   * tapés/générés différente produisait deux clés distinctes et le
   * doublon passait inaperçu. */
  const makeKey = (typedNums, picks) => [...new Set([...typedNums, ...picks])].sort((a,b)=>a-b).join('-')

  for (const id of keys) {
    const ligne = lignes[id]
    const typedNums = [...new Set((ligne.typed || []).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0))]
    const need = Math.max(0, ligne.cible - typedNums.length)
    const usedLocal = new Set(typedNums)
    const picks = []
    const indexCombo = ligne.cible === 5 ? nCombo++ : -1
    /* Contrôle du trio dans les combinaisons (voir plus haut). Actif
     * seulement si la BASE a déjà été générée avant les combinaisons. */
    const ctrlActif = ligne.cible === 5 && indexCombo >= 0 && comboControle.size > 0
    const excluControle = (n) => {
      if (!ctrlActif || !comboControle.has(n)) return false
      const c = comboControle.get(n)
      return !c.indices.has(indexCombo)
    }

    /* Quota « appui sur la BASE » (voir plus haut) : au plus
     * (cible − combosMinBase) numéros hors du pool (BASE 1 + l'ajout P13+)
     * par combinaison — balayage, différés, repli carnet — sauf numéro
     * tapé à la main, toujours autorisé. Compte dynamique sur les picks
     * courants (robuste aux retraits de l'anti-doublon). */
    const restrictionBase = combosMinBaseEff > 0 && ligne.cible === 5 && indexCombo >= 0
    if (restrictionBase && !poolCombos) poolCombos = calculerPoolCombos()
    const poolSet = restrictionBase ? poolCombos : null
    const horsPool = (n) => poolSet != null && !poolSet.has(n)
    const autoriseCombo = (n) => {
      if (typedNums.includes(n)) return true
      if (excluControle(n)) return false
      if (!poolSet || poolSet.has(n)) return true
      const dehors = typedNums.filter(horsPool).length + picks.filter(horsPool).length
      return dehors < Math.max(0, ligne.cible - combosMinBaseEff)
    }

    /* ⭐ 13/12/2026 — PLAFONDS DE COMPOSITION P1-P4 ET P5-P8.
     *
     * Mesure 1076 courses (tools/exp-places.mjs) : un quinté prend 1 ou 2
     * chevaux de P1-P4 dans 63,9 % des cas, 3 dans 28,0 %, 4 dans 4,0 %,
     * jamais 5 — et de P5-P8 : 0 dans 10,2 %, 1 dans 41,2 %, 2 dans 38,1 %,
     * 3+ dans 10,5 %. Une combinaison qui empile 3 P5-P8 est donc un ticket
     * qui ne peut pas être le bon.
     *
     * Ce qui est appliqué : P1-P4 ≤ 3 et P5-P8 ≤ 2 (5 bas P1-P8 + 3 hauts).
     * Ce qui a été REJETÉ par la mesure (tools/exp-gagnants.mjs, 400 c.) :
     *   P1-P4 ≤ 2 (donc 3 P5-P8) → union 5/5 50,3 % (−7,7 pts) ;
     *   4 bas / 4 hauts avec 2+2          → union 45,3 % (−12,7 pts) ;
     *   P5-P8 ≤ 1                        → union 55,0 % (−3,0 pts).
     * La répartition retenue : union 59,5 % (production 58,0 %), 1 combo à
     * 4 arrivants 19,5 → 23,0 %, 1er choix juste 15,8 → 25,9 %.
     * `plafondP1P4 = null` / `plafondP5P8 = null` = pas de plafond ; les
     * numéros tapés à la main passent toujours (le plafond ne descend jamais
     * sous leur nombre). */
    const plafondBrut = Array.isArray(plafondP1P4)
      ? plafondP1P4[indexCombo < 0 ? 0 : Math.min(indexCombo, plafondP1P4.length - 1)]
      : plafondP1P4
    const plafond = Number.isFinite(plafondBrut)
      ? Math.max(Number(plafondBrut), typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] <= 4).length)
      : null
    const plafond58Brut = Array.isArray(plafondP5P8)
      ? plafondP5P8[indexCombo < 0 ? 0 : Math.min(indexCombo, plafondP5P8.length - 1)]
      : plafondP5P8
    const plafond58 = Number.isFinite(plafond58Brut)
      ? Math.max(Number(plafond58Brut), typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] >= 5 && slotByNum[n] <= 8).length)
      : null
    let nbP1P4 = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] <= 4).length
    let nbP5P8 = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] >= 5 && slotByNum[n] <= 8).length
    const dansLePlafond = (n) => {
      if (!autoriseCombo(n)) return false
      const s = slotByNum[n]
      if (s == null) return true
      if (s <= 4) return plafond == null ? true : nbP1P4 < plafond
      if (s <= 8) return plafond58 == null ? true : nbP5P8 < plafond58
      return true
    }
    const ajouter = (n) => {
      usedLocal.add(n); picks.push(n)
      const s = slotByNum[n]
      if (s != null && s <= 4) nbP1P4++
      else if (s != null && s <= 8) nbP5P8++
    }
    /* Nombre de bas (P1-P8) voulu dans la ligne : 5 par défaut (spec du
     * propriétaire §18.12), 4 quand les plafonds P1-P4 + P5-P8 ne laissent
     * place qu'à 4 bas (voir §18.17). Compteurs ABSOLUS (numéros tapés
     * compris), comme `low` / `high` ci-dessous. */
    const partBasNum = Number(partBas)
    const basAbs = Math.max(0, Math.min(ligne.cible, Number.isFinite(partBasNum) && partBasNum >= 0 ? partBasNum : 5))
    const hautAbs = Math.max(0, ligne.cible - basAbs)

    // 1) patterns d'archive
    /* ⭐ 13/12/2026 — BASE 1 à 9 numéros (ordre du propriétaire) : 5 bas
     * (P1-P8) + 4 hauts P9+, le 4e haut venant de P13+. `basAbs`/`hautAbs`
     * ci-dessous dérivent déjà de `cible` (5 + (cible−5)) ; la branche
     * s'applique donc à cible 8 (anciens appelants, 5+3) comme à 9 (5+4). */
    if (quotaP9On && ligne.cible >= 8) {
      /* Ticket de 8 (BASE 1 et, depuis le 11/12/2026, TOUTES les lignes) :
       * 5 bas (P1-P8) + 3 hauts ÉTALÉS entre P9 et le dernier slot.
       * Correction 10/12/2026 (remarque du propriétaire : « tu as fixé
       * P9, P10, P11 et négligé le reste ») : les 3 hauts ne sont plus les
       * premiers rencontrés — un par sous-bande des slots ≥9 présents
       * aujourd'hui (bandesHautes), balayage limité à 80 patterns, repli
       * sur les hauts différés puis les bas différés, jamais de trou.
       * Mesuré (exp-quota-p9 Q9spreadScan) : hauts P9 22,7 % · P10 15,8 % ·
       * P12 15,4 % · P14 18,1 % · P15 9,4 % · P16 4,9 % (contre P9-P11 =
       * 80,8 % avant) ; union 5/5 40,2 % (meilleure), combos 4+ 18,5 %. */
      let low = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] <= 8).length
      let high = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] >= 9).length
      const maxSlot = Math.max(
        0,
        ...Object.values(slotByNum).filter((s) => s != null),
        ...candidates.flatMap((c) => c.slots),
      )
      const bands = bandesHautes(maxSlot)
      const bandeDe = {}
      bands.forEach((b, bi) => b.forEach((s) => { bandeDe[s] = bi }))
      const comptes = bands.map(() => 0)
      for (const n of typedNums) {
        const s = slotByNum[n]
        if (s != null && s >= 9 && bandeDe[s] != null) comptes[bandeDe[s]]++
      }
      const skippedHigh = []
      const skippedLow = []
      let scanned = 0
      /* ⭐ 13/12/2026 — LE MARCHÉ ENTRE DANS LA BASE 1 (option `cotes`).
       *
       * Diagnostic mesuré sur 60 courses (tools/diag-gen-tmp.mjs) : 0 % de
       * pertes par LARGEUR, 8,7 % par CHOIX — et les pertes se concentrent
       * P5-8 (10,0 %), P9-12 (20,3 %), P13+ (16,1 %), alors que P1-4 est à
       * 0,0 %. Autrement dit : le carnet porte le haut, le balayage par
       * fréquence marginale choisit mal le milieu et le bas (la fréquence
       * d'un slot P9+ est faible par construction, donc les patterns qui en
       * contiennent sont classés derrière).
       *
       * `marcheBase` (null = production, comportement inchangé) :
       *   'hauts'     → les 3 hauts = la cote la plus courte de chaque
       *                 sous-bande (P9-18 étalé, comme le quota) ;
       *   'hauts+mid' → idem + P5-P8 rempli par les cotes les plus courtes
       *                 (P1-P4 reste au carnet : 0 % de pertes mesurées) ;
       *   'tout'      → les 5 bas par la cote, les 3 hauts par bande.
       * Sans cote complète, chaque zone retombe sur le balayage d'avant.
       * Mesure : tools/exp-base8.mjs (1067 courses à cotes complètes). */
      const numBySlotM = {}
      for (const c of ordre || []) if (c.slot != null) numBySlotM[c.slot] = c.num
      const coteDeNum = (n) => {
        const v = typeof cotes.get === 'function' ? cotes.get(n) : cotes[n]
        if (v == null) return null
        const x = Number(typeof v === 'object' ? (v.cote ?? v.odds ?? v.rapport) : v)
        return Number.isFinite(x) && x > 0 ? x : null
      }
      const marcheActif = !!(marcheBase && cotes && need > 0)
      while (ptr < candidates.length && picks.length < need && scanned < 80) {
        const cand = candidates[ptr++]
        scanned++
        for (let kk = 0; kk < cand.nums.length; kk++) {
          if (picks.length >= need) break
          const n = cand.nums[kk]
          const s = cand.slots[kk]
          if (usedLocal.has(n)) continue
          if (s <= 8) {
            if (low < basAbs && dansLePlafond(n)) { ajouter(n); low++ }
            else skippedLow.push(n)
          } else {
            const bi = bandeDe[s]
            if (bi == null || comptes[bi] >= 1 || high >= hautAbs) skippedHigh.push(n)
            else { ajouter(n); comptes[bi]++; high++ }
          }
        }
      }
      /* Bandes jamais rencontrées pendant le balayage : on les complète
       * par le meilleur slot de la bande (fréquence dans les patterns
       * candidats) — jamais par un second cheval de la même bande. */
      if (high < hautAbs && picks.length < need) {
        const freqSlot = {}
        for (const c of candidates) for (const s of c.slots) freqSlot[s] = (freqSlot[s] || 0) + 1
        const numBySlot = {}
        for (const c of ordre || []) if (c.slot != null) numBySlot[c.slot] = c.num
        for (let bi = 0; bi < bands.length && picks.length < need && high < hautAbs; bi++) {
          if (comptes[bi] >= 1) continue
          const bestSlot = bands[bi].slice().sort((a, b) => (freqSlot[b] || 0) - (freqSlot[a] || 0))[0]
          const n = numBySlot[bestSlot]
          if (n != null && !usedLocal.has(n) && !absents.has(n)) {
            ajouter(n); comptes[bi]++; high++
          }
        }
      }
      /* ⭐ BASE à 9 (hautAbs = 4) : le haut ajouté au-delà des 3 bandes
       * vient de P13+ en priorité (ordre du propriétaire). */
      const remplirHautsOublies = (pred) => {
        for (const n of skippedHigh) {
          if (picks.length >= need || high >= hautAbs) break
          if (usedLocal.has(n) || !pred(n)) continue
          ajouter(n); high++
        }
      }
      if (hautAbs >= 4) remplirHautsOublies((n) => slotByNum[n] != null && slotByNum[n] >= 13)
      remplirHautsOublies(() => true)
      for (const n of skippedLow) {
        if (picks.length >= need || low >= basAbs) break
        if (usedLocal.has(n) || !dansLePlafond(n)) continue
        ajouter(n); low++
      }
      /* ⭐ 13/12/2026 — LE MARCHÉ CHOISIT DANS LES ZONES, LA STRUCTURE NE BOUGE PAS.
       *
       * La structure de la BASE 1 (5 bas P1-P8 + 3 hauts étalés, un par
       * sous-bande) est celle du propriétaire : on n'y touche pas. Ce qui
       * change, c'est le CHEVAL choisi dans chaque zone — la cote la plus
       * courte au lieu du premier numéro rencontré dans les patterns.
       *
       * Pourquoi ce post-pass et pas un remplissage direct : le pointeur de
       * patterns (`ptr`) doit rester consommé exactement comme en production,
       * sinon les 5 combinaisons changent et l'union s'effondre (mesuré :
       * union 5/5 59,4 % → 29,7 % en remplissant la base directement).
       *
       * `marcheBase = 'tout'` : les 5 bas = cotes les plus courtes de P1-P8,
       * les 3 hauts = la cote la plus courte de chaque sous-bande.
       * `'hauts'` : seuls les 3 hauts passent au marché.
       * `'hauts+mid'` : hauts au marché + P5-P8 aux cotes (P1-P4 au carnet).
       * `'fusion'` : chaque zone est triée par rang(cote) + `marcheAlpha` ×
       * rang(pool) — le pool étant filtré par la DISCIPLINE choisie, changer
       * de discipline change alors la BASE 1 (voir ci-dessous).
       * ⭐ 15/12/2026 — α par défaut passé de 1 à 0,5 (mesuré, 1068 courses,
       * exp-combos-base) : couverture BASE 4+ 47,0 → 48,6 %, 5/5 10,2 → 11,0 %,
       * union 72,4 → 71,5 %. Le marché pèse un peu plus dans le choix des 9.
       * Cote manquante dans une zone → on garde le choix de production.
       *
       * ⭐ 13/12/2026 — BUG CORRIGÉ : avec `'tout'`, la BASE 1 ne changeait
       * JAMAIS quand l'utilisateur changeait le sélecteur DISCIPLINE.
       * Vérifié sur le 13/12 : BASE identique en ATTELÉ et en PLAT
       * (`18·14·10·15·1·5·7·11`) alors que les combinaisons changeaient.
       * Cause : le post-pass remplaçait les picks du balayage (qui, lui,
       * dépend du pool disciplinaire) par un tri purement par cote. La
       * constitution §18.7 exige que la discipline pilote le choix — le
       * mode `'fusion'` y remet le pool, pondéré par `marcheAlpha`. */
      if (marcheActif && picks.length === need) {
        const typedLow = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] <= 8).length
        const typedHigh = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] >= 9).length
        const fusionActif = marcheBase === 'fusion'
        const alphaM = Number.isFinite(Number(marcheAlpha)) ? Math.max(0, Number(marcheAlpha)) : 1
        /* Priorité du pool par SLOT : premier pattern (déjà trié par
         * fréquence top5 du contexte disciplinaire) où le slot apparaît,
         * puis sa fréquence dans les patterns candidats. C'est exactement
         * l'ordre que le balayage de production suit — mais exprimé en rang
         * pour pouvoir le fusionner avec le rang de cote. */
        const poolBest = {}
        const poolFreq = {}
        if (fusionActif) {
          for (let ci = 0; ci < candidates.length; ci++) {
            for (const s of candidates[ci].slots) {
              if (poolBest[s] == null) poolBest[s] = ci
              poolFreq[s] = (poolFreq[s] || 0) + 1
            }
          }
        }
        const parCote = (slots) => {
          const items = slots
            .map((s) => ({ s, n: numBySlotM[s] }))
            .filter((o) => o.n != null && !typedNums.includes(o.n) && !absents.has(o.n))
            .map((o) => ({ ...o, c: coteDeNum(o.n) }))
            .filter((o) => o.c != null)
          if (!items.length) return []
          items.slice().sort((a, b) => a.c - b.c || a.s - b.s).forEach((o, i) => { o.cr = i })
          if (fusionActif) {
            items.slice()
              .sort((a, b) => ((poolBest[a.s] ?? Infinity) - (poolBest[b.s] ?? Infinity)) || ((poolFreq[b.s] || 0) - (poolFreq[a.s] || 0)) || (a.s - b.s))
              .forEach((o, i) => { o.pr = i })
            items.sort((a, b) => ((a.cr + alphaM * a.pr) - (b.cr + alphaM * b.pr)) || (a.c - b.c) || (a.pr - b.pr) || (a.s - b.s))
          } else {
            items.sort((a, b) => a.c - b.c || a.s - b.s)
          }
          return items.map((o) => ({ n: o.n, c: o.c }))
        }
        const objetifBas = Math.max(0, basAbs - typedLow)
        const objetifHauts = Math.max(0, hautAbs - typedHigh)
        const anciensBas = picks.filter((n) => slotByNum[n] != null && slotByNum[n] <= 8)
        const nouveauxBas = []
        /* Les plafonds P1-P4 / P5-P8 s'appliquent AUSSI au choix par la cote :
         * sinon le post-pass redonnait 3 P5-P8 (le cas qui n'arrive que dans
         * 10,5 % des quintés). Compteurs absolus, numéros tapés compris. */
        let nb14 = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] <= 4).length
        let nb58 = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] >= 5 && slotByNum[n] <= 8).length
        const pousserBas = (n) => {
          if (nouveauxBas.includes(n)) return
          const s = slotByNum[n]
          if (s == null || s > 8) return
          if (s <= 4) { if (plafond != null && nb14 >= plafond) return; nb14++ }
          else { if (plafond58 != null && nb58 >= plafond58) return; nb58++ }
          nouveauxBas.push(n)
        }
        if (marcheBase === 'tout' || marcheBase === 'fusion') {
          for (const o of parCote([1, 2, 3, 4, 5, 6, 7, 8])) {
            if (nouveauxBas.length >= objetifBas) break
            pousserBas(o.n)
          }
        } else if (marcheBase === 'hauts+mid') {
          for (const n of anciensBas) if (slotByNum[n] <= 4 && nouveauxBas.length < objetifBas) pousserBas(n)
          for (const o of parCote([5, 6, 7, 8])) {
            if (nouveauxBas.length >= objetifBas) break
            pousserBas(o.n)
          }
        }
        for (const n of anciensBas) {
          if (nouveauxBas.length >= objetifBas) break
          pousserBas(n)
        }
        const nouveauxHauts = []
        for (let bi = 0; bi < bands.length && nouveauxHauts.length < objetifHauts; bi++) {
          const choix = parCote(bands[bi]).filter((o) => !nouveauxBas.includes(o.n) && !nouveauxHauts.includes(o.n))
          if (choix.length) { nouveauxHauts.push(choix[0].n); continue }
          const garde = picks.find((n) => slotByNum[n] != null && bandeDe[slotByNum[n]] === bi &&
            !nouveauxBas.includes(n) && !nouveauxHauts.includes(n))
          if (garde != null) nouveauxHauts.push(garde)
        }
        /* ⭐ BASE à 9 : le haut au-delà des 3 bandes vient de P13+ en
         * priorité (fusion cote+pool parmi les slots ≥13 non choisis) ;
         * repli sur n'importe quel haut des picks si aucun P13+ n'existe. */
        if (nouveauxHauts.length < objetifHauts && objetifHauts >= 4) {
          const slots13 = []
          for (let s = 13; s <= Math.max(13, maxSlot); s++) slots13.push(s)
          const choix13 = parCote(slots13).filter((o) => !nouveauxBas.includes(o.n) && !nouveauxHauts.includes(o.n))
          if (choix13.length) nouveauxHauts.push(choix13[0].n)
        }
        for (const n of picks) {
          if (nouveauxHauts.length >= objetifHauts) break
          const s = slotByNum[n]
          if (s != null && s >= 9 && !nouveauxBas.includes(n) && !nouveauxHauts.includes(n)) nouveauxHauts.push(n)
        }
        /* ⭐ 15/12/2026 — reconstruction + SYNCHRONISATION (audit externe).
         * Deux bugs corrigés ici :
         *  1) le test comparait le total (tapés inclus) au reste à compléter
         *     (`need`) : dès un numéro tapé, le choix marché/fusion était
         *     silencieusement abandonné → le total visé est `ligne.cible` ;
         *  2) `picks` recevait AUSSI les tapés (affichage en double côté
         *     page) et `usedLocal` n'était pas resynchronisé (numéros
         *     sortants bloqués, entrants non enregistrés).
         * Contrat restauré : `picks` = numéros AJOUTÉS par le moteur
         * seulement — les tapés restent dans leurs cases, hors `picks`. */
        const totalReconstruit = [...typedNums, ...nouveauxBas, ...nouveauxHauts]
        if (totalReconstruit.length === ligne.cible && new Set(totalReconstruit).size === ligne.cible) {
          picks.length = 0
          picks.push(...nouveauxBas, ...nouveauxHauts)
          usedLocal.clear()
          for (const n of typedNums) usedLocal.add(n)
          for (const n of picks) usedLocal.add(n)
        }
      }
      if (picks.length < need) {
        while (ptr < candidates.length && picks.length < need) {
          const cand = candidates[ptr++]
          for (const n of cand.nums) {
            if (picks.length >= need) break
            if (usedLocal.has(n)) continue
            usedLocal.add(n)
            picks.push(n)
          }
        }
      }
      /* ⭐ 13/12/2026 — LES CHOIX DE « LE GAGNANT » ENTRENT DANS LA BASE.
       *
       * Décision du propriétaire (réponse à la question « s'il n'est pas
       * dans la BASE ? ») : « اضافة، لأني أرى أن الاختيارات عند المحرك
       * لازالت جبانة » — les ajouter, car les choix du moteur restent
       * timides. Concrètement : si un gagnant n'est pas dans les 8, il
       * échange sa place avec le dernier cheval de SA zone (même
       * sous-zone P1-P4/P5-P8 de préférence, même bande haute sinon),
       * jamais un numéro tapé. La structure 5+3 et les plafonds restent
       * tenus. `gagnantsDansBase = 0` désactive ce forçage. */
      if (gagnantsBaseOn && Array.isArray(gagnants) && picks.length === need) {
        const gagnantsNums = gagnants.map((v) => Number(v)).filter((n) => Number.isFinite(n))
        for (const n of gagnantsNums) {
          if (n <= 0 || picks.includes(n) || typedNums.includes(n) || absents.has(n)) continue
          const sg = slotByNum[n]
          if (sg == null) continue
          const memeSousZone = (m) => {
            const s = slotByNum[m]
            if (s == null) return false
            if (sg <= 4) return s <= 4
            if (sg <= 8) return s >= 5 && s <= 8
            return s >= 9
          }
          const memeZone = (m) => {
            const s = slotByNum[m]
            return s != null && ((sg <= 8 && s <= 8) || (sg >= 9 && s >= 9))
          }
          let idx = -1
          if (sg >= 9) idx = picks.findIndex((m) => !typedNums.includes(m) && slotByNum[m] != null && slotByNum[m] >= 9 && bandeDe[slotByNum[m]] === bandeDe[sg])
          if (idx < 0) idx = picks.findIndex((m) => !typedNums.includes(m) && memeSousZone(m) && !gagnantsNums.includes(m))
          if (idx < 0) idx = picks.findIndex((m) => !typedNums.includes(m) && memeZone(m) && !gagnantsNums.includes(m))
          if (idx < 0) idx = picks.findIndex((m) => !typedNums.includes(m) && memeZone(m))
          if (idx >= 0) {
            const sorti = picks[idx]
            picks.splice(idx, 1, n)
            usedLocal.delete(sorti)
            usedLocal.add(n)
          }
        }
      }
    } else if (quotaP9On) {
      /* ⭐ 13/12/2026 — LES DEUX CHOIX DE « LE GAGNANT » ENTRENT DANS LES COMBINAISONS.
       *
       * Le propriétaire : « LE GAGNANT a choisi 18 et 10 ; le générateur doit
       * respecter 18 et le mettre dans les cinq combinaisons, et 10 dans deux
       * ou trois, pour donner du crédit à LE GAGNANT ».
       *
       * `gagnants = [g1, g2]` · `gagnant1Combos` (défaut 5) ·
       * `gagnant2Combos` (défaut 3). Les numéros tapés restent intouchés et
       * `gagnants = null` rétablit la production à l'identique.
       * Les seeds comptent dans la règle 1-3 P9+ comme n'importe quel pick. */
      const seeds = []
      if (ctrlActif && indexCombo >= 0) {
        /* ⭐ 17/12/2026 — COHÉRENCE DU TRIO DANS LES COMBINAISONS :
         * g1 (1er choix) entre dans TOUTES les combinaisons ; g2 entre dans
         * les `gagnant2Combos` premières (2–3) ; t3 (3e jambe du trio)
         * entre dans la 1re combinaison (trio complet dans COMBINAISON 3).
         * Au-delà de leurs indices, `excluControle` les refuse — jamais
         * 4 ou 5 fois pour g2, jamais hors de sa combinaison pour t3. */
        for (const n of trioNums) {
          const c = comboControle.get(n)
          if (!c || !Number.isFinite(n) || n <= 0) continue
          if (!c.indices.has(indexCombo)) continue
          if (typedNums.includes(n) || usedLocal.has(n) || absents.has(n)) continue
          if (seeds.includes(n)) continue
          if (!autoriseCombo(n)) continue
          seeds.push(n)
        }
      }
      /* ⭐ ROTATION DU POOL : compléter les graines par les numéros du
       * pool pas encore utilisés dans les combinaisons précédentes,
       * jusqu'à `combosMinBase` numéros du pool dans celle-ci — chaque
       * numéro de la BASE finit ainsi par tourner dans les combinaisons.
       * Une fois tout le pool couvert, plus de graines de rotation : la
       * contrainte ≥3 reste assurée par le quota dynamique, et les
       * combinaisons redeviennent pilotées par les patterns. */
      if (poolSet && [...poolSet].some((n) => !absents.has(n) && !typedNums.includes(n) && (poolUsage[n] || 0) === 0)) {
        let poolNow = typedNums.filter((n) => poolSet.has(n)).length + seeds.filter((n) => poolSet.has(n)).length
        while (poolNow < combosMinBaseEff) {
          const candRot = [...poolSet]
            .filter((n) => !absents.has(n) && !typedNums.includes(n) && !seeds.includes(n))
            .sort((a, b) => ((poolUsage[a] || 0) - (poolUsage[b] || 0)) || ((slotByNum[a] ?? 99) - (slotByNum[b] ?? 99)) || (a - b))[0]
          if (candRot == null) break
          seeds.push(candRot)
          poolNow++
        }
      }
      for (const n of seeds) ajouter(n)

      /* Combinaisons : pattern accepté seulement avec 1 à 3 slots P9+
       * (typed P9+ déduits de la cible quand leur slot est connu) ;
       * repli sur les patterns différés puis sur l'ordre, jamais de trou. */
      const compteP9 = (ns) => ns.filter((n) => slotByNum[n] != null && slotByNum[n] >= 9).length
      const typedP9 = compteP9(typedNums) + compteP9(seeds)
      const minP9 = Math.max(0, 1 - typedP9)
      const maxP9 = Math.max(minP9, 3 - typedP9)
      const deferred = []
      while (ptr < candidates.length && picks.length < need) {
        const cand = candidates[ptr++]
        const n9 = cand.slots.filter((s) => s >= 9).length
        if (n9 < minP9 || n9 > maxP9) { deferred.push(cand); continue }
        for (const n of cand.nums) {
          if (picks.length >= need) break
          if (usedLocal.has(n) || !dansLePlafond(n)) continue
          ajouter(n)
        }
      }
      for (const cand of deferred) {
        if (picks.length >= need) break
        for (const n of cand.nums) {
          if (picks.length >= need) break
          if (usedLocal.has(n) || !dansLePlafond(n)) continue
          ajouter(n)
        }
      }
    } else {
      while (ptr < candidates.length && picks.length < need) {
        const cand = candidates[ptr++]
        for (const n of cand.nums) {
          if (picks.length >= need) break
          if (usedLocal.has(n) || !autoriseCombo(n)) continue
          usedLocal.add(n)
          picks.push(n)
        }
      }
    }

    // 2) fallback: synth?se (ordre P1..Pn)
    if (picks.length < need) {
      let guard = 0
      const maxGuard = ordre.length * 6
      while (picks.length < need && guard < maxGuard) {
        const c = ordre[fptr % ordre.length]
        fptr++; guard++
        const n = c.num
        if (usedLocal.has(n) || absents.has(n) || !dansLePlafond(n)) continue
        ajouter(n)
      }
    }

    /* Sécurité : un plafond ne doit JAMAIS laisser un ticket incomplet
     * (ex. plafond P1-P4 = 2 + P5-P8 = 2 avec 5 bas voulus est impossible).
     * Dans ce cas on complète au carnet, plafonds ignorés — mais sous la
     * restriction « combinaisons depuis la BASE », le pool reste respecté
     * au premier passage ; le passage non restreint n'est qu'un dernier
     * recours pour ne jamais rendre un ticket incomplet. */
    if (picks.length < need && poolSet) {
      for (let i = 0; i < ordre.length && picks.length < need; i++) {
        const n = ordre[(fptr + i) % ordre.length].num
        if (usedLocal.has(n) || absents.has(n) || !autoriseCombo(n)) continue
        usedLocal.add(n)
        picks.push(n)
      }
    }
    if (picks.length < need) {
      for (let i = 0; i < ordre.length && picks.length < need; i++) {
        const n = ordre[(fptr + i) % ordre.length].num
        if (usedLocal.has(n) || absents.has(n)) continue
        usedLocal.add(n)
        picks.push(n)
      }
    }

    // 3) anti-doublon: si la combinaison existe d?j?, remplacer le dernier pick par le suivant disponible
    /* ⭐ 15/12/2026 — RÉPARATIONS FINALES (audit externe) : les chemins de
     * repli (différés, sécurité, anti-doublon à venir) peuvent casser les
     * invariants des branches principales. On les vérifie et on les répare
     * ici, sur le ticket TERMINÉ (tapés + picks), AVANT l'anti-doublon :
     *  · BASE (cible ≥8) : exactement `basAbs` bas + `hautAbs` hauts, et —
     *    pour hautAbs ≥4 — au moins un haut de P13+ (le « 4e ajouté ») ;
     *  · Combinaisons (cible 5) : 1 à 3 numéros P9+ au total.
     * Échanges avec des numéros libres (pool d'abord), jamais sur un tapé
     * ni sur un gagnant imposé. */
    const compteZone = (ns) => {
      let bas = 0, haut = 0, p13 = 0
      for (const n of ns) {
        const s = slotByNum[n]
        if (s == null) continue
        if (s <= 8) bas++
        else { haut++; if (s >= 13) p13++ }
      }
      return { bas, haut, p13 }
    }
    const estGagnantImpose = (n) => Array.isArray(gagnants) && gagnants.map(Number).includes(n)
    const echangerPick = (idx, entrant) => {
      const sorti = picks[idx]
      picks.splice(idx, 1, entrant)
      usedLocal.delete(sorti)
      usedLocal.add(entrant)
      return sorti
    }
    const candidatLibre = (pred) => {
      const dansOrdre = (src) => (src || []).find((n) => pred(n) && !usedLocal.has(n) && !absents.has(n) && !typedNums.includes(n))
      if (poolSet) {
        const depuisPool = dansOrdre([...poolSet])
        if (depuisPool != null) return depuisPool
      }
      return dansOrdre((ordre || []).map((c) => c.num))
    }
    const dernierIdx = (pred) => {
      for (let i = picks.length - 1; i >= 0; i--) {
        const n = picks[i]
        if (!typedNums.includes(n) && !estGagnantImpose(n) && pred(n)) return i
      }
      return -1
    }
    if (ligne.cible >= 8 && picks.length === need) {
      let cz = compteZone([...typedNums, ...picks])
      while (cz.bas > basAbs) {
        const idx = dernierIdx((n) => slotByNum[n] != null && slotByNum[n] <= 8)
        const entrant = idx >= 0 ? candidatLibre((n) => slotByNum[n] != null && slotByNum[n] >= 9) : null
        if (idx < 0 || entrant == null) break
        echangerPick(idx, entrant)
        cz = compteZone([...typedNums, ...picks])
      }
      while (cz.haut > hautAbs) {
        const idx = dernierIdx((n) => slotByNum[n] != null && slotByNum[n] >= 9)
        const entrant = idx >= 0 ? candidatLibre((n) => slotByNum[n] != null && slotByNum[n] <= 8) : null
        if (idx < 0 || entrant == null) break
        echangerPick(idx, entrant)
        cz = compteZone([...typedNums, ...picks])
      }
      if (hautAbs >= 4 && cz.p13 === 0 && cz.haut > 0) {
        const idx = dernierIdx((n) => slotByNum[n] != null && slotByNum[n] >= 9)
        const entrant = idx >= 0 ? candidatLibre((n) => slotByNum[n] != null && slotByNum[n] >= 13) : null
        if (idx >= 0 && entrant != null) echangerPick(idx, entrant)
      }
    }
    if (ligne.cible === 5 && picks.length === need) {
      let cz = compteZone([...typedNums, ...picks])
      while (cz.haut === 0) {
        const idx = dernierIdx((n) => slotByNum[n] == null || slotByNum[n] < 9)
        const entrant = idx >= 0 ? candidatLibre((n) => slotByNum[n] != null && slotByNum[n] >= 9) : null
        if (idx < 0 || entrant == null) break
        echangerPick(idx, entrant)
        cz = compteZone([...typedNums, ...picks])
      }
      while (cz.haut > 3) {
        const idx = dernierIdx((n) => slotByNum[n] != null && slotByNum[n] >= 9)
        const entrant = idx >= 0 ? candidatLibre((n) => slotByNum[n] != null && slotByNum[n] < 9) : null
        if (idx < 0 || entrant == null) break
        echangerPick(idx, entrant)
        cz = compteZone([...typedNums, ...picks])
      }
    }

    let key = makeKey(typedNums, picks)
    let tries = 0
    while (usedKeys.has(key) && tries < ordre.length * 3) {
      tries++
      // retire le dernier pick et cherche une alternative
      /* ⭐ 15/12/2026 — SYNCHRONISATION (audit externe) : le numéro retiré
       * sort aussi de `usedLocal` et des compteurs de plafonds, sinon
       * l'état interne diverge de `picks` (numéro bloqué à tort, compteurs
       * gonflés). Le remplacement ci-dessous re-applique en plus les
       * plafonds via dansLePlafond (avant : ignorés dans cette boucle). */
      if (picks.length > 0) {
        const sorti = picks[picks.length - 1]
        picks.pop()
        usedLocal.delete(sorti)
        const ss = slotByNum[sorti]
        if (ss != null && ss <= 4 && nbP1P4 > 0) nbP1P4--
        else if (ss != null && ss <= 8 && nbP5P8 > 0) nbP5P8--
      }
      let guard = 0
      while (picks.length < need && guard < ordre.length * 2) {
        const c = ordre[(fptr + guard) % ordre.length]
        guard++
        const n = c.num
        if (usedLocal.has(n) || absents.has(n) || picks.includes(n)) continue
        if (!autoriseCombo(n) || !dansLePlafond(n)) continue
        // test si ce choix donne une cl? nouvelle
        const test = [...picks, n]
        const testKey = makeKey(typedNums, test)
        if (!usedKeys.has(testKey) || picks.length + 1 < need) {
          picks.push(n)
          usedLocal.add(n)
          fptr += guard
          break
        }
      }
      // si toujours bloqu?, force un d?calage (pool BASE d'abord si restriction)
      if (picks.length < need && poolSet) {
        for (let i = 0; i < ordre.length && picks.length < need; i++) {
          const n = ordre[(fptr + i) % ordre.length].num
          if (usedLocal.has(n) || absents.has(n) || picks.includes(n) || !autoriseCombo(n)) continue
          picks.push(n); usedLocal.add(n)
        }
      }
      if (picks.length < need) {
        for (let i = 0; i < ordre.length && picks.length < need; i++) {
          const n = ordre[(fptr + i) % ordre.length].num
          if (usedLocal.has(n) || absents.has(n) || picks.includes(n)) continue
          picks.push(n); usedLocal.add(n)
        }
        fptr++
      }
      key = makeKey(typedNums, picks)
    }

    /* ⭐ 15/12/2026 — GARANTIE FINALE anti-doublon (audit externe) : si la
     * boucle n'a produit aucune clé nouvelle, forcer l'échange du dernier
     * pick contre le premier numéro libre qui change la clé (pool d'abord,
     * puis tout numéro libre). Plus de ticket dupliqué accepté en silence
     * tant qu'un échange existe. */
    if (usedKeys.has(key) && picks.length > 0) {
      const triesOrdre = poolSet
        ? [...poolSet, ...(ordre || []).map((c) => c.num)]
        : (ordre || []).map((c) => c.num)
      for (const cand of triesOrdre) {
        if (usedLocal.has(cand) || absents.has(cand) || typedNums.includes(cand)) continue
        const idxDernier = picks.length - 1
        const sorti = picks[idxDernier]
        picks[idxDernier] = cand
        const nk = makeKey(typedNums, picks)
        if (!usedKeys.has(nk)) {
          usedLocal.delete(sorti)
          usedLocal.add(cand)
          key = nk
          break
        }
        picks[idxDernier] = sorti
      }
    }

    /* ⭐ 17/12/2026 — GARANTIE FINALE DU TRIO DANS CHAQUE COMBINAISON.
     * Les seeds ont couvert g1 (toutes), g2 (2–3 combinaisons) et t3 (1re
     * combinaison), mais les chemins de repli / la sécurité / l'anti-doublon
     * peuvent les écraser. On rétablit ici, sur le ticket terminé : g1
     * présent partout ; g2 et t3 présents sur leurs combinaisons requises et
     * ABSENTS ailleurs (jamais 4 ou 5 combinaisons pour g2). Les échanges
     * respectent plafonds, quota P9+ (1–3), pool ≥ combosMinBase et
     * l'anti-doublon. */
    if (ctrlActif && picks.length === need) {
      const respecte = (candPicks) => {
        if (candPicks.length !== need) return false
        const all = [...new Set([...typedNums, ...candPicks])]
        if (all.length !== typedNums.length + candPicks.length) return false
        const n14 = all.filter((n) => slotByNum[n] != null && slotByNum[n] <= 4).length
        if (plafond != null && n14 > plafond) return false
        const n58 = all.filter((n) => slotByNum[n] != null && slotByNum[n] >= 5 && slotByNum[n] <= 8).length
        if (plafond58 != null && n58 > plafond58) return false
        const n9 = all.filter((n) => slotByNum[n] != null && slotByNum[n] >= 9).length
        if (quotaP9On && (n9 < 1 || n9 > 3)) return false
        if (poolSet && combosMinBaseEff > 0) {
          const dansPool = all.filter((n) => poolSet.has(n)).length
          if (dansPool < Math.min(combosMinBaseEff, ligne.cible)) return false
        }
        return !usedKeys.has(makeKey(typedNums, candPicks))
      }
      const doitEtrePresent = (n) => {
        const c = comboControle.get(n)
        return !!c && c.indices.has(indexCombo)
      }
      const doitEtreAbsent = (n) => {
        const c = comboControle.get(n)
        return !!c && !c.indices.has(indexCombo)
      }
      const ordreNums = poolSet ? [...poolSet, ...(ordre || []).map((c) => c.num)] : (ordre || []).map((c) => c.num)
      const mustPresent = new Set(trioNums.filter((n) => doitEtrePresent(n) && !typedNums.includes(n)))
      for (const n of trioNums) {
        if (!doitEtreAbsent(n) || typedNums.includes(n)) continue
        const idx = picks.indexOf(n)
        if (idx < 0) continue
        for (const cand of ordreNums) {
          if (usedLocal.has(cand) || absents.has(cand) || typedNums.includes(cand)) continue
          if (comboControle.has(cand) || trioNums.includes(cand)) continue
          const test = picks.slice(); test[idx] = cand
          if (!respecte(test)) continue
          picks[idx] = cand
          usedLocal.delete(n); usedLocal.add(cand)
          break
        }
      }
      for (const n of [...mustPresent]) {
        if (picks.includes(n)) continue
        for (let idx = picks.length - 1; idx >= 0; idx--) {
          const sorti = picks[idx]
          if (mustPresent.has(sorti)) continue
          const test = picks.slice(); test[idx] = n
          if (!respecte(test)) continue
          picks[idx] = n
          usedLocal.delete(sorti); usedLocal.add(n)
          break
        }
      }
      key = makeKey(typedNums, picks)
    }

    if (key) usedKeys.add(key)
    /* ⭐ 13/12/2026 — L'ORDRE DE LA COMBINAISON EST CELUI DES PLACES.
     * Le propriétaire : « l'ordre des P dans chaque combinaison est très
     * important : le 3e, parfois le 2e, parfois tous viennent de P10+ ».
     * On ne force rien : on applique la matrice case × place du pool, ce qui
     * reproduit ces faits (P10+ : 1er 14,3 % · 2e 19,0 % · 3e 24,2 % ·
     * 4e 27,6 % · 5e 31,0 %). `ordrePlaces = 0` rend l'ordre du pattern. */
    let final = picks
    if (ordrePlacesOn && ligne.cible === 5 && picks.length === need && need >= 3) {
      final = ordonnerParPlaces(picks.slice(), slotByNum, placeFreq)
    }
    /* ⭐ 13/12/2026 — « parfois le 3e vient de P10+ » (propriétaire).
     * La matrice seule met presque toujours le P10+ en 4e/5e (c'est son
     * optimum) ; `p10Place3 = n` force un P10+ en 3e position sur les n
     * premières combinaisons, pour que le ticket porte cette lecture aussi.
     * Le coût est mesuré : tools/exp-gagnants.mjs. */
    const forcer10 = Number(p10Place3) || 0
    const p10SelonType = p10TroisTaux == null ? true : p10TroisTaux >= 0.25
    if (forcer10 > 0 && p10SelonType && ligne.cible === 5 && indexCombo < forcer10 && final.length >= 3) {
      const copie = final.slice()
      const i10 = copie.findIndex((n) => slotByNum[n] != null && slotByNum[n] >= 10)
      if (i10 >= 0 && i10 !== 2) { const a = copie[2]; copie[2] = copie[i10]; copie[i10] = a }
      final = copie
    }
    if (poolSet) for (const n of [...typedNums, ...final]) if (poolSet.has(n)) poolUsage[n] = (poolUsage[n] || 0) + 1
    if (ctrlActif) {
      for (const n of new Set([...typedNums, ...final])) {
        if (comboControle.has(n)) comboApparitions[n] = (comboApparitions[n] || 0) + 1
      }
    }
    out[id] = final
    /* ⭐ 17/12/2026 — LE TRIO SORT DE LA BASE 1, ORDONNÉ PAR LE TYPE DE COURSE.
     * `[g1, g2, t3]` : les deux choix de LE GAGNANT (dans l'ordre affiché)
     * + le meilleur P9-P18 restant de la BASE par top3R de la discipline,
     * repli sur tout autre numéro de la BASE. Chaque numéro du trio est donc
     * dans la BASE, et le contrôle ci-dessus le retrouve dans les
     * combinaisons : g1 partout, g2 et t3 dans 2–3 combinaisons. */
    if (id === 'b1' && trioNums == null) {
      const baseNums = [...new Set([...typedNums, ...final])]
        .filter((n) => Number.isFinite(n) && n > 0 && !absents.has(n) && slotByNum[n] != null)
      const classer = (arr, crit) => arr.slice().sort((a, b) =>
        tauxSlot(slotByNum[b], crit) - tauxSlot(slotByNum[a], crit)
        || tauxSlot(slotByNum[b], 'top3') - tauxSlot(slotByNum[a], 'top3')
        || tauxSlot(slotByNum[b], 'top5') - tauxSlot(slotByNum[a], 'top5')
        || tauxSlot(slotByNum[b], 'win') - tauxSlot(slotByNum[a], 'win')
        || slotByNum[a] - slotByNum[b] || a - b)
      const gNums = Array.isArray(gagnants)
        ? gagnants.map(Number).filter((n) => Number.isFinite(n) && n > 0 && !absents.has(n))
        : []
      const g1 = gNums[0] != null ? gNums[0] : (classer(baseNums, 'win')[0] ?? null)
      let g2 = gNums[1] != null && gNums[1] !== g1 ? gNums[1] : null
      if (g2 == null) {
        g2 = classer(baseNums.filter((n) => n !== g1 && slotByNum[n] >= 9), 'win')[0]
          ?? classer(baseNums.filter((n) => n !== g1), 'win')[0]
          ?? null
      }
      /* 3e jambe : meilleur P9–P18 restant de la BASE (constitution
       * §18.10), statistiques top3R du TYPE DE COURSE ; repli sur la BASE. */
      const resteBase = baseNums.filter((n) => n !== g1 && n !== g2)
      const t3 = classer(resteBase.filter((n) => slotByNum[n] >= 9 && slotByNum[n] <= 18), 'top3')[0]
        ?? classer(resteBase.filter((n) => slotByNum[n] >= 9), 'top3')[0]
        ?? classer(resteBase, 'top3')[0]
        ?? classer(resteBase, 'top5')[0]
        ?? null
      trioNums = [g1, g2, t3].filter((n) => n != null)
      const nb = Math.max(0, nbCombosTotal)
      const borne = (v) => Math.max(0, Math.min(nb, Math.floor(Number(v) || 0)))
      /* Indices des combinaisons qui portent chaque numéro du trio, étalés
       * sur les `nb` combinaisons (jamais tous les mêmes) :
       *  · g1 : toutes (`gagnant1Combos`, 5) ;
       *  · g2 : `gagnant2Combos` (3) — borné par gagnant2Min/Max ;
       *  · t3 : `trioCombosMin` (1 par défaut) — borné par trioCombosMin/Max.
       * Un numéro du trio ne peut apparaître QUE dans ses combinaisons :
       * g2 2–3 fois (jamais 4 ou 5), t3 dans la 1re seulement (sauf g1). */
      const etaler = (total, count) => {
        const c = Math.max(0, Math.min(total, Math.floor(Number(count) || 0)))
        if (c <= 0) return new Set()
        if (c >= total) return new Set(Array.from({ length: total }, (_, i) => i))
        if (c === 1) return new Set([0])
        if (c === 2) return new Set([0, total - 1])
        const outIdx = new Set()
        for (let i = 0; i < c; i++) outIdx.add(Math.round((i * (total - 1)) / (c - 1)))
        let k = 0
        while (outIdx.size < c && k < total) { outIdx.add(k); k++ }
        return outIdx
      }
      for (const n of trioNums) {
        let count
        if (n === g1) count = borne(gagnant1Combos)
        else if (n === g2) {
          const max = borne(gagnant2Combos)
          const min = Math.min(borne(gagnant2Min), max)
          count = Math.max(min, max)
        } else {
          const max = borne(trioCombosMax)
          const min = Math.min(borne(trioCombosMin), max)
          count = min
        }
        if (count > 0) comboControle.set(n, { indices: etaler(nb, count), min: 0, max: count })
      }
    }
  }

  /* Le trio est publié sans être une ligne de ticket : hors `Object.keys(out)`. */
  Object.defineProperty(out, 'trio1', {
    value: trioNums ? trioNums.slice() : [],
    enumerable: false,
  })
  return out
}

/** Stats par position (slot): 1er/2e/3e + top5 + nombre d'apparitions du slot. */
export function statsParPosition(db, departs, dateMax = null, dateCourse = null) {
  const dateMaxEff = dateMax ?? dateCourse
  const res = {}
  for (const [k, e] of Object.entries(db || {})) {
    if (dateMaxEff && k >= dateMaxEff) continue
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    const slots = attributionSlots(e.synthese, e.runners)
    if (!Object.keys(slots).length) continue
    const d = normDiscipline(e.discipline)
    const keys = [d, 'TOUS']
    if (estCourseAutostart(e, departs)) keys.push('AUTOSTART')
    for (const key of keys) {
      if (key === 'AUTRE') continue
      if (!res[key]) res[key] = { win: {}, second: {}, third: {}, top5: {}, seen: {}, courses: 0 }
      res[key].courses = (res[key].courses || 0) + 1
      for (const s of Object.values(slots)) {
        res[key].seen[s] = (res[key].seen[s] || 0) + 1
      }
      const [a, b, c] = e.arrivee
      const s1 = slots[a]; const s2 = slots[b]; const s3 = slots[c]
      if (s1) res[key].win[s1] = (res[key].win[s1] || 0) + 1
      if (s2) res[key].second[s2] = (res[key].second[s2] || 0) + 1
      if (s3) res[key].third[s3] = (res[key].third[s3] || 0) + 1
      for (const n of e.arrivee.slice(0, 5)) {
        const sl = slots[n]
        if (sl) res[key].top5[sl] = (res[key].top5[sl] || 0) + 1
      }
    }
  }
  return res
}

export function exclusionsParStats({ ordre, discipline, disciplineCourse, db, departs, hippodrome, distance, dateMax = null, dateCourse = null }) {
  const dateMaxEff = dateMax ?? dateCourse
  const choisie = discipline && discipline !== 'TOUS' ? discipline : normDiscipline(disciplineCourse)
  const disc = choisie && choisie !== 'AUTRE' ? choisie : null
  const collect = (onlyDisc, onlyHippo, onlyDist) => {
    const out = []
    for (const [k, e] of Object.entries(db || {})) {
      if (dateMaxEff && k >= dateMaxEff) continue
      if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
      if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
      if (onlyDisc === 'AUTOSTART') { if (!estCourseAutostart(e, departs)) continue }
      else if (onlyDisc && normDiscipline(e.discipline) !== onlyDisc) continue
      if (onlyHippo && !memeHippo(e.hippodrome, onlyHippo)) continue
      if (onlyDist != null && !memeDistance(e.distance, onlyDist)) continue
      out.push({ slots: attributionSlots(e.synthese, e.runners), arrivee: e.arrivee })
    }
    return out
  }
  /* ⭐ 08/12/2026 — MÊME GRAIN QUE LE POOL DES COMBINAISONS : LA DISCIPLINE.
   * L'ancienne chaîne partait de l'hippodrome ; mesuré, il ne fait que
   * rétrécir l'échantillon sans jamais améliorer (voir genererMoteur).
   * Sans discipline connue → tout l'archive (jamais de pool vide). */
  let base = []
  if (disc) { const a = collect(disc, null, null); if (a.length >= 6) base = a }
  if (!base.length) base = collect(null, null, null)

  const slotStat = {}
  const ensure = (sl) => { if(!slotStat[sl]) slotStat[sl]={seen:0,win:0,top3:0,top5:0}; return slotStat[sl] }
  for (const it of base) {
    for (const sl of new Set(Object.values(it.slots || {}))) ensure(sl).seen++
    ;(it.arrivee || []).slice(0,5).forEach((n,i)=>{ const sl=(it.slots||{})[n]; if(!sl) return; const o=ensure(sl); if(i===0)o.win++; if(i<3)o.top3++; o.top5++; })
  }

  const list = (Array.isArray(ordre) ? ordre : []).map((c) => {
    const st = slotStat[c.slot] || {seen:0,win:0,top3:0,top5:0}
    const seen = st.seen || 1
    return { num: c.num, slot: c.slot, winR: st.win/seen, top3R: st.top3/seen, top5R: st.top5/seen, win: st.win, top3: st.top3, top5: st.top5 }
  })

  // Délaissés = les plus faibles par présence TOP5 dans le contexte (discipline seule, §18.7), suggestion seulement.
  const pick = (min, max, n) => list
    .filter((x) => x.slot >= min && x.slot <= max)
    .slice()
    .sort((a, b) => a.top5R - b.top5R || a.top3R - b.top3R || a.winR - b.winR || b.slot - a.slot || a.num - b.num)
    .slice(0, n)

  return { p1p6: pick(1, 6, 2), p7p14: pick(7, 14, 2) }
}

export function choisirPredictions({ ordre, discipline, disciplineCourse, db, departs, hippodrome, distance, dateMax = null, dateCourse = null, nonPartants = null, cotes = null }) {
  const dateMaxEff = dateMax ?? dateCourse
  const choisie = discipline && discipline !== 'TOUS' ? discipline : normDiscipline(disciplineCourse)
  const disc = choisie && choisie !== 'AUTRE' ? choisie : null
  if (!Array.isArray(ordre) || !ordre.length) return null

  const collect = (onlyDisc, onlyHippo, onlyDist) => {
    const out = []
    for (const [k, e] of Object.entries(db || {})) {
      if (dateMaxEff && k >= dateMaxEff) continue
      if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
      if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
      if (onlyDisc === 'AUTOSTART') { if (!estCourseAutostart(e, departs)) continue }
      else if (onlyDisc && normDiscipline(e.discipline) !== onlyDisc) continue
      if (onlyHippo && !memeHippo(e.hippodrome, onlyHippo)) continue
      if (onlyDist != null && !memeDistance(e.distance, onlyDist)) continue
      out.push({ slots: attributionSlots(e.synthese, e.runners), arrivee: e.arrivee })
    }
    return out
  }

  /* ⭐ 08/12/2026 — MÊME GRAIN QUE LE POOL DES COMBINAISONS : LA DISCIPLINE.
   * L'ancienne chaîne partait de l'hippodrome ; mesuré, il ne fait que
   * rétrécir l'échantillon sans jamais améliorer (voir genererMoteur).
   * Sans discipline connue → tout l'archive (jamais de pool vide). */
  let base = []
  if (disc) { const a = collect(disc, null, null); if (a.length >= 6) base = a }
  if (!base.length) base = collect(null, null, null)

  const slotStat = {}
  const ensure = (sl) => { if(!slotStat[sl]) slotStat[sl]={seen:0,win:0,top3:0,top5:0}; return slotStat[sl] }
  for (const it of base) {
    for (const sl of new Set(Object.values(it.slots || {}))) ensure(sl).seen++
    ;(it.arrivee || []).slice(0,5).forEach((n,i)=>{ const sl=(it.slots||{})[n]; if(!sl) return; const o=ensure(sl); if(i===0)o.win++; if(i<3)o.top3++; o.top5++; })
  }

  /* ⭐ 16/12/2026 — les NP ne peuvent pas être gagnants : exclus des scores. */
  const npSet = new Set(Array.from(nonPartants || []).map((n) => Number(n)))
  const scored = ordre.filter((c) => !npSet.has(Number(c.num))).map((c) => {
    const st = slotStat[c.slot] || {seen:0,win:0,top3:0,top5:0}
    const seen = st.seen || 0
    return {
      ...c, seen: st.seen, win: st.win, top3: st.top3, top5: st.top5,
      winScore: (st.win + 0.5) / (seen + 20),
      top3Score: (st.top3 + 0.5) / (seen + 10),
      top5Score: (st.top5 + 0.5) / (seen + 10),
      winR: st.win / (st.seen || 1), top3R: st.top3 / (st.seen || 1), top5R: st.top5 / (st.seen || 1),
    }
  })
  if (!scored.length) return { trio1: [], trio2: [], gagnant1: undefined, gagnant2: undefined, topWinners: [] }

  /* ⭐ 17/12/2026 — REFONTE MESURÉE (tools/exp-refonte.mjs, 1080 courses
   * hors échantillon) : le marché choisit LE GAGNANT (« marché seul » :
   * g1 vainqueur 27,7 % vs 24,2 % production ; g1 t3 52,6 vs 48,6 ; g2 t5
   * 36,4 vs 26,7 ; trio ≥2 25,6 vs 20,7 ; exact 1,4 vs 0,6 ; P1 choisi
   * 78,4 % vs 97 % — le gagnant n'est plus figé en P1). Sans cote complète,
   * repli sur le taux de VICTOIRE par slot du TYPE DE COURSE (winR, g1
   * libre sur tous les slots) : g1 vainqueur 24,5 %, g2 t5 27,3 %, P1
   * choisi 93,8 % et variable selon la discipline. Le g2 reste pris dans
   * les slots ≥9 quand il en existe (constitution §18.22), choisi par le
   * marché ou par winR. */
  const coteDe = (n) => {
    if (!cotes) return null
    const v = typeof cotes.get === 'function' ? cotes.get(n) : cotes[n]
    if (v == null) return null
    const x = Number(typeof v === 'object' ? (v.cote ?? v.odds ?? v.rapport) : v)
    return Number.isFinite(x) && x > 1 ? x : null
  }
  const avecCote = scored.map((x) => ({ ...x, cote: coteDe(x.num) }))
  const nCotes = avecCote.filter((x) => x.cote != null).length
  const marcheOk = nCotes >= Math.max(6, Math.ceil(0.8 * scored.length))

  const parMarche = (arr) => arr.slice().sort((a, b) =>
    (a.cote ?? Infinity) - (b.cote ?? Infinity)
    || a.slot - b.slot
    || b.top5Score - a.top5Score
    || a.num - b.num)
  const parWin = (arr) => arr.slice().sort((a, b) =>
    b.winScore - a.winScore
    || a.slot - b.slot
    || b.top5Score - a.top5Score
    || a.num - b.num)
  const parTop3 = (arr) => arr.slice().sort((a, b) =>
    b.top3Score - a.top3Score
    || b.top5Score - a.top5Score
    || b.winScore - a.winScore
    || a.slot - b.slot
    || a.num - b.num)

  const pickG1 = () => {
    if (marcheOk) {
      const m = avecCote.filter((x) => x.cote != null)
      const t = parMarche(m)[0]
      if (t) return t
    }
    return parWin(scored)[0]
  }
  const g1o = pickG1()
  const autreQue = (x) => x.num !== g1o?.num
  const pickG2 = () => {
    if (marcheOk) {
      const m = avecCote.filter((x) => x.cote != null && autreQue(x))
      const h = parMarche(m.filter((x) => x.slot >= 9))[0]
      if (h) return h
      const bas = parMarche(m.filter((x) => x.slot >= 3))[0] || parMarche(m)[0]
      if (bas) return bas
    }
    const w = parWin(scored.filter(autreQue))
    return w.find((x) => x.slot >= 9)
      || w.find((x) => x.slot >= 3)
      || w[0]
      || null
  }
  const g2o = pickG2()

  /* BASE TRIO = [g1, g2, t3] : la 3e jambe est le meilleur top3R du TYPE DE
   * COURSE parmi les numéros restants (mêmes statistiques de discipline,
   * jamais un P fixe). L'ordre affiché suit LE GAGNANT. */
  const resteTrio = scored.filter((x) => x.num !== g1o?.num && x.num !== g2o?.num)
  const t3o = parTop3(resteTrio.filter((x) => x.slot >= 9 && x.slot <= 18))[0]
    || parTop3(resteTrio.filter((x) => x.slot >= 9))[0]
    || parTop3(resteTrio)[0]
    || parWin(resteTrio)[0]
    || null
  const trioNums = [g1o?.num, g2o?.num, t3o?.num].filter((n, i, a) => Number.isFinite(n) && a.indexOf(n) === i)
  const trio1 = trioNums.slice(0, 3)

  return {
    trio1,
    trio2: trio1,
    gagnant1: g1o?.num,
    gagnant2: g2o?.num,
    topWinners: [g1o?.num, g2o?.num].filter((n, i, a) => Number.isFinite(n) && a.indexOf(n) === i),
    trioCotes: {
      marche: marcheOk,
      nCotes,
      coteG1: g1o?.cote ?? null,
      coteG2: g2o?.cote ?? null,
    },
  }
}
