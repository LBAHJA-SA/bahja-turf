/* frontend/GENERATEUR/reality.js — classement "réalité du cheval" (PMU).
 * Facteurs mesurés (356 Quintés 2026): forme, ratio victoires, gains année, âge, régularité.
 * PLAT: corde + valeur.  ATTELE: reducKm/chrono + handicapDistance (pas corde/poids/valeur).
 * Fers/deferrage attele = N/D (source PMU). Terrain détaillé = N/D.
 */

function parseMus(mus) {
  if (!mus) return []
  const s = String(mus).replace(/\([0-9]{2}\)/g, ' ')
  const out = []
  const re = /(\d+|D|A|T|R)/g
  let m
  while ((m = re.exec(s))) { const v = m[1]; out.push((v === 'D' || v === 'A' || v === 'T' || v === 'R') ? 99 : Number(v)) }
  return out.slice(0, 6)
}
export function formScore(mus) {
  const vals = parseMus(mus); if (!vals.length) return null
  const pts = (v) => v === 1 ? 10 : v === 2 ? 7 : v === 3 ? 5 : v === 4 ? 4 : v === 5 ? 3 : v === 6 ? 2 : v === 7 ? 1 : v === 8 ? 1 : v === 9 ? 1 : 0
  let n = 0, d = 0; vals.forEach((v, i) => { const w = 1 / (1 + i * 0.55); n += w * pts(v); d += w }); return n / d
}
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)) }

export function deferreScore(deferre) {
  const d = String(deferre || '').trim().toLowerCase()
  if (!d) return null
  if (d.includes('déferré des 4') || d.includes('deferré des 4')) return 10
  const antDef = d.includes('déf. ant') || d.includes('def. ant')
  const postDef = d.includes('déf. post') || d.includes('def. post')
  const antPlaq = d.includes('plaq. ant') || d.includes('plaqué ant')
  const postPlaq = d.includes('plaq. post') || d.includes('plaqué post')
  if (antDef && postDef) return 10
  if (postDef) return 7   // postérieurs déferrés (signal fort en trot)
  if (antDef) return 5
  if (d.includes('plaqué des 4') || d.includes('plaque des 4')) return 4
  if (antPlaq || postPlaq) return 2
  if (d.includes('ferré des 4') || d.includes('ferre des 4')) return 0
  return null
}

export function scoreRunner(p, partants, rec) {
  const disc = String(rec?.discipline || '').toUpperCase()
  const isPlat = disc.includes('PLAT')
  const isTrot = disc.includes('ATTE') || disc.includes('TROT') || disc.includes('MONT')
  let s = 0
  const f = formScore(p.musique)
  if (f != null) s += clamp(f / 8 * 30, 0, 30)
  const nbC = Number(p.nombreCourses) || 0, nbV = Number(p.nombreVictoires) || 0
  if (nbC > 0) s += clamp((nbV / nbC) / 0.30 * 15, 0, 15)
  const ga = Number(p.gainsAnneeEnCours) || 0
  const gaMax = Math.max(...partants.map((x) => Number(x.gainsAnneeEnCours) || 0), 1)
  s += clamp(ga / gaMax * 15, 0, 15)
  const age = Number(p.age)
  if (age) {
    let as = 5
    if (isPlat) as = age >= 3 && age <= 5 ? 10 : age === 6 ? 8 : age === 7 ? 6 : age >= 8 ? 3 : 5
    else if (isTrot) as = age >= 6 && age <= 7 ? 10 : age >= 4 && age <= 5 ? 7 : age >= 8 && age <= 9 ? 6 : age >= 10 ? 2 : 5
    else as = age >= 5 && age <= 7 ? 10 : age === 4 ? 7 : age >= 8 ? 5 : 5
    s += as
  }
  const nbP = Number(p.nombrePlaces) || 0
  if (nbC > 0) s += clamp(((nbV + nbP) / nbC) / 0.60 * 10, 0, 10)
  if (isPlat) {
    const corde = Number(p.corde)
    if (corde) s += corde <= 3 ? 10 : corde <= 6 ? 10 : corde <= 9 ? 6 : corde <= 12 ? 5 : 2
    const val = Number(p.valeur)
    if (val) {
      const vals = partants.map((x) => Number(x.valeur)).filter((x) => x > 0)
      const vmin = Math.min(...vals), vmax = Math.max(...vals)
      s += vmax === vmin ? 2.5 : clamp((vmax - val) / (vmax - vmin) * 5, 0, 5)
    }
  } else if (isTrot) {
    const rk = Number(p.reductionKilometrique)
    if (rk) {
      const rks = partants.map((x) => Number(x.reductionKilometrique)).filter((x) => x > 0)
      const best = Math.min(...rks), worst = Math.max(...rks)
      s += worst === best ? 5 : clamp((worst - rk) / (worst - best) * 10, 0, 10)
    }
    const dh = Number(p.distanceHandicap), d0 = Number(rec?.distance) || 0
    if (dh && d0 && dh > d0) s += clamp((dh - d0) / 25 * 3, 0, 6)
    const def = deferreScore(p.deferre)
    if (def != null) s += def
  }
  return +s.toFixed(2)
}

