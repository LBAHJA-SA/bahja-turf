/* tools/exp-trio-disc.mjs — 10/12/2026
 *
 * Demande du propriétaire : « le trio fait partie intégrante du quinté, et
 * ni le trio ni le quinté ne sont exempts des places P9–P18 : le générateur
 * doit le comprendre, CHAQUE DISCIPLINE SÉPARÉMENT. »
 *
 * Trois mesures, toutes HORS ÉCHANTILLON (stats = dates strictement
 * antérieures seulement), disciplines EXACTES (data/disciplines.json
 * superposée comme dans la page) :
 *
 *  A) FAIT — par discipline : % de podiums et de quintés contenant un P9+ /
 *     un P13+ / un P17+.
 *
 *  B) PANNEAU (choisirPredictions : LE GAGNANT + BASE TRIO) — variantes :
 *       V0 prod          zones P1-4/P5-8/P9-16 par top5R (actuel)
 *       V1 trio16        idem mais choix par top3R (présence podium)
 *       V2 quinté18      V0 mais z3 = P9-99 (au lieu de P9-16)
 *       V3 trio18        V1 + z3 = P9-99
 *       V4 prodGLOBAL    V0 mais pool = tout l'archive (contrôle)
 *       V5 trio18GLOBAL  V3 mais pool = tout l'archive (contrôle)
 *     + GAGNANT seul : G0 prod (top5R), G1 winR, G2 top3R.
 *     Métriques : gagnant1 == 1er · gagnant ∈ podium · trio exact ·
 *     ≥2 du trio dans le podium · x/3 (nb du trio dans le podium).
 *
 *  C) COMBINAISONS (flux de patterns, BASE 1 = 2 premiers patterns) :
 *       C0 prod          classement actuel (somme marginale top5) + milieu k=1
 *       C1 sansMilieu    classement actuel, k=0
 *       C2 milieu2       classement actuel, k=2
 *       C3 milieuTrio    milieu k=1 mais bonus P9+ sur les 3 premiers slots
 *                        du pattern (son trio) seulement
 *       C4 rangTrio1     classement + 1× marginale top3 des 3 premiers slots
 *       C5 rangTrio2     classement + 2× marginale top3 des 3 premiers slots
 *     Métriques quinté complet + TRIO des combinaisons (les 3 premiers
 *     numéros de chaque combinaison vs le podium réel) + bandes P9+.
 *
 *   node tools/exp-trio-disc.mjs [--limit=N] [--quiet]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attributionSlots } from '../frontend/GENERATEUR/moteur.js'
import { normDiscipline } from '../frontend/GENERATEUR/synthese.js'

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const db = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'synthese.json'), 'utf8'))
const CARTE = fs.existsSync(path.join(RACINE, 'data', 'disciplines.json'))
  ? JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'disciplines.json'), 'utf8')) : {}
const args = process.argv.slice(2)
const LIMIT = Number((args.find((a) => a.startsWith('--limit=')) || '').split('=')[1] || 0)
const QUIET = args.includes('--quiet')
const discOf = (date, e) => normDiscipline(CARTE[date] || (e && e.discipline))

const datesAll = Object.keys(db).sort()
const dates = datesAll.filter((d) => {
  const e = db[d]
  return e && Array.isArray(e.arrivee) && e.arrivee.length >= 5 &&
    Array.isArray(e.synthese) && e.synthese.length &&
    Array.isArray(e.runners) && e.runners.length
})

const memoSlots = new Map()
const slotsOf = (d) => {
  if (!memoSlots.has(d)) memoSlots.set(d, attributionSlots(db[d].synthese, db[d].runners))
  return memoSlots.get(d)
}
function ordreDuJour(e) {
  const partants = new Set((e.runners || []).filter((n) => Number.isFinite(n) && n > 0))
  const syn = (e.synthese || []).filter((n) => Number.isFinite(n) && n > 0 && (partants.size === 0 || partants.has(n)))
  const ordre = [
    ...syn.map((num) => ({ num, presse: true })),
    ...[...partants].filter((n) => !syn.includes(n)).sort((a, b) => a - b).map((num) => ({ num, presse: false })),
  ]
  const sl = attributionSlots(e.synthese, e.runners)
  for (const c of ordre) c.slot = sl[c.num]
  return ordre
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '—')
const DISCORDRE = ['ATTELÉ', 'PLAT', 'HAIE', 'STEEPLE', 'MONTÉ', 'AUTRE', 'OBSTACLE']

/* ══ A) LE FAIT — podiums/quintés par discipline ══════════════════════════ */
console.log('')
console.log('  A) FAIT PAR DISCIPLINE — le podium et le quinté contiennent-ils du P9+ ?')
console.log('     disc        n    podium ≥1 P9+   ≥1 P13+   ≥1 P17+    quinté ≥1 P9+   ≥1 P13+   ≥1 P17+')
{
  const acc = {}
  for (const d of dates) {
    const disc = discOf(d, db[d])
    const sl = slotsOf(d)
    const pod = db[d].arrivee.slice(0, 3).map((n) => sl[n])
    const qui = db[d].arrivee.slice(0, 5).map((n) => sl[n])
    const a = (acc[disc] ||= { n: 0, p9: 0, p13: 0, p17: 0, q9: 0, q13: 0, q17: 0 })
    a.n++
    if (pod.some((s) => s >= 9)) a.p9++
    if (pod.some((s) => s >= 13)) a.p13++
    if (pod.some((s) => s >= 17)) a.p17++
    if (qui.some((s) => s >= 9)) a.q9++
    if (qui.some((s) => s >= 13)) a.q13++
    if (qui.some((s) => s >= 17)) a.q17++
  }
  const t = { n: 0, p9: 0, p13: 0, p17: 0, q9: 0, q13: 0, q17: 0 }
  for (const disc of DISCORDRE.filter((x) => acc[x])) {
    const a = acc[disc]
    for (const k of Object.keys(t)) t[k] += a[k]
    console.log(`     ${disc.padEnd(10)} ${String(a.n).padStart(4)}   ${pct(a.p9, a.n).padStart(9)} ${pct(a.p13, a.n).padStart(9)} ${pct(a.p17, a.n).padStart(9)}    ${pct(a.q9, a.n).padStart(10)} ${pct(a.q13, a.n).padStart(9)} ${pct(a.q17, a.n).padStart(9)}`)
  }
  console.log(`     ${'TOTAL'.padEnd(10)} ${String(t.n).padStart(4)}   ${pct(t.p9, t.n).padStart(9)} ${pct(t.p13, t.n).padStart(9)} ${pct(t.p17, t.n).padStart(9)}    ${pct(t.q9, t.n).padStart(10)} ${pct(t.q13, t.n).padStart(9)} ${pct(t.q17, t.n).padStart(9)}`)
}

