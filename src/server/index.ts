import { Library, serverUrl } from '../app/library.ts'
import { web } from '../paths.ts'
import type { createArtiflux as CreateArtiflux } from './public.d.ts'
import { application } from './server.ts'

export const createArtiflux: typeof CreateArtiflux = (options) => {
  const lib = new Library({ home: options.home, origin: serverUrl(options.url), shared: true })
  const app = application(lib, web, false, options.auth)
  return {
    fetch: (request: Request) => app.fetch(request),
    close: () => {
      app.close()
      lib.close()
    },
  }
}
