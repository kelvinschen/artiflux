import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { getRequestListener } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { etag } from 'hono/etag'
import { HTTPException } from 'hono/http-exception'
import { getMimeType } from 'hono/utils/mime'
import { config, Library } from '../app/library.ts'
import { Problem, protocol, requireValue } from '../core/model.ts'
import { api } from './api.ts'
import { type Auth, buildId, type Env, identify, instanceProof } from './auth.ts'
import { Content } from './content.ts'
import { devices } from './device.ts'
import { remote } from './remote.ts'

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

const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i

const webRoot = join(import.meta.dirname, import.meta.filename.endsWith('.ts') ? '../../dist/web' : 'web')

interface ServerOptions {
  web?: string
  automatic?: boolean
  auth?: Auth
}

export function application(lib: Library, { web = webRoot, automatic = false, auth }: ServerOptions = {}) {
  const content = new Content(lib)
  const bridge = `<script>${readFileSync(join(web, 'bridge.js'), 'utf8')}</script>`
  const configured = new URL(lib.origin)
  const local = !lib.shared && loopback.test(configured.hostname)
  const instance = lib.shared
    ? undefined
    : { local, pid: process.pid, build: buildId(), automatic, proof: instanceProof(lib, process.pid, automatic) }
  const app = new Hono<Env>({ strict: false })

  app.use('*', async (c, next) => {
    // A TCP tunnel preserves the browser's Host, including its independently assigned port.
    const host = c.req.header('Host') ?? new URL(c.req.url).host
    const page =
      host === configured.host
        ? configured
        : local && loopback.test(host) && URL.parse(`${configured.protocol}//${host}`)
    requireValue(page && page.port !== '0', 'DENIED', `Use the configured address, ${lib.origin}.`)
    c.set('origin', page.origin)

    const guest = c.req.path.match(/^\/content\/[\w@.-]+\//)?.[0]
    // Chunk names carry a content hash. The other assets are checked again on every load.
    const asset = c.req.path.match(/^\/(chunks\/|fonts\/|brand\/|app\.|file-icons\.)/)?.[1]
    c.header(
      'Cache-Control',
      asset === 'chunks/' ? 'max-age=31536000, immutable' : asset ? 'no-cache' : 'no-store',
    )
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Content-Security-Policy', guest ? guestPolicy(page.origin + guest) : hostPolicy)
    // The sandbox has an opaque origin. Its modules, fonts and fetches need CORS even for sibling files.
    if (guest) c.header('Access-Control-Allow-Origin', 'null')
    else c.header('Cross-Origin-Resource-Policy', 'same-origin')
    await next()
  })
  app.use('*', async (c, next) => {
    c.header('X-Artiflux-Protocol', String(protocol))
    const version = c.req.header('X-Artiflux-Protocol')
    if (version && Number(version) !== protocol)
      throw new Problem('PROTOCOL', `Upgrade the ${Number(version) > protocol ? 'server' : 'CLI'}.`)
    await next()
  })
  const session = identify(lib, auth)
  app.use('/api/*', session)
  app.use('/remote/*', session)
  app.use('*', async (c, next) => {
    // Browsers attach a session by themselves, so a write also has to prove which page it came from.
    if (c.req.method === 'POST' && !c.var.sender && !c.req.path.startsWith('/oauth/')) {
      requireValue(
        c.req.header('Origin') === c.var.origin && c.req.header('X-Artiflux') === 'review',
        'DENIED',
        'Submit from the review window.',
      )
    }
    await next()
  })
  const limits: Record<string, number> = { '/api/complete': 32, '/remote/import': 32, '/remote/deliver': 1024 }
  app.on(
    'POST',
    ['/api/*', '/oauth/*', '/remote/import', '/remote/remove', '/remote/deliver', '/remote/finish'],
    (c, next) =>
      bodyLimit({
        maxSize: (limits[c.req.path] ?? 0.125) * 1024 * 1024,
        onError: () => {
          throw new Problem('TOO_LARGE', 'Request too large. Try a smaller selection.')
        },
      })(c, next),
  )
  app.use('/api/*', async (c, next) => {
    requireValue(
      c.var.author || c.req.path === '/api/login',
      'UNAUTHORIZED',
      'Sign in with a token for this server.',
    )
    await next()
  })
  app.route('/api', api(lib, content, instance, auth))
  if (lib.shared) app.route('/', devices(lib))
  app.route('/remote', remote(lib))

  app.get('/content/:key{[\\w@.-]+}/:file{.+}', async (c) => {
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
      // A sealed address always means the same bytes. HTML also carries the current bridge.
      if (!key.startsWith('draft-')) c.header('Cache-Control', 'private, max-age=86400, immutable')
      c.header('Accept-Ranges', 'bytes')
      const [, from, to] = c.req.header('Range')?.match(/^bytes=(\d+)-(\d*)$/) ?? []
      if (!from || Number(from) >= bytes.length) return c.body(bytes)
      const part = bytes.subarray(Number(from), to ? Number(to) + 1 : undefined)
      c.header('Content-Range', `bytes ${from}-${Number(from) + part.length - 1}/${bytes.length}`)
      return c.body(part, 206)
    }
    const raw = bytes.toString('utf8')
    // Anything before the doctype except comments would switch the page to quirks mode.
    const boundary =
      raw.match(/^(?:\s|<!--(?:(?!-->)[\s\S])*-->|<\?(?:(?!\?>)[\s\S])*\?>)*<!doctype[^>]*>/i)?.[0].length ?? 0
    return c.body(raw.slice(0, boundary) + bridge + raw.slice(boundary))
  })

  app.on(
    'GET',
    ['/app.js', '/app.css', '/file-icons.svg', '/brand/*', '/fonts/*', '/chunks/*'],
    etag(),
    serveStatic({ root: web }),
  )
  const page = serveStatic({ root: web, path: 'index.html' })
  app.on(
    'GET',
    ['/a/:id{[a-z0-9_-]+}', '/a/:id{[a-z0-9_-]+}/:suffix{v[1-9][0-9]*|note@[1-9][0-9]*}'],
    async (c, next) => {
      if (lib.shared) return next()
      const entry = lib.catalog.known(c.req.param('id'))
      if (entry?.remote) {
        const suffix = c.req.param('suffix')
        return c.redirect(
          `${entry.remote}/a/${entry.name}${suffix ? `/${suffix}` : ''}${new URL(c.req.url).search}`,
        )
      }
      return next()
    },
    page,
  )
  app.on('GET', ['/', '/connect', '/preview/:id{[a-z0-9_-]+}'], page)
  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Unknown route.' } }, 404))
  app.onError((error, c) => {
    if (error instanceof Problem) {
      const { code, message } = error
      const status =
        code === 'UNAVAILABLE'
          ? 503
          : code === 'CONFLICT' || code === 'NAME_TAKEN'
            ? 409
            : code === 'DENIED'
              ? 403
              : code === 'UNAUTHORIZED'
                ? 401
                : code === 'TOO_LARGE'
                  ? 413
                  : code.endsWith('NOT_FOUND')
                    ? 404
                    : 400
      return c.json(
        { error: { code, message, signIn: code === 'UNAUTHORIZED' ? auth?.signIn : undefined } },
        status,
      )
    }
    if (error instanceof HTTPException || error instanceof URIError) {
      return c.json({ error: { code: 'INVALID_REQUEST', message: error.message } }, 400)
    }
    console.error(error)
    return c.json({ error: { code: 'FAILED', message: 'The request could not be completed.' } }, 500)
  })

  return { fetch: app.fetch, close: () => content.close() }
}

export function createAppServer(lib: Library, options?: ServerOptions) {
  const app = application(lib, options)
  // A large history may need longer to arrive than Node allows by default.
  const server = createServer(
    { requestTimeout: 0 },
    getRequestListener(app.fetch, { overrideGlobalObjects: false }),
  )
  server.once('close', app.close)
  return server
}

export async function start(options: ServerOptions) {
  requireValue(existsSync(options.web ?? webRoot), 'NOT_BUILT', 'Run pnpm build, then dist/cli.js serve.')
  const settings = config()
  const lib = new Library(settings)
  const server = createAppServer(lib, options)
  server.listen(settings.listen)
  try {
    await once(server, 'listening')
  } catch (error) {
    lib.close()
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    const { host, port } = settings.listen
    throw new Problem('PORT_IN_USE', `${host} port ${port} is taken, perhaps by another artiflux serve.`)
  }
  function stop() {
    server.close(() => lib.close())
    server.closeAllConnections()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  return lib
}