/* ══ B) LE PANNEAU — LE GAGNANT + BASE TRIO, stats INCRÉMENTALES ══════════ */
const byT5 = (a, b) => b.top5R - a.top5R || b.top5 - a.top5 || b.top3R - a.top3R || b.winR - a.winR || a.slot - b.slot
const byT3 = (a, b) => b.top3R - a.top3R || b.top5R - a.top5R || b.top5 - a.top5 || b.winR - a.winR || a.slot - b.slot
const byWin = (a, b) => b.winR - a.winR || b.top3R - a.top3R || b.top5R - a.top5R || a.slot - b.slot

function panneau(scored, critPicker, z3max) {
  const pickZone = (min, max, excl) =>
    [...scored].filter((x) => x.slot >= min && x.slot <= max && !excl.includes(x.num)).sort(critPicker)[0]
  const z1 = pickZone(1, 4, [])
  const z2 = pickZone(5, 8, [z1?.num].filter(Boolean))
  const z3 = pickZone(9, z3max, [z1?.num, z2?.num].filter(Boolean))
  const trio = [z1, z2, z3].filter(Boolean)
  for (const c of [...scored].sort(critPicker)) {
    if (trio.length >= 3) break
    if (!trio.find((x) => x.num === c.num)) trio.push(c)
  }
  return trio.slice(0, 3).map((x) => x.num)
}
function gagnant(scored, crit) {
  const g1 = ([...scored].filter((x) => x.slot <= 4).sort(crit)[0] || [...scored].sort(crit)[0])?.num
  const g2 = ([...scored].filter((x) => x.slot >= 3 && x.num !== g1).sort(crit)[0]
    || [...scored].filter((x) => x.num !== g1).sort(crit)[0])?.num ?? g1
  return [g1, g2]
}

const PANNEAU = {
  V0prod: (sc) => ({ trio: panneau(sc, byT5, 16), gag: gagnant(sc, byT5), pool: 'disc' }),
  V1trio16: (sc) => ({ trio: panneau(sc, byT3, 16), gag: gagnant(sc, byT3), pool: 'disc' }),
  V2quinté18: (sc) => ({ trio: panneau(sc, byT5, 18), gag: gagnant(sc, byT5), pool: 'disc' }),
  V3trio18: (sc) => ({ trio: panneau(sc, byT3, 18), gag: gagnant(sc, byT3), pool: 'disc' }),
  V4prodGLOBAL: (sc) => ({ trio: panneau(sc, byT5, 16), gag: gagnant(sc, byT5), pool: 'global' }),
  V5trio18GLOBAL: (sc) => ({ trio: panneau(sc, byT3, 18), gag: gagnant(sc, byT3), pool: 'global' }),
  G1winR: (sc) => ({ trio: panneau(sc, byT5, 16), gag: gagnant(sc, byWin), pool: 'disc' }),
  V6trioGag: (sc) => {
    const gag = gagnant(sc, byT5)
    const byNum = (n) => sc.find((x) => x.num === n)
    const z3 = [...sc].filter((x) => x.slot >= 9 && x.slot <= 18 && x.num !== gag[0] && x.num !== gag[1]).sort(byT5)[0]
    const trio = [byNum(gag[0]), byNum(gag[1]), z3].filter(Boolean).sort(byT3).map((x) => x.num)
    return { trio, gag, pool: 'disc' }
  },
}
const PAN_NOMS = Object.keys(PANNEAU)
const panAcc = Object.fromEntries(PAN_NOMS.map((n) => [n, []]))
const panDisc = Object.fromEntries(PAN_NOMS.map((n) => [n, {}]))

