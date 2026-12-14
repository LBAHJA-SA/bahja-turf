/* ==================================== ENREGISTRER UNE ARRIVÉE ========
 * 14/12/2026 — à la demande du propriétaire : « اجلب النتيجة وسجل
 * السانتيس » (récupère le résultat et enregistre-le dans l'archive).
 *
 * - Lit l'entrée du jour dans data/synthese.json ; si l'arrivée y figure
 *   déjà, il ne touche à rien (le job quotidien en est maître ensuite).
 * - La course est identifiée par entry.courseId ({date}_R{r}_C{c} →
 *   pmu-R{r}C{c}) ; le résultat vient de pro.casacourses /api/race.
 * - N'enregistre que les 5 premiers (position 1..5), vérifie qu'ils sont
 *   dans les runners de l'entrée, pose arrivee + cloture, puis écrit
 *   data/synthese.json et public/data/synthese.json synchronisés.
 *   Relecture fraîche juste avant l'écriture (course possible avec le job).
 *
 *   node tools/enregistrer-arrivee.mjs 2026-12-14
 * ==================================================================== */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const F_DATA = path.join(RACINE, 'data', 'synthese.json')
const F_PUB = path.join(RACINE, 'public', 'data', 'synthese.json')

const date = process.argv[2]
if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error('Usage : node tools/enregistrer-arrivee.mjs YYYY-MM-DD')
  process.exit(1)
}

const db0 = JSON.parse(fs.readFileSync(F_DATA, 'utf8'))
const entree0 = db0[date]
if (!entree0) {
  console.error(`Refus : aucune entrée ${date} dans l'archive — rien à clôturer.`)
  process.exit(1)
}
if (Array.isArray(entree0.arrivee) && entree0.arrivee.length >= 5) {
  console.log(`${date} déjà clôturée : arrivée ${entree0.arrivee.join(' · ')} (cloture ${entree0.cloture || '?'}) — rien écrit.`)
  process.exit(0)
}
const m = String(entree0.courseId || '').match(/_R(\d+)_C(\d+)$/)
if (!m) {
  console.error(`Refus : courseId illisible (${entree0.courseId}) — rien écrit.`)
  process.exit(1)
}
const idRace = `pmu-R${m[1]}C${m[2]}`
const detail = await (await fetch(`https://pro.casacourses.com/api/race/${idRace}?date=${date}`, { headers: { accept: 'application/json' } })).json()
const results = Array.isArray(detail.results) ? detail.results : []
if (!detail.has_results || results.length < 5) {
  console.error(`Refus : résultats non disponibles (${idRace}, has_results=${detail.has_results}, ${results.length} lignes) — la course n'est peut-être pas terminée. Rien écrit.`)
  process.exit(1)
}
const tries = results.slice().sort((a, b) => (Number(a.position) || 99) - (Number(b.position) || 99))
const top5 = tries.slice(0, 5)
const arrivee = top5.map((r) => Number(r.number))
if (arrivee.some((n) => !Number.isFinite(n)) || new Set(arrivee).size !== 5) {
  console.error(`Refus : top-5 illisible (${JSON.stringify(arrivee)}) — rien écrit.`)
  process.exit(1)
}
const runners = new Set(entree0.runners || [])
if (runners.size && arrivee.some((n) => !runners.has(n))) {
  console.error(`Refus : l'arrivée ${arrivee.join(' ')} contient un numéro hors des runners archivés — incohérence, rien écrit.`)
  process.exit(1)
}

/* --- écriture : relecture fraîche, ordre décroissant des dates --- */
const db2 = JSON.parse(fs.readFileSync(F_DATA, 'utf8'))
const entree = db2[date]
if (!entree) {
  console.error('Refus au moment d\'écrire : l\'entrée a disparu (job ?) — rien écrit.')
  process.exit(1)
}
if (Array.isArray(entree.arrivee) && entree.arrivee.length >= 5) {
  console.log(`${date} déjà clôturée entre-temps : ${entree.arrivee.join(' · ')} — rien écrit.`)
  process.exit(0)
}
entree.arrivee = arrivee
entree.cloture = new Date().toISOString()
const triee = {}
for (const d of Object.keys(db2).sort().reverse()) triee[d] = db2[d]
const txt = JSON.stringify(triee, null, 2) + '\n'
fs.writeFileSync(F_DATA, txt, 'utf8')
fs.writeFileSync(F_PUB, txt, 'utf8')

const ticket = Array.isArray(entree.ticket) ? entree.ticket : []
const pris = arrivee.filter((n) => ticket.includes(n))
const manques = arrivee.filter((n) => !ticket.includes(n))
console.log(`\n${date} · ${entree.hippodrome || '?'} · ${entree.discipline || '?'} · ${entree.distance || '?'} m · ${entree.courseId}`)
console.log(`ARRIVÉE : ${top5.map((r) => `${r.number} ${r.horse_name || ''}`.trim()).join(' · ')}`)
console.log(`ticket archive (${entree.ticketMode || '?'}) : ${ticket.join(' · ')} → ${pris.length}/5` + (manques.length ? ` · manquent ${manques.join(' · ')}` : ' · 5/5 !'))
console.log(`écrit : arrivee + cloture dans data/synthese.json et public/data/synthese.json (synchronisés)`)
