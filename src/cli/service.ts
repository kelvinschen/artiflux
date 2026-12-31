import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import type { Library } from '../app/library.ts'
import { buildId } from '../paths.ts'
import { type Instance, instanceProof } from '../server/auth.ts'

async function instance(lib: Library) {
  if (lib.shared) return
  try {
    const response = await fetch(`${lib.origin}/api/me`, { redirect: 'error', signal: AbortSignal.timeout(600) })
    if (!response.ok) return
    const { instance } = (await response.json()) as { instance?: Instance }
    return instance && instance.proof === instanceProof(lib, instance.pid, instance.automatic)
      ? instance
      : undefined
  } catch {
    // An unused port and an unrelated process both have no Artiflux identity.
    return
  }
}

export async function stop(lib: Library, known?: Instance) {
  const running = known ?? (await instance(lib))
  if (!running?.automatic) return false
  try {
    process.kill(running.pid, 'SIGTERM')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return true
    throw error
  }
  for (let i = 0; i < 40; i++) {
    await setTimeout(25)
    if ((await instance(lib))?.pid !== running.pid) return true
  }
  return false
}

export async function serveLocal(lib: Library) {
  try {
    const current = await instance(lib)
    if (current && (!current.automatic || current.build === buildId())) return true
    if (process.env.ARTIFLUX_HOST || process.env.ARTIFLUX_URL) return false
    if (current && !(await stop(lib, current))) return false
    const log = openSync(join(lib.home, 'serve.log'), 'a', 0o600)
    try {
      const child = spawn(process.execPath, [process.argv[1], 'serve'], {
        cwd: lib.home,
        detached: true,
        stdio: ['ignore', log, log, 'ipc'],
        env: { ...process.env, ARTIFLUX_HOME: lib.home },
      })
      const started = await new Promise<boolean>((resolve) => {
        child.once('message', () => resolve(true))
        child.once('error', () => resolve(false))
        child.once('exit', () => resolve(false))
      })
      child.unref()
      // Concurrent starters can lose the bind to another instance for this store.
      return started || !!(await instance(lib))
    } finally {
      closeSync(log)
    }
  } catch {
    return false
  }
}
