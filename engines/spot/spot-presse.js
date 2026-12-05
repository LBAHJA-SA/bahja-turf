/**
 * BAHJA SPOT — MOTEUR « PROXY_PRESSE »
 * =============================================================================
 * Popularité = nombre de FEUILLES qui citent le cheval, jamais une mise en euros.
 * Le parieur n'est pas la presse : tout chiffre ici est un PROXY_PRESSE.
 */

export const NATURE = 'PROXY_PRESSE'

const ARRET = new Set(['ARRIVÉE', 'ARRIVEE', 'Coefficient de REUSSITE'])

export function feuillesUtiles(papiers = []) {
  return papiers
    .filter((p) => Array.isArray(p.liste) && p.liste.length >= 3)
    .filter((p) => !ARRET.has(p.nom))
    .filter((p) => !/^Les plus cit/i.test(p.nom))
}

export function vueParTaille(papiers, k) {
  const feuilles = feuillesUtiles(papiers)
  const N = feuilles.length
  const parNum = new Map()
  for (const f of feuilles) {
    f.liste.slice(0, k).forEach((num, idx) => {
      const pos = idx + 1
      const r = parNum.get(num) || { num, presence: 0, poids: 0, premiers: 0, positions: [] }
      r.presence += 1
      r.poids += k + 1 - pos
      if (pos === 1) r.premiers += 1
      r.positions.push(pos)
      parNum.set(num, r)
    })
  }
  const chevaux = [...parNum.values()]
    .map((r) => ({ ...r, part: N ? Number((r.presence / N).toFixed(4)) : 0 }))
    .sort((a, b) => b.presence - a.presence || b.poids - a.poids || a.num - b.num)
    .map((r, i) => ({ ...r, rang: i + 1 }))
  return { k, N, chevaux, parNum }
}

export function classerCombinaisons(vue, k, { limite = 40, maxCandidats = 12 } = {}) {
  const candidats = vue.chevaux.slice(0, maxCandidats)
  const notes = []
  const tirer = (debut, acc) => {
    if (acc.length === k) {
      const presence = acc.reduce((s, c) => s + c.presence, 0)
      const poids = acc.reduce((s, c) => s + c.poids, 0)
      const minPresence = Math.min(...acc.map((c) => c.presence))
      notes.push({ comb: acc.map((c) => c.num), presence, poids, minPresence, moyenne: Number((presence / k).toFixed(2)) })
      return
    }
    for (let i = debut; i < candidats.length; i++) { acc.push(candidats[i]); tirer(i + 1, acc); acc.pop() }
  }
  tirer(0, [])
  notes.sort((a, b) => b.presence - a.presence || b.minPresence - a.minPresence || b.poids - a.poids)
  return notes.slice(0, limite)
}

export function ordreProbable(papiers, k = 3, { maxCandidats = 6 } = {}) {
  const feuilles = feuillesUtiles(papiers)
  const N = feuilles.length || 1
  const compte = new Map()
  for (const f of feuilles) {
    f.liste.slice(0, k).forEach((num, idx) => {
      const c = compte.get(num) || {}
      c[idx + 1] = (c[idx + 1] || 0) + 1
      compte.set(num, c)
    })
  }
  const p = (num, pos) => ((compte.get(num) || {})[pos] || 0) / N
  const candidats = [...compte.entries()]
    .map(([num, c]) => ({ num, total: Object.values(c).reduce((s, v) => s + v, 0) }))
    .sort((a, b) => b.total - a.total).slice(0, maxCandidats).map((x) => x.num)
  const permuter = (reste, acc) => {
    if (acc.length === k) {
      const proba = acc.reduce((s, num, i) => s * p(num, i + 1), 1)
      return [{ ordre: acc.slice(), proba: Number(proba.toFixed(6)) }]
    }
    const out = []
    for (const num of reste) {
      if (acc.includes(num)) continue
      out.push(...permuter(reste, [...acc, num]))
    }
    return out
  }
  return permuter(candidats, []).sort((a, b) => b.proba - a.proba).slice(0, 12)
}

export function solidite(papiers, ticket) {
  const feuilles = feuillesUtiles(papiers)
  if (!feuilles.length) return null
  const dedans = new Set(ticket)
  let pleines = 0
  for (const f of feuilles) {
    const t = f.liste.slice(0, ticket.length)
    if (t.every((n) => dedans.has(n))) pleines += 1
  }
  return { feuilles: feuilles.length, completes: pleines, part: Number((pleines / feuilles.length).toFixed(4)) }
}

