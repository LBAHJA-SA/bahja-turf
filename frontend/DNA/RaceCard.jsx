import { useEffect, useMemo, useState } from 'react'
import { Calendar, ChevronDown, MapPin, Clock, Flag, Users, Wallet, CornerUpLeft, X, Route } from 'lucide-react'
import { RaceBetBadges } from './BetBadges.jsx'
import { countryFlag } from '../../src/lib/raceStatus.jsx'
import { fmtClockZ, fmtDate } from '../../src/lib/gmtTime.js'

/* ══════════════════════════════════════════════════════════════════════════
 * frontend/DNA/RaceCard.jsx — la carte course (refonte 01/12/2026)
 *   Forme seulement : noir / rouge / or. Aucune logique métier ici — tous
 *   les événements (choix, date, effacement) viennent de DnaCourse.jsx.
 * ══════════════════════════════════════════════════════════════════════════ */

const p2 = (n) => String(n).padStart(2, '0')
/* ⭐ 30/11/2026 — MODIFIÉE suite à la demande de l'utilisateur :
 *   « je veux que les heures des courses soient en heure GMT ».
 *   Toutes les heures de CETTE page sont donc en HEURE DE GRENOCE (GMT / UTC),
 *   comme le reste du site (GMT depuis le 18/10/2026 — cf. src/lib/gmtTime.js et
 *   la page /quinte, qui affiche « 13:15 GMT »).
 *   Plus d'heure du Maroc : plus de décalage, plus d'exception locale. On n'utilise
 *   PAS `timeZone: 'Africa/Casablanca'` : sur les postes dont la base de fuseaux
 *   est ancienne (Windows/ICU), elle est renvoyée GMT+0 en hiver — la page affichait
 *   alors l'heure UTC, soit une heure de moins que l'horloge du visiteur. On lit donc
 *   l'instant en GMT via le formateur du site.
 *   Le compte à rebours, lui, ne dépend pas du fuseau (différence d'instants). */
function compteARebours(cible, maintenant) {
  const ms = Number(cible) - Number(maintenant || Date.now())
  if (!Number.isFinite(ms) || ms <= 0) return ['00', '00', '00']
  const s = Math.floor(ms / 1000)
  return [p2(Math.floor(s / 3600)), p2(Math.floor((s % 3600) / 60)), p2(s % 60)]
}
function heureDe(ms) {
  if (!ms) return '—'
  const v = typeof ms === 'number' ? ms : Date.parse(ms)
  if (!Number.isFinite(v)) return '—'
  const s = fmtClockZ(v)
  return s || '—'
}
function plageHoraire(courses = []) {
  const hs = courses.map((c) => Number(c.time)).filter(Number.isFinite).sort((a, b) => a - b)
  if (!hs.length) return ''
  return `${heureDe(hs[0])} à ${heureDe(hs[hs.length - 1])}`
}
function aQuint(courses = []) {
  return courses.some((c) => c.quinte
    || (c.available_bet_types || c.bets || []).some?.((b) => /quinte/i.test(String(b && typeof b === 'object' ? (b.code || b.typePari || b.libelle) : b)))
    || /quinte/i.test(c.type || ''))
}
function hippoOf(m) {
  if (!m) return ''
  return typeof m.hippodrome === 'string' ? m.hippodrome
    : (m.hippodrome_full || m.hippodrome?.libelleLong || m.hippodrome?.libelleCourt || '')
}

