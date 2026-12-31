export interface Auth {
  identify(request: Request): Promise<string | null | undefined> | string | null | undefined
  signIn: string
}

export function createArtiflux(options: { home: string; url: string; auth?: Auth }): {
  fetch(request: Request): Promise<Response> | Response
  close(): void
}