export function hiddenSpots(papiers, { k = 8, exclureConsensus = 3 } = {}) {
  const feuilles = feuillesUtiles(papiers)
  const N = feuilles.length || 1
  const parNum = new Map()
  for (const f of feuilles) {
    f.liste.slice(0, k).forEach((num, idx) => {
      const pos = idx + 1
      const r = parNum.get(num) || { num, count: 0, poids: 0, firsts: 0, top3: 0 }
      r.count += 1
      r.poids += k + 1 - pos
      if (pos === 1) r.firsts += 1
      if (pos <= 3) r.top3 += 1
      parNum.set(num, r)
    })
  }
  const consensus = [...parNum.values()].sort((a, b) => b.count - a.count || b.poids - a.poids).slice(0, exclureConsensus).map((r) => r.num)
  const spots = [...parNum.values()]
    .map((r) => {
      const avgPos = r.poids / r.count
      const ignorees = N - r.count
      const hidden = ignorees * avgPos
      return { num: r.num, count: r.count, firsts: r.firsts, top3: r.top3, poids: r.poids, avgPos: Number(avgPos.toFixed(2)), ignorees, hidden: Number(hidden.toFixed(2)), dansConsensus: consensus.includes(r.num) }
    })
    .filter((r) => !consensus.includes(r.num))
    .sort((a, b) => b.hidden - a.hidden || b.avgPos - a.avgPos)
    .map((r, i) => ({ ...r, rang: i + 1 }))
  return { N, consensus, spots }
}

export function spotTicket(papiers, k, seed = 0) {
  const feuilles = feuillesUtiles(papiers)
  if (!feuilles.length) return null
  const hs = hiddenSpots(papiers, { k: 8, exclureConsensus: 3 })
  const spots = hs.spots
  if (!spots.length) return null
  const start = seed % spots.length
  const rotated = [...spots.slice(start), ...spots.slice(0, start)]
  const ticket = rotated.slice(0, k).map((s) => s.num)
  return { k, ticket, spots: spots.slice(0, 8), seed: start }
}

export function analyser(doc, { tailles = [3, 4, 5], limite = 30 } = {}) {
  if (!doc || !Array.isArray(doc.papiers) || !doc.papiers.length) throw new Error('aucune feuille : le moteur refuse de produire un ticket')
  const resultat = { nature: NATURE, avertissement: 'Popularité = nombre de FEUILLES qui citent le cheval, jamais une mise en euros. Le parieur n\'est pas la presse : tout chiffre ici est un PROXY_PRESSE.', cle: doc.cle ?? null, date: doc.date ?? null, course: doc.course ?? null, feuilles: feuillesUtiles(doc.papiers).length, sources: (doc.sources || []).map((s) => `${s.id}:${s.nb}`), tailles: {} }
  for (const k of tailles) {
    const vue = vueParTaille(doc.papiers, k)
    const ticket = vue.chevaux.slice(0, k).map((c) => c.num)
    resultat.tailles[k] = { libelle: k === 3 ? 'Tiercé' : k === 4 ? 'Quarté' : 'Quinté', ticket, solidite: solidite(doc.papiers, ticket), chevaux: vue.chevaux.map((c) => ({ num: c.num, rang: c.rang, presence: c.presence, part: c.part, poids: c.poids, premiers: c.premiers })), combinaisons: classerCombinaisons(vue, k, { limite }) }
  }
  resultat.ordre = ordreProbable(doc.papiers, 3)
  resultat.spot = hiddenSpots(doc.papiers, { k: 8, exclureConsensus: 3 })
  resultat.spotTickets = { 3: spotTicket(doc.papiers, 3, 0), 4: spotTicket(doc.papiers, 4, 0), 5: spotTicket(doc.papiers, 5, 0) }
  return resultat
}

export function resumeTexte(r) {
  const lignes = []
  lignes.push(`${r.date} · ${r.course?.hippodrome ?? '?'} R${r.course?.reunion ?? '?'}C${r.course?.course ?? '?'} · ${r.feuilles} feuilles · ${r.nature}`)
  for (const k of [3, 4, 5]) {
    const t = r.tailles[k]
    if (!t) continue
    const sol = t.solidite ? `${(t.solidite.part * 100).toFixed(0)} %` : '—'
    lignes.push(`  ${t.libelle.padEnd(7)} ${t.ticket.join(' - ').padEnd(18)} solidité ${sol}`)
  }
  if (r.ordre?.length) lignes.push(`  Ordre probable : ${r.ordre[0].ordre.join(' - ')}`)
  return lignes.join('\n')
}