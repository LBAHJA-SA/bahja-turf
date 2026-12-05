/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/GENERATEUR/archive-stats.js — إحصائيات الأرشيف للمولّد
 *  نفس طريقة صفحة الكوينتي (computeStats) لكن معزولة عنها.
 *  كل سباق يعطي : تكرار فائز · تكرار قيّوم غير مرتبتين · ثلاثيات · رباعيات.
 *  تُجمع التكرارات عبر الأرشيف المجمّع (كل التخصصات معًا — كما في /quinte).
 * ════════════════════════════════════════════════════════════════════════ */
import { attributionSlots, estCourseAutostart } from './moteur.js'
import { normDiscipline } from './synthese.js'

const cleNonOrdre = (slots) => slots.slice().sort((a, b) => a - b).join('-')

/** هل يدخل هذا السباق المحفوظ في تخصص معيّن ؟
 *  TOUS = كل التخصصات · AUTOSTART = فقط سباقات Attelé بانطلاق Autostart (حسب departs.json). */
export function passeDiscipline(e, discipline, courses) {
  if (!discipline || discipline === 'TOUS') return true
  if (discipline === 'AUTOSTART') return estCourseAutostart(e, courses || {})
  return normDiscipline(e.discipline) === discipline
}

export function statsDepuisArchive(db, discipline, courses) {
  const win = {}      // slot → عدد حالات الفوز (المركز 1)
  const couple = {}   // "P1-P2" (مرتّب) → تكرار
  const trio = {}     // "P1-P2-P3" (مرتّب) → تكرار
  const quarte = {}   // "P1-P2-P3-P4" (مرتّب) → تكرار
  const quinte = {}   // مرتّبة بترتيب الوصول (للعرض)
  /* ⭐ بترتيب الوصول الحقيقي: pl = [الفائز، الثاني، الثالث…] كما وصلت — لا فرز أبجدي.
   *   المفتاح = التسلسل كما وصل ("P5-P1-P14"). هذا هو الأساس إيمـان المالك. */
  const ordre2 = {}   // "P5-P1" (بترتيب الوصول) → تكرار
  const ordre3 = {}   // "P5-P1-P14" (بترتيب الوصول) → تكرار
  const ordre4 = {}   // "P5-P1-P14-P3" (بترتيب الوصول) → تكرار
  const ordre5 = {}   // "P5-P1-P14-P3-P11" (بترتيب الوصول) → تكرار
  const f1 = {}       // slot → عدد حالات الفوز (عينة ظهوره في المركز 1)
  const f2 = {}       // slot → عدد المرات ضمن المركزين الأولين (top-2)
  const f3 = {}       // slot → عدد المرات ضمن الثلاثة الأوائل (top-3)
  const f4 = {}       // slot → عدد المرات ضمن الأربعة الأوائل (top-4) — يُستخدم لمقعد الـ 4e في الـ QUINTE+

  for (const [, e] of Object.entries(db || {})) {
    if (discipline !== 'TOUS' && !passeDiscipline(e, discipline, courses)) continue
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    const slotDe = attributionSlots(e.synthese, e.runners)
    const pl = e.arrivee.slice(0, 5).map((n) => slotDe[n]).filter((s) => s != null)
    if (pl.length < 5) continue

    win[pl[0]] = (win[pl[0]] || 0) + 1
    f1[pl[0]] = (f1[pl[0]] || 0) + 1
    for (const s2 of pl.slice(0, 2)) f2[s2] = (f2[s2] || 0) + 1
    for (const s3 of pl.slice(0, 3)) f3[s3] = (f3[s3] || 0) + 1
    for (const s4 of pl.slice(0, 4)) f4[s4] = (f4[s4] || 0) + 1

    const c2 = cleNonOrdre([pl[0], pl[1]])
    couple[c2] = (couple[c2] || 0) + 1
    const c3 = cleNonOrdre(pl.slice(0, 3))
    trio[c3] = (trio[c3] || 0) + 1
    const c4 = cleNonOrdre(pl.slice(0, 4))
    quarte[c4] = (quarte[c4] || 0) + 1
    quinte[pl.join('-')] = (quinte[pl.join('-')] || 0) + 1

    /* ⭐ بترتيب الوصول الحقيقي — لا فرز. */
    const o2 = [pl[0], pl[1]].join('-')
    ordre2[o2] = (ordre2[o2] || 0) + 1
    const o3 = pl.slice(0, 3).join('-')
    ordre3[o3] = (ordre3[o3] || 0) + 1
    const o4 = pl.slice(0, 4).join('-')
    ordre4[o4] = (ordre4[o4] || 0) + 1
    const o5 = pl.slice(0, 5).join('-')
    ordre5[o5] = (ordre5[o5] || 0) + 1
  }
  return { win, couple, trio, quarte, quinte, f1, f2, f3, f4, ordre2, ordre3, ordre4, ordre5 }
}

/** تكرار تركيبة معيّنة — سواء كانت مرتّبة أم لا (كل الرهانات غير مرتبة). */
export function comptage(stats, recours, choisis, candidate) {
  const all = [...choisis, candidate]
  const key = cleNonOrdre(all)
  return (stats[recours] && stats[recours][key]) || 0
}

/* ⭐ العدّ بترتيب الوصول: المفتاح = التسلسل كما وصل (الفائز أولًا، ثم الثاني…).
 *   choisis = الخانات المختارة في ترتيب الوصول (الأول = الفائز) ≠ فرز.
 *   الأوزان α/β/γ تُسند للمراكز، لذا تبقى كما هي — يتغيّر فقط العدّ الأساسي. */
const ORDS = { couple: 'ordre2', trio: 'ordre3', quarte: 'ordre4', quinte: 'ordre5' }
export function comptageOrdre(stats, recours, choisis, candidate) {
  const table = stats[ORDS[recours]] || {}
  return table[[...choisis, candidate].join('-')] || 0
}
