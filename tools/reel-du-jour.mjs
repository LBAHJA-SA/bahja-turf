/* tools/reel-du-jour.mjs — "واقع الخيل" : classement des partants par facteurs réels.
 * Usage:
 *   node tools/reel-du-jour.mjs                  (date du jour, depuis synthese+participants-2026)
 *   node tools/reel-du-jour.mjs 2026-12-26       (date précise)
 *   node tools/reel-du-jour.mjs 2026-12-26 --live (fetch PMU live)
 *
 * Facteurs (mesurés sur 358 Quintés 2026) :
 *   TOUS      : forme(musique), ratio victoires, gains année, âge (fenêtre discipline), régularité
 *   PLAT      : corde (draw), poids, valeur handicap  (spécifique plat)
 *   ATTELE    : chrono (réduction km / temps), distance handicap ; pas de corde/poids/valeur
 *              (les fers/déferrage comptent en attelé mais ne sont pas dans cette source PMU → marqués N/D)
 * Sortie : ranking + ticket 8 (réalité) indicatif.
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const argDate = process.argv.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a))
const LIVE = process.argv.includes('--live')
const date = argDate || (() => { const d = new Date(); return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }) })()

const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/synthese.json'), 'utf8'))
const P2026 = fs.existsSync(path.join(ROOT, 'data/participants-2026.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/participants-2026.json'), 'utf8')) : {}
const rec = db[date]
if (!rec) { console.log('Pas de synthèse pour', date); process.exit(1) }

const jj = (iso) => { const [y, m, d] = iso.split('-'); return d + m + y }
async function fetchLive() {
  const cid = String(rec.courseId || ''); const m = cid.match(/R(\d+)_C(\d+)/i); if (!m) throw new Error('courseId manquant')
  const url = `https://online.turfinfo.api.pmu.fr/rest/client/61/programme/${jj(date)}/R${m[1]}/C${m[2]}/participants`
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' } }); if (!r.ok) throw new Error('HTTP ' + r.status)
  const j = await r.json()
  return (j.participants || []).map(p => ({
    num: p.numPmu, nom: p.nom, age: p.age ?? null, sexe: p.sexe ?? null, corde: p.placeCorde ?? null, poids: p.handicapPoids ?? null,
    valeur: p.handicapValeur ?? null, distanceHandicap: p.handicapDistance ?? null, musique: p.musique ?? null,
    nombreCourses: p.nombreCourses ?? null, nombreVictoires: p.nombreVictoires ?? null, nombrePlaces: p.nombrePlaces ?? null,
    gainsCarriere: p.gainsParticipant?.gainsCarriere ?? null, gainsAnneeEnCours: p.gainsParticipant?.gainsAnneeEnCours ?? null,
    gainsAnneePrecedente: p.gainsParticipant?.gainsAnneePrecedente ?? null, tempsObtenu: p.tempsObtenu ?? null,
    reductionKilometrique: p.reductionKilometrique ?? null, statut: p.statut ?? null, ordreArrivee: p.ordreArrivee ?? null,
    entraineur: p.entraineur ?? null, driver: p.driver ?? null,
  }))
}

let partants
if (LIVE) { console.log('Source: PMU live'); partants = await fetchLive() }
else if (P2026[date]) { console.log('Source: data/participants-2026.json'); partants = P2026[date].partants }
else { console.log('Pas de participants sauvegardés, tentative live...'); partants = await fetchLive() }

const disc = String(rec.discipline || '').toUpperCase()
const isPlat = disc.includes('PLAT')
const isTrot = disc.includes('ATTE') || disc.includes('TROT') || disc.includes('MONT')
const isObs = disc.includes('HAIE') || disc.includes('STEEPLE') || disc.includes('CHASE') || disc.includes('CROSS')

function parseMus(mus) { if (!mus) return []; const s = String(mus).replace(/\([0-9]{2}\)/g, ' '); const out = []; const re = /(\d+|D|A|T|R)/g; let m; while ((m = re.exec(s))) { const v = m[1]; out.push((v === 'D' || v === 'A' || v === 'T' || v === 'R') ? 99 : Number(v)) } return out.slice(0, 6) }
function formScore(mus) { const vals = parseMus(mus); if (!vals.length) return null; const pts = v => v === 1 ? 10 : v === 2 ? 7 : v === 3 ? 5 : v === 4 ? 4 : v === 5 ? 3 : v === 6 ? 2 : v === 7 ? 1 : v === 8 ? 1 : v === 9 ? 1 : 0; let n = 0, d = 0; vals.forEach((v, i) => { const w = 1 / (1 + i * 0.55); n += w * pts(v); d += w }); return n / d }
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)) }

function scoreRunner(p) {
  const reasons = []; let s = 0
  // FORME (0-30)
  const f = formScore(p.musique)
  if (f != null) { const fs2 = clamp(f / 8 * 30, 0, 30); s += fs2; reasons.push(`forme ${f.toFixed(2)}(+${fs2.toFixed(1)})`) }
  else { reasons.push('forme N/D') }

  // RATIO VICTOIRES (0-15)
  const nbC = Number(p.nombreCourses) || 0, nbV = Number(p.nombreVictoires) || 0
  if (nbC > 0) { const rv = nbV / nbC; const rs = clamp(rv / 0.30 * 15, 0, 15); s += rs; reasons.push(`vic/courses ${(rv * 100).toFixed(0)}%(+${rs.toFixed(1)})`) }

  // GAINS ANNEE (0-15) relative
  const ga = Number(p.gainsAnneeEnCours) || 0
  const gaAll = partants.map(x => Number(x.gainsAnneeEnCours) || 0)
  const gaMax = Math.max(...gaAll, 1)
  const gs = clamp(ga / gaMax * 15, 0, 15); s += gs; reasons.push(`gainsAnnee ${(ga / 1000).toFixed(0)}k(+${gs.toFixed(1)})`)

  // AGE (0-10) discipline-aware
  const age = Number(p.age)
  if (age) {
    let as = 5
    if (isPlat) { as = age >= 3 && age <= 5 ? 10 : age === 6 ? 8 : age === 7 ? 6 : age >= 8 ? 3 : 5 }
    else if (isTrot) { as = age >= 6 && age <= 7 ? 10 : age >= 4 && age <= 5 ? 7 : age >= 8 && age <= 9 ? 6 : age >= 10 ? 2 : 5 }
    else { as = age >= 5 && age <= 7 ? 10 : age === 4 ? 7 : age >= 8 ? 5 : 5 }
    s += as; reasons.push(`age ${age}(+${as})`)
  }

  // REGULARITE places (0-10)
  const nbP = Number(p.nombrePlaces) || 0
  if (nbC > 0) { const rp = (nbV + nbP) / nbC; const rps = clamp(rp / 0.60 * 10, 0, 10); s += rps; reasons.push(`reg ${(rp * 100).toFixed(0)}%(+${rps.toFixed(1)})`) }

  // PLAT: corde + poids/valeur
  if (isPlat) {
    const corde = Number(p.corde)
    if (corde) { const cs = corde <= 3 ? 10 : corde <= 6 ? 10 : corde <= 9 ? 6 : corde <= 12 ? 5 : 2; s += cs; reasons.push(`corde ${corde}(+${cs})`) }
    else reasons.push('corde N/D')
    const val = Number(p.valeur), poids = Number(p.poids)
    if (val) {
      const vals = partants.map(x => Number(x.valeur)).filter(x => x > 0)
      const vmin = Math.min(...vals), vmax = Math.max(...vals)
      const vs = vmax === vmin ? 5 : clamp((vmax - val) / (vmax - vmin) * 5, 0, 5); s += vs; reasons.push(`valeur ${val}(+${vs.toFixed(1)})`)
    }
    if (poids) { const poidsKg = poids / 10; reasons.push(`poids ${poidsKg.toFixed(1)}kg`) }
  }
  // ATTELE: chrono / reducKm / handicapDistance (PAS de corde/poids/valeur)
  else if (isTrot) {
    const rk = Number(p.reductionKilometrique)
    if (rk) {
      const rks = partants.map(x => Number(x.reductionKilometrique)).filter(x => x > 0); const best = Math.min(...rks), worst = Math.max(...rks)
      const cs = worst === best ? 5 : clamp((worst - rk) / (worst - best) * 10, 0, 10); s += cs; reasons.push(`reducKm ${(rk / 1000).toFixed(1)}(+${cs.toFixed(1)})`)
    } else reasons.push('reducKm N/D')
    const dh = Number(p.distanceHandicap), d0 = Number(rec.distance) || 0
    if (dh && d0) { const bonus = dh > d0 ? clamp((dh - d0) / 25 * 3, 0, 6) : 0; if (bonus > 0) { s += bonus; reasons.push(`recul +${dh - d0}m(+${bonus.toFixed(1)})`) } else reasons.push(`dep ${dh}m`) }
    // déferrage (source Equidia archive fusionnée)
    const def = String(p.deferre || '').trim().toLowerCase()
    if (def) {
      let ds = 0
      if (def.includes('déferré des 4') || def.includes('deferré des 4')) ds = 10
      else {
        const antDef = def.includes('déf. ant') || def.includes('def. ant')
        const postDef = def.includes('déf. post') || def.includes('def. post')
        if (antDef && postDef) ds = 10
        else if (postDef) ds = 7
        else if (antDef) ds = 5
        else if (def.includes('plaqué des 4') || def.includes('plaque des 4')) ds = 4
        else if (def.includes('plaq. ant') || def.includes('plaq. post')) ds = 2
        else if (def.includes('ferré des 4') || def.includes('ferre des 4')) ds = 0
      }
      s += ds; reasons.push(`fers:${p.deferre}(+${ds})`)
    } else reasons.push('fers N/D')
  }
  // OBSTACLE
  else if (isObs) {
    const corde = Number(p.corde); if (corde) { const cs = corde <= 4 ? 8 : corde <= 8 ? 6 : corde <= 12 ? 4 : 2; s += cs; reasons.push(`corde ${corde}(+${cs})`) }
    reasons.push('terrain/piste à vérifier')
  }

  return { num: p.num, nom: p.nom, age: p.age, sexe: p.sexe, corde: p.corde, poids: p.poids, valeur: p.valeur, musique: p.musique, form: f, score: +s.toFixed(2), reasons }
}

const ranked = partants
  .filter(p => p.statut === 'PARTANT' || p.statut == null)
  .map(scoreRunner)
  .sort((a, b) => b.score - a.score || (b.form ?? -1) - (a.form ?? -1))

console.log(`\n=== REALITE DU CHEVAL — ${date} ===`)
console.log(`${rec.hippodrome || '?'} | ${rec.discipline || '?'} | ${rec.distance || '?'}m | course ${rec.courseId || '?'} | ${ranked.length} partants`)
console.log(`Source facteurs: PMU + Equidia (déferrage). ${isTrot ? 'ATTELE: pas de corde/poids/valeur ; déferrage Equidia inclus.' : isPlat ? 'PLAT: corde/poids/valeur inclus.' : ''}`)
console.log('')

const arrivee = Array.isArray(rec.arrivee) ? rec.arrivee : []
const top5set = new Set(arrivee.slice(0, 5))
for (let i = 0; i < ranked.length; i++) {
  const r = ranked[i]; const rk = arrivee.indexOf(Number(r.num)); const tag = rk === -1 ? '' : `  <-- ARRIVEE #${rk + 1}`
  console.log(`${String(i + 1).padStart(2)}. #${String(r.num).padStart(2)}  score=${r.score.toFixed(1).padStart(5)}  f=${r.form == null ? '  N/D' : r.form.toFixed(2)}  age=${r.age ?? '?'}  ${String(r.nom || '').slice(0, 22).padEnd(22)}  ${r.musique || ''}${tag}`)
}

const ticket8 = ranked.slice(0, 8).map(r => r.num)

// Identité du quinté (mesure 356 courses 2026): 2 fort + 1-2 moyen + 1 faible/mystère.
function pickMix(scored, spec) {
  const out = []
  for (const { from, to, count } of spec) {
    const band = scored.slice(from - 1, to)
    for (const x of band.slice(0, count)) if (!out.find(o => o.num === x.num)) out.push(x)
  }
  for (const x of scored) { if (out.length >= 8) break; if (!out.find(o => o.num === x.num)) out.push(x) }
  return out.slice(0, 8)
}
const mixSpec = [{ from: 1, to: 4, count: 2 }, { from: 5, to: 8, count: 3 }, { from: 9, to: 12, count: 2 }, { from: 13, to: 16, count: 1 }]
const ticketMix = pickMix(ranked, mixSpec)
const ticketMixNums = ticketMix.map(r => r.num)

console.log('\nTICKET 8 TOP-SCORE (pur réalité):', ticket8.join(' - '))
console.log('TICKET 8 IDENTITÉ MIX (2 fort + 3 moyen + 2 faible + 1 surprise):', ticketMixNums.join(' - '))
console.log('  détail MIX:', ticketMix.map((r) => '#' + r.num + '(R' + (ranked.findIndex(x => x.num === r.num) + 1) + ')').join(' '))
if (arrivee.length >= 5) {
  const hitsTop = ticket8.filter(n => top5set.has(Number(n))).length
  const hitsMix = ticketMixNums.filter(n => top5set.has(Number(n))).length
  console.log(`Contrôle arrivée ${arrivee.slice(0, 5).join('-')} : TOP8=${hitsTop}/5  MIX=${hitsMix}/5`)
}
console.log('\nNOTE: MIX respecte l identité du quinté (2 forts en moyenne, jamais 5). Fers/deferrage attelé N/D (PMU). Pas de terrain détaillé.')
