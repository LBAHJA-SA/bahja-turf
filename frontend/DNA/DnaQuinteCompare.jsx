/* ══════════════════════════════════════════════════════════════════════════
 *  frontend/DNA/DnaQuinteCompare.jsx — QUINTÉ FR · ANALYSE vs ARRIVÉE
 *
 *  Lit public/data/dna-quinte.json (artefact écrit par tools/dna-quinte.mjs).
 *  Chaque ligne = une analyse DNA réellement produite pour un Quinté français,
 *  confrontée à l'arrivée réelle (SOREC / finishorder) et au marché seul.
 *  Objectif : rendre VISIBLES les mauvais choix du moteur.
 * ══════════════════════════════════════════════════════════════════════════ */
import { useEffect, useMemo, useState } from 'react'
import { Trophy, Target, AlertTriangle, RefreshCw, Search, ChevronDown } from 'lucide-react'

const VERDICT = {
  BON: { c: '#4ade80', bg: 'rgba(74,222,128,.12)', bd: 'rgba(74,222,128,.35)', label: 'BON' },
  MITIGE: { c: '#fbbf24', bg: 'rgba(251,191,36,.12)', bd: 'rgba(251,191,36,.35)', label: 'MITIGÉ' },
  MAUVAIS: { c: '#f87171', bg: 'rgba(248,113,113,.12)', bd: 'rgba(248,113,113,.35)', label: 'MAUVAIS' },
}
const fmt = (a) => (Array.isArray(a) && a.length ? a.join(' · ') : '—')
const pct1 = (x) => (x == null ? '·' : `${Number(x).toFixed(1)}%`)

