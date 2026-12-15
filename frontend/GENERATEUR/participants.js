/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/GENERATEUR/participants.js — نفس مهمة `chargerCourseCC` لكن
 *  لا يستورد من src/lib/quinte.js — مستقل بذاته داخل هذا المجلد.
 *
 *  كان لا بد منه بدلاً من الاعتماد على الأرشيف : الأرشيف لا يحتوي
 *  المتباريين يوم السباق نفسه (يُضافون فقط بعد الانتهاء).
 * ════════════════════════════════════════════════════════════════════════ */

const CC = 'https://pro.casacourses.com'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'

const norm = (s) => String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]+/g, '')
const MA = new Set(['KHEMISSET', 'CASABLANCA', 'MARRAKECH', 'MEKNES', 'RABAT', 'ELJADIDA', 'SETTAT', 'KHOURIBGA', 'BENGUERIR', 'SAFI', 'KENITRA', 'FES', 'OUJDA', 'TANGER', 'AGADIR'])
const isMarocain = (m) => MA.has(norm((m && m.track) || ''))

async function ccJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json,*/*' } })
  if (!r.ok) throw new Error(`casacourses HTTP ${r.status}`)
  return r.json()
}

/** PMU : la course qui porte le pari QUINTE_PLUS EST le Quinté (France uniquement) */
async function pmuQuinte(date) {
  const parts = String(date || '').split('-')
  if (parts.length !== 3) return null
  const jjmm = `${parts[2]}${parts[1]}${parts[0]}`
  try {
    const r = await fetch('/api/pmu/rest/client/61/programme/' + jjmm)
    if (!r.ok) return null
    const j = await r.json()
    for (const re of (j && j.programme && j.programme.reunions) || []) {
      const p = (re.pays && (re.pays.code || re.pays.libelle)) || ''
      if (!/^FR/i.test(String(p))) continue
      for (const c of re.courses || []) {
        const paris = (c.paris || []).map((x) => x.codePari || x.typePari || '')
        if (paris.includes('QUINTE_PLUS') || paris.includes('QUINTE')) {
          return {
            r: Number(re.numOfficiel) || 0,
            c: Number(c.numOrdre) || 0,
            hippo: (re.hippodrome && (re.hippodrome.libelleCourt || re.hippodrome.libelle)) || '',
          }
        }
      }
    }
  } catch { return null }
  return null
}

/**
 * يُرجع { runners: number[] } — المتباريين الـ18 بما فيها الغائبين عن الصحافة.
 * الترتيب: ① PMU يحدد السباق → محدد بلا شك · ② تغطية السانس (غير المباشر) للأيام المارَّة.
 */
