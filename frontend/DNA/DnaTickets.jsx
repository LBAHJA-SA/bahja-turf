/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/DNA/DnaTickets.jsx — 📜 BILLETS DU JOUR + ARRIVÉES
 *
 *  Route affichée : /dna-tickets — lit public/data/dna.json (JSONL),
 *  affiche chaque réunion du jour, chaque course, le billet couplé+trio
 *  produit par le moteur, et l'arrivée dès qu'elle est connue.
 *  UI en français (le bouton de traduction traduit automatiquement en arabe).
 * ══════════════════════════════════════════════════════════════════════════ */
import { useEffect, useState, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import Entete from '../../src/Entete.jsx'
import { Trophy, RefreshCw, Clock, Ticket, ChevronLeft } from 'lucide-react'
import DnaQuinteCompare from './DnaQuinteCompare.jsx'

/* ⭐ 18/11/2026 — TOUT EN GMT — cohérence avec /dna (demande de l'utilisateur).
 *   On convertit l'heure locale du meeting vers UTC selon le pays, puis on
 *   affiche GMT. Sans millisecondes magiques. */
const TZ_BY_PAYS = {
  FR: 'Europe/Paris', BE: 'Europe/Paris', DE: 'Europe/Berlin', ES: 'Europe/Madrid',
  IT: 'Europe/Rome', NL: 'Europe/Amsterdam', CH: 'Europe/Zurich', AT: 'Europe/Vienna',
  DK: 'Europe/Copenhagen', SE: 'Europe/Stockholm', GB: 'Europe/London', IE: 'Europe/Dublin',
  PT: 'Europe/Lisbon', PL: 'Europe/Warsaw', CZ: 'Europe/Prague', HU: 'Europe/Budapest',
  MA: 'Africa/Casablanca', HK: 'Asia/Hong_Kong', AR: 'America/Argentina/Buenos_Aires',
  CL: 'America/Santiago', BR: 'America/Sao_Paulo', UY: 'America/Montevideo',
  AU: 'Australia/Sydney', NZ: 'Pacific/Auckland', US: 'America/New_York',
}
const localVersMs = (date, heure, pays) => {
  if (!heure || !date) return null
  const m = /(\d{1,2})\s*[:hH]\s*(\d{2})/.exec(String(heure))
  if (!m) return null
  const [a, mo, j] = String(date).split('-').map(Number)
  const tz = TZ_BY_PAYS[String(pays || '').toUpperCase()] || 'Europe/Paris'
  const naif = Date.UTC(a, mo - 1, j, +m[1], +m[2])
  const dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const decalage = (ms) => {
    const p = Object.fromEntries(dtf.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - ms
  }
  let ms = naif - decalage(naif)
  ms = naif - decalage(ms)
  return ms
}
const GMT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hour12: false })
const fmtHeure = (h, date, pays) => {
  if (!h) return '—'
  const ms = date ? localVersMs(date, h, pays) : null
  return ms ? GMT.format(ms) : String(h)
}

