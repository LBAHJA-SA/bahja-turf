import fs from 'node:fs/promises'
import path from 'node:path'
import { buildGrid, remplirGrille } from '../src/lib/quinte.js'

const ROOT = 'C:/bahja-TURF'
const SYN = path.join(ROOT, 'data', 'synthese.json')
const PUB = path.join(ROOT, 'public', 'data', 'synthese.json')

const synth = JSON.parse(await fs.readFile(SYN, 'utf8'))
const keys = Object.keys(synth)
let filled = 0, already = 0, skipped = 0

for (const k of keys) {
  const e = synth[k]
  if (!e || e.source !== 'cote-reference-pmu') { skipped++; continue }
  if (Array.isArray(e.ticket) && e.ticket.length > 0) { already++; continue }
  if (!Array.isArray(e.synthese) || e.synthese.length < 5) { skipped++; continue }

  const grille = buildGrid(e.synthese, e.runners || [])
  // classement factice: ordre de la synthese (= ordre cote reference)
  const classement = e.synthese.map((num, i) => ({ p: { num }, s: { global: 100 - i }, ok: null }))
  const cotes = e.referenceCotes || null
  const res = remplirGrille(grille, classement, e.discipline || 'PLAT', cotes, null, null)

  e.ticket = res.ticket
  e.ticketSource = 'auto-cote-reference'
  e.ticketMode = 'cote-reference'
  e.groupes = res.detail.map(g => ({ id: g.id, pris: g.cases.filter(c => c.pris).map(c => c.num) }))
  filled++
}

await fs.writeFile(SYN, JSON.stringify(synth), 'utf8')
await fs.mkdir(path.dirname(PUB), { recursive: true })
await fs.writeFile(PUB, JSON.stringify(synth), 'utf8')

console.log(JSON.stringify({ total: keys.length, filled, already, skipped }, null, 2))
