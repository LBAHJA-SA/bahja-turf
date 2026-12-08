import { sessionValide } from './api/_acces.js'
import { next } from '@vercel/functions'

/* Les fichiers publics de données alimentent les écrans du site : ils exigent
 * eux aussi une session. Exceptions : synthese.json (archive Quinté) et
 * disciplines.json (la discipline exacte de chaque course, dérivée du même
 * archive) doivent rester lisibles pour la page Générateur. */
export const config = { matcher: ['/data/:path*'] }

const LIBRES = new Set(['/data/synthese.json', '/data/disciplines.json'])

export default async function middleware(request) {
  const url = new URL(request.url)
  if (LIBRES.has(url.pathname)) return next()
  if (await sessionValide(request)) return next()
  return new Response(JSON.stringify({ erreur: 'session requise' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
