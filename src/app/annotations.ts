import {
  type Annotation,
  type AnnotationInput,
  type Feedback,
  type ImportInput,
  type Location,
  lineFileLimit,
  type Position,
  type ReviewInput,
  type Revision,
  requireValue,
  type Version,
} from '../core/model.ts'
import { fixed, link, parseRef, parseTarget, type Ref } from '../core/refs.ts'
import { type Library, select } from './library.ts'

function hosted(lib: Library, id: string) {
  lib.catalog.hosted(id)
  return lib.history.versions(id)
}

function notes(lib: Library, ref: Ref, versions: Version[]): Annotation[] {
  const { id, version, note } = ref
  const delivery = version ? select(versions, version) : undefined
  const labels = new Map(
    (delivery ? [delivery] : versions).map((v) => [v.commit, fixed({ id, version: v.version })]),
  )
  const result: Annotation[] = []
  for (const { commit, replies, ...row } of lib.catalog.notes(id, delivery?.commit, note)) {
    const ref = labels.get(commit)
    // A concurrent delivery may add feedback after we read the branch.
    if (ref)
      result.push({
        ...row,
        ref,
        note_ref: `${ref}#${row.id}`,
        replies: replies.map(({ request_id, ...reply }) => reply),
      })
  }
  return result
}

export function feedback(lib: Library, input: string, target?: string): Feedback {
  const ref = parseRef(input, lib.origin)
  const { id, version, note } = ref
  const versions = hosted(lib, id)
  const latest_ref = fixed({ id, version: select(versions).version })
  requireValue(
    !note || target === undefined,
    'INVALID_TARGET',
    'A single annotation already identifies its target.',
  )
  requireValue(version || target === undefined, 'VERSION_REQUIRED', 'File filters need a fixed version.')
  const { commit } = select(versions, version)
  const response: Feedback = {
    ref: version ? fixed(ref) : id,
    latest_ref,
    ...(note ? {} : { review: lib.catalog.review(id, commit), results: lib.catalog.results(id, commit) }),
    annotations: notes(lib, ref, versions),
  }
  if (!version || note) return response
  const scope = target === undefined ? undefined : parseTarget(target, lib.history.files(commit))
  if (scope) {
    const { file, range } = scope
    response.annotations = response.annotations.filter(
      (a) =>
        a.target === file.path &&
        (!range || a.positions.some((p) => 'line' in p && p.line <= range.end_line && p.end_line >= range.line)),
    )
  }
  if (scope) {
    delete response.review
    response.results = scope.range ? [] : response.results!.filter((r) => r.target === scope.file.path)
  }
  return response
}

export function reviewFeedback(lib: Library, view: Revision, base: boolean) {
  const ref = parseRef(view.ref, lib.origin)
  const annotations = notes(lib, ref, view.versions)
  if (base) return { annotations }
  const { commit } = select(view.versions, ref.version)
  return {
    annotations,
    pending: notes(lib, { id: ref.id }, view.versions),
    results: lib.catalog.results(ref.id, commit),
    review: lib.catalog.review(ref.id, commit),
  }
}

function location(lib: Library, commit: string, { target, positions = [] }: AnnotationInput): Location {
  if (target === undefined) {
    requireValue(!positions.length, 'INVALID_TARGET', 'A selection needs one file.')
    return { positions }
  }
  const { file, range } = parseTarget(target, lib.history.files(commit))
  requireValue(!range || !positions.length, 'INVALID_TARGET', 'A line range already identifies the selection.')
  if (!range && !positions.some((p) => 'line' in p)) return { target, positions }
  const selected = range ? [{ type: 'source' as const, ...range }] : positions
  requireValue(file.size <= lineFileLimit, 'TOO_LARGE', 'Choose the whole file for files over 4 MiB.')
  const text = lib.history.blob(file.oid).toString('utf8')
  requireValue(!text.includes('\0'), 'INVALID_RANGE', 'Choose a text file.')
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/)
  return {
    target: file.path,
    positions: selected.map((p): Position => {
      if (!('line' in p)) return p
      requireValue(p.line <= p.end_line && p.end_line <= lines.length, 'INVALID_RANGE', 'No such text range.')
      if (p.type !== 'source') return p
      return {
        ...p,
        quote: lines
          .slice(p.line - 1, p.end_line)
          .join('\n')
          .slice(0, 2048),
      }
    }),
  }
}

export function change(lib: Library, input: string, message: string | null, author = 'web') {
  const ref = parseRef(input, lib.origin)
  fixed(ref)
  requireValue(ref.note, 'NOTE_REQUIRED', 'Choose a discussion.')
  const { commit } = select(hosted(lib, ref.id), ref.version)
  lib.catalog.change(ref.id, commit, ref.note, message, author)
  return { note_ref: input }
}