function Badge({ v }) {
  const s = VERDICT[v] || VERDICT.MAUVAIS
  return (
    <span style={{ fontSize: '0.62rem', padding: '2px 8px', borderRadius: 999, color: s.c, background: s.bg, border: `1px solid ${s.bd}`, fontWeight: 900, letterSpacing: '.04em' }}>
      {s.label}
    </span>
  )
}
function Chip({ label, v, accent, max }) {
  const ok = max != null && v >= max
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 5, background: ok ? 'rgba(74,222,128,.12)' : 'rgba(255,255,255,.03)', border: `1px solid ${ok ? 'rgba(74,222,128,.35)' : 'rgba(255,255,255,.08)'}`, color: ok ? '#4ade80' : '#cbd5e1', fontSize: '0.65rem' }}>
      <b style={{ color: accent }}>{label}</b><b style={{ fontFamily: 'ui-monospace, monospace' }}>{v}{max != null ? `/${max}` : ''}</b>
    </span>
  )
}
function StatCard({ label, moteur, marche, suffix = '%', better = 'up' }) {
  const a = Number(moteur) || 0
  const b = Number(marche) || 0
  const delta = Math.round((a - b) * 10) / 10
  const good = better === 'up' ? delta > 0 : delta < 0
  return (
    <div style={{ border: '1px solid rgba(255,255,255,.09)', borderRadius: 10, padding: '8px 10px', background: 'rgba(255,255,255,.025)', minWidth: 140 }}>
      <div style={{ fontSize: '0.63rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 3 }}>
        <b style={{ fontSize: '1.05rem', color: '#67e8f9' }}>{a}{suffix}</b>
        <span style={{ fontSize: '0.62rem', color: '#64748b' }}>marché {b}{suffix}</span>
        <span style={{ fontSize: '0.62rem', color: good ? '#4ade80' : delta < 0 ? '#f87171' : '#94a3b8', fontWeight: 800 }}>
          {delta > 0 ? '+' : ''}{delta}
        </span>
      </div>
    </div>
  )
}

function CourseRow({ r }) {
  const [open, setOpen] = useState(false)
  const pc = r.bilan?.couple?.top2 ?? 0
  const pt = r.bilan?.trio?.top3 ?? 0
  const p5 = r.bilan?.core5?.top5 ?? 0
  const g = r.bilan?.core5?.top1 === 1
  const m5 = r.bilan_marche?.core5?.top5 ?? 0
  const diff = p5 - m5
  return (
    <div style={{ border: `1px solid ${VERDICT[r.verdict]?.bd || 'rgba(255,255,255,.08)'}`, borderRadius: 10, marginBottom: 7, background: r.verdict === 'MAUVAIS' ? 'rgba(248,113,113,.035)' : 'rgba(255,255,255,.018)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px' }}>
        <Badge v={r.verdict} />
        {r.identique?.core5 && <span title="core5 du moteur = top-5 par la cote" style={{ fontSize: '0.6rem', color: '#fca5a5', border: '1px solid rgba(248,113,113,.35)', borderRadius: 4, padding: '1px 5px', fontWeight: 800 }}>≡ marché</span>}
        <b style={{ fontSize: '0.72rem', color: '#e6edf7' }}>{r.date}</b>
        <span style={{ fontSize: '0.7rem', color: '#67e8f9' }}>{r.meeting?.hippodrome} · C{r.race?.cnum}</span>
        <span style={{ fontSize: '0.66rem', color: '#c4b5fd', fontStyle: 'italic' }}>{r.race?.nom}</span>
        <span style={{ fontSize: '0.62rem', color: '#64748b' }}>{r.race?.distance ? `${r.race.distance} m` : ''} · {r.race?.nbPartants || '?'}p</span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 5, flexWrap: 'wrap' }}>
          <Chip label="Couple" v={pc} max={2} accent="#ec4899" />
          <Chip label="Trio" v={pt} max={3} accent="#eab308" />
          <Chip label="Core5" v={p5} max={5} accent="#38bdf8" />
          <span style={{ fontSize: '0.62rem', padding: '2px 7px', borderRadius: 5, color: g ? '#4ade80' : '#f87171', background: g ? 'rgba(74,222,128,.12)' : 'rgba(248,113,113,.1)', fontWeight: 800 }}>
            {g ? 'GAGNANT ✓' : 'gagnant ✗'}
          </span>
          <span title="différence core5 entre le moteur et le marché seul" style={{ fontSize: '0.62rem', color: diff > 0 ? '#4ade80' : diff < 0 ? '#f87171' : '#64748b', fontWeight: 800 }}>
            {diff > 0 ? `+${diff}` : diff} vs marché
          </span>
        </span>
        <button onClick={() => setOpen(!open)} title="détail" style={{ border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', padding: 2 }}>
          <ChevronDown size={14} style={{ transform: open ? 'rotate(180deg)' : 'none' }} />
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '0 10px 6px', fontSize: '0.66rem' }}>
        <span style={{ padding: '2px 7px', borderRadius: 5, background: 'rgba(236,72,153,.10)', border: '1px solid rgba(236,72,153,.30)' }}>
          <b style={{ color: '#ec4899' }}>Couple moteur</b> <span style={{ color: '#fbcfe8', fontFamily: 'ui-monospace, monospace' }}>{fmt(r.analyse?.couple)}</span>
        </span>
        <span style={{ padding: '2px 7px', borderRadius: 5, background: 'rgba(234,179,8,.10)', border: '1px solid rgba(234,179,8,.30)' }}>
          <b style={{ color: '#eab308' }}>Trio moteur</b> <span style={{ color: '#fef08a', fontFamily: 'ui-monospace, monospace' }}>{fmt(r.analyse?.trio)}</span>
        </span>
        <span style={{ padding: '2px 7px', borderRadius: 5, background: 'rgba(56,189,248,.08)', border: '1px solid rgba(56,189,248,.25)' }}>
          <b style={{ color: '#7dd3fc' }}>Core5</b> <span style={{ color: '#e0f2fe', fontFamily: 'ui-monospace, monospace' }}>{fmt(r.analyse?.core5)}</span>
        </span>
        <span style={{ padding: '2px 7px', borderRadius: 5, background: 'rgba(74,222,128,.08)', border: '1px solid rgba(74,222,128,.25)' }}>
          <b style={{ color: '#4ade80' }}>Arrivée</b> <span style={{ color: '#dcfce7', fontFamily: 'ui-monospace, monospace' }}>{fmt((r.arrivee || []).slice(0, 5))}</span>
        </span>
        <span style={{ padding: '2px 7px', borderRadius: 5, color: '#94a3b8' }}>
          {r.analyse?.band_pattern || '—'} · zone {r.analyse?.zone || '—'} · v{r.analyse?.version || '—'}
        </span>
      </div>

      {open && (
        <div style={{ padding: '2px 10px 9px', display: 'grid', gap: 6, fontSize: '0.66rem', borderTop: '1px dashed rgba(255,255,255,.08)' }}>
          <div>
            <b style={{ color: '#f87171' }}>Manqués (top5 hors core5) : </b>
            <span style={{ color: '#fecaca', fontFamily: 'ui-monospace, monospace' }}>{fmt(r.manquants)}</span>
          </div>
          <div>
            <b style={{ color: '#fbbf24' }}>Écartés par le moteur : </b>
            {(r.ecartes || []).length
              ? r.ecartes.map((x) => (
                  <span key={x.num} style={{ display: 'inline-block', marginRight: 5, padding: '1px 5px', borderRadius: 4, background: 'rgba(255,255,255,.04)', color: '#e2e8f0', fontFamily: 'ui-monospace, monospace' }}>
                    {x.num} <span style={{ color: '#64748b' }}>({x.place ? `${x.place}e` : 'NP'})</span>
                  </span>
                ))
              : <span style={{ color: '#94a3b8' }}>aucun</span>}
          </div>
          <div style={{ color: '#94a3b8' }}>
            Marché seul — couple {fmt(r.marche?.couple)} · trio {fmt(r.marche?.trio)} · core5 {fmt(r.marche?.core5)} · core5 top5 {m5}/5
          </div>
          <div style={{ color: '#64748b' }}>
            {r.bilan?.trio?.exact3Ordre ? 'Trio dans l’ordre ✓' : 'Trio hors ordre'} · couple top5 {r.bilan?.couple?.top5}/2 · trio top5 {r.bilan?.trio?.top5}/3
          </div>
        </div>
      )}
    </div>
  )
}

