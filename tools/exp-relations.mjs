/* ================== محركات العلاقات: هل تحمل إشارة زائدة؟ =============
 * 15/12/2026 — سؤال المالك: لماذا لم تتغير محركات العلاقات الأربع
 * (1-2، 1-3، 2-3، الثلاثي)؟ الجواب: هي غير مبنية في المحرك الحالي
 * (هوامش + مصفوفة خانة×مركز فقط)، وبناؤها يحتاج قياساً أولاً.
 *
 * هذه الأداة تقيس، خارج العينة (قاعدة = سباقات أقدم فقط، عدّادات
 * تراكمية تُحدَّث بعد كل سباق)، هل التكرارات المشتركة للخانات في
 * البوديوم تحمل معلومة فوق الهوامش لكل خانة منفردة:
 *
 *   MARG  : مجموع log P(top3 | خانة) لكل خانة من الثلاثي (الهوامش)
 *   REL   : مجموع log تكرارات الأزواج (1-2 + 1-3 + 2-3) من القاعدة
 *   REL+T : REL + log تكرار الثلاثي الكامل (1-2-3)
 *   الحالي: قاعدة اللوحة [g1 من P1-P4 بـtop5R، g2 من P9+ بـtop5R،
 *           أفضل P9-P18 بـtop5R]
 *
 * لكل سباق نرتب كل الثلاثيات المرتبة الممكنة من خانات اليوم ونقيس
 * رتبة الثلاثي الحقيقي + جودة الاختيار الأول (مطابق تماماً / ≥2 من
 * البوديوم). المجموعات حسب تخصص السباق (ATTELÉ/PLAT/OBSTACLE).
 *
 *   node tools/exp-relations.mjs [--limit=400]
 * ==================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
for (const d of Object.keys(db)) if (CARTE[d] && db[d]) db[d] = { ...db[d], discipline: CARTE[d] }

const args = process.argv.slice(2)
const LIMIT = Number(args.find((a) => a.startsWith('--limit='))?.split('=')[1] || 400) || 400

const dates = Object.keys(db).sort().filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length && Array.isArray(e.runners) && e.runners.length
})
const grand = (d) => (d === 'ATTELÉ' ? 'ATTELÉ' : d === 'PLAT' ? 'PLAT' : (d === 'HAIE' || d === 'STEEPLE') ? 'OBSTACLE' : 'AUTRE')

/* عدّادات تراكمية لكل مجموعة (تخصص السباق + TOUS) */
function nouveauPool() {
  return {
    n: 0,
    seen: {}, top3: {}, top5: {}, win: {},
    p12: new Map(), p13: new Map(), p23: new Map(), t123: new Map(),
  }
}
const pools = {}
const poolDe = (cle) => pools[cle] || (pools[cle] = nouveauPool())
const clePool = (discNorm) => (discNorm === 'AUTRE' ? 'TOUS' : discNorm)

function mettreAJour(pool, slotsPodium, toutesLesSlots) {
  pool.n++
  for (const s of toutesLesSlots) pool.seen[s] = (pool.seen[s] || 0) + 1
  const [a, b, c] = slotsPodium
  if (a != null) { pool.top3[a] = (pool.top3[a] || 0) + 1; pool.win[a] = (pool.win[a] || 0) + 1 }
  if (b != null) pool.top3[b] = (pool.top3[b] || 0) + 1
  if (c != null) pool.top3[c] = (pool.top3[c] || 0) + 1
  // top5 : on ne connaît ici que le podium ; le top5 complet est passé via slotsTop5
  if (a != null && b != null) { const k = a * 64 + b; pool.p12.set(k, (pool.p12.get(k) || 0) + 1) }
  if (a != null && c != null) { const k = a * 64 + c; pool.p13.set(k, (pool.p13.get(k) || 0) + 1) }
  if (b != null && c != null) { const k = b * 64 + c; pool.p23.set(k, (pool.p23.get(k) || 0) + 1) }
  if (a != null && b != null && c != null) { const k = (a * 64 + b) * 64 + c; pool.t123.set(k, (pool.t123.get(k) || 0) + 1) }
}
function ajouterTop5(pool, slotsTop5) {
  for (const s of slotsTop5) if (s != null) pool.top5[s] = (pool.top5[s] || 0) + 1
}