export default function DnaTickets() {
  const navigate = useNavigate()
  const location = useLocation()
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState(null)
  const [filtreQ, setFiltreQ] = useState('')
  const [charger, setCharger] = useState(0)
  /* ⭐ 30/11/2026 — DEUX ONGLETS : tous les billets · Quintés FR vs arrivée. */
  const [onglet, setOnglet] = useState(() => new URLSearchParams(location.search).get('onglet') === 'quinte' ? 'quinte' : 'tous')

  useEffect(() => {
    const ac = new AbortController()
    setLoading(true)
    fetch('/data/dna.json', { signal: ac.signal, cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status)
        const texte = await r.text()
        const lignes = texte.split(/\r?\n/).filter(Boolean)
          .map((l) => { try { return JSON.parse(l) } catch { return null } })
          .filter(Boolean)
        lignes.sort((a, b) =>
          String(a.meeting?.hippodrome || '').localeCompare(String(b.meeting?.hippodrome || '')) ||
          (Number(a.race?.cnum) || 0) - (Number(b.race?.cnum) || 0)
        )
        setTickets(lignes)
      })
      .catch((e) => { if (e.name !== 'AbortError') setErr(e.message) })
      .finally(() => setLoading(false))
    return () => ac.abort()
  }, [charger])

  const parMeeting = useMemo(() => {
    const m = new Map()
    for (const r of tickets) {
      const cle = [r.meeting?.hippodrome || '?', r.meeting?.country || ''].join('|')
      if (!m.has(cle)) m.set(cle, { hippodrome: r.meeting?.hippodrome, country: r.meeting?.country, races: [] })
      m.get(cle).races.push(r)
    }
    return [...m.values()]
  }, [tickets])

  const filtres = filtreQ.trim()
    ? parMeeting
      .map((m) => ({ ...m, races: m.races.filter((r) => `${m.hippodrome || ''} ${r.race?.nom || ''} ${r.race?.discipline || ''}`.toLowerCase().includes(filtreQ.trim().toLowerCase())) }))
      .filter((m) => m.races.length)
    : parMeeting

  const racesJouees = tickets.filter((r) => r.arrivee && r.arrivee.length).length
  const racesTotal = tickets.length
  const avecMoteur = tickets.filter((r) => r.moteur).length
  const exacteCouple = tickets.filter((r) => (r.bilan?.couple?.top2 || 0) >= 2).length
  const exacteTrio = tickets.filter((r) => (r.bilan?.trio?.top3 || 0) >= 3).length
  const ticketCouple = tickets.filter((r) => r.bilan?.couple_ticket?.hit).length
  const ticketTrio = tickets.filter((r) => r.bilan?.trio_ticket?.hit).length

  return (
    <div style={{ minHeight: '100vh', background: '#0b1220', color: '#e6edf7', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <Entete page="dna" />
      <main style={{ maxWidth: 1180, margin: '0 auto', padding: '12px 6px' }}>
        <button
          onClick={() => navigate('/dna')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid rgba(34,211,238,.4)', color: '#67e8f9', background: 'rgba(34,211,238,.07)', cursor: 'pointer', fontSize: '0.78rem', marginBottom: 10 }}
        >
          <ChevronLeft size={14} /> Retour DNA
        </button>

        <header style={{ borderRadius: 14, border: '1px solid rgba(74,222,128,.35)', background: 'linear-gradient(160deg, rgba(74,222,128,.09), rgba(34,211,238,.05))', padding: '12px 14px', marginBottom: 12 }}>
          <h1 style={{ margin: 0, fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: 8, color: '#4ade80' }}>
            <Ticket size={22} /> BILLETS DU JOUR — RACE DNA ENGINE
          </h1>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted, #94a3b8)', marginTop: 4, lineHeight: 1.6 }}>
            Billets couplé + trio pour chaque course du jour — 9 réunions françaises + 7 réunions du marché marocain.
            {racesJouees > 0 && <b style={{ color: '#4ade80' }}> · Terminées : {racesJouees} / {racesTotal}</b>}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <Chip label={`${racesTotal} courses`} accent="#4ade80" />
            <Chip label={`${avecMoteur} billets`} accent="#22d3ee" />
            {racesJouees > 0 && <>
              <Chip label={`${exacteCouple}/${racesJouees} couplé`} accent="#a855f7" />
              <Chip label={`${exacteTrio}/${racesJouees} trio`} accent="#f59e0b" />
              <Chip label={`${ticketCouple}/${racesJouees} ticket couplé`} accent="#4ade80" />
              <Chip label={`${ticketTrio}/${racesJouees} ticket trio`} accent="#22d3ee" />
            </>}
            <button
              onClick={() => setCharger((x) => x + 1)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, border: '1px solid rgba(74,222,128,.4)', color: '#86efac', background: 'rgba(74,222,128,.06)', cursor: 'pointer', fontSize: '0.72rem' }}
            >
              <RefreshCw size={12} /> Actualiser
            </button>
          </div>
        </header>

        {/* ⭐ 30/11/2026 — DEUX ONGLETS : billets du jour · Quintés FR vs arrivée */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
          <button
            onClick={() => setOnglet('tous')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, border: `1px solid ${onglet === 'tous' ? 'rgba(74,222,128,.55)' : 'rgba(255,255,255,.10)'}`, color: onglet === 'tous' ? '#86efac' : '#94a3b8', background: onglet === 'tous' ? 'rgba(74,222,128,.10)' : 'rgba(255,255,255,.02)', cursor: 'pointer', fontSize: '0.76rem', fontWeight: onglet === 'tous' ? 800 : 500 }}
          >
            <Ticket size={13} /> Tous les billets
          </button>
          <button
            onClick={() => setOnglet('quinte')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, border: `1px solid ${onglet === 'quinte' ? 'rgba(248,113,113,.55)' : 'rgba(255,255,255,.10)'}`, color: onglet === 'quinte' ? '#fca5a5' : '#94a3b8', background: onglet === 'quinte' ? 'rgba(248,113,113,.10)' : 'rgba(255,255,255,.02)', cursor: 'pointer', fontSize: '0.76rem', fontWeight: onglet === 'quinte' ? 800 : 500 }}
          >
            <Trophy size={13} /> Quintés FR · analyse vs arrivée
          </button>
        </div>

        {onglet === 'tous' && (
        <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <label htmlFor="filtre" style={{ fontSize: '0.72rem', color: '#94a3b8' }}>🔍</label>
          <input
            id="filtre"
            type="text"
            value={filtreQ}
            onChange={(e) => setFiltreQ(e.target.value)}
            placeholder="Filtrer par hippodrome / course / discipline…"
            style={{ flex: 1, padding: '7px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,.10)', background: 'rgba(255,255,255,.04)', color: '#e6edf7', fontSize: '0.8rem', outline: 'none' }}
          />
        </div>

        {loading && <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Chargement de l’archive…</p>}
        {err && <p style={{ color: '#fca5a5', fontSize: '0.85rem' }}>⚠ {err}</p>}
        {!loading && !err && filtres.length === 0 && <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Aucune course ne correspond.</p>}

        {filtres.map((m, mi) => (
          <section key={mi} style={{ marginBottom: 10, border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, overflow: 'hidden', background: 'rgba(255,255,255,.02)' }}>
            <header style={{ padding: '8px 12px', background: 'rgba(34,211,238,.06)', borderBottom: '1px solid rgba(255,255,255,.08)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <b style={{ fontSize: '0.82rem', color: '#67e8f9' }}>{m.hippodrome}</b>
              {m.country && <span style={{ fontSize: '0.66rem', padding: '1px 7px', borderRadius: 4, background: 'rgba(56,189,248,.15)', color: '#7dd3fc', fontWeight: 700 }}>{m.country}</span>}
              <span style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{m.races.length} course{m.races.length > 1 ? 's' : ''}</span>
            </header>
            <div style={{ padding: 10 }}>
              {m.races.map((r, i) => (
                <CourseCard key={i} r={r} />
              ))}
            </div>
          </section>
        ))}
        </>
        )}

        {onglet === 'quinte' && <DnaQuinteCompare />}
      </main>
    </div>
  )
}

function Chip({ label, accent }) {
  return <span style={{ fontSize: '0.7rem', padding: '3px 10px', borderRadius: 999, border: `1px solid ${accent}66`, color: accent, background: `${accent}14`, fontWeight: 700 }}>{label}</span>
}

function CourseCard({ r }) {
  const moteur = r.moteur
  const arrivee = (r.arrivee || r.resultats || []).filter(Boolean)
  const aJoue = arrivee.length >= 1
  const cheval = (num) => r.participants?.find((p) => Number(p.num) === Number(num))

  return (
    <div style={{ border: '1px solid rgba(255,255,255,.07)', borderRadius: 10, padding: 8, marginBottom: 6, background: aJoue ? 'rgba(74,222,128,.04)' : 'rgba(255,255,255,.02)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, marginBottom: 5 }}>
        <b style={{ fontSize: '0.76rem', color: '#e6edf7' }}>C{r.race?.cnum}</b>
        <span style={{ fontSize: '0.66rem', color: '#67e8f9', fontFamily: 'ui-monospace, monospace', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
          <Clock size={10} /> {fmtHeure(r.race?.heure, r.date, r.meeting?.country)}
        </span>
        <span style={{ fontSize: '0.66rem', color: '#94a3b8' }}>{r.race?.discipline || '—'}{r.race?.distance ? ` · ${r.race.distance} m` : ''}</span>
        {r.race?.nom && <span style={{ fontSize: '0.66rem', color: '#c4b5fd', fontStyle: 'italic' }}>{r.race.nom}</span>}
        {r.race?.quinte && <span style={{ fontSize: '0.62rem', padding: '1px 6px', borderRadius: 3, background: '#ef4444', color: '#fff', fontWeight: 900 }}>Q+</span>}
        <span style={{ fontSize: '0.66rem', color: '#64748b', marginLeft: 'auto' }}>{r.race?.nbPartants || r.participants?.length || '?'} partants</span>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 5 }}>
        {moteur?.couple_best ? (
          <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: '0.7rem', padding: '3px 7px', borderRadius: 6, background: 'rgba(236,72,153,.10)', border: '1px solid rgba(236,72,153,.35)' }}>
            <b style={{ color: '#ec4899' }}>Couple</b>
            <span style={{ color: '#fbcfe8' }}>{moteur.couple_best.nums?.map((n) => cheval(n)?.horse || ('#' + n)).join(' · ')}</span>
          </span>
        ) : <span style={{ fontSize: '0.66rem', color: '#64748b' }}>Couple — en attente de cote</span>}
        {moteur?.trio_best ? (
          <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: '0.7rem', padding: '3px 7px', borderRadius: 6, background: 'rgba(234,179,8,.10)', border: '1px solid rgba(234,179,8,.35)' }}>
            <b style={{ color: '#eab308' }}>Trio</b>
            <span style={{ color: '#fef08a' }}>{moteur.trio_best.nums?.map((n) => cheval(n)?.horse || ('#' + n)).join(' · ')}</span>
          </span>
        ) : <span style={{ fontSize: '0.66rem', color: '#64748b' }}>Trio — en attente de cote</span>}
        {moteur?.core5?.length ? (
          <span style={{ fontSize: '0.66rem', color: '#94a3b8' }}>La colonne : {moteur.core5.join(' · ')}</span>
        ) : null}
        {aJoue && (
          <span style={{ marginLeft: 'auto', fontSize: '0.66rem', padding: '2px 8px', borderRadius: 4, background: 'rgba(74,222,128,.12)', border: '1px solid rgba(74,222,128,.35)', color: '#4ade80', fontWeight: 800 }}>
            Arrivée : {arrivee.join(' · ')}
          </span>
        )}
      </div>

      <details style={{ fontSize: '0.65rem', color: '#cbd5e1' }}>
        <summary style={{ cursor: 'pointer', color: '#67e8f9', marginBottom: 4 }}>▸ Partants · {r.participants?.length || 0}</summary>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, paddingBottom: 2 }}>
          {[...(r.participants || [])].sort((a, b) => (a.cote || 99) - (b.cote || 99)).map((p) => (
            <span key={p.num} style={{ padding: '1px 4px', borderRadius: 4, background: 'rgba(255,255,255,.03)', border: '1px solid rgba(255,255,255,.06)' }} title={`${p.jockey || ''} · ${p.entraineur || ''}`}>
              <b style={{ color: '#4ade80' }}>{p.num}</b> {String(p.horse || '').slice(0, 24)}{p.cote ? <b style={{ color: '#7dd3fc' }}> {p.cote}</b> : null}
            </span>
          ))}
        </div>
      </details>

      {moteur?.couple_ticket?.pairs?.length ? (
        <details style={{ fontSize: '0.65rem', color: '#cbd5e1', marginBottom: 2 }}>
          <summary style={{ cursor: 'pointer', color: '#f9a8d4' }}>
            ▸ Ticket optimal · {moteur.couple_ticket.pairs.length} couples
            {moteur.couple_ticket.probability != null ? ` · P ${Math.round(100 * moteur.couple_ticket.probability)}%` : ''}
            {r.bilan?.couple_ticket ? (r.bilan.couple_ticket.hit ? ' · ✓ DANS LE TICKET' : ' · ✗') : ''}
          </summary>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '3px 0' }}>
            {moteur.couple_ticket.pairs.map((p, i) => {
              const ok = r.bilan?.couple_ticket?.index === i
              return (
                <span key={i} style={{ padding: '1px 5px', borderRadius: 4, border: '1px solid ' + (ok ? 'rgba(74,222,128,.5)' : 'rgba(255,255,255,.07)'), background: ok ? 'rgba(74,222,128,.16)' : 'rgba(255,255,255,.03)', color: ok ? '#4ade80' : '#fbcfe8' }}>
                  {p.map((n) => cheval(n)?.horse || ('#' + n)).join(' · ')}
                </span>
              )
            })}
          </div>
        </details>
      ) : null}
      {moteur?.trio_ticket?.trios?.length ? (
        <details style={{ fontSize: '0.65rem', color: '#cbd5e1' }}>
          <summary style={{ cursor: 'pointer', color: '#fcd34d' }}>
            ▸ Ticket optimal · {moteur.trio_ticket.trios.length} trios
            {moteur.trio_ticket.probability != null ? ` · P ${Math.round(100 * moteur.trio_ticket.probability)}%` : ''}
            {r.bilan?.trio_ticket ? (r.bilan.trio_ticket.hit ? ' · ✓ DANS LE TICKET' : ' · ✗') : ''}
          </summary>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '3px 0' }}>
            {moteur.trio_ticket.trios.map((t, i) => {
              const ok = r.bilan?.trio_ticket?.index === i
              return (
                <span key={i} style={{ padding: '1px 5px', borderRadius: 4, border: '1px solid ' + (ok ? 'rgba(74,222,128,.5)' : 'rgba(255,255,255,.07)'), background: ok ? 'rgba(74,222,128,.16)' : 'rgba(255,255,255,.03)', color: ok ? '#4ade80' : '#fef08a' }}>
                  {t.map((n) => cheval(n)?.horse || ('#' + n)).join(' · ')}
                </span>
              )
            })}
          </div>
        </details>
      ) : null}

      {aJoue && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 5, fontSize: '0.66rem' }}>
          <BilletStat label="Couple top2" n={r.bilan?.couple?.top2} couleur="#ec4899" max={2} />
          <BilletStat label="Couple top3" n={r.bilan?.couple?.top3} couleur="#a855f7" max={2} />
          <BilletStat label="Couple top5" n={r.bilan?.couple?.top5} couleur="#38bdf8" max={2} />
          <BilletStat label="Trio top3" n={r.bilan?.trio?.top3} couleur="#eab308" max={3} />
          <BilletStat label="Trio top5" n={r.bilan?.trio?.top5} couleur="#f59e0b" max={3} />
          {r.bilan?.couple_ticket ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 5, background: r.bilan.couple_ticket.hit ? 'rgba(74,222,128,.12)' : 'rgba(255,255,255,.03)', border: '1px solid ' + (r.bilan.couple_ticket.hit ? 'rgba(74,222,128,.35)' : 'rgba(255,255,255,.08)'), color: r.bilan.couple_ticket.hit ? '#4ade80' : '#cbd5e1' }}>
              <b style={{ color: '#f9a8d4' }}>Ticket couplé</b>
              <b style={{ fontFamily: 'ui-monospace, monospace' }}>{r.bilan.couple_ticket.hit ? '✓' : '✗'}</b>
              <span style={{ opacity: .7 }}>/{r.bilan.couple_ticket.combos}</span>
            </span>
          ) : null}
          {r.bilan?.trio_ticket ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 5, background: r.bilan.trio_ticket.hit ? 'rgba(74,222,128,.12)' : 'rgba(255,255,255,.03)', border: '1px solid ' + (r.bilan.trio_ticket.hit ? 'rgba(74,222,128,.35)' : 'rgba(255,255,255,.08)'), color: r.bilan.trio_ticket.hit ? '#4ade80' : '#cbd5e1' }}>
              <b style={{ color: '#fcd34d' }}>Ticket trio</b>
              <b style={{ fontFamily: 'ui-monospace, monospace' }}>{r.bilan.trio_ticket.hit ? '✓' : '✗'}</b>
              <span style={{ opacity: .7 }}>/{r.bilan.trio_ticket.combos}</span>
            </span>
          ) : null}
        </div>
      )}
    </div>
  )
}

function BilletStat({ label, n, couleur, max }) {
  const v = n ?? 0
  const ok = max != null && v >= max
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 5, background: ok ? 'rgba(74,222,128,.12)' : 'rgba(255,255,255,.03)', border: '1px solid ' + (ok ? 'rgba(74,222,128,.35)' : 'rgba(255,255,255,.08)'), color: ok ? '#4ade80' : '#cbd5e1' }}>
      <b style={{ color: couleur }}>{label}</b>
      <b style={{ fontFamily: 'ui-monospace, monospace' }}>{v}</b>
    </span>
  )
}
