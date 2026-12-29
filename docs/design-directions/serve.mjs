import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { join } from 'node:path'
import { config } from '../../src/app/library.ts'

process.env.ARTIFLUX_PORT = process.env.ARTIFLUX_DESIGN_PORT || '4320'
const origin = new URL(config().origin)
const root = join(import.meta.dirname, 'site')
const app = new Hono()
app.use('*', async (c, next) => {
  if (c.req.header('host') !== origin.host) return c.notFound()
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
  )
  await next()
})
app.get('/', serveStatic({ root, path: 'light.html' }))
app.on(
  'GET',
  ['/light.html', '/index.html', '/studio.html', '/graphite.html', '/porcelain.html', '/proof.html'],
  serveStatic({ root }),
)
serve(
  { fetch: app.fetch, hostname: origin.hostname.replace(/^\[|\]$/g, ''), port: Number(origin.port || 80) },
  () => {
    console.log('Artiflux design demos', origin.href)
  },
)