{
  const statDisc = {}   // disc -> {slot: {seen,win,top3,top5}}
  const nbDisc = {}
  const statGlob = {}
  let globN = 0
  const ensure = (map, sl) => (map[sl] ||= { seen: 0, win: 0, top3: 0, top5: 0 })
  const update = (e, discKey) => {
    const sl = attributionSlots(e.synthese, e.runners)
    const maps = [statGlob, (statDisc[discKey] ||= {})]
    for (const m of maps) {
      for (const s of new Set(Object.values(sl))) ensure(m, s).seen++
      ;(e.arrivee || []).slice(0, 5).forEach((n, i) => {
        const s = sl[n]; if (!s) return
        const o = ensure(m, s)
        if (i === 0) o.win++
        if (i < 3) o.top3++
        o.top5++
      })
    }
  }
  const scoredWith = (ordre, map) => ordre.map((c) => {
    const st = map[c.slot] || { seen: 0, win: 0, top3: 0, top5: 0 }
    const seen = st.seen || 1
    return { ...c, seen: st.seen, win: st.win, top3: st.top3, top5: st.top5, winR: st.win / seen, top3R: st.top3 / seen, top5R: st.top5 / seen }
  })

  let done = 0
  const cibles = dates.slice(0, LIMIT || undefined)
  for (const date of cibles) {
    const e = db[date]
    const disc = discOf(date, e)
    const ordre = ordreDuJour(e)
    const pod = e.arrivee.slice(0, 3)
    const setPod = new Set(pod)
    const winner = e.arrivee[0]
    const useDisc = (nbDisc[disc] || 0) >= 6 && statDisc[disc]

    for (const nom of PAN_NOMS) {
      const spec = PANNEAU[nom]
      const probe = spec(scoredWith(ordre, statGlob)) // pour connaître le pool voulu
      const map = probe.pool === 'global' || !useDisc ? statGlob : statDisc[disc]
      const r = spec(scoredWith(ordre, map))
      const trioHit = r.trio.filter((n) => setPod.has(n)).length
      const gagWin = r.gag.filter((n) => n === winner).length
      const gagPod = r.gag.filter((n) => setPod.has(n)).length
      const row = { date, disc, trioHit, trioExact: trioHit === 3, trio2: trioHit >= 2, gag1win: r.gag[0] === winner ? 1 : 0, gagWinAny: gagWin >= 1 ? 1 : 0, gagPod: gagPod >= 1 ? 1 : 0 }
      panAcc[nom].push(row)
      ;(panDisc[nom][disc] ||= []).push(row)
    }
    done++
    // mise à jour incrémentale APRÈS mesure (dates strictement antérieures)
    if (Array.isArray(e.arrivee) && e.arrivee.length >= 3 && Array.isArray(e.synthese) && Array.isArray(e.runners)) {
      update(e, disc)
      nbDisc[disc] = (nbDisc[disc] || 0) + 1
      globN++
    }
    if (!QUIET && done % 200 === 0) process.stdout.write(`  ... panneau ${done}/${cibles.length}\r`)
  }
  if (!QUIET) process.stdout.write(' '.repeat(40) + '\r')

  console.log('')
  console.log('  B) PANNEAU LE GAGNANT + BASE TRIO — par discipline, hors échantillon')
  console.log('     variante      n    gag1=1er  gag∈podium  trio exact  trio ≥2  trio x/3')
  const lignePan = (nom, list) => {
    const n = list.length
    const s = (f) => list.filter(f).length
    const x = n ? list.reduce((a, r) => a + r.trioHit, 0) / n : 0
    console.log(`     ${nom.padEnd(13)} ${String(n).padStart(4)}  ${pct(s((r) => r.gag1win), n).padStart(9)} ${pct(s((r) => r.gagPod), n).padStart(10)} ${pct(s((r) => r.trioExact), n).padStart(10)} ${pct(s((r) => r.trio2), n).padStart(9)}  ${x.toFixed(2)}`)
  }
  for (const nom of PAN_NOMS) lignePan(nom, panAcc[nom])
  console.log('')
  console.log('     par discipline (trio ≥2 · trio exact · gag1=1er)')
  for (const disc of DISCORDRE) {
    const cells = PAN_NOMS.map((nom) => {
      const l = panDisc[nom][disc] || []
      if (!l.length) return `${nom} —`
      const s = (f) => l.filter(f).length
      return `${nom.replace('GLOBAL', 'G')} ${pct(s((r) => r.trio2), l.length)}/${pct(s((r) => r.trioExact), l.length)}/${pct(s((r) => r.gag1win), l.length)}`
    })
    const n = (panAcc.V0prod || []).filter((r) => r.disc === disc).length
    if (n) console.log(`     ${disc.padEnd(10)} n=${String(n).padStart(3)}  ${cells.join('  ')}`)
  }
  const half = Math.floor(panAcc.V0prod.length / 2)
  console.log('     moitiés (V0 vs V1 vs V2 vs V3 — trio ≥2)')
  for (const nom of ['V0prod', 'V1trio16', 'V2quinté18', 'V3trio18', 'V6trioGag']) {
    const a = panAcc[nom].slice(0, half), b = panAcc[nom].slice(half)
    const s = (l) => pct(l.filter((r) => r.trio2).length, l.length)
    console.log(`     ${nom.padEnd(13)} 1ère ${s(a)} · 2ème ${s(b)}`)
  }
  console.log('     moitiés PAR DISCIPLINE (trio ≥2) — V0 vs V1 vs V3 vs V6')
  for (const disc of DISCORDRE) {
    const cells = ['V0prod', 'V1trio16', 'V3trio18', 'V6trioGag'].map((nom) => {
      const l = panDisc[nom][disc] || []
      const h = Math.floor(l.length / 2)
      const s = (x) => pct(x.filter((r) => r.trio2).length, x.length)
      return `${nom} ${s(l.slice(0, h))} · ${s(l.slice(h))}`
    })
    const n = (panDisc.V0prod[disc] || []).length
    if (n >= 40) console.log(`     ${disc.padEnd(10)} n=${String(n).padStart(3)}  ${cells.join('  ')}`)
  }
}

