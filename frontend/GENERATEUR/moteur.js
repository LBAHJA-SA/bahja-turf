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
  if (discipline) { const b = build(discipline, null, null); if (b.length) return b }
  if (hip) { const c = build(null, hip, null); if (c.length) return c }
  return build(null, null, null)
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
    out.push({ nums, key: p.key, date: p.date })
  }
  return out
}

/** توليد كل السطور دفعة واحدة — حتمي 100%، كل سطر يُستهلك حصريًا بمؤشر واحد (مشترك).
 *  كل سطر يُملأ من الأرشيف حصريًا؛ إن لم يكفِ نمط واحد يتم استهلاكه من النمط التالي :
 *  المحرك يمدّد لبقية الخانات الميك ما دامت تفتقر إلى تعبئة.
 *  ولا يُكرر خماسيًا كاملًا: عند إتمام التذكرة تُنشئ مفتاح التذكرة وتُرفض النسخة المكررة. */
/* ⭐ 08/12/2026 — LE POOL DE PATTERNS PASSE AU GLOBAL (mesuré, hors échantillon).
 *
 * Avant : le pool était le contexte étroit — hippodrome seul quand la discipline
 * est TOUS, sinon hippodrome+discipline(+distance). Mesure sur 1070 courses de
 * l'archive (quinté COMPLET, base = dates strictement antérieures) :
 *
 *   contexte étroit  baseFirst  1,4 % 5/5 · 22,8 % 4+ · 76,8 % 3+ · x/5 3,00 · base 11,7 / 44,8
 *   pool GLOBAL      baseFirst  1,5 % 5/5 · 31,8 % 4+ · 78,6 % 3+ · x/5 3,09 · base 13,8 / 53,4
 *
 * et sur 99 courses à PRESSE RÉELLE (data/quintes.json) :
 *
 *   actuel(tous)  2,0 % · 21,2 % · 79,8 % · 3,03 · base 8,1 / 42,4
 *   global        2,0 % · 32,3 % · 84,8 % · 3,19 · base 7,1 / 49,5   ← retenu
 *
 * Le gain tient dans CHAQUE discipline (4+ : AUTRE 27,8→36,7 · PLAT 15,2→24,2 ·
 * TROT/ATELÉ 34,6→42,3) et sur les DEUX moitiés chronologiques (moitié 1
 * 28,4 vs 22,8 · moitié 2 35,1 vs 22,8). Le contexte étroit ne garde aucun
 * avantage : il ne faisait que réduire le nombre de quintés observés (donc le
 * nombre de patterns) sans jamais gagner.
 *
 * ⚠ La discipline ne décide plus du POOL : elle reste le filtre des panneaux
 * statistiques (LE GAGNANT, BASE TRIO, Délaissés via statsParPosition /
 * exclusionsParStats). « L'archive seule » (MOTEUR.md) est respectée : c'est
 * le même archive, pris en entier. */
export async function genererMoteur({ ordre, discipline, ignored, lignes, db, departs, hippodrome, distance }) {
  const patterns = patternsFromArchive(db, null, null, departs, null, null)
  const absents = new Set(ignored || [])
  const candidates = candidatesFromPatterns(patterns, ordre, absents)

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
    while (ptr < candidates.length && picks.length < need) {
      const cand = candidates[ptr++]
      for (const n of cand.nums) {
        if (picks.length >= need) break
        if (usedLocal.has(n)) continue
        usedLocal.add(n)
        picks.push(n)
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

export function exclusionsParStats({ ordre, discipline, db, departs, hippodrome, distance }) {
  const disc = discipline === 'TOUS' ? null : discipline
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
  // Contexte: hippodrome+discipline+distance -> hippodrome+discipline -> discipline+distance -> discipline -> tout
  let base = []
  if (hippodrome && disc && distance != null) { const a = collect(disc, hippodrome, distance); if (a.length >= 4) base = a }
  if (!base.length && hippodrome && disc) { const a = collect(disc, hippodrome, null); if (a.length >= 6) base = a }
  if (!base.length && disc && distance != null) { const a = collect(disc, null, distance); if (a.length >= 6) base = a }
  if (!base.length && disc) base = collect(disc, null, null)
  if (!base.length && hippodrome) base = collect(null, hippodrome, null)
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

export function choisirPredictions({ ordre, discipline, db, departs, hippodrome, distance }) {
  const disc = discipline === 'TOUS' ? null : discipline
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

  // Contexte: hippodrome+discipline+distance -> hippodrome+discipline -> discipline+distance -> discipline -> tout
  let base = []
  if (hippodrome && disc && distance != null) { const a = collect(disc, hippodrome, distance); if (a.length >= 4) base = a }
  if (!base.length && hippodrome && disc) { const a = collect(disc, hippodrome, null); if (a.length >= 6) base = a }
  if (!base.length && disc && distance != null) { const a = collect(disc, null, distance); if (a.length >= 6) base = a }
  if (!base.length && disc) base = collect(disc, null, null)
  if (!base.length && hippodrome) base = collect(null, hippodrome, null)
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

  // Zones P1-P4 / P5-P8 / P9+ (constat archive), choisies par présence quinté dans le contexte.
  const g1 = ([...scored].filter(x=>x.slot<=4).sort(byT5)[0] || [...scored].sort(byT5)[0])?.num
  const g2 = ([...scored].filter(x=>x.slot>=3 && x.num!==g1).sort(byT5)[0] || [...scored].filter(x=>x.num!==g1).sort(byT5)[0])?.num ?? g1

  const pickZone = (min,max,exclude=[]) => [...scored].filter(x=>x.slot>=min && x.slot<=max && !exclude.includes(x.num)).sort(byT5)[0]
  const z1 = pickZone(1,4,[])
  const z2 = pickZone(5,8,[z1?.num].filter(Boolean))
  const z3 = pickZone(9,16,[z1?.num,z2?.num].filter(Boolean))
  const trio = [z1,z2,z3].filter(Boolean)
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
