import fs from 'node:fs/promises'
import path from 'node:path'

const ROOT = 'C:/bahja-TURF'
const ARCH = path.join(ROOT, 'ARCHIVE-QUINTE', 'data')
const SYN = path.join(ROOT, 'data', 'synthese.json')
const PUB = path.join(ROOT, 'public', 'data', 'synthese.json')

function normDiscipline(d) {
  const x = String(d || '').toUpperCase()
  if (x.includes('PLAT')) return 'PLAT'
  if (x.includes('OBSTACLE') || x.includes('HAIE') || x.includes('STEEPLE')) return 'OBSTACLE'
  if (x.includes('TROT') || x.includes('ATTELE') || x.includes('MONTE')) return 'TROT'
  return x || null
}

function getRef(p) {
  const v = p?.dernierRapportReference?.rapport
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

const synth = JSON.parse(await fs.readFile(SYN, 'utf8'))
const before = Object.keys(synth).length

const files = (await fs.readdir(ARCH)).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
let added = 0, skipped = 0, nodata = 0, existing = 0

for (const f of files) {
  const date = f.slice(0, 10)
  if (synth[date]) { existing++; continue }
  const d = JSON.parse(await fs.readFile(path.join(ARCH, f), 'utf8'))
  if (d.status !== 'ok' || !Array.isArray(d.participants) || d.participants.length === 0) { nodata++; continue }

  const partants = d.participants.filter(p => p && p.numPmu && p.statut !== 'NON_PARTANT')
  const withRef = partants.map(p => ({ num: p.numPmu, ref: getRef(p) })).filter(x => x.ref !== null)
  if (withRef.length < 5) { nodata++; continue }

  withRef.sort((a, b) => a.ref - b.ref || a.num - b.num)
  const synthese = withRef.map(x => x.num)
  const runners = partants.map(p => p.numPmu).sort((a,b)=>a-b)

  synth[date] = {
    date,
    synthese,
    source: 'cote-reference-pmu',
    sourceDetail: 'ordre par dernierRapportReference.rapport (PMU) - ajout archive',
    runners,
    nbPartants: runners.length,
    discipline: normDiscipline(d.course?.discipline) || d.course?.discipline || null,
    distance: d.course?.distance ?? null,
    hippodrome: d.reunion?.hippodrome || null,
    courseId: `${date}_R${d.reunion?.num ?? 1}_C${d.course?.num ?? ''}`,
    arrivee: Array.isArray(d.arrivee) && d.arrivee.length ? d.arrivee : null,
    found: true,
    referenceCotes: Object.fromEntries(withRef.map(x => [String(x.num), x.ref])),
  }
  added++
}

await fs.writeFile(SYN, JSON.stringify(synth), 'utf8')
await fs.mkdir(path.dirname(PUB), { recursive: true })
await fs.writeFile(PUB, JSON.stringify(synth), 'utf8')

const after = Object.keys(synth).length
console.log(JSON.stringify({ before, after, added, existing, nodata, skipped }, null, 2))
