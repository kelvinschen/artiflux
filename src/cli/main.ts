import { Command, CommanderError, InvalidArgumentError, Option } from 'commander'
import { annotate, feedback } from '../app/annotations.ts'
import { Library } from '../app/library.ts'
import { type Feedback, Problem } from '../core/model.ts'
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

function print(data: unknown, lines: () => string[]) {
  console.log(program.opts().json ? JSON.stringify(data) : lines().join('\n'))
}

function discussion(data: Feedback) {
  const lines = [`${data.ref} · ${data.annotations.length} notes · latest ${data.latest_ref}`]
  for (const note of data.annotations) {
    lines.push('', `${note.note_ref}  ${note.status}  ${note.target ?? ''}`)
    for (const p of note.positions) lines.push(`  ${JSON.stringify(p)}`)
    if (note.screenshot)
      lines.push(`  PNG ${note.screenshot.width}×${note.screenshot.height} · artiflux show '${note.note_ref}'`)
    lines.push(`  ${note.text || '[withdrawn]'}`)
    for (const reply of note.replies) lines.push(`  ↳ ${reply.action}  ${reply.text ?? ''}`)
  }
  for (const result of data.results ?? []) lines.push('', `${result.key}  ${JSON.stringify(result.payload)}`)
  return lines
}

// Help, the Skill and invalid invocations never open the store.
let lib: Library | undefined
function library() {
  lib ??= new Library()
  return lib
}

program
  .command('list [query]')
  .description('Find recent deliveries by name or directory')
  .action((query?: string) => {
    const data = library().list(query)
    print(data, () =>
      data.artifacts.map((a) => `${a.latest_ref}  ${a.name}  ${a.working_directory ?? '(offline)'}`),
    )
  })

program
  .command('preview <dir>')
  .description('Preview the working directory without delivering')
  .action((dir: string) => {
    const data = library().preview(dir)
    print(data, () => [data.entry, data.url])
  })

program
  .command('deliver <dir>')
  .description('Pin a snapshot or reuse the current delivery')
  .addOption(messageOption('describe this delivery'))
  .option('--file <path>', 'open this relative file in the returned link')
  .action((dir: string, options: { message?: string; file?: string }) => {
    const data = library().deliver(dir, options.message, options.file)
    print(data, () => [`${data.ref}  ${data.created ? 'delivered' : 'unchanged'}  ${data.message}`, data.url])
  })

program
  .command('show <ref> [path...]')
  .description('Inspect an artifact, delivery or original files')
  .action((ref: string, paths: string[]) => {
    const data = library().show(ref, paths)
    print(data, () => [
      `${data.ref}  ${data.message}`,
      data.url,
      `Work: ${data.working_directory ?? '(offline)'}`,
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
        const saved = annotate(library(), { ref, target, action, message: options.message })
        print(saved, () => [`${saved.note_ref}  ${saved.status}`, saved.url])
      } else {
        const data = feedback(library(), ref, target)
        print(data, () => discussion(data))
      }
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
  program.parse()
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