/* ══ C) COMBINAISONS — flux de patterns par discipline ════════════════════ */
function poolOf(prevDates) {
  const items = []
  const slotStat = {}
  for (const d of prevDates) {
    const e = db[d]
    if (!e || !Array.isArray(e.arrivee) || e.arrivee.length < 5) continue
    if (!Array.isArray(e.synthese) || !Array.isArray(e.runners)) continue
    const sl = slotsOf(d)
    for (const s of new Set(Object.values(sl))) (slotStat[s] ||= { seen: 0, win: 0, top3: 0, top5: 0 }).seen++
    const comboS = e.arrivee.slice(0, 5).map((n) => sl[n])
    if (comboS.some((s) => s == null) || new Set(comboS).size !== 5) continue
    comboS.forEach((s, i) => {
      const o = slotStat[s]
      if (i === 0) o.win++
      if (i < 3) o.top3++
      o.top5++
    })
    items.push({ slots: comboS, key: comboS.slice().sort((a, b) => a - b).join('-'), date: d })
  }
  const seen = new Set()
  const dedup = items.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)))
  const marg5 = {}, marg3 = {}
  for (const p of dedup) {
    for (const s of p.slots) marg5[s] = (marg5[s] || 0) + 1
    for (const s of p.slots.slice(0, 3)) marg3[s] = (marg3[s] || 0) + 1
  }
  return { dedup, marg5, marg3, slotStat }
}
function rang(dedup, marg5, marg3, wTrio) {
  const sc = (p) => p.slots.reduce((x, s) => x + (marg5[s] || 0), 0)
    + wTrio * p.slots.slice(0, 3).reduce((x, s) => x + (marg3[s] || 0), 0)
  return dedup.slice().sort((a, b) => sc(b) - sc(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)))
}
function milieuFlux(ranked, marg5, k, mode) {
  if (!k || ranked.length < 7) return ranked.slice(0, 7)
  const debut = Math.max(2, 7 - k)
  const garde = ranked.slice(0, debut)
  const couverts = new Set(garde.flatMap((p) => p.slots))
  const restants = ranked.slice(debut)
  const choisis = []
  for (let j = 0; j < k; j++) {
    let best = null, bs = -Infinity
    for (const p of restants) {
      if (choisis.includes(p)) continue
      let sc = 0, midAll = 0, midTrio = 0
      for (const s of p.slots) sc += (marg5[s] || 0) * (couverts.has(s) ? 1 : 2.2)
      for (const s of p.slots) if (s >= 9 && !couverts.has(s)) midAll++
      for (const s of p.slots.slice(0, 3)) if (s >= 9 && !couverts.has(s)) midTrio++
      if (mode === 'trio') sc += 10 * midTrio
      else if (mode === 'both') sc += 10 * midAll + 10 * midTrio
      else if (mode === 'trioPlus') sc += 10 * midAll + 20 * midTrio
      else sc += 10 * midAll
      if (sc > bs) { bs = sc; best = p }
    }
    if (!best) break
    choisis.push(best)
    for (const s of best.slots) couverts.add(s)
  }
  return [...garde, ...choisis, ...restants.filter((p) => !choisis.includes(p))].slice(0, 7)
}
/* flux COMPLET (comme le moteur) pour le test Délaissés : les patterns
 * invalidés (slot absent aujourd'hui / cheval ignoré) sont sautés et le
 * moteur tire les suivants — milieuFlux ci-dessus les plafonne à 7. */