export async function chargerParticipants(date, synthese = []) {
  try {
    const ms = await ccJSON(`${CC}/api/programme?date=${date}`)
    const meetings = ms.meetings || []
    if (!meetings.length) return null

    /* ① PMU prime — بعد السباق المباشر، متباريوه لا يزالون موجودين في PMU */
    const pmu = await pmuQuinte(date)
    let target = null
    if (pmu) {
      const cible = norm(pmu.hippo)
      outer: for (const m of meetings) {
        for (const r of m.races || []) {
          const parPMU = Number(r.pmu_reunion) === pmu.r && Number(r.pmu_course) === pmu.c
          const parCode = String(m.reunion_code || '') === 'R' + pmu.r && String(r.code || '') === 'C' + pmu.c
          if (parPMU || parCode) {
            /* المطابقة بالجزيرة تحديدًا (لتفادي أن يختار مريكة الاجتماعين) */
            const hippo = norm((m && m.track) || '')
            const hippoHit = !cible || !hippo || hippo === cible || hippo.includes(cible) || cible.includes(hippo)
            if (hippoHit || parPMU || parCode) { target = { m, r }; break outer }
          }
        }
      }
    }
    /* ② ربط احتياطي — هُوية السباق أولاً لا التغطية (تدقيق 15/12/2026).
     * قبلاً: أي تغطية > 0 كانت تكفي وأول سباق عند التعادل يفوز، مع إعادة
     * إحداثيات PMU الأصلية مهما كان السباق المختار — خطر دمج مشاركين من
     * سباق وأسعار من آخر. الآن:
     *   · سباقات Quinté الفرنسية (sorec_quinte) وحدها مرشحة؛
     *   · وحيد منها → هو الهدف بلا حاجة للتغطية؛
     *   · متعدد → مسابقة تغطية بتفاصيل السباقات: فوز وحيد صارم وعتبة
     *     ≥ نصف أرقام السانس، وإلا لا هدف (يرجع للأرشيف)؛
     *   · لا Quinté واحد → لا تخمين. */
    let confirme = !!target
    if (!target) {
      const quintes = []
      for (const m of meetings) {
        if (isMarocain(m)) continue
        const country = String(m.country || '').toUpperCase()
        if (country && country !== 'FR') continue
        ;(m.races || []).forEach((r, idx) => {
          if ((r.available_bet_types || []).includes('sorec_quinte')) quintes.push({ m, r, idx })
        })
      }
      if (quintes.length === 1) {
        target = quintes[0]
      } else if (quintes.length > 1 && synthese.length) {
        const synSet = new Set(synthese.filter(Number.isFinite))
        const scores = []
        for (const cand of quintes) {
          try {
            const det = await ccJSON(`${CC}/api/race/${cand.r.id}?date=${date}`)
            const numsRace = new Set((det.runners || []).map((x) => Number(x.number)).filter((n) => Number.isFinite(n) && n > 0))
            const cover = [...synSet].filter((n) => numsRace.has(Number(n))).length
            scores.push({ ...cand, cover })
          } catch { /* تجاهل هذا المرشح */ }
        }
        scores.sort((a, b) => b.cover - a.cover)
        const seuil = Math.ceil(synSet.size / 2)
        if (scores.length && scores[0].cover >= seuil && (scores.length === 1 || scores[0].cover > scores[1].cover)) {
          target = scores[0]
        }
      }
    }
    if (!target) return null
    const d = await ccJSON(`${CC}/api/race/${target.r.id}?date=${date}`)
    const runners = (d.runners || [])
      .map((x) => Number(x.number))
      .filter((n) => Number.isFinite(n) && n > 0)
    /* المستبعدون (مرفوعة الصفة) لا يُحسبون */
    const exclus = (d.runners || [])
      .filter((x) => x.status === false)
      .map((x) => Number(x.number))
      .filter((n) => Number.isFinite(n) && n > 0)
    /* هوية السباق المختار فعلياً (تدقيق 15/12): إحداثيات السباق الذي
     * أخذنا مشاركينه — لا إحداثيات PMU الأصلية إذا اختلف السباقان، حتى
     * لا تُجلب كوطات Equidia لسباق على مشاركي سباق آخر. */
    let pmuChoisi = null
    if (confirme && pmu) {
      pmuChoisi = { ...pmu, confirme: true }
    } else {
      const rCh = Number(target.r.pmu_reunion) || parseInt(String(target.m.reunion_code || '').replace(/\D/g, ''), 10) || 0
      const cCh = Number(target.r.pmu_course) || parseInt(String(target.r.code || '').replace(/\D/g, ''), 10) || ((target.idx ?? 0) + 1)
      if (rCh && cCh) {
        pmuChoisi = {
          r: rCh, c: cCh,
          hippo: (target.m.track && (target.m.track.name || target.m.track)) || '',
          confirme: false,
        }
      }
    }
    return { runners, exclus, pmu: pmuChoisi }
  } catch {
    return null
  }
}

/* ============================================================ LE MARCHÉ ===
 * 13/12/2026 — les cotes Equidia du jour, pour que la BASE 1 choisisse ses
 * chevaux au marché (fusion cote+pool) et plus seulement dans les patterns.
 *
 * Même source que la page Quinté (`src/lib/quinte.js::fetchCotes`) et même
 * proxy Vite (`/api/eq` → equidia.fr), mais SANS import : cette page reste
 * autonome (règle du 13/11/2026). Equidia colle tout l'état du marché dans
 * <script id="serverApp-state"> ; la clé utile est
 * `courses/{date}/R{r}/C{c}/pari_simple` → `rapp_evol` = la cote.
 *
 * Renvoie { num: { cote, ouverture, tendance, favori } } ou null.
 * ======================================================================= */
export async function chargerCotes(date, r, c) {
  if (!date || !r || !c) return null
  try {
    const rep = await fetch(`/api/eq/courses/${date}/R${r}/C${c}`, { headers: { Accept: 'text/html' } })
    if (!rep.ok) return null
    const html = await rep.text()
    const m = String(html).match(/<script id="serverApp-state" type="application\/json">([\s\S]*?)<\/script>/)
    if (!m) return null
    const txt = m[1]
      .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    let etat
    try { etat = JSON.parse(txt) } catch { return null }
    const brut = etat[`courses/${date}/R${r}/C${c}/pari_simple`] || []
    /* ⭐ 15/12/2026 — تحليل الأسعار بصرامة (تدقيق خارجي): فاصلة عشرية
     * (« 3,5 ») تُحوَّل قبل Number()، والأسعار المقبولة > 1 فقط (لا
     * صفرية ولا وهمية)، وأول ظهور لكل رقم يفوز عند التكرار. */
    const parseCote = (v) => {
      const n = Number(String(v ?? '').replace(',', '.'))
      return Number.isFinite(n) ? n : null
    }
    const out = {}
    for (const x of brut) {
      const num = Number(x.num_partant)
      const cote = parseCote(x.rapp_evol)
      if (!Number.isFinite(num) || cote == null || cote <= 1 || out[num]) continue
      const ouv = parseCote(x.rapp_ref)
      out[num] = { cote, ouverture: ouv != null && ouv > 1 ? ouv : null, tendance: x.tendance_signe || '=', favori: !!x.favori }
    }
    return Object.keys(out).length ? out : null
  } catch {
    return null
  }
}