export default function DnaQuinteCompare() {
  const [data, setData] = useState(null)
  const [selection, setSelection] = useState(null)
  const [err, setErr] = useState(null)
  const [charger, setCharger] = useState(0)
  const [verdictF, setVerdictF] = useState('TOUS')
  const [q, setQ] = useState('')
  const [ordre, setOrdre] = useState('ASC')

  useEffect(() => {
    const ac = new AbortController()
    setErr(null)
    Promise.all([
      fetch('/data/dna-quinte.json', { signal: ac.signal, cache: 'no-store' }),
      fetch('/data/dna-selection.json', { signal: ac.signal, cache: 'no-store' }),
    ])
      .then(async ([a, b]) => {
        if (!a.ok) throw new Error('HTTP ' + a.status)
        return [await a.json(), b.ok ? await b.json() : null]
      })
      .then(([d, s]) => { setData(d); setSelection(s) })
      .catch((e) => { if (e.name !== 'AbortError') setErr(e.message) })
    return () => ac.abort()
  }, [charger])

  const courses = useMemo(() => {
    const all = data?.races || []
    const filt = all.filter((r) =>
      (verdictF === 'TOUS' || r.verdict === verdictF) &&
      (!q.trim() || `${r.date} ${r.meeting?.hippodrome} ${r.race?.nom}`.toLowerCase().includes(q.trim().toLowerCase())))
    return filt.sort((a, b) => {
      const c = String(a.date).localeCompare(String(b.date))
      return ordre === 'ASC' ? c : -c
    })
  }, [data, verdictF, q, ordre])

  const patternStats = useMemo(() => {
    const m = new Map()
    for (const r of data?.races || []) {
      const k = r.analyse?.band_pattern || '—'
      if (!m.has(k)) m.set(k, { k, n: 0, couple: 0, trio: 0, top5: 0, mauvais: 0 })
      const s = m.get(k)
      s.n++
      if (r.bilan?.couple?.exact2) s.couple++
      if (r.bilan?.trio?.exact3) s.trio++
      s.top5 += r.bilan?.core5?.top5 || 0
      if (r.verdict === 'MAUVAIS') s.mauvais++
    }
    return [...m.values()].sort((a, b) => b.n - a.n)
  }, [data])

  if (err) return <p style={{ color: '#fca5a5', fontSize: '0.85rem' }}>⚠ {err} — lancez <code>node tools\dna-quinte.mjs</code>.</p>
  if (!data) return <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Chargement de l’archive Quinté…</p>

  const s = data.stats
  return (
    <div>
      <header style={{ borderRadius: 14, border: '1px solid rgba(239,68,68,.35)', background: 'linear-gradient(160deg, rgba(239,68,68,.10), rgba(234,179,8,.05))', padding: '12px 14px', marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8, color: '#fca5a5' }}>
          <AlertTriangle size={19} /> QUINTÉS FRANÇAIS — ANALYSE DNA vs ARRIVÉE RÉELLE
        </h2>
        <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: 5, lineHeight: 1.6 }}>
          {s.courses} Quintés · analyses tirées de <code>data/dna.json</code> · arrivées SOREC (<code>finishorder</code>).
          Le <b style={{ color: '#67e8f9' }}>marché</b> est le même champ, classé par cote seule : c’est la référence à battre.
          Généré le {String(data.generated_at || '').slice(0, 16).replace('T', ' ')} UTC.
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 10 }}>
          <StatCard label="Couplé exact" moteur={s.taux?.couple_exact} marche={s.taux?.couple_exact_marche} />
          <StatCard label="Trio exact" moteur={s.taux?.trio_exact} marche={s.taux?.trio_exact_marche} />
          <StatCard label="Gagnant dans core5" moteur={s.taux?.gagnant_core5} marche={s.taux?.gagnant_core5_marche} />
          <StatCard label="Top5 dans core5 / course" moteur={s.taux?.top5_core5_par_course} marche={s.taux?.top5_core5_marche_par_course} suffix="" />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,.12)', fontSize: '0.68rem', color: '#cbd5e1' }}>
            <b style={{ color: '#4ade80' }}>{s.verdicts?.BON || 0}</b> bons · <b style={{ color: '#fbbf24' }}>{s.verdicts?.MITIGE || 0}</b> mitigés · <b style={{ color: '#f87171' }}>{s.verdicts?.MAUVAIS || 0}</b> mauvais
          </span>
          <button onClick={() => setCharger((x) => x + 1)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, border: '1px solid rgba(103,232,249,.4)', color: '#67e8f9', background: 'rgba(103,232,249,.06)', cursor: 'pointer', fontSize: '0.72rem' }}>
            <RefreshCw size={12} /> Actualiser
          </button>
        </div>
      </header>

      {/* ⭐ 30/11/2026 — DIAGNOSTIC (sans élargir le ticket) */}
      <div style={{ borderRadius: 12, border: '1px solid rgba(248,113,113,.35)', background: 'rgba(248,113,113,.055)', padding: '10px 12px', marginBottom: 12 }}>
        <div style={{ fontSize: '0.76rem', color: '#fca5a5', fontWeight: 800, marginBottom: 5 }}>
          🩺 DIAGNOSTIC — {s.core5_identique_marche || 0}/{s.avecAnalyse} core5 du moteur sont IDENTIQUES au top-5 par la cote
        </div>
        <div style={{ fontSize: '0.68rem', color: '#cbd5e1', lineHeight: 1.6 }}>
          Le moteur n&apos;apporte <b>aucune sélection supplémentaire</b> : il recopie le marché. Les tests de choix
          à <b>5 chevaux constants</b> (swap du 3ᵉ, mouvement de cote, positions P, forme/distance) sont résumés
          ci-dessous — aucun n&apos;est une victoire éclatante, mais c&apos;est là que porte le développement, pas dans l&apos;ajout de numéros.
        </div>
      </div>

      {selection && (
        <div style={{ borderRadius: 12, border: '1px solid rgba(103,232,249,.25)', background: 'rgba(103,232,249,.035)', padding: '9px 12px', marginBottom: 12 }}>
          <div style={{ fontSize: '0.74rem', color: '#67e8f9', fontWeight: 800, marginBottom: 6 }}>
            🧪 EXPÉRIENCES DE CHOIX — TOUJOURS 5 CHEVAUX · {selection.corpus.cote} + {selection.corpus.carriere} + {selection.corpus.positionsP} Quintés
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.66rem' }}>
              <thead><tr style={{ color: '#94a3b8', textAlign: 'left' }}>
                <th style={{ padding: '3px 6px' }}>Règle</th><th style={{ padding: '3px 6px' }}>Corpus</th>
                <th style={{ padding: '3px 6px' }}>Δ couplé (tr / te)</th><th style={{ padding: '3px 6px' }}>Δ trio</th>
                <th style={{ padding: '3px 6px' }}>Δ gagnant</th><th style={{ padding: '3px 6px' }}>Δ top5</th>
                <th style={{ padding: '3px 6px' }}>Verdict</th>
              </tr></thead>
              <tbody>
                {selection.experiences.filter((e) => e.id !== 'marche').map((e) => {
                  const pair = (k) => {
                    const a = Math.round((e[k].train - (e.reference?.[k]?.train ?? e[k].train)) * 10) / 10
                    const b = Math.round((e[k].test - (e.reference?.[k]?.test ?? e[k].test)) * 10) / 10
                    const col = a < 0 || b < 0 ? '#f87171' : (a > 0 || b > 0) ? '#4ade80' : '#64748b'
                    return <td style={{ padding: '4px 6px', fontFamily: 'ui-monospace, monospace', color: col, fontWeight: col === '#64748b' ? 400 : 800 }}>
                      {a > 0 ? '+' : ''}{a} / {b > 0 ? '+' : ''}{b}
                    </td>
                  }
                  return (
                    <tr key={e.id} style={{ borderTop: '1px solid rgba(255,255,255,.06)', background: e.verdict?.startsWith('mesuré') ? 'rgba(74,222,128,.05)' : undefined }}>
                      <td style={{ padding: '4px 6px', color: '#e2e8f0' }}>{e.titre}</td>
                      <td style={{ padding: '4px 6px', color: '#94a3b8' }}>{e.corpus} · {e.train.n}/{e.test.n}</td>
                      {pair('couple')}{pair('trio')}{pair('gagnant')}{pair('top5')}
                      <td style={{ padding: '4px 6px', color: e.verdict?.startsWith('mesuré') ? '#4ade80' : '#fca5a5' }}>{e.verdict || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: '0.64rem', color: '#94a3b8', marginTop: 7, lineHeight: 1.6 }}>
            Écarts en points de pourcentage (top5 : chevaux par course), calculés contre le top-5 par la cote sur le même corpus et le même découpage train/test.
            La règle « forme + distance » est la seule à ne jamais régresser sur le test ; elle reste à confirmer sur un corpus plus grand avant d&apos;entrer dans le moteur.
          </div>
        </div>
      )}

      <div style={{ borderRadius: 12, border: '1px solid rgba(234,179,8,.25)', background: 'rgba(234,179,8,.04)', padding: '9px 12px', marginBottom: 12 }}>
        <div style={{ fontSize: '0.74rem', color: '#fde68a', fontWeight: 800, marginBottom: 6 }}>🔎 OÙ LE MOTEUR SE TROMPE — par forme de trio</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.67rem' }}>
            <thead><tr style={{ color: '#94a3b8', textAlign: 'left' }}>
              <th style={{ padding: '3px 6px' }}>Motif</th><th style={{ padding: '3px 6px' }}>n</th>
              <th style={{ padding: '3px 6px' }}>Couplé exact</th><th style={{ padding: '3px 6px' }}>Trio exact</th>
              <th style={{ padding: '3px 6px' }}>Core5 top5 / course</th><th style={{ padding: '3px 6px' }}>Mauvais</th>
            </tr></thead>
            <tbody>
              {patternStats.map((p) => (
                <tr key={p.k} style={{ borderTop: '1px solid rgba(255,255,255,.06)' }}>
                  <td style={{ padding: '4px 6px', fontFamily: 'ui-monospace, monospace', color: '#e2e8f0' }}>{p.k}</td>
                  <td style={{ padding: '4px 6px' }}>{p.n}</td>
                  <td style={{ padding: '4px 6px' }}>{p.couple}/{p.n}</td>
                  <td style={{ padding: '4px 6px' }}>{p.trio}/{p.n}</td>
                  <td style={{ padding: '4px 6px' }}>{p.n ? (p.top5 / p.n).toFixed(1) : '·'}/5</td>
                  <td style={{ padding: '4px 6px', color: p.mauvais > p.n / 2 ? '#f87171' : '#94a3b8', fontWeight: p.mauvais > p.n / 2 ? 800 : 400 }}>{p.mauvais}/{p.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <label htmlFor="qv" style={{ fontSize: '0.7rem', color: '#94a3b8' }}>Verdict</label>
        <select id="qv" value={verdictF} onChange={(e) => setVerdictF(e.target.value)} style={{ padding: '5px 8px', borderRadius: 7, border: '1px solid rgba(255,255,255,.12)', background: '#0f172a', color: '#e6edf7', fontSize: '0.72rem' }}>
          {['TOUS', 'MAUVAIS', 'MITIGE', 'BON'].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <label htmlFor="q" style={{ fontSize: '0.7rem', color: '#94a3b8' }}><Search size={12} /></label>
        <input id="q" type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hippodrome / prix…" style={{ flex: 1, minWidth: 150, padding: '6px 9px', borderRadius: 7, border: '1px solid rgba(255,255,255,.10)', background: 'rgba(255,255,255,.04)', color: '#e6edf7', fontSize: '0.76rem' }} />
        <button onClick={() => setOrdre(ordre === 'ASC' ? 'DESC' : 'ASC')} style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid rgba(255,255,255,.12)', background: 'transparent', color: '#94a3b8', cursor: 'pointer', fontSize: '0.7rem' }}>
          {ordre === 'ASC' ? '↑ ancien d’abord' : '↓ récent d’abord'}
        </button>
        <span style={{ fontSize: '0.68rem', color: '#64748b' }}>{courses.length} course{courses.length > 1 ? 's' : ''}</span>
      </div>

      {courses.length === 0 && <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>Aucune course ne correspond.</p>}
      {courses.map((r) => <CourseRow key={r.key} r={r} />)}
    </div>
  )
}