export function annotate(lib: Library, input: AnnotationInput, image?: Buffer, author = 'web') {
  const ref = parseRef(input.ref, lib.origin)
  const pinned = fixed(ref)
  const { id } = ref
  const version = ref.version!
  const { action } = input
  const message = input.message?.trim()
  requireValue(message || (action && input.message === undefined), 'EMPTY_MESSAGE', 'Write a non-empty message.')
  requireValue(!action || ref.note, 'NOTE_REQUIRED', 'Resolve or reopen a single note, e.g. ID@3#f01.')

  const { commit } = select(hosted(lib, id), version)
  let note = ref.note
  if (note) {
    requireValue(
      input.target === undefined && !input.positions && !image,
      'INVALID_TARGET',
      'Replies inherit the original target.',
    )
    lib.catalog.append(id, commit, note, { action: action ?? 'reply', text: message, author }, input.request_id)
  } else {
    // A copied link already names the file it shows.
    const at = location(lib, commit, { ...input, target: input.target ?? ref.file })
    if (image) {
      requireValue(
        at.positions.length === 1 &&
          at.positions[0].type === 'region' &&
          image.length >= 24 &&
          image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
          image.toString('ascii', 12, 16) === 'IHDR',
        'INVALID_IMAGE',
        'A screenshot must be a PNG for a single region.',
      )
      const width = image.readUInt32BE(16),
        height = image.readUInt32BE(20)
      requireValue(
        width > 0 && height > 0 && Math.max(width, height) <= 2048,
        'INVALID_IMAGE',
        'Invalid screenshot dimensions.',
      )
      at.screenshot = { width, height }
    }
    note = lib.catalog.create(id, commit, at, message!, author, input.request_id, image)
  }
  const [saved] = lib.catalog.notes(id, commit, note)
  return {
    ref: pinned,
    id: note,
    note_ref: `${pinned}#${note}`,
    status: saved.status,
    url: link(lib.origin, { id, version, note, file: saved.target }),
  }
}

/** Conclude one delivery. Open notes stay open and the next delivery needs its own review. */
export function review(lib: Library, input: ReviewInput, author = 'web') {
  const ref = parseRef(input.ref, lib.origin)
  const pinned = fixed(ref)
  requireValue(!ref.note, 'INVALID_REF', 'Review a whole delivery, e.g. ID@3.')
  const { commit } = select(hosted(lib, ref.id), ref.version)
  const message = input.message?.trim() || undefined
  lib.catalog.conclude(ref.id, commit, { verdict: input.verdict, message, author }, input.request_id)
  return { ref: pinned, verdict: input.verdict }
}

/** Only the host can confirm the page's proposed value, after the reviewer sees it. */
export function confirmResult(
  lib: Library,
  input: string,
  target: string,
  key: string,
  payload: unknown,
  requestId?: string,
  author = 'web',
) {
  const ref = parseRef(input, lib.origin)
  const pinned = fixed(ref)
  requireValue(!ref.note, 'INVALID_RESULT', 'Page results belong to a whole delivery.')
  lib.catalog.hosted(ref.id)
  const { files, current } = lib.revision(ref)
  requireValue(
    files.some((f) => f.path === target),
    'FILE_NOT_FOUND',
    'Unknown result target.',
  )
  return {
    ref: pinned,
    id: lib.catalog.confirm(ref.id, current.commit, { target, key, payload, author }, requestId),
  }
}

/** Everything said about an Artifact, in the pieces a server accepts. */
export function* exported(lib: Library, id: string): Generator<ImportInput> {
  for (const commit of lib.catalog.discussed(id)) {
    const ref = fixed({ id, version: lib.history.number(commit) })
    const review = lib.catalog.review(id, commit)
    if (review) yield { ref, notes: [], results: [], reviews: [review] }
    for (const result of lib.catalog.results(id, commit)) yield { ref, notes: [], results: [result], reviews: [] }
    for (const { commit: _, ...note } of lib.catalog.notes(id, commit)) {
      const png = note.screenshot && Buffer.from(lib.catalog.screenshot(note.id)).toString('base64')
      yield { ref, notes: [png ? { ...note, png } : note], results: [], reviews: [] }
    }
  }
}

export function importFeedback(lib: Library, input: ImportInput, sender: string) {
  const ref = parseRef(input.ref, lib.origin)
  const { commit } = select(hosted(lib, ref.id), ref.version)
  const files = new Set(lib.history.files(commit).map((f) => f.path))
  requireValue(
    [...input.notes, ...input.results].every(({ target }) => target === undefined || files.has(target)),
    'FILE_NOT_FOUND',
    'This feedback is about files the delivery does not have.',
  )
  lib.catalog.import(ref.id, commit, input, sender)
  return { ref: fixed(ref) }
}