const METHODES = ['MARG', 'REL', 'RELT', 'HYB10', 'HYB25', 'ACTUEL']
const vide = () => ({ n: 0, rangSum: 0, exact: 0, ge2: 0, pair12exact: 0, pair12set: 0 })
const res = Object.fromEntries(METHODES.map((m) => [m, vide()]))
const resDisc = {}
for (const g of ['ATTELÉ', 'PLAT', 'OBSTACLE']) resDisc[g] = Object.fromEntries(METHODES.map((m) => [m, vide()]))

const log = (x) => Math.log(x)
const cibles = new Set(dates.slice(-LIMIT))
let i = 0

for (const date of dates) {
  const e = db[date]
  const slots = attributionSlots(e.synthese, e.runners)
  const podiumSlots = e.arrivee.slice(0, 3).map((n) => slots[n])
  const top5Slots = e.arrivee.slice(0, 5).map((n) => slots[n])
  const toutesSlots = [...new Set(Object.values(slots).filter((s) => s != null))]
  const discNorm = normDiscipline(e.discipline)
  const cle = clePool(discNorm)
  const pool = poolDe(cle)
  const poolTous = poolDe('TOUS')

  const estCible = cibles.has(date) && podiumSlots.every((s) => s != null) && pool.n >= 40 && toutesSlots.length >= 8
  if (estCible) {
    const vrai = podiumSlots // [s1, s2, s3]
    const candidats = []
    for (const a of toutesSlots) for (const b of toutesSlots) {
      if (b === a) continue
      for (const c of toutesSlots) {
        if (c === a || c === b) continue
        candidats.push([a, b, c])
      }
    }
    const scoreMarg = ([a, b, c]) => [a, b, c].reduce((s, x) => s + log(((pool.top3[x] || 0) + 0.5) / ((pool.seen[x] || 0) + 8)), 0)
    const scoreRel = ([a, b, c]) =>
      log((pool.p12.get(a * 64 + b) || 0) + 0.5) +
      log((pool.p13.get(a * 64 + c) || 0) + 0.5) +
      log((pool.p23.get(b * 64 + c) || 0) + 0.5)
    const scoreRelT = (t) => scoreRel(t) + log((pool.t123.get((t[0] * 64 + t[1]) * 64 + t[2]) || 0) + 0.5)
    /* هجين: هوامش + λ×علاقات (λ صغير) — العلاقات كإضافة لا كبديل */
    const scoreurs = {
      MARG: scoreMarg, REL: scoreRel, RELT: scoreRelT,
      HYB10: (t) => scoreMarg(t) + 0.10 * scoreRel(t),
      HYB25: (t) => scoreMarg(t) + 0.25 * scoreRel(t),
    }
    const scoreVrai = {}
    for (const m of ['MARG', 'REL', 'RELT', 'HYB10', 'HYB25']) scoreVrai[m] = scoreurs[m](vrai)

    // القاعدة الحالية (لوحة): g1 من P1-P4 بـtop5R، g2 من P9+ بـtop5R، z3 أفضل P9-P18
    const top5R = (s) => ((pool.top5[s] || 0) + 0.5) / ((pool.seen[s] || 0) + 8)
    const argmaxT5 = (slotsCand) => slotsCand.slice().sort((x, y) => top5R(y) - top5R(x) || x - y)[0]
    const g1s = argmaxT5(toutesSlots.filter((s) => s <= 4)) ?? argmaxT5(toutesSlots)
    const g2s = argmaxT5(toutesSlots.filter((s) => s >= 9 && s !== g1s))
    const z3s = argmaxT5(toutesSlots.filter((s) => s >= 9 && s <= 18 && s !== g1s && s !== g2s))
    const trioActuel = [g1s, g2s, z3s].filter((s) => s != null)

    const gDisc = grand(discNorm)
    for (const m of METHODES) {
      const o = res[m]
      o.n++
      const od = resDisc[gDisc]?.[m]
      if (m === 'ACTUEL') {
        // رتبة غير معرّفة للترتيب؛ نقيس المجموعة فقط (exact = نفس المجموعة)
        const setVrai = new Set(vrai)
        const hits = trioActuel.filter((s) => setVrai.has(s)).length
        o.ge2 += hits >= 2 ? 1 : 0
        o.exact += hits === 3 ? 1 : 0
        o.rangSum += 0 // خارج المقارنة بالرتبة
        if (od) { od.n++; od.ge2 += hits >= 2 ? 1 : 0; od.exact += hits === 3 ? 1 : 0 }
        continue
      }
      let rang = 1
      let meilleur = null
      let meilleurScore = -Infinity
      for (const cand of candidats) {
        const sc = scoreurs[m](cand)
        if (sc > meilleurScore) { meilleurScore = sc; meilleur = cand }
        if (sc > scoreVrai[m] + 1e-12) rang++
      }
      const setVrai = new Set(vrai)
      const hits = meilleur.filter((s) => setVrai.has(s)).length
      const exactOrd = meilleur[0] === vrai[0] && meilleur[1] === vrai[1] && meilleur[2] === vrai[2]
      o.rangSum += rang
      o.exact += exactOrd ? 1 : 0
      o.ge2 += hits >= 2 ? 1 : 0
      if (m === 'REL') {
        o.pair12exact += meilleur[0] === vrai[0] && meilleur[1] === vrai[1] ? 1 : 0
        o.pair12set += meilleur.includes(vrai[0]) && meilleur.includes(vrai[1]) ? 1 : 0
      }
      if (od) {
        od.n++; od.rangSum += rang; od.exact += exactOrd ? 1 : 0; od.ge2 += hits >= 2 ? 1 : 0
        if (m === 'REL') { od.pair12exact += meilleur[0] === vrai[0] && meilleur[1] === vrai[1] ? 1 : 0; od.pair12set += meilleur.includes(vrai[0]) && meilleur.includes(vrai[1]) ? 1 : 0 }
      }
    }
    i++
    if (i % 100 === 0) process.stdout.write(`  ... ${i}\r`)
  }

  mettreAJour(pool, podiumSlots, toutesSlots)
  ajouterTop5(pool, top5Slots)
  if (cle !== 'TOUS') {
    mettreAJour(poolTous, podiumSlots, toutesSlots)
    ajouterTop5(poolTous, top5Slots)
  }
}
process.stdout.write(' '.repeat(30) + '\r')