export default function RaceCard({
  date, meetings, sel, raceData, now, err,
  onPick, onDate, onClear, onTickets, onNavigate,
}) {
  const [sheet, setSheet] = useState(false)

  /* réunion affichée : celle sélectionnée, sinon la première du jour */
  const reuActive = useMemo(() => {
    if (sel?.meeting) return sel.meeting
    return meetings[0] || null
  }, [sel, meetings])
  const courses = reuActive?.courses || []
  const course = sel?.course || courses[0] || null
  const participants = raceData?.participants || []
  const hippo = hippoOf(reuActive)
  const titre = course?.libelle || course?.prix || (sel?.meeting?.num >= 100 ? 'Course SOREC' : 'Course du jour')
  const quint = course?.quinte || aQuint(courses)
  /* ⭐ 30/11/2026 — le compte à rebours ne vise plus la course AFFICHÉE mais la
   *   PROCHAINE course de la journée, toutes réunions confondues, et il annonce
   *   son numéro (R6 · C4). Quand plus rien ne part, on retombe sur la course
   *   affichée, marquée « partie ». Aucune donnée n'est inventée : on ne lit
   *   que `meetings[].courses[].time`, déjà servis par le programme. */
  const [maintenant, setMaintenant] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const cible = useMemo(() => {
    const aVenir = []
    for (const m of meetings || []) {
      const reu = m.num >= 100 ? 'RMA' : `R${m.num}`
      for (const c of m.courses || []) {
        const ms = Number(c.time)
        if (Number.isFinite(ms) && ms > maintenant) {
          aVenir.push({ ms, reu, cnum: c.num, hippo: hippoOf(m) })
        }
      }
    }
    if (aVenir.length) {
      aVenir.sort((x, y) => x.ms - y.ms)
      return { ...aVenir[0], partie: false }
    }
    const ms = Number(course?.time)
    if (!Number.isFinite(ms)) return null
    return {
      ms,
      reu: sel ? (sel.rnum >= 100 ? 'RMA' : `R${sel.rnum}`) : '',
      cnum: sel?.cnum ?? course?.num,
      hippo,
      partie: true,
    }
  }, [meetings, maintenant, course, sel, hippo])

  const [hh, mm, ss] = compteARebours(cible?.ms, maintenant)

  const choisirReu = (m) => {
    setSheet(false)
    const premiere = (m.courses || [])[0]
    if (premiere) onPick(m, premiere)
  }

  return (
    <div className="rc">
      {/* ── l'en-tête de la course ────────────────────────────────────── */}
      <section className="rc-hero">
        <div className="rc-hero-main">
          <div className="rc-badges">
            {quint && <span className="rc-badge-q">QUINTÉ+</span>}
            <span className="rc-badge-r">{sel ? `R${sel.rnum} · C${sel.cnum}` : 'R1 · C1'}</span>
          </div>

          <div className="rc-date">
            {fmtDate(new Date(now || Date.now()).getTime())}
            <span className="rc-tz">· heure GMT</span>
          </div>

          <h1 className="rc-title">{titre}</h1>

          <div className="rc-meta">
            <span><MapPin size={13} /> {hippo || '—'}</span>
            <span><Flag size={13} /> {course?.discipline || course?.specialty || '—'}</span>
            <span><Route size={13} /> {course?.distance ? `${course.distance} m` : '—'}</span>
            <span><Users size={13} /> {course?.runners || participants.length || '—'} partants</span>
            {course?.allocation && <span><Wallet size={13} /> {course.allocation}</span>}
            {course?.corde && <span><CornerUpLeft size={13} /> {course.corde}</span>}
          </div>
        </div>

        <div className="rc-hero-side">
          <div className="rc-count">
            <span>{cible?.partie ? 'COURSE PARTIE' : 'PROCHAIN DÉPART'}</span>
            {cible && (cible.reu || cible.cnum) && (
              <div className="rc-next">
                {cible.reu && <b>{cible.reu}</b>}
                {cible.reu && cible.cnum ? <i>·</i> : null}
                {cible.cnum ? <b>C{cible.cnum}</b> : null}
              </div>
            )}
            {!cible?.partie && (
              <div className="rc-digits">
                <b>{hh}</b><i>:</i><b>{mm}</b><i>:</i><b>{ss}</b>
              </div>
            )}
          </div>
          <div className="rc-heure">
            <Clock size={13} />
            {cible?.partie ? 'Partie à' : 'Départ'} {heureDe(cible?.ms)}
            {cible?.hippo ? ` · ${cible.hippo}` : ''}
          </div>
        </div>
      </section>

      {/* ── la réunion + la date ──────────────────────────────────────── */}
      <div className="rc-toolbar">
        <button className="rc-select" onClick={() => setSheet(true)} aria-label="Choisir une réunion">
          <span><Calendar size={14} style={{ verticalAlign: '-2px', marginRight: 7 }} />{sel ? `R${sel.rnum}` : 'R1'} · {hippo || 'Réunions'}</span>
          <ChevronDown size={17} />
        </button>
        <input
          className="rc-date-input"
          type="date"
          value={date}
          onChange={(e) => onDate && onDate(e.target.value)}
          aria-label="Date"
        />
      </div>

      {/* ── les courses de la réunion ─────────────────────────────────── */}
      <div className="rc-chips">
        {courses.map((c) => {
          const actif = sel?.cnum === c.num || (!sel && c === courses[0])
          return (
            <button key={c.num} className={'rc-chip' + (actif ? ' actif' : '')} onClick={() => onPick(reuActive, c)}>
              <b>C{c.num}</b>
              <small>{heureDe(c.time)}</small>
              {(c.available_bet_types || []).some?.((b) => String(b).includes('quinte')) && <i>Q+</i>}
            </button>
          )
        })}
      </div>

      <div className="rc-bets"><RaceBetBadges race={course || {}} /></div>

      {/* ── les partants ──────────────────────────────────────────────── */}
      <div className="rc-list-hd">
        <span>PARTANTS</span>
        <b>{participants.length || course?.runners || 0}</b>
      </div>

      <div className="rc-runners">
        {participants.map((p) => (
          <div className="rc-runner" key={p.num}>
            <div className="rc-silk">{p.num}</div>
            <div className="rc-runner-corps">
              <div className="rc-runner-ligne">
                <b className="rc-nom">{p.horse}</b>
                {p.cote != null && (
                  <span className="rc-cote">{p.cote}{p.coteOuverture ? <i> ouv.</i> : null}</span>
                )}
              </div>
              <div className="rc-runner-meta">
                {p.jockey && <span>Jockey <b>{p.jockey}</b></span>}
                {p.entraineur && <span>Ent. <b>{p.entraineur}</b></span>}
                {p.age != null && <span>{p.age} ans</span>}
              </div>
            </div>
          </div>
        ))}
      </div>

      {err && <div className="rc-erreur">{err}</div>}

      {/* ── la feuille « Les réunions du jour » ───────────────────────── */}
      {sheet && (
        <div className="rc-sheet-fond" onClick={() => setSheet(false)}>
          <div className="rc-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="rc-sheet-titre">
              <b>Les réunions du jour</b>
              <button onClick={() => setSheet(false)} aria-label="Fermer"><X size={17} /></button>
            </div>
            <div className="rc-sheet-liste">
              {meetings.map((m) => (
                <button
                  key={`${m.num}-${hippoOf(m)}`}
                  className={'rc-sheet-reu' + (reuActive?.num === m.num ? ' actif' : '')}
                  onClick={() => choisirReu(m)}
                >
                  <span className="rc-sheet-num">R{m.num >= 100 ? 'MA' : m.num}</span>
                  <span className="rc-sheet-info">
                    <b>{countryFlag(m.country)}{hippoOf(m)}</b>
                    <small>{(m.courses || []).length} courses · {plageHoraire(m.courses)}</small>
                  </span>
                  {aQuint(m.courses || []) && <span className="rc-badge-q">Quinté+</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
