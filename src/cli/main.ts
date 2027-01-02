#!/usr/bin/env node
import { globSync, readFileSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { text } from 'node:stream/consumers'
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander'
import { Desk, type WatchOptions } from '../app/desk.ts'
import { type DeliveryOptions, Library } from '../app/library.ts'
import { labelPattern, Problem, positionSummary, requireValue } from '../core/model.ts'
import { discussion, location, notice } from './feedback.ts'
import { deviceToken } from './login.ts'
import { serveLocal, stop } from './service.ts'

process.stdout.on('error', (err) => {
  if (err.code !== 'EPIPE') throw err
  process.exit(0)
})

const program: Command = new Command()
  .name('artiflux')
  .description('Artifact delivery and review, on this machine or a shared server')
  .option('--json', 'print machine-readable output')
  .helpCommand(false)
  .configureHelp({ showGlobalOptions: true })
  .exitOverride()
  .configureOutput({ writeErr: () => {} })
  .action(() => program.outputHelp())
  .addHelpText(
    'afterAll',
    `
  night-review          latest delivery / open notes / watch all versions
  night-review/v3       one specific version
  night-review/note@5   a single discussion, including replies
  Use an ID or full link to distinguish names on different sites.`,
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

const offline = (serving: boolean) => (serving ? [] : ['Not serving. Check ARTIFLUX_PORT or run artiflux serve.'])

function readSkill(path: string) {
  const dir = join(import.meta.dirname, 'skills/artiflux')
  requireValue(
    globSync('**/*.md', { cwd: dir }).includes(normalize(path)),
    'NOT_FOUND',
    'Choose a document listed in artiflux skill.',
  )
  process.stdout.write(readFileSync(join(dir, path)))
}
const guide = program
  .command('skill')
  .description('Read the Artiflux agent workflow')
  .action(() => readSkill('SKILL.md'))
guide.command('read <path>').description('Read a topic such as references/feedback.md').action(readSkill)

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
    const { start } = await import('../server/server.ts')
    const { origin, shared, catalog } = await start({ automatic: Boolean(process.send) })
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
  .description('Find local and known team Artifacts by name, title, work or starting directory, or ID')
  .option('--size', 'sort by Git disk usage at this store')
  .option('--trash', 'find removed Artifacts during the 30-day recovery period')
  .action((query: string | undefined, options: { size?: boolean; trash?: boolean }) => {
    const data = library().list(query, options)
    print(data, () =>
      data.artifacts.map((a) =>
        [
          a.latest_ref ?? a.name,
          a.id,
          a.title,
          a.server ?? `${a.open_annotations} open`,
          a.deleted_at && `removed ${a.deleted_at}`,
          a.bytes === undefined ? '' : `${a.bytes} bytes`,
          a.working_directory,
        ]
          .filter(Boolean)
          .join('  '),
      ),
    )
  })

program
  .command('preview <dir>')
  .description('Preview the working directory without delivering')
  .action(async (dir: string) => {
    const draft = library().preview(dir)
    const data = { ...draft, serving: await serveLocal(library()) }
    print(data, () => [
      ...data.views.map((v) => v.path),
      ...data.skipped.map((path) => `skipped  ${path}`),
      data.url,
      ...offline(data.serving),
    ])
  })

program
  .command('deliver <dir>')
  .description(
    'Deliver a folder and return its stable link and fixed version. Use ~/.artiflux/work/<name> or --name',
  )
  .addHelpText(
    'after',
    `
  A single index.canvas, index.html, index.htm, index.md or README.md needs no setup.
  To choose or order entries, add artiflux.json to the delivery root:
  {"views":[{"title":"Report","path":"review.md"},{"title":"Prototype","path":"index.html"}]}
  Send the stable url to readers. Use ref to name this exact delivery.`,
  )
  .addOption(messageOption('summarize visible changes on the first line, then add optional review instructions'))
  .addOption(new Option('--name <name>', 'choose a unique kebab-case name on first delivery').conflicts('to'))
  .addOption(new Option('--title <title>', 'optional display title on first delivery').conflicts('to'))
  .option('--to <ref>', 'continue an Artifact, optionally pinning the expected latest version')
  .action(async (dir: string, options: DeliveryOptions) => {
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
  .description(
    'Inspect an Artifact, restore a missing managed work folder with show NAME, or read fixed originals',
  )
  .action(async (ref: string, paths: string[]) => {
    const data = await desk().show(ref, paths)
    print(data, () => [
      `${data.ref}  ${data.title}  ${data.id}  ${data.message}`,
      data.url,
      `Work: ${data.working_directory ?? '(no directory here)'}${data.undelivered_changes ? '  (undelivered changes)' : ''}`,
      ...(data.versions?.map((v) => `${v.ref}  ${v.author}  ${v.created_at}  ${v.message}`) ?? []),
      ...(data.files || data.directories
        ? []
        : [...data.views.map((v) => `View: ${v.title}  ${v.path}`), ...data.root]),
      ...(data.directories?.flatMap((d) => d.entries.map((child) => d.path + child)) ?? []),
      ...(data.snapshot_directory && !data.files ? [data.snapshot_directory] : []),
      ...(data.positions?.map((p) => location(positionSummary(p))) ?? []),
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
  .addHelpText(
    'after',
    `
  artiflux annotate night-review          Open notes across versions and latest page results
  artiflux annotate night-review/note@5   Original quote and full conversation
  artiflux annotate night-review/v3       All notes on that version

  artiflux annotate night-review/v3 review.md:5-7 -m 'Why this number?'
  artiflux annotate night-review/note@5 --resolve -m 'Verified'`,
  )
  .action(
    async (
      ref: string,
      target: string | undefined,
      options: { resolve?: boolean; reopen?: boolean; message?: string },
    ) => {
      const action = options.resolve ? 'resolve' : options.reopen ? 'reopen' : undefined
      if (action || options.message) {
        const saved = await desk().annotate({ ref, target, action, message: options.message })
        print(saved, () => [`${saved.note_ref}  ${saved.status}`, saved.url])
      } else {
        const data = await desk().feedback(ref, target)
        print(data, () => discussion(data))
      }
    },
  )

program
  .command('diff <from> <to>')
  .description('Compare two fixed deliveries of one artifact')
  .action(async (from: string, to: string) => {
    const data = await desk().diff(from, to)
    print(data, () => [
      `${data.from} → ${data.to}`,
      ...Object.entries(data.changes).map(([p, status]) => `${status}  ${p}`),
    ])
  })

program
  .command('watch <ref>')
  .description('Stream new browser feedback without replaying past submissions')
  .addOption(new Option('--only <type>', 'filter by type').choices(['note', 'reply', 'result']))
  .option('--once', 'exit after the first matching submission')
  .option('--timeout <seconds>', 'exit successfully after this many seconds', (value) => {
    if (!/^[1-9]\d{0,5}$/.test(value)) throw new InvalidArgumentError('Use whole seconds.')
    return Number(value)
  })
  .addHelpText(
    'after',
    `
  artiflux watch night-review --json
  artiflux watch night-review/v3 --only note --once --timeout 540
  artiflux watch night-review/note@5 --once

  With --json, stdout contains one JSON object per line. Notes submitted
  together share one line. Readiness and errors go to stderr.`,
  )
  .action(async (ref: string, options: WatchOptions) => {
    const ready = () => console.error(plain(`Watching ${ref}`))
    for await (const input of desk().watch(ref, options, ready)) print(input, () => notice(input))
  })

program
  .command('share <artifact> [server]')
  .description('Preview or confirm sharing the entire history and feedback')
  .option('--as <name>', 'use this name at both sites on first share')
  .option('--yes', 'confirm the transfer')
  .action(async (artifact: string, server: string | undefined, options: { yes?: boolean; as?: string }) => {
    const data = await desk().share(artifact, server, options)
    print(data, () =>
      data.shared
        ? [data.url]
        : [
            `${data.name}  ${data.server}`,
            data.url,
            `${data.versions} versions, ${data.annotations} annotations, ${data.results} results. All files ever delivered:`,
            ...data.files.map((path) => `  ${path}`),
            'All members can see this history and future deliveries. Add --yes to share.',
          ],
    )
  })

for (const verb of ['remove', 'restore']) {
  const restore = verb === 'restore'
  program
    .command(`${verb} <artifacts...>`)
    .description(
      restore
        ? 'Restore Artifacts from the trash at each owning site'
        : 'Move Artifacts to the trash for 30 days, keeping working directories',
    )
    .action(async (refs: string[]) => {
      const client = desk()
      const items = []
      for (const ref of refs) {
        try {
          const { id, server, deleted } = await client.trash(ref, restore)
          items.push({ ref, id, server, deleted_at: deleted === null ? null : new Date(deleted).toISOString() })
        } catch (error) {
          process.exitCode = 1
          items.push({
            ref,
            error: {
              code: error instanceof Problem ? error.code : 'FAILED',
              message: error instanceof Error ? error.message : String(error),
            },
          })
        }
      }
      const results = { items }
      print(results, () =>
        results.items.map((item) =>
          item.error
            ? `${item.ref}  ${item.error.code}  ${item.error.message}`
            : `${item.ref}  ${restore ? 'restored' : 'in trash for 30 days'}  ${item.server ?? 'local'}`,
        ),
      )
    })
}

program
  .command('login [url]')
  .description('Authorize this device or list signed-in sites')
  .option('--token', 'read a token from standard input')
  .action(async (url: string | undefined, options: { token?: boolean }) => {
    if (!url) {
      requireValue(!options.token, 'USAGE', 'Specify the server URL.')
      const servers = library()
        .catalog.remotes()
        .map(({ url, author }) => ({ url, author }))
      print({ servers }, () => servers.map((s) => `${s.url}  ${s.author}`))
      return
    }
    const data = await desk().login(
      url,
      options.token ? (await text(process.stdin)).trim() : await deviceToken(url),
    )
    print(data, () => [`${data.url}  signed as ${data.signed_as}`])
  })

program
  .command('logout <host>')
  .description('Forget this login and keep Artifact references')
  .action((host: string) => {
    const { url } = desk().server(host)
    library().catalog.logout(url)
    print({ url }, () => [`${url}  signed out`])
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
    if (program.opts().json) {
      const output = JSON.stringify({ error: { code, message } })
      if (program.args[0] === 'watch') console.error(output)
      else console.log(output)
    } else console.error(plain(`${code}: ${message}`))
    process.exitCode = code === 'USAGE' ? 2 : 1
  }
} finally {
  lib?.close()
}
