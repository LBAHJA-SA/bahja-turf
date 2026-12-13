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
  const synthe = (synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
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
export function patternsFromArchive(db, discipline, week, courses, hippodrome = null, distance = null) {
  const build = (onlyDisc, onlyHippo, onlyDist) => {
    const items = []
    for (const [k, e] of Object.entries(db || {})) {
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
    const seen = new Set()
    const dedup = items.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
    const top5Freq = {}
    for (const p of dedup) for (const s of p.slots) top5Freq[s] = (top5Freq[s] || 0) + 1
    const score = (p) => p.slots.reduce((sum, s) => sum + (top5Freq[s] || 0), 0)
    dedup.sort((a, b) => score(b) - score(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)))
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
export async function genererMoteur({ ordre, discipline, disciplineCourse, ignored, lignes, db, departs, hippodrome, distance, pool = 'discipline', milieu = 1, milieuTrio = 1, quotaP9 = 1, cotes = null, marcheBase = 'tout' }) {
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
  let patterns
  if (pool === 'global') patterns = patternsFromArchive(db, null, null, departs, null, null)
  else if (pool === 'hippodrome') patterns = patternsFromArchive(db, null, null, departs, hippodrome || null, null)
  else if (pool === 'discHip') patterns = patternsFromArchive(db, disc, null, departs, hippodrome || null, distance ?? null)
  else if (pool === 'discDist') patterns = patternsFromArchive(db, disc, null, departs, null, distance ?? null)
  else patterns = patternsFromArchive(db, disc, null, departs, null, null)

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
    const freq = {}
    for (const p of patterns) for (const s of p.slots) freq[s] = (freq[s] || 0) + 1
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

  const absents = new Set(ignored || [])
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

  const makeKey = (typedNums, picks) => [...typedNums.slice().sort((a,b)=>a-b), ...picks.slice().sort((a,b)=>a-b)].join('-')

  for (const id of keys) {
    const ligne = lignes[id]
    const typedNums = [...new Set((ligne.typed || []).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0))]
    const need = Math.max(0, ligne.cible - typedNums.length)
    const usedLocal = new Set(typedNums)
    const picks = []

    // 1) patterns d'archive
    if (quotaP9On && ligne.cible === 8) {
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
            if (low < 5) { usedLocal.add(n); picks.push(n); low++ }
            else skippedLow.push(n)
          } else {
            const bi = bandeDe[s]
            if (bi == null || comptes[bi] >= 1) skippedHigh.push(n)
            else { usedLocal.add(n); picks.push(n); comptes[bi]++; high++ }
          }
        }
      }
      /* Bandes jamais rencontrées pendant le balayage : on les complète
       * par le meilleur slot de la bande (fréquence dans les patterns
       * candidats) — jamais par un second cheval de la même bande. */
      if (high < 3 && picks.length < need) {
        const freqSlot = {}
        for (const c of candidates) for (const s of c.slots) freqSlot[s] = (freqSlot[s] || 0) + 1
        const numBySlot = {}
        for (const c of ordre || []) if (c.slot != null) numBySlot[c.slot] = c.num
        for (let bi = 0; bi < bands.length && picks.length < need && high < 3; bi++) {
          if (comptes[bi] >= 1) continue
          const bestSlot = bands[bi].slice().sort((a, b) => (freqSlot[b] || 0) - (freqSlot[a] || 0))[0]
          const n = numBySlot[bestSlot]
          if (n != null && !usedLocal.has(n) && !absents.has(n)) {
            usedLocal.add(n); picks.push(n); comptes[bi]++; high++
          }
        }
      }
      for (const n of skippedHigh) {
        if (picks.length >= need || high >= 3) break
        if (usedLocal.has(n)) continue
        usedLocal.add(n); picks.push(n); high++
      }
      for (const n of skippedLow) {
        if (picks.length >= need) break
        if (usedLocal.has(n)) continue
        usedLocal.add(n); picks.push(n); low++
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
       * Cote manquante dans une zone → on garde le choix de production. */
      if (marcheActif && picks.length === need) {
        const typedLow = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] <= 8).length
        const typedHigh = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] >= 9).length
        const parCote = (slots) => slots
          .map((s) => numBySlotM[s])
          .filter((n) => n != null && !typedNums.includes(n) && !absents.has(n))
          .map((n) => ({ n, c: coteDeNum(n) }))
          .filter((o) => o.c != null)
          .sort((a, b) => a.c - b.c)
        const objetifBas = Math.max(0, 5 - typedLow)
        const objetifHauts = Math.max(0, 3 - typedHigh)
        const anciensBas = picks.filter((n) => slotByNum[n] != null && slotByNum[n] <= 8)
        const nouveauxBas = []
        if (marcheBase === 'tout') {
          for (const o of parCote([1, 2, 3, 4, 5, 6, 7, 8])) {
            if (nouveauxBas.length >= objetifBas) break
            nouveauxBas.push(o.n)
          }
        } else if (marcheBase === 'hauts+mid') {
          for (const n of anciensBas) if (slotByNum[n] <= 4 && nouveauxBas.length < objetifBas) nouveauxBas.push(n)
          for (const o of parCote([5, 6, 7, 8])) {
            if (nouveauxBas.length >= objetifBas) break
            if (nouveauxBas.filter((n) => slotByNum[n] >= 5).length >= 3) break
            if (!nouveauxBas.includes(o.n)) nouveauxBas.push(o.n)
          }
        }
        for (const n of anciensBas) {
          if (nouveauxBas.length >= objetifBas) break
          if (!nouveauxBas.includes(n)) nouveauxBas.push(n)
        }
        const nouveauxHauts = []
        for (let bi = 0; bi < bands.length && nouveauxHauts.length < objetifHauts; bi++) {
          const choix = parCote(bands[bi]).filter((o) => !nouveauxBas.includes(o.n) && !nouveauxHauts.includes(o.n))
          if (choix.length) { nouveauxHauts.push(choix[0].n); continue }
          const garde = picks.find((n) => slotByNum[n] != null && bandeDe[slotByNum[n]] === bi &&
            !nouveauxBas.includes(n) && !nouveauxHauts.includes(n))
          if (garde != null) nouveauxHauts.push(garde)
        }
        for (const n of picks) {
          if (nouveauxHauts.length >= objetifHauts) break
          const s = slotByNum[n]
          if (s != null && s >= 9 && !nouveauxBas.includes(n) && !nouveauxHauts.includes(n)) nouveauxHauts.push(n)
        }
        const next = [...typedNums, ...nouveauxBas, ...nouveauxHauts]
        if (next.length === need && new Set(next).size === need) {
          picks.length = 0
          picks.push(...next)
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
    } else if (quotaP9On) {
      /* Combinaisons : pattern accepté seulement avec 1 à 3 slots P9+
       * (typed P9+ déduits de la cible quand leur slot est connu) ;
       * repli sur les patterns différés puis sur l'ordre, jamais de trou. */
      const typedP9 = typedNums.filter((n) => slotByNum[n] != null && slotByNum[n] >= 9).length
      const minP9 = Math.max(0, 1 - typedP9)
      const maxP9 = Math.max(minP9, 3 - typedP9)
      const deferred = []
      while (ptr < candidates.length && picks.length < need) {
        const cand = candidates[ptr++]
        const n9 = cand.slots.filter((s) => s >= 9).length
        if (n9 < minP9 || n9 > maxP9) { deferred.push(cand); continue }
        for (const n of cand.nums) {
          if (picks.length >= need) break
          if (usedLocal.has(n)) continue
          usedLocal.add(n)
          picks.push(n)
        }
      }
      for (const cand of deferred) {
        if (picks.length >= need) break
        for (const n of cand.nums) {
          if (picks.length >= need) break
          if (usedLocal.has(n)) continue
          usedLocal.add(n)
          picks.push(n)
        }
      }
    } else {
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

    // 2) fallback: synth?se (ordre P1..Pn)
    if (picks.length < need) {
      let guard = 0
      const maxGuard = ordre.length * 6
      while (picks.length < need && guard < maxGuard) {
        const c = ordre[fptr % ordre.length]
        fptr++; guard++
        const n = c.num
        if (usedLocal.has(n) || absents.has(n)) continue
        usedLocal.add(n)
        picks.push(n)
      }
    }

    // 3) anti-doublon: si la combinaison existe d?j?, remplacer le dernier pick par le suivant disponible
    let key = makeKey(typedNums, picks)
    let tries = 0
    while (usedKeys.has(key) && tries < ordre.length * 3) {
      tries++
      // retire le dernier pick et cherche une alternative
      if (picks.length > 0) picks.pop()
      let guard = 0
      while (picks.length < need && guard < ordre.length * 2) {
        const c = ordre[(fptr + guard) % ordre.length]
        guard++
        const n = c.num
        if (usedLocal.has(n) || absents.has(n) || picks.includes(n)) continue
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
      // si toujours bloqu?, force un d?calage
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

    if (key) usedKeys.add(key)
    out[id] = picks
  }

  return out
}

/** Stats par position (slot): 1er/2e/3e + top5 + nombre d'apparitions du slot. */
export function statsParPosition(db, departs) {
  const res = {}
  for (const e of Object.values(db || {})) {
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

export function exclusionsParStats({ ordre, discipline, disciplineCourse, db, departs, hippodrome, distance }) {
  const choisie = discipline && discipline !== 'TOUS' ? discipline : normDiscipline(disciplineCourse)
  const disc = choisie && choisie !== 'AUTRE' ? choisie : null
  const collect = (onlyDisc, onlyHippo, onlyDist) => {
    const out = []
    for (const e of Object.values(db || {})) {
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

  // Délaissés = les plus faibles par présence TOP5 dans le contexte (archive + hippodrome), suggestion seulement.
  const pick = (min, max, n) => list
    .filter((x) => x.slot >= min && x.slot <= max)
    .slice()
    .sort((a, b) => a.top5R - b.top5R || a.top3R - b.top3R || a.winR - b.winR || b.slot - a.slot || a.num - b.num)
    .slice(0, n)

  return { p1p6: pick(1, 6, 2), p7p14: pick(7, 14, 2) }
}

export function choisirPredictions({ ordre, discipline, disciplineCourse, db, departs, hippodrome, distance }) {
  const choisie = discipline && discipline !== 'TOUS' ? discipline : normDiscipline(disciplineCourse)
  const disc = choisie && choisie !== 'AUTRE' ? choisie : null
  if (!Array.isArray(ordre) || !ordre.length) return null

  const collect = (onlyDisc, onlyHippo, onlyDist) => {
    const out = []
    for (const e of Object.values(db || {})) {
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

  const scored = ordre.map((c) => {
    const st = slotStat[c.slot] || {seen:0,win:0,top3:0,top5:0}
    const seen = st.seen || 1
    return { ...c, seen: st.seen, win: st.win, top3: st.top3, top5: st.top5, winR: st.win/seen, top3R: st.top3/seen, top5R: st.top5/seen }
  })

  // Critère: PLUS PRÉSENT DANS LE QUINTÉ (top5) selon l'archive du contexte. Pas "le plus haut winR".
  const byT5 = (a,b)=> b.top5R-a.top5R || b.top5-a.top5 || b.top3R-a.top3R || b.winR-a.winR || a.slot-b.slot
  const byT3 = (a,b)=> b.top3R-a.top3R || b.top5R-a.top5R || b.top5-a.top5 || b.winR-a.winR || a.slot-b.slot

  // ⭐ 10/12/2026 — LE TRIO CONTIENT LES DEUX GAGNANTS + LE MEILLEUR P9-P18.
  // Avant : zones P1-P4 / P5-P8 / P9-P18 — le 2e gagnant (slot ≥3, souvent le
  // slot 3) n'avait aucune place dans le trio, et la jambe P5-P8 y était la
  // plus faible. Après : trio1 = [gagnant1, gagnant2, meilleur slot 9-18],
  // trié par top3R (inchangé). Les zones P1-P16→P18 du §⑩ restent acquises.
  // Mesuré hors échantillon (tools/exp-trio-disc.mjs V6 vs V0, 1073 courses) :
  //   trio ≥2 17,4 → 20,2 % (+30 courses) · trio x/3 0,88 → 0,94 · exact 0,6 → 0,7 %
  //   moitiés : 15,3/19,6 → 19,2/21,2 · par discipline : ATTELÉ 21,5 → 25,4 ·
  //   PLAT 14,7 → 16,4 · HAIE 5,7 → 10,3 (STEEPLE n=30 : 13,3 → 6,7, 2 courses).
  //   Bootstrap apparié : meilleur dans 99,7 % des tirages (trio ≥2).
  //   gag1/gag2 inchangés par construction. Pour revenir aux zones :
  //   trio = [pickZone(1,4), pickZone(5,8), pickZone(9,18)] (voir §⑩).
  const g1 = ([...scored].filter(x=>x.slot<=4).sort(byT5)[0] || [...scored].sort(byT5)[0])?.num
  const g2 = ([...scored].filter(x=>x.slot>=3 && x.num!==g1).sort(byT5)[0] || [...scored].filter(x=>x.num!==g1).sort(byT5)[0])?.num ?? g1

  const g1o = scored.find(x=>x.num===g1) || [...scored].sort(byT5)[0]
  const g2o = scored.find(x=>x.num===g2) || [...scored].filter(x=>x.num!==g1o?.num).sort(byT5)[0]
  const z3 = [...scored].filter(x=>x.slot>=9 && x.slot<=18 && x.num!==g1 && x.num!==g2).sort(byT5)[0]
  const trio = [g1o,g2o,z3].filter(Boolean)
  for (const c of [...scored].sort(byT5)) { if (trio.length>=3) break; if (!trio.find(x=>x.num===c.num)) trio.push(c) }
  const trio1 = trio.slice(0,3).sort(byT3).map(x=>x.num)

  return {
    trio1,
    trio2: trio1,
    gagnant1: g1,
    gagnant2: g2,
    topWinners: [g1,g2].filter((n,i,a)=>Number.isFinite(n)&&a.indexOf(n)===i),
  }
}
