/* ============================================ APERÇU DU GÉNÉRATEUR ===
 * Affiche, pour une date, exactement ce que la page génère : LE GAGNANT
 * (2 choix), le BASE 1 de 8 et les 5 combinaisons, avec le slot P de chaque
 * numéro et le nombre de P1-P4 / P5-P8 / P9+ de chaque ligne.
 *
 *   node tools/apercu-generateur.mjs            (aujourd'hui)
 *   node tools/apercu-generateur.mjs 2026-12-13
 *
 * Lecture seule — n'écrit aucun fichier.
 * ==================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genererMoteur, attributionSlots, choisirPredictions } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
for (const d of Object.keys(db)) if (CARTE[d] && db[d]) db[d] = { ...db[d], discipline: CARTE[d] }

const dates = Object.keys(db).sort()
const date = process.argv[2] || dates[dates.length - 1]
const e = db[date]
if (!e) { console.error(`date absente de l'archive : ${date}`); process.exit(1) }

const partants = new Set(e.runners.filter((n) => Number.isFinite(n) && n > 0))
const synthe = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
const ordre = [
  ...synthe.map((num) => ({ num, presse: true })),
  ...[...partants].filter((n) => !synthe.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
]
const slots = attributionSlots(e.synthese, e.runners)
for (const c of ordre) c.slot = slots[c.num]
const dbPrev = {}
for (const d of dates) { if (d >= date) break; dbPrev[d] = db[d] }

const disc = normDiscipline(e.discipline)
const pred = choisirPredictions({ ordre, discipline: null, disciplineCourse: disc, db: dbPrev, departs: null, hippodrome: e.hippodrome, distance: e.distance })
const lignes = {
  b1: { typed: [], cible: 8 },
  n1: { typed: [], cible: 5 }, n2: { typed: [], cible: 5 }, n3: { typed: [], cible: 5 },
  n4: { typed: [], cible: 5 }, n5: { typed: [], cible: 5 },
}
const out = await genererMoteur({
  ordre, discipline: null, disciplineCourse: disc, ignored: [], lignes, db: dbPrev,
  hippodrome: e.hippodrome || null, distance: e.distance ?? null,
  gagnants: [pred?.gagnant1, pred?.gagnant2],
})

const sl = (n) => (slots[n] != null ? `P${slots[n]}` : 'P-')
const compo = (ns) => {
  const k14 = ns.filter((n) => slots[n] != null && slots[n] <= 4).length
  const k58 = ns.filter((n) => slots[n] != null && slots[n] >= 5 && slots[n] <= 8).length
  return `P1-P4 ${k14} · P5-P8 ${k58} · P9+ ${ns.length - k14 - k58}`
}
console.log(`\n${date} · ${e.hippodrome || '?'} · ${e.discipline || '?'} · ${e.distance || '?'} m\n`)
console.log(`LE GAGNANT : 1er choix ${pred?.gagnant1} (${sl(pred?.gagnant1)}) · 2e choix ${pred?.gagnant2} (${sl(pred?.gagnant2)})\n`)
const show = (nom, ns) => {
  if (!ns) return
  const txt = ns.map((n) => `${String(n).padStart(2)}(${sl(n)})`).join(' ')
  console.log(`${nom.padEnd(16)} ${txt}   → ${compo(ns)}`)
}
show('BASE 1', out.b1)
for (const id of ['n1', 'n2', 'n3', 'n4', 'n5']) show('COMBINAISON ' + id.slice(1), out[id])
console.log('')
