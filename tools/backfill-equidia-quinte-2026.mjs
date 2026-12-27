#!/usr/bin/env node
/**
 * tools/backfill-equidia-quinte-2026.mjs
 * Archive QUINTE 2026 uniquement (1 course/jour) depuis Equidia serverApp-state.
 * Source: https://www.equidia.fr/courses/{date}/R{r}/C{c}
 * Sortie: data/equidia-quinte-2026.json (clé = date) — incrémental, ne réécrit pas l'existant.
 * Champs gardés: num, nom, intention_deferrer, cote(rapp_evol), rapp_ref, tendance, favori, heure.
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const SYN = path.join(ROOT, 'data', 'synthese.json')
const OUT = path.join(ROOT, 'data', 'equidia-quinte-2026.json')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

function loadJson(p, fb) { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return fb } }
function saveJson(p, obj) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(obj, null, 2), 'utf8') }
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

function parseRC(courseId) {
  const m = String(courseId || '').match(/R(\d+)_C(\d+)/i)
  return m ? { r: Number(m[1]), c: Number(m[2]) } : null
}

async function fetchOne(date, r, c) {
  const url = `https://www.equidia.fr/courses/${date}/R${r}/C${c}`
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, signal: AbortSignal.timeout(25000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const html = await res.text()
  const m = html.match(/<script id="serverApp-state" type="application\/json">([\s\S]*?)<\/script>/)
  if (!m) throw new Error('serverApp-state introuvable')
  const txt = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  const st = JSON.parse(txt)
  const key = Object.keys(st).find(k => k.includes('pari_simple') && k.includes(`/R${r}/C${c}`)) || Object.keys(st).find(k => k.includes('pari_simple'))
  const arr = key ? st[key] : null
  if (!Array.isArray(arr) || !arr.length) throw new Error('pari_simple vide')
  const partants = arr.map(x => ({
    num: Number(x.num_partant),
    nom: x.cheval?.nom_cheval || null,
    deferre: x.cheval?.intention_deferrer ?? null,
    cote: x.rapp_evol ?? null,
    rapp_ref: x.rapp_ref ?? null,
    tendance: x.tendance_signe ?? null,
    favori: !!x.favori,
    heure: x.heure_rap_evol ?? null,
  })).filter(x => Number.isFinite(x.num)).sort((a,b)=>a.num-b.num)
  return { date, r, c, courseId: `${date}_R${r}_C${c}`, source: 'equidia', url, partants }
}

async function main() {
  const syn = loadJson(SYN, {})
  const out = loadJson(OUT, {})
  const dates = Object.keys(syn).filter(d => d.startsWith('2026-')).sort()
  const force = process.argv.includes('--force')
  let done = 0, skip = 0, err = 0
  for (const date of dates) {
    const rec = syn[date] || {}
    const rc = parseRC(rec.courseId)
    if (!rc) { console.log('SKIP no courseId', date); skip++; continue }
    if (!force && out[date]?.partants?.length) { skip++; continue }
    try {
      const row = await fetchOne(date, rc.r, rc.c)
      // garde l'arrivée connue de l'archive synthèse (ne pas inventer)
      row.arrivee = Array.isArray(rec.arrivee) ? rec.arrivee : null
      row.hippodrome = rec.hippodrome ?? null
      row.discipline = rec.discipline ?? null
      out[date] = row
      done++
      console.log('OK', date, `R${rc.r}C${rc.c}`, 'partants=', row.partants.length, 'deferre=', row.partants.filter(p=>p.deferre).length)
      if (done % 10 === 0) saveJson(OUT, out)
      await sleep(1200)
    } catch (e) {
      err++
      console.log('ERR', date, e.message)
      await sleep(800)
    }
  }
  saveJson(OUT, out)
  console.log('DONE done=', done, 'skip=', skip, 'err=', err, 'total=', Object.keys(out).length)
}

main().catch(e => { console.error(e); process.exit(1) })
