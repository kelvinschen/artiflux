import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander'
import { annotate, feedback, review, reviewed } from '../app/annotations.ts'
import { Library } from '../app/library.ts'
import { type Feedback, Problem, requireValue } from '../core/model.ts'
import { parseRef } from '../core/refs.ts'
import { skill } from './guide.ts'

process.stdout.on('error', (err) => {
  if (err.code !== 'EPIPE') throw err
})

const program: Command = new Command()
  .name('artiflux')
  .description('Local artifact delivery and review')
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
  ID          show latest delivery / annotate open notes across versions, plus the latest review
  ID@N        one delivery and its full feedback
  ID@N#note   a single discussion, including replies`,
  )

function messageOption(description: string) {
  return new Option('-m, --message <text>', description).argParser((value) => {
    if (!value.trim()) throw new InvalidArgumentError('Write a non-empty message.')
    return value.trim()
  })
}

function print(data: unknown, lines: () => string[]) {
  console.log(program.opts().json ? JSON.stringify(data) : lines().join('\n'))
}

// Text from a page or a person can span lines. Keep every one of them under its own heading.
const nested = (text: string) => text.replaceAll('\n', '\n    ')

function discussion(data: Feedback) {
  const scope = data.ref.includes('@') ? 'notes' : 'open notes'
  const lines = [`${data.ref} · ${data.annotations.length} ${scope} · latest ${data.latest_ref}`]
  if (data.review) {
    const { verdict, author, created_at, message } = data.review
    lines.push(`${verdict}  ${author}  ${created_at}${message ? `  ${nested(message)}` : ''}`)
  }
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
    name !== 'web' && name.length <= 64 && !/\p{Cc}/u.test(name),
    'INVALID_AUTHOR',
    'Set ARTIFLUX_AUTHOR to a short name other than web.',
  )
  return name
}

/** Whether the returned link opens right now, from this same store. */
async function serving(id: string) {
  const { origin, history } = library()
  try {
    const response = await fetch(`${origin}/api/head?ref=${id}`, { signal: AbortSignal.timeout(1500) })
    return response.ok && ((await response.json()) as { commit: string }).commit === history.head(id)
  } catch {
    return false
  }
}
const offline = (serving: boolean) => (serving ? [] : ['Not serving yet. Run: artiflux serve'])

program
  .command('serve')
  .description('Open the review window for people, until interrupted')
  .action(async () => {
    const web = join(import.meta.dirname, 'web')
    requireValue(existsSync(web), 'NOT_BUILT', 'Run pnpm build, then dist/cli.js serve.')
    const { start } = await import('../server/server.ts')
    const { origin } = library()
    try {
      await start(library(), web)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      throw new Problem('PORT_IN_USE', `${origin} is taken, perhaps by another artiflux serve.`)
    }
    print({ url: origin }, () => [`Artiflux  ${origin}`])
    // The server now owns the store and closes it when stopped.
    lib = undefined
  })

program
  .command('list [query]')
  .description('Find recent deliveries by name, directory or ID')
  .action((query?: string) => {
    const data = library().list(query)
    print(data, () =>
      data.artifacts.map(
        (a) =>
          `${a.latest_ref}  ${a.name}  ${a.open_annotations} open  ${a.review?.verdict ?? 'not reviewed'}  ${a.working_directory ?? '(offline)'}`,
      ),
    )
  })

program
  .command('preview <dir>')
  .description('Preview the working directory without delivering')
  .action(async (dir: string) => {
    const { id, ...draft } = library().preview(dir)
    const data = { ...draft, serving: await serving(id) }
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
  .option('--to <id>', 'continue this artifact after its directory moved')
  .action(async (dir: string, options: { message?: string; file?: string; to?: string }) => {
    const receipt = library().deliver(dir, options.message, options.file, options.to)
    const data = { ...receipt, serving: await serving(parseRef(receipt.ref, library().origin).id) }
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
    const data = await library().show(ref, paths)
    print(data, () => [
      `${data.ref}  ${data.message}`,
      data.url,
      `Work: ${data.working_directory ?? '(offline)'}${data.undelivered_changes ? '  (undelivered changes)' : ''}`,
      ...(data.versions?.map((v) => `${v.ref}  ${v.created_at}  ${v.message}`) ?? []),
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
  .addOption(new Option('--resolve', 'mark a thread as handled').conflicts('reopen'))
  .option('--reopen', 'return a thread to open')
  .addHelpText(
    'after',
    `
  artiflux annotate ID@N review.md:5-7 -m 'Check these lines'
  artiflux annotate 'ID@N#note' --resolve -m 'Verified'`,
  )
  .action(
    (
      ref: string,
      target: string | undefined,
      options: { resolve?: boolean; reopen?: boolean; message?: string },
    ) => {
      const action = options.resolve ? 'resolve' : options.reopen ? 'reopen' : undefined
      if (action || options.message) {
        const saved = annotate(library(), { ref, target, action, message: options.message }, undefined, author())
        print(saved, () => [`${saved.note_ref}  ${saved.status}`, saved.url])
      } else {
        const data = feedback(library(), ref, target)
        print(data, () => discussion(data))
      }
    },
  )

program
  .command('review <ref>')
  .description('Conclude one delivery, or wait for its conclusion')
  .addOption(new Option('--approve', 'accept this delivery').conflicts(['requestChanges', 'wait']))
  .addOption(new Option('--request-changes', 'ask for another delivery').conflicts('wait'))
  .addOption(messageOption('explain the conclusion').conflicts('wait'))
  .option('--wait <seconds>', 'return the feedback once concluded, or when the time is up', (value) => {
    if (!/^[1-9]\d{0,5}$/.test(value)) throw new InvalidArgumentError('Use whole seconds.')
    return Number(value)
  })
  .addHelpText(
    'after',
    `
  artiflux review ID@N --wait 540
  artiflux review ID@N --request-changes -m 'The night palette is still too dark'`,
  )
  .action(
    async (
      ref: string,
      options: { approve?: boolean; requestChanges?: boolean; message?: string; wait?: number },
    ) => {
      if (options.wait) {
        const data = await reviewed(library(), ref, options.wait)
        print(data, () => discussion(data))
        return
      }
      requireValue(
        options.approve || options.requestChanges,
        'VERDICT_REQUIRED',
        'Add --approve, --request-changes or --wait SECONDS.',
      )
      const verdict = options.approve ? 'approved' : 'changes_requested'
      const saved = review(library(), { ref, verdict, message: options.message }, author())
      print(saved, () => [`${saved.ref}  ${saved.verdict}`])
    },
  )

program
  .command('diff <from> <to>')
  .description('Compare two fixed deliveries of one artifact')
  .action((from: string, to: string) => {
    const data = library().diff(from, to)
    print(data, () => [data.url, ...Object.entries(data.changes).map(([p, status]) => `${status}  ${p}`)])
  })

try {
  await program.parseAsync()
} catch (error) {
  if (error instanceof CommanderError && !error.exitCode) process.exitCode = 0
  else {
    const code = error instanceof Problem ? error.code : error instanceof CommanderError ? 'USAGE' : 'FAILED'
    const message = error instanceof Error ? error.message : String(error)
    if (process.argv.includes('--json')) console.log(JSON.stringify({ error: { code, message } }))
    else console.error(`${code}: ${message}`)
    process.exitCode = code === 'USAGE' ? 2 : 1
  }
} finally {
  lib?.close()
}
