import { sessionValide } from './api/_acces.js'
import { next } from '@vercel/functions'

/* Les fichiers publics de données alimentent les écrans du site : ils exigent
 * eux aussi une session. Exceptions : synthese.json (archive Quinté),
 * disciplines.json (la discipline exacte de chaque course, dérivée du même
 * archive) et cotes.json (le marché Equidia, 13/12/2026) doivent rester
 * lisibles pour la page Générateur — sans elles la page ne peut pas choisir
 * les 8 chevaux au marché ni afficher la discipline réelle. */
export const config = { matcher: ['/data/:path*'] }

const LIBRES = new Set(['/data/synthese.json', '/data/disciplines.json', '/data/cotes.json'])

export default async function middleware(request) {
  const url = new URL(request.url)
  if (LIBRES.has(url.pathname)) return next()
  if (await sessionValide(request)) return next()
  return new Response(JSON.stringify({ erreur: 'session requise' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
