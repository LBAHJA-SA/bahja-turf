import fs from 'node:fs/promises'
import path from 'node:path'
const ROOT='C:/bahja-TURF'
const SYN=path.join(ROOT,'data','synthese.json')
const PUB=path.join(ROOT,'public','data','synthese.json')
const synth=JSON.parse(await fs.readFile(SYN,'utf8'))
let changed=0
for(const k of Object.keys(synth)){
  const e=synth[k]
  if(!e || e.source!=='cote-reference-pmu') continue
  if(Array.isArray(e.arrivee) && e.arrivee.length>5){ e.arrivee = e.arrivee.slice(0,5); changed++ }
}
await fs.writeFile(SYN, JSON.stringify(synth),'utf8')
await fs.mkdir(path.dirname(PUB),{recursive:true})
await fs.writeFile(PUB, JSON.stringify(synth),'utf8')
console.log(JSON.stringify({changed}))
