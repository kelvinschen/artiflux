#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander'
import { Desk } from '../app/desk.ts'
import { Library } from '../app/library.ts'
import { type Feedback, labelPattern, Problem, requireValue } from '../core/model.ts'
import { web } from '../paths.ts'
import { skill } from './guide.ts'
import { serveLocal, stop } from './service.ts'

process.stdout.on('error', (err) => {
  if (err.code !== 'EPIPE') throw err
})

const program: Command = new Command()
  .name('artiflux')
  .description('Artifact delivery and review, on this machine or a shared server')
  .option('--json', 'print machine-readable output')
  .option('--skill', 'print the workflow for agents')
  .helpCommand(false)
  .configureHelp({ showGlobalOptions: true })
  .exitOverride()
  .configureOutput({ writeErr: () => {} })
  .on('option:skill', () => {
    console.log(skill)
    throw new CommanderError(0, 'artiflux.skill', '')
  })
  .action(() => program.outputHelp())
  .addHelpText(
    'afterAll',
    `
  ID          show latest delivery / annotate open notes across versions
  ID@N        one delivery and its full feedback
  ID@N#note   a single discussion, including replies`,
  )

function messageOption(description: string) {
  return new Option('-m, --message <text>', description).argParser((value) => {
    if (!value.trim()) throw new InvalidArgumentError('Write a non-empty message.')
    return value.trim()
  })
}

/** Others write notes, messages and file names. None of them may steer this terminal. */
const plain = (text: string) => text.replace(/[^\P{Cc}\n\t]/gu, '')

function print(data: unknown, lines: () => string[]) {
  console.log(program.opts().json ? JSON.stringify(data) : plain(lines().join('\n')))
}

// Text from a page or a person can span lines. Keep every one of them under its own heading.
const nested = (text: string) => text.replaceAll('\n', '\n    ')

function discussion(data: Feedback) {
  const scope = data.ref.includes('@') ? 'notes' : 'open notes'
  const lines = [`${data.ref} · ${data.annotations.length} ${scope} · latest ${data.latest_ref}`]
  for (const note of data.annotations) {
    lines.push('', `${note.note_ref}  ${note.status}  ${note.author}  ${note.created_at}  ${note.target ?? ''}`)
    for (const p of note.positions) lines.push(`  ${JSON.stringify(p)}`)
    if (note.screenshot)
      lines.push(`  PNG ${note.screenshot.width}×${note.screenshot.height} · artiflux show '${note.note_ref}'`)
    lines.push(`  ${nested(note.text) || '[withdrawn]'}`)
    for (const reply of note.replies)
      lines.push(`  ↳ ${reply.action}  ${reply.author}  ${reply.created_at}  ${nested(reply.text ?? '')}`)
  }
  for (const result of data.results ?? [])
    lines.push('', `${result.target}  ${result.key}  ${JSON.stringify(result.payload)}`)
  return lines
}

// Help, the Skill and invalid invocations never open the store.
let lib: Library | undefined
function library() {
  lib ??= new Library()
  return lib
}

/** 'web' is reserved for the review window, so an agent cannot sign as the person there. */
function author() {
  const name = process.env.ARTIFLUX_AUTHOR?.trim() || 'cli'
  requireValue(
    name !== 'web' && labelPattern.test(name),
    'INVALID_AUTHOR',
    'Set ARTIFLUX_AUTHOR to a short plain name other than web.',
  )
  return name
}
const desk = () => new Desk(library(), author())

/** Never an argument: those end up in the shell history and the process list. */
async function readToken() {
  if (!process.stdin.isTTY) return (await text(process.stdin)).trim()
  process.stderr.write('Token: ')
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() })
  const prompt = createInterface({ input: process.stdin, output: silent, terminal: true })
  const token = await prompt.question('')
  prompt.close()
  process.stderr.write('\n')
  return token.trim()
}

const offline = (serving: boolean) => (serving ? [] : ['Not serving. Check ARTIFLUX_PORT or run artiflux serve.'])

program
  .command('stop')
  .description('Stop the background server for this store')
  .action(async () => {
    const stopped = await stop(library())
    print({ stopped }, () => [stopped ? 'Stopped.' : 'No matching background server.'])
  })

