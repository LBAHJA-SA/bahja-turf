/* tools/disciplines.mjs
 *
 *   node tools/disciplines.mjs
 *
 * Construit data/disciplines.json + public/data/disciplines.json :
 *   { "2026-12-08": "ATTELE", ... }
 *
 * Pourquoi : l'archive du site écrit des libellés GROSSIERS — `TROT` (507
 * courses), `OBSTACLE` (109). `normDiscipline` les renvoie dans « AUTRE »,
 * donc 616 courses sur 1072 étaient invisibles au filtre de discipline du
 * générateur (dont 503 trot-attelé). Le fichier brut PMU, lui, porte la
 * discipline exacte (`course.discipline`) : ATTELE · MONTE · PLAT · HAIE ·
 * STEEPLECHASE. On la lit, on ne l'invente pas.
 *
 * La carte est ADDITIVE : aucun fichier d'archive n'est réécrit.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(RACINE, 'ARCHIVE-QUINTE', 'data')

const map = {}
const dist = {}
for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.json')).sort()) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'))
    const d = String(j?.course?.discipline || '').toUpperCase()
    const date = String(j?.date || f.slice(0, 10))
    if (!d) continue
    map[date] = d
    dist[d] = (dist[d] || 0) + 1
  } catch { /* fichier illisible : on ne devine pas */ }
}

const dates = Object.keys(map).sort()
const out = {}
for (const d of dates) out[d] = map[d]

const txt = JSON.stringify(out, null, 0)
for (const p of [path.join(RACINE, 'data', 'disciplines.json'), path.join(RACINE, 'public', 'data', 'disciplines.json')]) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, txt)
}

console.log(`  ${dates.length} dates  ·  ${dates[0]} -> ${dates[dates.length - 1]}`)
console.log('  disciplines :', dist)
console.log('  -> data/disciplines.json + public/data/disciplines.json')
