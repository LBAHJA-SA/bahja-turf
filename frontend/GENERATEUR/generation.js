/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/GENERATEUR/generation.js — طريقة المحرك كما يمليها المالك
 *
 *  القواعد (ملخص المحادثة):
 *  ① Vainqueur/Couplé/Trio/Quarté/Quinté = إحصائيات الأرشيف لكل تخصص على حدة.
 *  ② اختيار حسب الأوزان (PT): TOUS · PLAT · ATTELÉ · AUTOSTART · HAIE · STEEPLE · MONTÉ —
 *     α = وزن المركز 1 · β = وزن المركز 2 · γ = وزن المركز 3/4/5.
 *  ③ 1er من Vainqueur · 2eme من Couplé · 3eme من Trio · 4eme من Quarté · 5eme من Quinté
 *     (نفس المسار) — لكن الترتيب داخل كل خطوة يأخذ الأوزان المحددة لذلك التخصص.
 *  ④ لاباز (خانات قبل R) قابلة للتعديل يدويًا.
 *  ⑤ R وX لا يُمسّهما أحد. X لا تحمل أرقامًا.
 *  ⑥ خانات Nème Prefere (بعد R) = الأرقام المكملة للمركز الأخير حسب الأوزان.
 *  ⑦ ممنوع تكرار أي رقم في الصف الواحد.
 * ══════════════════════════════════════════════════════════════════════════ */
import { attributionSlots } from './moteur.js'
import { statsDepuisArchive, comptageOrdre } from './archive-stats.js'

const WEIGHTS = {
  TOUS:      { a: 1.0, b: 1.0, g: 1.0 },
  'ATTELÉ':  { a: 1.0, b: 1.5, g: 1.5 },
  PLAT:      { a: 1.2, b: 1.5, g: 1.8 },
  HAIE:      { a: 1.0, b: 1.3, g: 1.3 },
  STEEPLE:   { a: 1.0, b: 1.3, g: 1.3 },
  AUTOSTART: { a: 1.0, b: 1.3, g: 1.3 },
  MONTÉ:     { a: 1.0, b: 1.0, g: 1.0 },   /* لا أرشيف لـMONTÉ — 1.0 */
}

const POIDS = (discipline) => ({
  TOUS:      WEIGHTS.TOUS,
  'ATTELÉ':  WEIGHTS['ATTELÉ'],
  PLAT:      WEIGHTS.PLAT,
  HAIE:      WEIGHTS.HAIE,
  STEEPLE:   WEIGHTS.STEEPLE,
  AUTOSTART: WEIGHTS.AUTOSTART,
  MONTÉ:     WEIGHTS.MONTÉ,
}[discipline] || WEIGHTS.TOUS)

/* ⭐ 19/11/2026 — التنويع الدوري داخل التعادلات فقط.
 * الأرشيف فيه 45 سباقًا فقط؛ أغلب المرشحين يتساوون في النقطة (0 أو 1).
 * القاعدة السابقة تكسر التعادل برقم الفرس (slot asc) — النتيجة: نفس التعادلات
 * تُرتَّب بنفس الطريقة كل يوم → نفس البطاقة تُولَد بلا توقف.
 * ⭐ الحل : إذا تساوت النقاط، يُرتَّب التعادل ببصمة (slot مع ذرة دورية).
 * الذرة يومية → تعادلات الغد تُرتَّب بغير ترتيب اليوم، أما المرشحات المميزة
 * بفارق نقاط فتبقى كما هي → تغطية الأرشيف لا تُمس (بخلاف offset=4 الذي أسقط
 * التغطية من 17 إلى 1). بدون ذرة (seed == null) يبقى السلوك القديم حرفيًا. */
