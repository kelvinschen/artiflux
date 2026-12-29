import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { getRequestListener } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { getMimeType } from 'hono/utils/mime'
import type { Library } from '../app/library.ts'
import { Problem, requireValue } from '../core/model.ts'
import { api } from './api.ts'
import { Content } from './content.ts'

// A page reads its own delivery and nothing else. Code generation adds no reach beyond inline scripts.
const guestPolicy = (delivery: string) =>
  [
    'sandbox allow-scripts allow-forms',
    "default-src 'none'",
    `script-src ${delivery} 'unsafe-inline' 'unsafe-eval' blob:`,
    `style-src ${delivery} 'unsafe-inline'`,
    `img-src ${delivery} data: blob:`,
    `font-src ${delivery} data:`,
    `media-src ${delivery} blob:`,
    `connect-src ${delivery} data: blob:`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ')

const hostPolicy =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"

export function createAppServer(lib: Library, web: string) {
  const content = new Content(lib)
  const bridge = `<script>${readFileSync(join(web, 'bridge.js'), 'utf8')}</script>`
  const { host } = new URL(lib.origin)
  const app = new Hono({ strict: false })

  app.use('*', async (c, next) => {
    const guest = c.req.path.match(/^\/content\/[\w@-]+\//)?.[0]
    // Chunk names carry a content hash. Everything else can change under the same address.
    c.header('Cache-Control', c.req.path.startsWith('/chunks/') ? 'max-age=31536000, immutable' : 'no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Content-Security-Policy', guest ? guestPolicy(lib.origin + guest) : hostPolicy)
    // The sandbox has an opaque origin. Its modules, fonts and fetches need CORS even for sibling files.
    if (guest) c.header('Access-Control-Allow-Origin', 'null')
    else c.header('Cross-Origin-Resource-Policy', 'same-origin')
    requireValue(c.req.header('Host') === host, 'DENIED', 'Use the configured Artiflux address.')
    if (c.req.method === 'POST') {
      requireValue(
        c.req.header('Origin') === lib.origin &&
          c.req.header('X-Artiflux') === 'review' &&
          c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/json',
        'DENIED',
        'Submit from the review window.',
      )
    }
    await next()
  })
  app.use('/api/*', (c, next) =>
    bodyLimit({
      maxSize: c.req.path === '/api/captures' ? 16 * 1024 * 1024 : 128 * 1024,
      onError: () => {
        throw new Problem('TOO_LARGE', 'Request too large. Try a smaller selection.')
      },
    })(c, next),
  )
  app.route('/api', api(lib, content))

  app.get('/content/:key{[\\w@-]+}/:file{.+}', async (c) => {
    const { key, file } = c.req.param()
    const bytes = await content.file(key, file)
    // A .ts artifact is TypeScript source here, not an MPEG transport stream.
    const type = (/\.ts$/i.test(file) ? undefined : getMimeType(file)) || 'text/plain; charset=utf-8'
    if (c.req.query('raw') !== undefined) {
      c.header('Content-Type', 'application/octet-stream')
      c.header(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.split('/').at(-1)!)}`,
      )
      return c.body(bytes)
    }
    c.header('Content-Type', type)
    if (!type.startsWith('text/html')) {
      c.header('Accept-Ranges', 'bytes')
      const [, from, to] = c.req.header('Range')?.match(/^bytes=(\d+)-(\d*)$/) ?? []
      if (!from || Number(from) >= bytes.length) return c.body(bytes)
      const part = bytes.subarray(Number(from), to ? Number(to) + 1 : undefined)
      c.header('Content-Range', `bytes ${from}-${Number(from) + part.length - 1}/${bytes.length}`)
      return c.body(part, 206)
    }
    const raw = bytes.toString('utf8')
    // Anything before the doctype except comments would switch the page to quirks mode.
    const boundary = raw.match(/^(?:\s|<!--[\s\S]*?-->|<\?[\s\S]*?\?>)*<!doctype[^>]*>/i)?.[0].length ?? 0
    return c.body(raw.slice(0, boundary) + bridge + raw.slice(boundary))
  })

  app.on('GET', ['/app.js', '/app.css', '/fonts/*', '/chunks/*'], serveStatic({ root: web }))
  app.on(
    'GET',
    ['/', '/a/:id{[a-z0-9]+}', '/a/:id{[a-z0-9]+}/:version{[1-9][0-9]*}', '/preview/:id{[a-z0-9]+}'],
    serveStatic({ root: web, path: 'index.html' }),
  )
  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Unknown route.' } }, 404))
  app.onError((error, c) => {
    if (error instanceof Problem) {
      const { code, message } = error
      const status =
        code === 'CONFLICT'
          ? 409
          : code === 'DENIED'
            ? 403
            : code === 'TOO_LARGE'
              ? 413
              : code.endsWith('NOT_FOUND')
                ? 404
                : 400
      return c.json({ error: { code, message } }, status)
    }
    if (error instanceof HTTPException || error instanceof URIError) {
      return c.json({ error: { code: 'INVALID_REQUEST', message: error.message } }, 400)
    }
    console.error(error)
    return c.json({ error: { code: 'FAILED', message: 'The request could not be completed.' } }, 500)
  })

  const server = createServer(getRequestListener(app.fetch, { overrideGlobalObjects: false }))
  server.once('close', () => content.close())
  return server
}

export async function start(lib: Library, web: string) {
  const server = createAppServer(lib, web)
  const url = new URL(lib.origin)
  server.listen(Number(url.port || 80), url.hostname.replace(/^\[|\]$/g, ''))
  await once(server, 'listening')
  function stop() {
    server.close(() => lib.close())
    server.closeAllConnections()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  return stop
}