export function rankReality(partants, rec) {
  const runners = (partants || []).filter((p) => p && (p.statut === 'PARTANT' || p.statut == null))
  return runners
    .map((p) => ({ num: Number(p.num), nom: p.nom, score: scoreRunner(p, runners, rec), form: formScore(p.musique) }))
    .filter((x) => Number.isFinite(x.num))
    .sort((a, b) => b.score - a.score || (b.form ?? -1) - (a.form ?? -1))
}

export function pickIdentityMix(ranked, g1, ignoredSet) {
  // identité quinté (356 courses 2026): 2 fort + 3 moyen + 2 faible + 1 surprise
  const ok = (n) => Number.isFinite(n) && !ignoredSet.has(n)
  const pool = ranked.filter((r) => ok(r.num)).map((r) => r.num)
  const specs = [
    [{ from: 1, to: 4, count: 2 }, { from: 5, to: 8, count: 3 }, { from: 9, to: 12, count: 2 }, { from: 13, to: 16, count: 1 }],
    [{ from: 1, to: 4, count: 3 }, { from: 5, to: 8, count: 2 }, { from: 9, to: 12, count: 2 }, { from: 13, to: 16, count: 1 }],
    [{ from: 1, to: 4, count: 2 }, { from: 5, to: 8, count: 2 }, { from: 9, to: 12, count: 3 }, { from: 13, to: 16, count: 1 }],
    [{ from: 1, to: 4, count: 2 }, { from: 5, to: 8, count: 3 }, { from: 9, to: 12, count: 1 }, { from: 13, to: 18, count: 2 }],
    [{ from: 1, to: 6, count: 3 }, { from: 7, to: 12, count: 3 }, { from: 13, to: 18, count: 2 }],
  ]
  const keyOf = (arr) => arr.map(Number).slice().sort((x,y)=>x-y).join('-')
  const usedKeys = new Set()
  const res = []
  for (let i = 0; i < 5; i++) {
    const spec = specs[i % specs.length]
    const seen = new Set(); const combo = []
    const add = (n) => { const v = Number(n); if (ok(v) && !seen.has(v)) { seen.add(v); combo.push(v) } }
    // g1 présent mais pas verrouillé en position artificielle; il entre naturellement s'il est dans la bande
    if (ok(Number(g1)) && i < 2) add(g1) // g1 dans 2 combos sur 5, pas 5/5
    for (const { from, to, count } of spec) {
      const band = pool.slice(from - 1, to)
      // rotation légère pour diversifier quand le pool est contraint
      const rot = band.length ? (i % band.length) : 0
      const bandR = [...band.slice(rot), ...band.slice(0, rot)]
      for (const n of bandR.slice(0, count)) add(n)
    }
    for (const n of pool) { if (combo.length >= 5) break; add(n) }
    let out = combo.slice(0, 5)
    let k = keyOf(out)
    if (usedKeys.has(k)) {
      for (let rep = out.length - 1; rep >= 0 && usedKeys.has(k); rep--) {
        for (const cand of pool) {
          const v = Number(cand); if (!out.includes(v)) { const trial = out.slice(); trial[rep] = v; const tk = keyOf(trial); if (!usedKeys.has(tk)) { out = trial; k = tk; break } }
        }
      }
    }
    usedKeys.add(k)
    res.push(out)
  }
  // garantir g1 au moins dans 3 combos
  const g = Number(g1)
  if (ok(g)) {
    let has = res.filter(c => c.includes(g)).length
    for (let i = 0; i < res.length && has < 3; i++) {
      if (!res[i].includes(g)) {
        const trial = res[i].slice(); trial[trial.length - 1] = g
        const tk = keyOf(trial)
        if (!usedKeys.has(tk)) { usedKeys.delete(keyOf(res[i])); res[i] = trial; usedKeys.add(tk); has++ }
      }
    }
  }
  return res
}

let _cache = null
export async function loadParticipants2026() {
  if (_cache) return _cache
  try {
    const r = await fetch('/data/participants-2026.json', { cache: 'no-store' })
    if (!r.ok) return null
    _cache = await r.json()
    return _cache
  } catch { return null }
}