let TIE_SEED = null
const hashStr = (s) => {
  let h = 2166136261 >>> 0
  const str = String(s)
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
const tieHash = (slot, seed) => {
  let h = Math.imul((slot | 0) ^ (seed >>> 0), 2654435761)
  h ^= h >>> 13
  h = Math.imul(h, 3266489917)
  h ^= h >>> 16
  return h >>> 0
}
const triSort = (a, b) => {
  if (b.count !== a.count) return b.count - a.count
  if (TIE_SEED == null) return a.slot - b.slot
  return (tieHash(a.slot, TIE_SEED) - tieHash(b.slot, TIE_SEED)) | 0
}

/* نقاط الوزنية لكل خانة — α·f1 + β·f2 + γ·f3 (نفس كل الاختيارات) */
const pilierPoids = (stats, slot, poids) =>
  poids.a * (stats.f1[slot] || 0) +
  poids.b * (stats.f2[slot] || 0) +
  poids.g * (stats.f3[slot] || 0)

/* مرشحون مرتبون بأوزان التخصص — الجدول يتنازل حسب موضعه (couple→β / trio, quarte, quinte→γ) */
function freqCandidats(stats, recours, choisis, slotsDuJour, poids) {
  const ex = new Set(choisis)
  const tableW = recours === 'couple' ? poids.b : poids.g
  return slotsDuJour
    .filter((sl) => !ex.has(sl))
    .map((slot) => ({
      slot,
      count: tableW * comptageOrdre(stats, recours, choisis, slot) + pilierPoids(stats, slot, poids),
    }))
    .sort(triSort)
}

function topN(stats, recours, choisis, slotsDuJour, n, exclude = [], poids, offset = 0) {
  const candidates = freqCandidats(stats, recours, choisis, slotsDuJour, poids)
    .filter((x) => !exclude.includes(x.slot))
  const sliceStart = Math.min(offset, Math.max(0, candidates.length - n))
  return candidates.slice(sliceStart, sliceStart + n).map((x) => x.slot)
}

/* نفس `topN` لكن حتمية n أرقام: يتمم المرفوعة بالأكثر وزنًا (ممنوع الارتداد إلى `]` ؟) */
function topNLong(stats, recours, choisis, slotsDuJour, n, exclude = [], poids, offset = 0) {
  const arr = topN(stats, recours, choisis, slotsDuJour, n, exclude, poids, offset)
  if (arr.length >= n) return arr
  const used = new Set([...choisis, ...arr, ...exclude])
  const restant = slotsDuJour
    .filter((sl) => !used.has(sl))
    .map((slot) => ({ slot, count: pilierPoids(stats, slot, poids) }))
    .sort(triSort)
  return [...arr, ...restant.map((c) => c.slot)].slice(0, n)
}

/** الأكثر وزنًا — لنصر البطاقات (win1 → الأعلى نقاطًا). */
function winnersSorted(stats, slotsDuJour, poids) {
  return slotsDuJour
    .map((slot) => ({ slot, count: pilierPoids(stats, slot, poids) }))
    .sort(triSort)
}

/* ⭐ 21/11/2026 — ترتيب الخيول داخل الـ laBase بحسب إحصائيات P (f3 = عدد مرات
 *   احتلال الخانة أحد المراكز الثلاثة الأولى). الخيول نفسها لا تتغيّر — نغيّر
 *   الترتيب فقط: الخانة الأكثر تواجدًا في البوديوم توضع أولًا. f2 ثم f1 كلاحقة،
 *   ثم رقم الخانة (حتمية). هذا لا يمسّ الاختيار ولا X ولا الـ prefs. */
function ordonnerBaseParP3(baseSlots, stats) {
  return baseSlots.slice().sort((a, b) => {
    const f3a = stats.f3?.[a] || 0, f3b = stats.f3?.[b] || 0
    if (f3a !== f3b) return f3b - f3a
    const f2a = stats.f2?.[a] || 0, f2b = stats.f2?.[b] || 0
    if (f2a !== f2b) return f2b - f2a
    const f1a = stats.f1?.[a] || 0, f1b = stats.f1?.[b] || 0
    if (f1a !== f1b) return f1b - f1a
    return a - b
  })
}

/* ──────────────────────────────────────────────────────────────────────────
 * ⭐ 23/11/2026 — 3 chevaux P9+ à PROPOSER (jamais les mêmes trois).
 * Le but n'est PAS de prédire lequel va gagner (impossible avec 49 courses),
 * mais de donner à l'utilisateur une LISTE de chevaux hors P1-P8 à choisir
 * à la main — comme il l'a fait le 23/11 (15 = P13, 9 = P9).
 * Tirage pondéré par f4 (fréquence dans les 4 premiers) + graine journalière :
 * les cases les plus souvent gagnantes restent favorisées, mais la liste
 * change chaque jour au lieu de toujours donner P9 · P10 · P11.
 * Archive seulement — aucun marché, aucune nouvelle règle de quota.
 * ------------------------------------------------------------------------ */
function rngMulberry(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* Tirage P9+ pondéré par la statistique DU PARI (f2 / f3 / f4) + graine du jour.
 * Même fonction pour l'affichage et pour la carte jouée → cohérence totale. */
function tirerP9(s, slotsDuJour, seed, rang, n, exclus = []) {
  const ex = new Set(exclus)
  const cleF = 'f' + rang
  const pool = slotsDuJour.filter((sl) => sl >= 9 && !ex.has(sl))
    .map((sl) => ({ slot: sl, f: s[cleF]?.[sl] || 0, w: (s[cleF]?.[sl] || 0) + 1 }))
    .sort((a, b) => b.w - a.w || a.slot - b.slot)
  if (!pool.length) return []
  const rnd = rngMulberry(hashStr('P9#' + rang + '#' + String(seed ?? '')))
  const restants = [...pool]
  const choix = []
  while (choix.length < Math.min(n, restants.length)) {
    const total = restants.reduce((a, x) => a + x.w, 0)
    let r = rnd() * total
    let k = 0
    while (k < restants.length - 1 && r >= restants[k].w) { r -= restants[k].w; k++ }
    choix.push(restants.splice(k, 1)[0])
  }
  return choix
}

export function suggestionsP9(db, ordre, discipline, courses, seed = null, n = 3, rang = 4, exclus = []) {
  if (!ordre?.length) return []
  const s = statsDepuisArchive(db, discipline, courses)
  const slotDe = attributionSlots(ordre.map((c) => c.num), [])
  const parNum = new Map()
  for (const [num, slot] of Object.entries(slotDe)) parNum.set(Number(num), Number(slot))
  const ex = new Set(exclus)
  const numParSlot = new Map([...parNum.entries()].map(([num, slot]) => [slot, num]))
  const slots = [...new Set(Object.values(slotDe).map(Number))]
    .filter((sl) => !ex.has(numParSlot.get(sl)))
  return tirerP9(s, slots, seed, rang, n)
    .map((x) => ({ num: [...parNum.entries()].find(([, v]) => v === x.slot)?.[0] ?? null, slot: x.slot, f: x.f }))
    .filter((x) => x.num != null)
}

export function remplirToutesCartes(db, ordre, ignored = [], discipline, courses, seed = null) {
  /* الذرة: سلسلة بتاريخ/معرف السباق أو رقم — تدوير التعادلات يوميًا.
   * seed == null → السلوك القديم حرفيًا (كسر التعادل برقم الفرس). */
  TIE_SEED = seed == null ? null : (typeof seed === 'string' ? hashStr(seed) : (seed >>> 0))
  const poids = POIDS(discipline)
  const s = statsDepuisArchive(db, discipline, courses)
  const ignoresSet = new Set(ignored)
  const slotDe = attributionSlots(ordre.map((c) => c.num), [])
  const slotMap = new Map()  // slot → num (رقم الحصان)
  for (const [num, slot] of Object.entries(slotDe)) slotMap.set(slot, Number(num))
  const slotsDuJour = [...slotMap.keys()].filter((sl) => !ignoresSet.has(slotMap.get(sl)))
  if (!slotsDuJour.length) return null

  const win = winnersSorted(s, slotsDuJour, poids)
  const gagnants = {
    win1: win[0]?.slot ?? null,
    rare: win.filter((x) => x.slot !== win[0]?.slot).sort((a, b) => {
      if (a.count !== b.count) return a.count - b.count
      if (TIE_SEED == null) return a.slot - b.slot
      return (tieHash(a.slot, TIE_SEED) - tieHash(b.slot, TIE_SEED)) | 0
    })[0]?.slot ?? null,
  }

  const num = (slot) => slotMap.get(slot) ?? null
  /* ⭐ 21/11/2026 — نُعيد ترتيب الـ laBase بحسب إحصائيات P (f3) قبل تحويلها
   *   إلى أرقام. نفس الخيول، ترتيب مختلف فقط — لا يمسّ X ولا الـ prefs. */
  const remplir = ({ laBase, x, prefs }) => ({
    laBase: ordonnerBaseParP3(laBase, s).map(num),
    x: x.map(num),
    prefs: prefs.map(num),
  })

  const cartes = {}
  const sections = { t: 'BASE TIERCE', q: 'BASE QUARTE', u: 'BASE QUINTE+' }

  /* ⭐ 19/11/2026 — التنويع الدوري محصور في التعادلات: المرشحات المميزة
   *   تُختار كما هي؛ التعادل يُرتَّب ببصمة الذرة (انظر TIE_SEED). */
  const pick = (s, recours, choisis, n, exclude, poids, offset = 0) =>
    topN(s, recours, choisis, slotsDuJour, n, exclude, poids, offset)
  const pickLong = (s, recours, choisis, n, exclude, poids, offset) =>
    topNLong(s, recours, choisis, slotsDuJour, n, exclude, poids, offset)

  /* ⭐ 23/11/2026 (4) — RÈGLE DU PROPRIÉTAIRE : 1 cheval P9+ dans la BASE,
   * 2 chevaux P9+ dans les PREFÈRES (après R). Les 3 viennent de la MÊME
   * tirée que la louche « CHEVAUX P9+ PROPOSÉS » (même graine, même f2/f3/f4) :
   * ce que l'écran montre est exactement ce que la carte joue.
   * Aucun numéro n'est répété dans la ligne (MOTEUR.md §5). */
  const forcerP9 = (rang, base, prefs) => {
    const tire = tirerP9(s, slotsDuJour, seed, rang, 4, base)
    if (!tire.length) return { base, prefs }
    /* on garde les cases < 9 (jamais deux P9+ dans la base) puis on ajoute
     * le P9+ imposé — la base garde exactement sa taille d'origine. */
    const nb = [...base.filter((sl) => sl < 9).slice(0, base.length - 1), tire[0].slot]
    if (nb.length < base.length) {
      for (const sl of slotsDuJour) {
        if (nb.length >= base.length) break
        if (sl < 9 && !nb.includes(sl)) nb.push(sl)
      }
    }
    /* on garde les premières préfères MAIS on retire celles qui sont déjà
     * dans la nouvelle base (le 4e P9+ peut être l'ancien « fourth »). */
    /* ⚠ la cible est TOUJOURS 4 (le carnet prévoit 4 compléments), même si
     * pickLong n'en a rendu que 3 parce que l'utilisateur a beaucoup ignoré. */
    const CIBLE = 4
    const np = []
    for (const sl of prefs.slice(0, 2)) {
      if (!nb.includes(sl) && !np.includes(sl)) np.push(sl)
    }
    for (const x of tire.slice(1)) {
      if (np.length >= CIBLE) break
      if (!nb.includes(x.slot) && !np.includes(x.slot)) np.push(x.slot)
    }
    while (np.length < CIBLE) {
      const dispo = slotsDuJour.find((sl) => !nb.includes(sl) && !np.includes(sl))
      if (dispo == null) break
      np.push(dispo)
    }
    return { base: nb, prefs: np }
  }

  /* ───── BASE TIERCE — 1er · 2eme | X = خانة المتغير · 4 Prefere ───── */
  for (const [idx, id, label, gagnant] of [
    [0, 't1', 'BASE TIERCE LOGIQUE 1', 'win1'],
    [1, 't3', 'BASE TIERCE SPECULATIVE', 'rare'],
  ]) {
    const first = gagnants[gagnant]
    if (first == null) continue
    /* ⭐ 19/11/2026 — لا offset قسري هنا: أي إزاحة بترتيب المرشحين (offset=4)
     *   أسقطت التغطية من 17/44 إلى 1/45 في الـBACKTEST. التنويع الحقيقي الآن
     *   يأتي من تدوير التعادلات (انظر TIE_SEED) + اختلاف laBase (win1 vs rare). */
    const second = pick(s, 'couple', [first], 1, [], poids, 0)[0] ?? first
    /* 4 مرشحات للخانة X — Prefere = TOP 4 (بلا إزاحة) */
    const prefs = pickLong(s, 'trio', [first, second], 4, [], poids, 0)
    /* ⭐ 23/11 (6) — SPECULATIVE : une case de la base en moins (remplacée par X) */
    const baseT = id === 't3' ? [first] : [first, second]
    const f = forcerP9(2, baseT, prefs)
    const x = []
    cartes[id] = { section: sections.t, label, ...remplir({ laBase: f.base, x, prefs: f.prefs }) }
  }

  /* ───── BASE QUARTE — 1er · 2eme · 3eme | X (jamais touchée) · 4 Prefere ───── */
  for (const [idx, id, label, gagnant] of [
    [0, 'q1', 'BASE QUARTE LOGIQUE 1', 'win1'],
    [1, 'q3', 'BASE QUARTE SPECULATIVE', 'rare'],
  ]) {
    const first = gagnants[gagnant]
    if (first == null) continue
    const second = pick(s, 'couple', [first], 1, [], poids, 0)[0] ?? first
    const third = pick(s, 'trio', [first, second], 1, [], poids, 0)[0] ?? null
    /* ⭐ 21/11/2026 — حسب قاعدة صاحب المولّد : X و R مجرد فاصلين، لا علاقة
     *   لهما بالأرقام. لذلك لا يُخفى أي رقم في X : المرشح الرابع يبقى ضمن
     *   الأربعة المرئية بعد R. الكوارتي = 3 في laBase + 4 أرقام مرئية = 7. */
    const prefs = pickLong(s, 'quarte', [first, second, third], 4, [], poids, 0)
    /* ⭐ 23/11 (6) — SPECULATIVE : une case de la base en moins (remplacée par X) */
    const baseQ = id === 'q3' ? [first, second] : [first, second, third]
    const f = forcerP9(3, baseQ, prefs)
    cartes[id] = { section: sections.q, label, ...remplir({ laBase: f.base, x: [], prefs: f.prefs }) }
  }

  /* ───── BASE QUINTE+ — 1er · 2eme · 3eme · 4eme | X (jamais touchée) · 4 Prefere ───── */
  for (const [idx, id, label, gagnant] of [
    [0, 'u1', 'BASE QUINTE+ LOGIQUE 1', 'win1'],
    [1, 'u3', 'BASE QUINTE+ SPECULATIVE', 'rare'],
  ]) {
    const first = gagnants[gagnant]
    if (first == null) continue
    const second = pick(s, 'couple', [first], 1, [], poids, 0)[0] ?? first
    const third = pick(s, 'trio', [first, second], 1, [], poids, 0)[0] ?? null
    /* ⭐ 23/11 (4) — مقعد الـ 4e واثنان في الـ prefs يخرجون من P9+ (قاعدة المالك).
     *   الترشيح من الأرشيف وحده بـ f4 + بذرة اليوم، نفس الثلاثة المعروضين في اللوحة. */
    const fourth = pick(s, 'quarte', [first, second, third], 1, [third], poids, 0)[0] ?? null
    const base4 = fourth != null ? [first, second, third, fourth] : [first, second, third]
    const prefs = pickLong(s, 'quinte', base4, 4, [], poids, 0)
    /* ⭐ 23/11 (6) — SPECULATIVE : une case de la base en moins (remplacée par X) */
    const baseU = id === 'u3' ? base4.slice(0, -1) : base4
    const f = forcerP9(4, baseU, prefs)
    cartes[id] = { section: sections.u, label, ...remplir({ laBase: f.base, x: [], prefs: f.prefs }) }
  }

  return cartes
}
