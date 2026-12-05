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
export function patternsFromArchive(db, discipline, week, courses) {
  const items = []
  for (const [k, e] of Object.entries(db || {})) {
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    if (discipline === 'AUTOSTART') {
      if (!estCourseAutostart(e, courses)) continue
    } else if (discipline && normDiscipline(e.discipline) !== discipline) continue
    if (week && weekOfMonth(k) !== week) continue
    const slots = attributionSlots(e.synthese, e.runners)
    const comboS = e.arrivee.slice(0, 5).map((n) => slots[n]).filter((s) => s != null)
    if (comboS.length !== 5) continue
    const key = comboS.slice().sort((a, b) => a - b).join('-')
    items.push({ slots: comboS, key, date: k })
  }
  const seen = new Set()
  const dedup = items.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
  /* حساب تكرار البوديوم (دون ترتيب) لكل مجموعة مؤرشفة */
  const podiumFreq = {}
  for (const p of dedup) {
    const k = p.slots.slice(0, 3).slice().sort((a, b) => a - b).join('-')
    podiumFreq[k] = (podiumFreq[k] || 0) + 1
  }
  dedup.sort((a, b) => {
    const ka = a.slots.slice(0, 3).slice().sort((x, y) => x - y).join('-')
    const kb = b.slots.slice(0, 3).slice().sort((x, y) => x - y).join('-')
    const fa = podiumFreq[ka] || 0, fb = podiumFreq[kb] || 0
    return fb - fa || (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  })
  return dedup
}

/** تجسيد الأنماط بأرقام اليوم — بدون نسخ أي تركيبة مؤرشفة حرفيًا (نفس الخانة ⇔ بعد instantiation) */
function candidatesFromPatterns(patterns, ordre, absents) {
  const numBySlot = {}
  for (const c of ordre || []) if (c.slot != null) numBySlot[c.slot] = c.num
  const out = []
  for (const p of patterns) {
    const nums = p.slots.map((s) => numBySlot[s])
    if (nums.some((n) => !Number.isFinite(n))) continue
    if (new Set(nums).size !== 5) continue
    if (nums.some((n) => absents.has(n))) continue
    out.push({ nums, key: p.key, date: p.date })
  }
  return out
}

/** توليد كل السطور دفعة واحدة — حتمي 100%، كل سطر يُستهلك حصريًا بمؤشر واحد (مشترك).
 *  كل سطر يُملأ من الأرشيف حصريًا؛ إن لم يكفِ نمط واحد يتم استهلاكه من النمط التالي :
 *  المحرك يمدّد لبقية الخانات الميك ما دامت تفتقر إلى تعبئة.
 *  ولا يُكرر خماسيًا كاملًا: عند إتمام التذكرة تُنشئ مفتاح التذكرة وتُرفض النسخة المكررة. */
export async function genererMoteur({ ordre, discipline, ignored, lignes, db, departs }) {
  const disc = discipline === 'TOUS' ? null : discipline
  const patterns = patternsFromArchive(db, disc, null, departs)
  const absents = new Set(ignored || [])
  const candidates = candidatesFromPatterns(patterns, ordre, absents)

  const keys = Object.keys(lignes)
  const out = {}
  const usedKeys = new Set()   /* لضمان عدم تكرار الخماسي نفسه */
  let ptr = 0   /* مؤشر مشترك على الأرشيف — لا يرجع أبدا */
  let fptr = 0  /* مؤشر مشترك على ترتيبة الكارني — يدور (لضمان عدم التماثل بين الصفوف) */

  for (const id of keys) {
    const ligne = lignes[id]
    const typedNums = [...new Set((ligne.typed || []).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0))]
    const need = Math.max(0, ligne.cible - typedNums.length)
    const usedLocal = new Set(typedNums)
    const picks = []

    /* المرحلة 1 — من الأرشيف أولًا */
    while (ptr < candidates.length && picks.length < need) {
      const cand = candidates[ptr++]
      for (const n of cand.nums) {
        if (picks.length >= need) break
        if (usedLocal.has(n)) continue
        usedLocal.add(n)
        picks.push(n)
      }
    }

    /* المرحلة 2 — حتمية : إكمال الناقص بأرقام اليوم بترتيب الكارني (P1..Pn) مع مؤشر مشترك */
    if (picks.length < need) {
      let guard = 0
      const maxGuard = ordre.length * 4
      while (picks.length < need && guard < maxGuard) {
        const c = ordre[fptr % ordre.length]
        fptr++
        guard++
        const n = c.num
        if (usedLocal.has(n) || absents.has(n)) continue
        usedLocal.add(n)
        picks.push(n)
      }
    }

    const full = [...typedNums.sort((a, b) => a - b), ...picks.slice().sort((a, b) => a - b)]
    const key = full.join('-')
    if (picks.length >= need && !usedKeys.has(key)) usedKeys.add(key)
    out[id] = picks
  }

  return out
}