function milieuFull(ranked, marg5) {
  const k = 1
  if (ranked.length < 7) return ranked.slice()
  const debut = 6
  const garde = ranked.slice(0, debut)
  const couverts = new Set(garde.flatMap((p) => p.slots))
  const restants = ranked.slice(debut)
  let best = null, bs = -Infinity
  for (const p of restants) {
    let sc = 0, midAll = 0, midTrio = 0
    for (const s of p.slots) sc += (marg5[s] || 0) * (couverts.has(s) ? 1 : 2.2)
    for (const s of p.slots) if (s >= 9 && !couverts.has(s)) midAll++
    for (const s of p.slots.slice(0, 3)) if (s >= 9 && !couverts.has(s)) midTrio++
    sc += 10 * midAll + 10 * midTrio
    if (sc > bs) { bs = sc; best = p }
  }
  return [...garde, best, ...restants.filter((p) => p !== best)]
}
/* Délaissés = exclusionsParStats du moteur : 2 plus faibles top5R en P1-P6
 * + 2 en P7-P14, sur les stats du pool (discipline, repli global). */
function delaisssesNums(P, ordre) {
  const list = ordre.map((c) => {
    const st = P.slotStat[c.slot] || { seen: 0, win: 0, top3: 0, top5: 0 }
    const seen = st.seen || 1
    return { num: c.num, slot: c.slot, winR: st.win / seen, top3R: st.top3 / seen, top5R: st.top5 / seen, top3: st.top3, top5: st.top5, win: st.win }
  })
  const pick = (min, max, n) => list
    .filter((x) => x.slot >= min && x.slot <= max)
    .slice()
    .sort((a, b) => a.top5R - b.top5R || a.top3R - b.top3R || a.winR - b.winR || b.slot - a.slot || a.num - b.num)
    .slice(0, n).map((x) => x.num)
  return { p1p6: pick(1, 6, 2), p7p14: pick(7, 14, 2) }
}

const COMBOS = {
  C0prod: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 0), P.marg5, 1, 'prod'),
  C1sansMilieu: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 0), P.marg5, 0, 'prod'),
  C2milieu2: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 0), P.marg5, 2, 'prod'),
  C3milieuTrio: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 0), P.marg5, 1, 'trio'),
  C4rangTrio1: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 1), P.marg5, 1, 'prod'),
  C5rangTrio2: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 2), P.marg5, 1, 'prod'),
  C6both: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 0), P.marg5, 1, 'both'),
  C7trioPlus: (P) => milieuFlux(rang(P.dedup, P.marg5, P.marg3, 0), P.marg5, 1, 'trioPlus'),
}
const COM_NOMS = Object.keys(COMBOS)
const comAcc = Object.fromEntries(COM_NOMS.map((n) => [n, []]))
const comDisc = Object.fromEntries(COM_NOMS.map((n) => [n, {}]))
const bandOf = (s) => (s == null ? null : s <= 4 ? 1 : s <= 8 ? 2 : s <= 10 ? 3 : s <= 12 ? 4 : 5)
const comBands = Object.fromEntries(COM_NOMS.map((n) => [n, { 1: [0, 0], 2: [0, 0], 3: [0, 0], 4: [0, 0], 5: [0, 0] }]))
const trioBands = Object.fromEntries(COM_NOMS.map((n) => [n, { 3: [0, 0], 4: [0, 0], 5: [0, 0] }]))
const trioBandsDisc = Object.fromEntries(COM_NOMS.map((n) => [n, {}]))
/* section D — Délaissés réellement exclus de la génération ? */
const DEL_NOMS = ['D0prod', 'D1del4', 'D3del2']
const delAcc = Object.fromEntries(DEL_NOMS.map((n) => [n, []]))
const delDisc = Object.fromEntries(DEL_NOMS.map((n) => [n, {}]))