program
  .command('serve')
  .description('Open the review window for people, until interrupted')
  .action(async () => {
    requireValue(existsSync(web), 'NOT_BUILT', 'Run pnpm build, then dist/cli.js serve.')
    const { start } = await import('../server/server.ts')
    const { origin, shared, catalog } = await start(web, Boolean(process.send))
    if (process.send) {
      process.send('listening')
      process.disconnect()
    }
    print({ url: origin, shared }, () => [
      `Artiflux  ${origin}`,
      ...(shared && !catalog.tokens().length ? ['Nobody can sign in yet. Run: artiflux token add NAME'] : []),
    ])
  })

program
  .command('list [query]')
  .description('Find recent deliveries by name, directory or ID')
  .action(async (query?: string) => {
    const data = await desk().list(query)
    print(data, () => [
      ...data.artifacts.map((a) =>
        [
          a.latest_ref,
          a.name,
          `${a.open_annotations} open`,
          ...('server' in a ? [`on ${a.server}`] : []),
          a.working_directory ?? '(no directory here)',
        ].join('  '),
      ),
      ...(data.unreachable?.map(({ server, reason }) => `${server} is missing: ${reason}`) ?? []),
    ])
  })

program
  .command('preview <dir>')
  .description('Preview the working directory without delivering')
  .action(async (dir: string) => {
    const draft = library().preview(dir)
    const data = { ...draft, serving: await serveLocal(library()) }
    print(data, () => [
      data.entry,
      ...data.skipped.map((path) => `skipped  ${path}`),
      data.url,
      ...offline(data.serving),
    ])
  })

program
  .command('deliver <dir>')
  .description('Pin a snapshot or reuse the current delivery')
  .addOption(messageOption('describe this delivery'))
  .option('--file <path>', 'open this relative file in the returned link')
  .option('--to <ref>', 'continue this artifact from another directory or machine')
  .action(async (dir: string, options: { message?: string; file?: string; to?: string }) => {
    const receipt = await desk().deliver(dir, options)
    const data = {
      ...receipt,
      serving: new URL(receipt.url).origin !== library().origin || (await serveLocal(library())),
    }
    print(data, () => [
      `${data.ref}  ${data.created ? 'delivered' : 'unchanged'}  ${data.message}`,
      ...data.skipped.map((path) => `skipped  ${path}`),
      data.url,
      ...offline(data.serving),
    ])
  })

program
  .command('show <ref> [path...]')
  .description('Inspect an artifact, delivery or original files')
  .action(async (ref: string, paths: string[]) => {
    const data = await desk().show(ref, paths)
    print(data, () => [
      `${data.ref}  ${data.message}`,
      data.url,
      `Work: ${data.working_directory ?? '(no directory here)'}${data.undelivered_changes ? '  (undelivered changes)' : ''}`,
      ...(data.versions?.map((v) => `${v.ref}  ${v.author}  ${v.created_at}  ${v.message}`) ?? []),
      ...(data.files || data.directories ? [] : data.root),
      ...(data.directories?.flatMap((d) => d.entries.map((child) => d.path + child)) ?? []),
      ...(data.screenshot_file ? [data.screenshot_file] : []),
      ...(data.files?.map((f) => f.snapshot_file) ?? []),
    ])
  })

program
  .command('annotate <ref> [target]')
  .description('Read feedback, add an annotation or reply')
  .addOption(messageOption('new annotation, reply or optional resolution message'))
  .addOption(new Option('--resolve', 'mark a thread as resolved').conflicts('reopen'))
  .option('--reopen', 'return a thread to open')
  .addOption(
    new Option('--wait <seconds>', 'return the notes that need your answer as soon as there are any')
      .conflicts(['message', 'resolve', 'reopen'])
      .argParser((value) => {
        if (!/^[1-9]\d{0,5}$/.test(value)) throw new InvalidArgumentError('Use whole seconds.')
        return Number(value)
      }),
  )
  .addHelpText(
    'after',
    `
  artiflux annotate ID --wait 540
  artiflux annotate ID@N review.md:5-7 -m 'Why this number?'
  artiflux annotate 'ID@N#note' --resolve -m 'Verified'`,
  )
  .action(
    async (
      ref: string,
      target: string | undefined,
      options: { resolve?: boolean; reopen?: boolean; message?: string; wait?: number },
    ) => {
      const action = options.resolve ? 'resolve' : options.reopen ? 'reopen' : undefined
      if (action || options.message) {
        const saved = await desk().annotate({ ref, target, action, message: options.message })
        print(saved, () => [`${saved.note_ref}  ${saved.status}`, saved.url])
      } else {
        const data = options.wait
          ? await desk().wait(ref, options.wait, target)
          : await desk().feedback(ref, target)
        print(data, () => discussion(data))
      }
    },
  )