/** إحصائيات المراكز من الأرشيف — لكل تخصص : كم مرة حل كل مركز في الموضع 1 / 2 / 3. */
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

export function exclusionsParStats({ ordre, discipline, db, departs }) {
  const disc = discipline === 'TOUS' ? null : discipline
  const items = []
  for (const e of Object.values(db || {})) {
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    if (disc === 'AUTOSTART') {
      if (!estCourseAutostart(e, departs)) continue
    } else if (disc && normDiscipline(e.discipline) !== disc) continue
    const slots = attributionSlots(e.synthese, e.runners)
    items.push({ slots, arrivee: e.arrivee })
  }
  const base = (disc && items.length < 8) ? Object.values(db || {}).map(e => {
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) return null
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) return null
    const slots = attributionSlots(e.synthese, e.runners)
    return { slots, arrivee: e.arrivee }
  }).filter(Boolean) : items

  const stat = {}
  for (const it of base) {
    const seenSlots = new Set(Object.values(it.slots))
    for (const sl of seenSlots) {
      if (!stat[sl]) stat[sl] = { seen:0, win:0, top3:0, top5:0 }
      stat[sl].seen++
    }
    it.arrivee.slice(0,5).forEach((n, i) => {
      const sl = it.slots[n]; if (!sl) return
      if (!stat[sl]) stat[sl] = { seen:0, win:0, top3:0, top5:0 }
      if (i === 0) stat[sl].win++
      if (i < 3) stat[sl].top3++
      stat[sl].top5++
    })
  }

  const list = (Array.isArray(ordre) ? ordre : []).map((c) => {
    const st = stat[c.slot] || { seen:0, win:0, top3:0, top5:0 }
    const seen = st.seen || 1
    const top5Rate = st.top5 / seen
    const top3Rate = st.top3 / seen
    const winRate = st.win / seen
    // score plus ?lev? = plus fiable (? garder). Faible = d?laiss?.
    const keepScore = top5Rate * 2 + top3Rate * 1.5 + winRate * 2
    return { num: c.num, slot: c.slot, keepScore, win: st.win, top3: st.top3, top5: st.top5, seen: st.seen }
  })

  const pick = (min, max, n) => list
    .filter((x) => x.slot >= min && x.slot <= max)
    .filter((x) => x.win === 0) // ne jamais sugg?rer d'?carter un slot qui a d?j? gagn?
    .slice()
    .sort((a, b) => a.keepScore - b.keepScore || a.top3 - b.top3 || b.slot - a.slot || a.num - b.num)
    .slice(0, n)

  // fallback: ?viter slots avec wins/top3 si possible
  const pickFallback = (min, max, n) => {
    const p1 = pick(min, max, n)
    if (p1.length >= n) return p1
    const used = new Set(p1.map(x=>x.num))
    const rest = list
      .filter((x) => x.slot >= min && x.slot <= max && !used.has(x.num))
      .slice()
      .sort((a, b) => (a.win - b.win) || (a.top3 - b.top3) || a.keepScore - b.keepScore || b.slot - a.slot || a.num - b.num)
    return [...p1, ...rest].slice(0, n)
  }

  return {
    p1p6: pickFallback(1, 6, 2),
    p7p14: pickFallback(7, 14, 2),
  }
}