const pct = (x, n) => (n ? ((100 * x) / n).toFixed(1) + ' %' : '—')
const t = (h) => h.padStart(10)
console.log(`\nEXP RELATIONS · ${res.MARG.n} courses cibles (hors échantillon, base strictement antérieure)\n`)
console.log(`${'méthode'.padEnd(22)} ${t('rang réel')} ${t('exact ord.')} ${t('≥2 podium')} ${t('pair12 exact')} ${t('pair12 ens.')}`)
for (const m of METHODES) {
  const o = res[m]
  const rangTxt = m === 'ACTUEL' ? '—' : (o.n ? (o.rangSum / o.n).toFixed(1) : '—')
  console.log(`${m.padEnd(22)} ${String(rangTxt).padStart(10)} ${pct(o.exact, o.n).padStart(10)} ${pct(o.ge2, o.n).padStart(10)} ${(m === 'REL' ? pct(o.pair12exact, o.n) : '—').padStart(10)} ${(m === 'REL' ? pct(o.pair12set, o.n) : '—').padStart(10)}`)
}
for (const g of ['ATTELÉ', 'PLAT', 'OBSTACLE']) {
  console.log(`\n${g} :`)
  for (const m of METHODES) {
    const o = resDisc[g][m]
    if (!o.n) continue
    const rangTxt = m === 'ACTUEL' ? '—' : (o.rangSum / o.n).toFixed(1)
    console.log(`  ${m.padEnd(20)} n=${o.n} · rang ${rangTxt} · exact ${pct(o.exact, o.n)} · ≥2 ${pct(o.ge2, o.n)}`)
  }
}
console.log('\n(rang = مرتبة الثلاثي الحقيقي بين كل الثلاثيات المرتبة لخانات اليوم — أصغر أفضل؛ عشوائي بين ~3000)')
