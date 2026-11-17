/* tools/dna-index3.mjs — index 3 : HORSE_ID + DISTANCE PAR COURSE (LECTURE SEULE)
 *
 * Comme dna-index2.mjs, plus :
 *   ③ horse_id de chaque partant      → historique complet par cheval
 *   ④ going / surface                 → conditions (terme
 *   ⑤ date de chaque course déjà présente (fichiers)
 *
 * Sortie : data/dna-index3.json
 */
import fs from 'node:fs'
import path from 'node:path'

const out = []
let files = 0, bad = 0

function walk(dir) {
  let ents
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of ents) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.isFile() && e.name.endsWith('.json')) readFile(p)
  }
}

const numOf = (x) => Number(Array.isArray(x) ? x[0] : x)

function readFile(p) {
  files++
  let j
  try { j = JSON.parse(fs.readFileSync(p, 'utf8')) } catch { bad++; return }
  const c = j.course || {}
  const r = j.reunion || {}
  const parts = j.participants || []
  if (!parts.length) { bad++; return }
  const date = r.date || (p.match(/(\d{4}-\d{2}-\d{2})/) || [])[1]
  if (!date) { bad++; return }
  const arrivee = new Map()
  if (Array.isArray(c.arrivee) && c.arrivee.length) {
    c.arrivee.forEach((x, i) => { const n = numOf(x); if (Number.isFinite(n) && !arrivee.has(n)) arrivee.set(n, i + 1) })
  }
  const ps = []
  for (const x of parts) {
    const num = Number(x.num)
    let rang = Number(x.rang)
    if (!Number.isFinite(rang) || rang <= 0) { const a = arrivee.get(num); rang = a || null }
    if (x.nonPartant || /NON_PARTANT/i.test(String(x.statut || ''))) continue
    ps.push({
      n: num, r: rang == null ? null : rang,
      id: x.horse_id == null ? null : String(x.horse_id),
      c: Number(x.cote_pmu) || null,
      m: x.musique || '', a: Number(x.age) || null,
      g: Number(x.gain) || 0, nc: Number(x.nombreCourses) || 0,
      nv: Number(x.nombreVictoires) || 0, np: Number(x.nombrePlaces) || 0,
      v: x.valeur == null ? null : Number(x.valeur), p: x.poids == null ? null : Number(x.poids),
      cd: x.corde == null ? null : Number(x.corde), d: x.deferre || '',
      j: x.jockey || '', t: x.trainer || '', s: x.sexe || '', o: x.proprietaire || '',
    })
  }
  if (!ps.length) { bad++; return }
  out.push({
    file: p.replace(/\\/g, '/'), date,
    hippo: String(r.hippodrome || '').toUpperCase().trim(),
    disc: String(c.discipline || c.specialty || '').toUpperCase().trim(),
    distance: Number(c.distance) || 0,
    going: c.going == null ? '' : String(c.going),
    surface: c.surface == null ? '' : String(c.surface),
    classe: c.classe == null ? '' : String(c.classe),
    ps,
  })
}

walk('archives')
console.log('fichiers lus', files, '· ignorés', bad, '· courses', out.length)
const withId = out.filter((c) => c.ps.filter((p) => p.id).length / c.ps.length >= 0.8)
console.log('courses avec horse_id ≥ 80 % :', withId.length)
const withDist = out.filter((c) => c.distance > 0).length
console.log('courses avec distance :', withDist)
fs.writeFileSync('data/dna-index3.json', JSON.stringify(out))
console.log('-> data/dna-index3.json (' + (fs.statSync('data/dna-index3.json').size / 1e6).toFixed(1) + ' Mo)')