{
  let done = 0
  const cibles = dates.slice(0, LIMIT || undefined)
  const prevByDisc = {}
  const prevAll = []
  for (const date of cibles) {
    const e = db[date]
    const disc = discOf(date, e)
    const prevDisc = prevByDisc[disc] || []
    if (prevAll.length >= 20) {
      const ordre = ordreDuJour(e)
      const slotToNum = {}
      for (const c of ordre) if (c.slot != null) slotToNum[c.slot] = c.num
      const arrivee = e.arrivee.slice(0, 5)
      const pod = arrivee.slice(0, 3)
      const setArr = new Set(arrivee)
      const setPod = new Set(pod)
      const slToday = slotsOf(date)
      const Pdisc = poolOf(prevDisc)
      const P = Pdisc.dedup.length >= 6 ? Pdisc : poolOf(prevAll)
      for (const nom of COM_NOMS) {
        const flux = COMBOS[nom](P)
        const nums = flux.map((p) => p.slots.map((s) => slotToNum[s]))
          .filter((c) => c.length === 5 && c.every(Number.isFinite) && new Set(c).size === 5)
        const base = []
        for (const c of nums) { for (const n of c) { if (base.length >= 8) break; if (!base.includes(n)) base.push(n) } if (base.length >= 8) break }
        const combos = nums.slice(2, 7)
        const hit = (c) => c.filter((n) => setArr.has(n)).length
        const best = combos.reduce((m, c) => Math.max(m, hit(c)), 0)
        const uni = new Set(combos.flat())
        const uniHit = [...uni].filter((n) => setArr.has(n)).length
        const baseHit = base.filter((n) => setArr.has(n)).length
        // trio des combinaisons : les 3 premiers numéros de chaque combinaison
        let tExact = 0, t2 = 0, tBest = 0
        for (const c of combos) {
          const h = c.slice(0, 3).filter((n) => setPod.has(n)).length
          tBest = Math.max(tBest, h)
          if (h === 3) tExact++
          if (h >= 2) t2++
        }
        const row = {
          date, disc, best, uniHit, baseHit, uniSize: uni.size,
          trioExactAny: tExact > 0 ? 1 : 0, trio2Any: t2 > 0 ? 1 : 0, trioBest: tBest,
        }
        comAcc[nom].push(row)
        ;(comDisc[nom][disc] ||= []).push(row)
        for (const n of arrivee) {
          const b = bandOf(slToday[n]); if (!b) continue
          comBands[nom][b][1]++
          if (uni.has(n)) comBands[nom][b][0]++
        }
        for (const n of pod) {
          const b = bandOf(slToday[n]); if (!b || b < 3) continue
          trioBands[nom][b][1]++
          const cell = (trioBandsDisc[nom][disc] ||= { 3: [0, 0], 4: [0, 0], 5: [0, 0] })[b]
          cell[1]++
          const inTrioPref = combos.some((c) => c.slice(0, 3).includes(n))
          if (inTrioPref) { trioBands[nom][b][0]++; cell[0]++ }
        }
      }
      /* ── D) Délaissés exclus ou non — flux complet, consommation moteur ── */
      {
        const fluxFull = milieuFull(rang(P.dedup, P.marg5, P.marg3, 0), P.marg5)
        const del = delaisssesNums(P, ordre)
        const ECHECS = {
          D0prod: new Set(),
          D1del4: new Set([...del.p1p6, ...del.p7p14]),
          D3del2: new Set(del.p1p6),
        }
        for (const nom of DEL_NOMS) {
          const ign = ECHECS[nom]
          const cands = fluxFull
            .map((p) => p.slots.map((s) => slotToNum[s]))
            .filter((c) => c.length === 5 && c.every(Number.isFinite) && new Set(c).size === 5 && !c.some((n) => ign.has(n)))
          const base = []
          for (const c of cands.slice(0, 2)) for (const n of c) { if (base.length >= 8) break; if (!base.includes(n)) base.push(n) }
          const combos = cands.slice(2, 7)
          const hit = (c) => c.filter((n) => setArr.has(n)).length
          const best = combos.reduce((m, c) => Math.max(m, hit(c)), 0)
          const uni = new Set(combos.flat())
          const uniHit = [...uni].filter((n) => setArr.has(n)).length
          const baseHit = base.filter((n) => setArr.has(n)).length
          let tExact = 0, t2 = 0, tBest = 0
          for (const c of combos) {
            const h = c.slice(0, 3).filter((n) => setPod.has(n)).length
            tBest = Math.max(tBest, h)
            if (h === 3) tExact++
            if (h >= 2) t2++
          }
          const row = {
            date, disc, best, uniHit, baseHit, uniSize: uni.size, nCands: cands.length,
            trioExactAny: tExact > 0 ? 1 : 0, trio2Any: t2 > 0 ? 1 : 0, trioBest: tBest,
          }
          delAcc[nom].push(row)
          ;(delDisc[nom][disc] ||= []).push(row)
        }
      }
      done++
    }
    prevAll.push(date)
    ;(prevByDisc[disc] ||= []).push(date)
    if (!QUIET && done % 100 === 0 && done > 0) process.stdout.write(`  ... combos ${done}/${cibles.length}\r`)
  }
  if (!QUIET) process.stdout.write(' '.repeat(40) + '\r')

  console.log('')
  console.log(`  C) COMBINAISONS — ${done} courses, hors échantillon, quinté complet + trio des combinaisons`)
  console.log('     variante       n    5/5    4+     3+    x/5   union5/5 uni4+  uni x/5  trioExact trio≥2  base4+')
  const pctC = (a, b) => pct(a, b)
  const ligneCom = (nom, list) => {
    const n = list.length
    const s = (f) => list.filter(f).length
    const x = n ? list.reduce((a, r) => a + r.best, 0) / n : 0
    const ux = n ? list.reduce((a, r) => a + r.uniHit, 0) / n : 0
    console.log(`     ${nom.padEnd(13)} ${String(n).padStart(4)} ${pctC(s((r) => r.best === 5), n).padStart(6)} ${pctC(s((r) => r.best >= 4), n).padStart(6)} ${pctC(s((r) => r.best >= 3), n).padStart(6)} ${x.toFixed(2)}  ${pctC(s((r) => r.uniHit === 5), n).padStart(8)} ${pctC(s((r) => r.uniHit >= 4), n).padStart(6)}  ${ux.toFixed(2)}   ${pctC(s((r) => r.trioExactAny), n).padStart(8)} ${pctC(s((r) => r.trio2Any), n).padStart(7)} ${pctC(s((r) => r.baseHit >= 4), n).padStart(7)}`)
  }
  for (const nom of COM_NOMS) ligneCom(nom, comAcc[nom])
  console.log('')
  console.log('     par discipline (combos 4+ · union 5/5 · trio ≥2)')
  for (const disc of DISCORDRE) {
    const cells = COM_NOMS.map((nom) => {
      const l = comDisc[nom][disc] || []
      if (!l.length) return `${nom} —`
      const s = (f) => l.filter(f).length
      return `${nom} ${pctC(s((r) => r.best >= 4), l.length)}/${pctC(s((r) => r.uniHit === 5), l.length)}/${pctC(s((r) => r.trio2Any), l.length)}`
    })
    const n = (comAcc.C0prod || []).filter((r) => r.disc === disc).length
    if (n) console.log(`     ${disc.padEnd(10)} n=${String(n).padStart(3)}  ${cells.join('  ')}`)
  }
  console.log('')
  console.log('     couverture de l\'union par bande (arrivants dans ≥1 combinaison)')
  console.log('     variante       P1-4    P5-8    P9-10   P11-12  P13+')
  for (const nom of COM_NOMS) {
    const B = comBands[nom]
    console.log(`     ${nom.padEnd(13)} ${[1, 2, 3, 4, 5].map((b) => pct(B[b][0], B[b][1]).padStart(6)).join(' ')}`)
  }
  console.log('     couverture du TRIO des combinaisons (podium P9+ présent dans un préfixe-3)')
  console.log('     variante       P9-10   P11-12  P13+')
  for (const nom of COM_NOMS) {
    const B = trioBands[nom]
    console.log(`     ${nom.padEnd(13)} ${[3, 4, 5].map((b) => pct(B[b][0], B[b][1]).padStart(6)).join(' ')}`)
  }
  console.log('     couverture du TRIO des combinaisons PAR DISCIPLINE (podium P9+ dans un préfixe-3, P9-18 combiné)')
  for (const disc of DISCORDRE.filter((x) => trioBandsDisc.C0prod[x])) {
    const cells = ['C0prod', 'C3milieuTrio', 'C6both', 'C7trioPlus'].map((nom) => {
      const B = trioBandsDisc[nom][disc] || { 3: [0, 0], 4: [0, 0], 5: [0, 0] }
      const hit = B[3][0] + B[4][0] + B[5][0], tot = B[3][1] + B[4][1] + B[5][1]
      return `${nom} ${pct(hit, tot)}`
    })
    console.log(`     ${disc.padEnd(10)}  ${cells.join('  ')}`)
  }
  const half = Math.floor(done / 2)
  console.log('     moitiés (combos 4+ · union 5/5 · trio ≥2) — C0 vs C3 vs C4 vs C5 vs C6 vs C7')
  for (const nom of ['C0prod', 'C3milieuTrio', 'C4rangTrio1', 'C5rangTrio2', 'C6both', 'C7trioPlus']) {
    const s = (l, f) => pct(l.filter(f).length, l.length)
    const a = comAcc[nom].slice(0, half), b = comAcc[nom].slice(half)
    console.log(`     ${nom.padEnd(13)} 1ère ${s(a, (r) => r.best >= 4)} · ${s(a, (r) => r.uniHit === 5)} · ${s(a, (r) => r.trio2Any)}   |   2ème ${s(b, (r) => r.best >= 4)} · ${s(b, (r) => r.uniHit === 5)} · ${s(b, (r) => r.trio2Any)}`)
  }
  console.log('')
  console.log('  D) DÉLAISSÉS EXCLUS DE LA GÉNÉRATION ? — flux complet (méthode moteur), hors échantillon')
  console.log('     variante       n    5/5    4+     3+    x/5   union5/5 uni4+  trioExact trio≥2  base5/5 base4+')
  for (const nom of DEL_NOMS) {
    const l = delAcc[nom]; const n = l.length
    const s = (f) => l.filter(f).length
    const x = n ? l.reduce((a, r) => a + r.best, 0) / n : 0
    console.log(`     ${nom.padEnd(13)} ${String(n).padStart(4)} ${pct(s((r) => r.best === 5), n).padStart(6)} ${pct(s((r) => r.best >= 4), n).padStart(6)} ${pct(s((r) => r.best >= 3), n).padStart(6)} ${x.toFixed(2)}  ${pct(s((r) => r.uniHit === 5), n).padStart(8)} ${pct(s((r) => r.uniHit >= 4), n).padStart(6)}  ${pct(s((r) => r.trioExactAny), n).padStart(8)} ${pct(s((r) => r.trio2Any), n).padStart(7)} ${pct(s((r) => r.baseHit === 5), n).padStart(8)} ${pct(s((r) => r.baseHit >= 4), n).padStart(7)}`)
  }
  console.log('     par discipline (combos 4+ · union 5/5 · base 4+)')
  for (const disc of DISCORDRE) {
    const cells = DEL_NOMS.map((nom) => {
      const l = delDisc[nom][disc] || []
      if (!l.length) return `${nom} —`
      const s = (f) => l.filter(f).length
      return `${nom} ${pct(s((r) => r.best >= 4), l.length)}/${pct(s((r) => r.uniHit === 5), l.length)}/${pct(s((r) => r.baseHit >= 4), l.length)}`
    })
    const n = (delAcc.D0prod || []).filter((r) => r.disc === disc).length
    if (n) console.log(`     ${disc.padEnd(10)} n=${String(n).padStart(3)}  ${cells.join('  ')}`)
  }
  {
    const halfD = Math.floor(delAcc.D0prod.length / 2)
    console.log('     moitiés (combos 4+ · union 5/5 · base 4+)')
    for (const nom of DEL_NOMS) {
      const s = (l, f) => pct(l.filter(f).length, l.length)
      const a = delAcc[nom].slice(0, halfD), b = delAcc[nom].slice(halfD)
      console.log(`     ${nom.padEnd(13)} 1ère ${s(a, (r) => r.best >= 4)} · ${s(a, (r) => r.uniHit === 5)} · ${s(a, (r) => r.baseHit >= 4)}   |   2ème ${s(b, (r) => r.best >= 4)} · ${s(b, (r) => r.uniHit === 5)} · ${s(b, (r) => r.baseHit >= 4)}`)
    }
  }
}