program
  .command('diff <from> <to>')
  .description('Compare two fixed deliveries of one artifact')
  .action(async (from: string, to: string) => {
    const data = await desk().diff(from, to)
    print(data, () => [data.url, ...Object.entries(data.changes).map(([p, status]) => `${status}  ${p}`)])
  })

program
  .command('publish <id> [server]')
  .description('Move an artifact with its history and feedback to a server')
  .option('--yes', 'upload it, instead of showing what would be uploaded')
  .action(async (id: string, server: string | undefined, options: { yes?: boolean }) => {
    const data = await desk().publish(id, server, options.yes ?? false)
    print(data, () => [
      `${data.id}  ${data.published ? 'published to' : 'would be published to'} ${data.server}`,
      `${data.versions} versions, ${data.annotations} annotations, ${data.latest_bytes} bytes in the latest delivery. All files ever delivered:`,
      ...data.files.map((path) => `  ${path}`),
      data.published ? data.url : 'Everyone on that server can read all of it. Add --yes to upload.',
    ])
  })

program
  .command('remove <id>')
  .description('Delete an artifact with its history and feedback, also from its server')
  .action(async (id: string) => {
    const data = await desk().remove(id)
    print(data, () => [`${data.id}  removed from ${data.removed_from}`])
  })

const remote = program.command('remote').description('Servers this machine can publish to')
remote
  .command('add <name> <url>')
  .description('Connect a server, reading its token from the terminal or standard input')
  .action(async (name: string, url: string) => {
    const data = await desk().addServer(name, url, await readToken())
    print(data, () => [`${data.name}  ${data.url}  signed as ${data.signed_as}`])
  })
remote
  .command('list')
  .description('Show connected servers')
  .action(() => {
    const remotes = library()
      .catalog.remotes()
      .map(({ name, url, author }) => ({ name, url, author }))
    print({ remotes }, () => remotes.map((r) => `${r.name}  ${r.url}  ${r.author}`))
  })
remote
  .command('remove <name>')
  .description('Forget a server and its token')
  .action((name: string) => {
    library().catalog.removeRemote(name)
    print({ name }, () => [`${name}  forgotten`])
  })

const token = program.command('token').description('On a shared server: who can sign in')
token
  .command('add <name>')
  .description('Issue a token for a person or agent. It is shown only once')
  .action((name: string) => {
    requireValue(name !== 'web' && labelPattern.test(name), 'INVALID_NAME', 'Use a short plain name.')
    const value = library().catalog.addToken(name)
    print({ name, token: value }, () => [value])
  })
token
  .command('list')
  .description('Show who has a token')
  .action(() => {
    const tokens = library().catalog.tokens()
    print({ tokens }, () => tokens.map((t) => `${t.name}  ${t.created_at}`))
  })
token
  .command('remove <name>')
  .description('Revoke a token and end its sessions')
  .action((name: string) => {
    library().catalog.removeToken(name)
    print({ name }, () => [`${name}  revoked`])
  })

try {
  await program.parseAsync()
} catch (error) {
  if (error instanceof CommanderError && !error.exitCode) process.exitCode = 0
  else {
    const code = error instanceof Problem ? error.code : error instanceof CommanderError ? 'USAGE' : 'FAILED'
    const message = error instanceof Error ? error.message : String(error)
    if (process.argv.includes('--json')) console.log(JSON.stringify({ error: { code, message } }))
    else console.error(plain(`${code}: ${message}`))
    process.exitCode = code === 'USAGE' ? 2 : 1
  }
} finally {
  lib?.close()
}
