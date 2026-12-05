import { sessionValide } from './api/_acces.js'
import { next } from '@vercel/functions'

/* Les fichiers publics de données alimentent les écrans du site : ils exigent
 * eux aussi une session. Exception : synthese.json (archive Quinté) doit rester
 * lisible pour la page Générateur. */
export const config = { matcher: ['/data/:path*'] }

export default async function middleware(request) {
  const url = new URL(request.url)
  if (url.pathname === '/data/synthese.json') return next()
  if (await sessionValide(request)) return next()
  return new Response(JSON.stringify({ erreur: 'session requise' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