fs.writeFileSync(path.join(RACINE, 'data', 'exp-trio-disc.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  panneau: Object.fromEntries(PAN_NOMS.map((n) => [n, { total: panAcc[n].length, parDisc: Object.fromEntries(Object.entries(panDisc[n]).map(([d, l]) => [d, { n: l.length, trioExact: l.filter((r) => r.trioExact).length / l.length, trio2: l.filter((r) => r.trio2).length / l.length, gag1win: l.filter((r) => r.gag1win).length / l.length }])) }])),
  combos: Object.fromEntries(COM_NOMS.map((n) => {
    const l = comAcc[n]
    return [n, { n: l.length, c5: l.filter((r) => r.best === 5).length / l.length, c4: l.filter((r) => r.best >= 4).length / l.length, c3: l.filter((r) => r.best >= 3).length / l.length, u5: l.filter((r) => r.uniHit === 5).length / l.length, trioExact: l.filter((r) => r.trioExactAny).length / l.length, trio2: l.filter((r) => r.trio2Any).length / l.length }]
  })),
  panneauRows: Object.fromEntries(PAN_NOMS.map((n) => [n, panAcc[n]])),
  comboRows: Object.fromEntries(COM_NOMS.map((n) => [n, comAcc[n]])),
  delRows: Object.fromEntries(DEL_NOMS.map((n) => [n, delAcc[n]])),
}, null, 1))
console.log('')
console.log('  -> data/exp-trio-disc.json')