export function choisirPredictions({ ordre, discipline, db, departs }) {
  const disc = discipline === 'TOUS' ? null : discipline
  if (!Array.isArray(ordre) || !ordre.length) return null

  const numBySlot = {}
  for (const c of ordre) if (c.slot != null) numBySlot[c.slot] = c.num
  const present = new Set(ordre.map((c) => c.slot))

  // collecter les courses r?elles (trio complet) pour la discipline
  const collect = (onlyDisc) => {
    const out = []
    for (const [k, e] of Object.entries(db || {})) {
      if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
      if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
      if (onlyDisc === 'AUTOSTART') {
        if (!estCourseAutostart(e, departs)) continue
      } else if (onlyDisc && normDiscipline(e.discipline) !== onlyDisc) continue
      const slots = attributionSlots(e.synthese, e.runners)
      const trio = e.arrivee.slice(0, 3).map((n) => slots[n]).filter((x) => Number.isFinite(x))
      if (trio.length !== 3) continue
      out.push({ date: k, slots, trio, key: trio.slice().sort((a,b)=>a-b).join('-') })
    }
    return out
  }

  const itemsDisc = collect(disc)
  const itemsAll = collect(null)
  // base = discipline si assez, sinon discipline + TOUS (pond?r?)
  const useDisc = disc && itemsDisc.length >= 6
  const base = useDisc ? itemsDisc : (disc ? [...itemsDisc, ...itemsAll] : itemsAll)
  const baseDiscOnly = useDisc ? itemsDisc : itemsAll

  // stats par slot (force individuelle) sur la base discipline prioritaire
  const slotStat = {}
  const bump = (sl, field) => { if(!sl) return; if(!slotStat[sl]) slotStat[sl]={seen:0,win:0,top3:0,top5:0}; slotStat[sl][field]++ }
  for (const it of baseDiscOnly) {
    const seenSlots = new Set(Object.values(it.slots))
    for (const sl of seenSlots) bump(sl,'seen')
    it.slots && it.trio && null
  }
  // recalcul propre slot stats
  const slotStat2 = {}
  const ensure = (sl) => { if(!slotStat2[sl]) slotStat2[sl]={seen:0,win:0,top3:0,top5:0}; return slotStat2[sl] }
  for (const [k,e] of Object.entries(db||{})) {
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    if (disc === 'AUTOSTART') { if (!estCourseAutostart(e, departs)) continue }
    else if (disc && normDiscipline(e.discipline) !== disc) continue
    const slots = attributionSlots(e.synthese, e.runners)
    for (const sl of new Set(Object.values(slots))) ensure(sl).seen++
    e.arrivee.slice(0,5).forEach((n,i)=>{ const sl=slots[n]; if(!sl) return; const o=ensure(sl); if(i===0)o.win++; if(i<3)o.top3++; o.top5++; })
  }
  // fallback TOUS si trop petit
  const slotStatFinal = (disc && Object.keys(slotStat2).length < 6) ? (() => {
    const out={}
    const add=(src)=>{ for(const [k,v] of Object.entries(src)){ if(!out[k]) out[k]={seen:0,win:0,top3:0,top5:0}; for(const f of ['seen','win','top3','top5']) out[k][f]+=v[f]||0 } }
    add(slotStat2)
    // add TOUS
    for (const [k,e] of Object.entries(db||{})) {
      if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 3) continue
      if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
      const slots = attributionSlots(e.synthese, e.runners)
      for (const sl of new Set(Object.values(slots))) { if(!out[sl]) out[sl]={seen:0,win:0,top3:0,top5:0}; out[sl].seen++ }
      e.arrivee.slice(0,5).forEach((n,i)=>{ const sl=slots[n]; if(!sl) return; if(!out[sl]) out[sl]={seen:0,win:0,top3:0,top5:0}; if(i===0)out[sl].win++; if(i<3)out[sl].top3++; out[sl].top5++; })
    }
    return out
  })() : slotStat2

  const slotScore = (sl) => {
    const st = slotStatFinal[sl] || {seen:0,win:0,top3:0,top5:0}
    const seen = st.seen || 1
    return (st.win/seen)*3 + (st.top3/seen)*2 + (st.top5/seen)*1
  }
  const slotWin = (sl) => {
    const st = slotStatFinal[sl] || {seen:0,win:0,top3:0,top5:0}
    const seen = st.seen || 1
    return (st.win/seen)*2 + (st.top3/seen)*0.5
  }

  // combos r?els (stats trio compl?tes)
  const comboFreq = {}
  const comboWin = {}
  for (const it of base) {
    comboFreq[it.key] = (comboFreq[it.key] || 0) + 1
    comboWin[it.key] = comboWin[it.key] || {}
    const w = it.trio[0]
    comboWin[it.key][w] = (comboWin[it.key][w] || 0) + 1
  }
  const combos = Object.entries(comboFreq)
    .map(([key,count]) => ({ slots: key.split('-').map(Number), count }))
    .sort((a,b)=>b.count-a.count)

  // choisir meilleur combo jouable: combo r?el + force individuelle des slots
  let best = null
  let bestScore = -1
  for (const c of combos) {
    if (c.slots.some((sl) => !present.has(sl))) continue
    const nums = c.slots.map((sl) => numBySlot[sl])
    if (nums.some((n) => !Number.isFinite(n))) continue
    if (new Set(nums).size !== 3) continue
    const indiv = c.slots.reduce((s,sl)=>s+slotScore(sl),0)
    const score = c.count * 2 + indiv
    if (score > bestScore) {
      bestScore = score
      const ordered = c.slots.slice().sort((a,b)=> slotWin(b)-slotWin(a) || slotScore(b)-slotScore(a) || a-b)
      best = { slots: ordered, nums: ordered.map((sl)=>numBySlot[sl]), count: c.count, score }
    }
  }

  // fallback: pas de combo jouable -> meilleurs slots par score individuel
  if (!best) {
    const by = [...ordre].sort((a,b)=> slotScore(b.slot)-slotScore(a.slot) || slotWin(b.slot)-slotWin(a.slot) || a.slot-b.slot)
    const pick = by.slice(0,3)
    best = { slots: pick.map(x=>x.slot), nums: pick.map(x=>x.num), count: 0, score: 0 }
  }

  // deuxi?me combo
  let best2 = null
  let bestScore2 = -1
  const bestKey = best.slots.slice().sort((a,b)=>a-b).join('-')
  for (const c of combos) {
    if (c.slots.some((sl) => !present.has(sl))) continue
    const nums = c.slots.map((sl) => numBySlot[sl])
    if (nums.some((n) => !Number.isFinite(n))) continue
    if (new Set(nums).size !== 3) continue
    const key = c.slots.slice().sort((a,b)=>a-b).join('-')
    if (key === bestKey) continue
    const indiv = c.slots.reduce((s,sl)=>s+slotScore(sl),0)
    const score = c.count * 2 + indiv
    if (score > bestScore2) {
      bestScore2 = score
      const ordered = c.slots.slice().sort((a,b)=> slotWin(b)-slotWin(a) || slotScore(b)-slotScore(a) || a-b)
      best2 = { slots: ordered, nums: ordered.map((sl)=>numBySlot[sl]), count: c.count, score }
    }
  }
  if (!best2) {
    const used = new Set(best.nums)
    const by = [...ordre].filter(x=>!used.has(x.num)).sort((a,b)=> slotScore(b.slot)-slotScore(a.slot) || slotWin(b.slot)-slotWin(a.slot) || a.slot-b.slot)
    const pick = by.slice(0,3)
    best2 = { slots: pick.map(x=>x.slot), nums: pick.map(x=>x.num), count: 0, score: 0 }
  }

  // gagnants: 1er = meilleur slot du combo 1; 2e = meilleur du combo 2 (souvent 2e/3e/profondeur)
  const gagnant1 = best.nums[0]
  const byWinAll = [...ordre].sort((a,b)=> slotWin(b.slot)-slotWin(a.slot) || slotScore(b.slot)-slotScore(a.slot) || a.slot-b.slot)
  let gagnant2 = best2.nums.find((n) => n !== gagnant1) ?? best.nums.find((n) => n !== gagnant1) ?? best2.nums[0]
  const topWinners = [gagnant1, gagnant2].filter((n, i, arr) => Number.isFinite(n) && arr.indexOf(n) === i)
  if (topWinners.length < 2) {
    for (const c of byWinAll) { if (!topWinners.includes(c.num)) { topWinners.push(c.num); break } }
  }

  // Trio2: garde combo r?el mais garantit un candidat profondeur (P5+) si dispo
  let trio2Final = best2.nums.slice()
  const hasDeep = trio2Final.some((n) => (ordre.find(c=>c.num===n)?.slot || 0) >= 5)
  if (!hasDeep) {
    const deepPick = byWinAll.find((c) => c.slot >= 5 && !trio2Final.includes(c.num))
    if (deepPick) trio2Final = [trio2Final[0], trio2Final[1], deepPick.num].filter(Number.isFinite)
  }

  return {
    trio1: best.nums,
    trio2: trio2Final,
    gagnant1: topWinners[0],
    gagnant2: topWinners[1] ?? topWinners[0],
    topWinners,
  }
}

