/* ============================================ APERÇU DU GÉNÉRATEUR ===
 * Affiche, pour une date, exactement ce que la page génère : LE GAGNANT
 * (2 choix), le BASE 1 de 8 et les 5 combinaisons, avec le slot P de chaque
 * numéro et le nombre de P1-P4 / P5-P8 / P9+ de chaque ligne.
 *
 *   node tools/apercu-generateur.mjs            (aujourd'hui)
 *   node tools/apercu-generateur.mjs 2026-12-13
 *   node tools/apercu-generateur.mjs 2026-12-13 --disc=PLAT --cotes=cache
 *   node tools/apercu-generateur.mjs 2026-12-13 --disc=ATTELÉ --cotes=non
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
const argv = process.argv.slice(2)
const date = argv.find((a) => !a.startsWith('--')) || dates[dates.length - 1]
const optA = (n, def = null) => {
  const p = argv.find((a) => a.startsWith(n + '='))
  if (p) return p.slice(n.length + 1)
  return argv.includes(n) ? true : def
}
const SELEC = optA('--disc', null) /* ATTELÉ · PLAT · HAIE · STEEPLE · TOUS · null = discipline de la course */
const COTES_MODE = optA('--cotes', 'non') /* cache = data/cotes.json du jour · non = aucun marché */
const MARCHE = optA('--marche', 'fusion') /* défaut du moteur depuis le 13/12 (2e correction) */
const ALPHA = Number(optA('--alpha', 0.5)) || 0.5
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
const sel = SELEC === null ? null : SELEC
let cotesJour = null
if (COTES_MODE === 'cache' && fs.existsSync(path.join(RACINE, 'data', 'cotes.json'))) {
  const j = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'cotes.json'), 'utf8'))
  const cle = Object.keys(j).find((k) => k.startsWith(date + '_'))
  const ent = cle ? j[cle] : null
  if (ent && Array.isArray(ent.cotes)) {
    cotesJour = {}
    for (const c of ent.cotes) if (c && c.num && c.cote > 1) cotesJour[c.num] = { cote: c.cote }
  }
}
const pred = choisirPredictions({ ordre, discipline: sel, disciplineCourse: disc, db: dbPrev, departs: null, hippodrome: e.hippodrome, distance: e.distance, dateCourse: date, cotes: cotesJour })
const lignes = {
  b1: { typed: [], cible: 9 },
  n1: { typed: [], cible: 5 }, n2: { typed: [], cible: 5 }, n3: { typed: [], cible: 5 },
  n4: { typed: [], cible: 5 }, n5: { typed: [], cible: 5 },
}
const out = await genererMoteur({
  ordre, discipline: sel, disciplineCourse: disc, ignored: [], lignes, db: dbPrev,
  hippodrome: e.hippodrome || null, distance: e.distance ?? null,
  gagnants: [pred?.gagnant1, pred?.gagnant2],
  cotes: cotesJour, marcheBase: MARCHE === 'null' ? null : MARCHE, marcheAlpha: ALPHA,
})

const sl = (n) => (slots[n] != null ? `P${slots[n]}` : 'P-')
const compo = (ns) => {
  const k14 = ns.filter((n) => slots[n] != null && slots[n] <= 4).length
  const k58 = ns.filter((n) => slots[n] != null && slots[n] >= 5 && slots[n] <= 8).length
  return `P1-P4 ${k14} · P5-P8 ${k58} · P9+ ${ns.length - k14 - k58}`
}
console.log(`\n${date} · ${e.hippodrome || '?'} · ${e.discipline || '?'} · ${e.distance || '?'} m · sélecteur DISCIPLINE = ${sel === null ? '(course : ' + disc + ')' : sel} · cotes = ${cotesJour ? Object.keys(cotesJour).length : 'aucune'} · marcheBase = ${MARCHE}${MARCHE === 'fusion' ? ' α=' + ALPHA : ''}\n`)
console.log(`LE GAGNANT : 1er choix ${pred?.gagnant1} (${sl(pred?.gagnant1)}) · 2e choix ${pred?.gagnant2} (${sl(pred?.gagnant2)})\n`)
console.log(`BASE TRIO : ${(out.trio1 || []).map((n) => `${String(n).padStart(2)}(${sl(n)})`).join(' ')}${pred ? `   [avant génération : ${pred.trio1.map((n) => `${String(n).padStart(2)}(${sl(n)})`).join(' ')}]` : ''}\n`)
const show = (nom, ns) => {
  if (!ns) return
  const txt = ns.map((n) => `${String(n).padStart(2)}(${sl(n)})`).join(' ')
  console.log(`${nom.padEnd(16)} ${txt}   → ${compo(ns)}`)
}
show('BASE 1', out.b1)
for (const id of ['n1', 'n2', 'n3', 'n4', 'n5']) show('COMBINAISON ' + id.slice(1), out[id])
console.log('')
