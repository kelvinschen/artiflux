import { readCanvas } from '../core/canvas.ts'
import { intersects } from '../core/geometry.ts'
import type { NodeRef } from '../core/inputs.ts'
import {
  type Annotation,
  type AnnotationInput,
  type BatchInput,
  type Feedback,
  type FileEntry,
  format,
  type ImportInput,
  type Location,
  lineFileLimit,
  type Position,
  type Revision,
  requireValue,
  type Version,
  type View,
} from '../core/model.ts'
import { fixed, link, parseRef, parseTarget, type Ref, shortRef } from '../core/refs.ts'
import { type Library, select } from './library.ts'
import { resolveImages } from './markdown.ts'

function notes(lib: Library, id: string, ref: Ref, versions: Version[]): Annotation[] {
  const { id: name, version, note } = ref
  const delivery = version ? select(versions, version) : undefined
  const labels = new Map(
    (delivery ? [delivery] : versions).map((v) => [v.commit, fixed({ id: name, version: v.version })]),
  )
  const result: Annotation[] = []
  const rows = lib.catalog.notes(id, delivery?.commit, note)
  for (const [commit, group] of Map.groupBy(rows, (row) => row.commit))
    resolveImages(lib.history, group, () => lib.history.files(commit))
  for (const { commit, replies, ...row } of rows) {
    const ref = labels.get(commit)
    // A concurrent delivery may add feedback after we read the branch.
    if (!ref) continue
    result.push({
      ...row,
      ref,
      note_ref: shortRef({ id: name, note: row.id }),
      replies: replies.map(({ request_id, stamp, ...reply }) => reply),
    })
  }
  return result
}

export function feedback(lib: Library, input: string, target?: string): Feedback {
  const ref = parseRef(input, lib.origin)
  const { version, note } = ref
  const { id, name } = lib.catalog.hosted(ref.id)
  const versions = lib.history.versions(id)
  const latest_ref = fixed({ id: name, version: select(versions).version })
  requireValue(
    !note || target === undefined,
    'INVALID_TARGET',
    'A single annotation already identifies its target.',
  )
  requireValue(version || target === undefined, 'VERSION_REQUIRED', 'File filters need a fixed version.')
  const named = { ...ref, id: name }
  const response: Feedback = {
    ref: shortRef(named),
    latest_ref,
    annotations: notes(lib, id, named, versions),
  }
  if (!note && !version) response.results = results(lib, id, name, versions)
  if (!version || note) return response
  const scope =
    target === undefined ? undefined : parseTarget(target, lib.history.files(select(versions, version).commit))
  if (scope) {
    const { file, range } = scope
    response.annotations = response.annotations.filter(
      (a) =>
        a.target === file.path &&
        (!range || a.positions.some((p) => 'line' in p && p.line <= range.end_line && p.end_line >= range.line)),
    )
  }
  return response
}

export function reviewFeedback(
  lib: Library,
  view: Revision,
  { after, author, scope }: { after?: number; author: string; scope?: 'all' },
) {
  const ref = parseRef(view.ref, lib.origin)
  const current = select(view.versions, ref.version)
  const across = scope === 'all' || current.version === view.versions.length
  const versions = across ? view.versions : [current]
  // Read the stamp first. A concurrent write triggers another refresh.
  const feedback = lib.catalog.stamp(view.id)
  const arrivals =
    after !== undefined && after < feedback
      ? lib.catalog
          .repliesSince(view.id, after, feedback, author)
          .filter((r) => versions.some((v) => v.commit === r.commit))
          .map(({ commit, ...reply }) => reply)
      : []
  const pending = notes(lib, view.id, { id: ref.id }, versions)
  return {
    feedback,
    scope: across ? ref.id : view.ref,
    pending,
    arrivals,
  }
}

export function resolved(lib: Library, ref: string) {
  const { id: key, version } = parseRef(ref, lib.origin)
  const { id, name } = lib.catalog.hosted(key)
  const versions = lib.history.versions(id)
  const commit = version ? select(versions, version).commit : undefined
  const labels = new Map(versions.map((v) => [v.commit, fixed({ id: name, version: v.version })]))
  return lib.catalog.resolved(id, commit).map(({ commit, ...item }) => ({ ...item, ref: labels.get(commit)! }))
}

function location(lib: Library, files: FileEntry[], { target, positions = [] }: Partial<Location>): Location {
  if (target === undefined) {
    requireValue(!positions.length, 'INVALID_TARGET', 'A selection needs one file.')
    return { positions }
  }
  const { file, range } = parseTarget(target, files)
  requireValue(!range || !positions.length, 'INVALID_TARGET', 'A line range already identifies the selection.')
  const selected: Position[] = range ? [{ type: 'source', quote: '', ...range }] : positions
  if (!selected.length) return { target: file.path, positions: [] }
  const paths = format(file.path) === 'canvas' ? new Map(files.map((f) => [f.path, f])) : undefined
  const canvas = paths && readCanvas(file.path, lib.history.blob(file.oid).toString('utf8'), paths)
  const nodes = canvas && new Map(canvas.nodes.map((n) => [n.id, n]))
  // Rebuild file names, initial states and dimensions from this commit, including on import.
  function describe({ id, page }: NodeRef): NodeRef {
    const n = nodes?.get(id)
    requireValue(n, 'INVALID_TARGET', 'No such node in this canvas.')
    if (page)
      requireValue(
        (n.type === 'file' || n.type === 'text') && paths?.has(page.path) && format(page.path) !== 'canvas',
        'INVALID_TARGET',
        'No such page in this delivery.',
      )
    return {
      id,
      width: n.width,
      height: n.height,
      ...(n.type === 'file' ? { file: n.file, subpath: n.subpath } : {}),
      page,
    }
  }
  function locate(p: Position): Position {
    if (p.type === 'canvas_region') {
      requireValue(canvas && !p.node, 'INVALID_TARGET', 'Choose a region on the canvas.')
      const hits = canvas.nodes.filter((n) => intersects(n, p.rect))
      const routes = new Map(p.nodes?.map((n) => [n.id, n.page]))
      const inside = hits.map(({ id }) => {
        const page = routes.get(id)
        routes.delete(id)
        return describe({ id, page })
      })
      requireValue(!routes.size, 'INVALID_TARGET', 'A node is outside this region.')
      return { ...p, nodes: inside }
    }
    if (p.type === 'canvas_point') {
      requireValue(canvas, 'INVALID_TARGET', 'Choose a position on a canvas.')
      return p.node ? { ...p, node: describe(p.node) } : p
    }
    requireValue(!canvas || p.node || p.type === 'source', 'INVALID_TARGET', 'Choose a node on the canvas.')
    if (!p.node) return p.type === 'source' ? { ...p } : p
    const content = nodes?.get(p.node.id)
    requireValue(content?.type === 'text' || content?.type === 'file', 'INVALID_TARGET', 'Choose a content node.')
    return { ...p, node: describe(p.node) }
  }
  const located = selected.map(locate)
  // Multiple picks in the same text or table only need one read of its original.
  const ranges = located.filter((p) => 'line' in p)
  const sources = Map.groupBy(ranges, ({ node }) => {
    if (!node) return file
    const path = node.page?.path ?? node.file
    const content = nodes?.get(node.id)
    if (!path && content?.type === 'text') return content
    const source = path && paths?.get(path)
    requireValue(source, 'INVALID_TARGET', 'Select text in a node.')
    return source
  })
  for (const [source, ranges] of sources) {
    if ('size' in source)
      requireValue(source.size <= lineFileLimit, 'TOO_LARGE', 'Choose the whole file for files over 4 MiB.')
    const text = 'text' in source ? source.text : lib.history.blob(source.oid).toString('utf8')
    requireValue(!text.includes('\0'), 'INVALID_RANGE', 'Choose a text file.')
    const lines = text.replace(/\r?\n$/, '').split(/\r?\n/)
    for (const p of ranges) {
      requireValue(p.line <= p.end_line && p.end_line <= lines.length, 'INVALID_RANGE', 'No such text range.')
      if (p.type === 'markdown_image')
        requireValue(
          files.some((f) => f.path === p.image),
          'FILE_NOT_FOUND',
          'Choose an image in this delivery.',
        )
      if (p.type === 'source')
        p.quote = lines
          .slice(p.line - 1, p.end_line)
          .join('\n')
          .slice(0, 2048)
    }
  }
  return { target: file.path, positions: located }
}

function prepareNote(
  lib: Library,
  files: FileEntry[],
  views: View[],
  input: Partial<Location> & { message: string; png?: string },
) {
  const at = location(lib, files, input)
  const image = input.png ? Buffer.from(input.png.slice(input.png.indexOf(',') + 1), 'base64') : undefined
  if (image) {
    requireValue(
      at.positions.length === 1 &&
        (at.positions[0].type === 'element' ||
          at.positions[0].type === 'region' ||
          at.positions[0].type === 'canvas_region' ||
          'time' in at.positions[0]) &&
        image.length >= 24 &&
        image.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
        image.toString('ascii', 12, 16) === 'IHDR',
      'INVALID_IMAGE',
      'A screenshot must be a PNG for a single element, region or video frame.',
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
  at.title = views.find((v) => v.path === at.target)?.title
  return { location: at, text: input.message.trim(), image }
}

/** Only this operation commits new browser annotations. Reply and CLI writes remain independent. */
export function complete(lib: Library, input: BatchInput, author = 'web') {
  const ref = parseRef(input.ref, lib.origin)
  fixed(ref)
  const { artifact, current, files, views } = lib.revision(ref)
  const pinned = fixed({ ...ref, id: artifact.name })
  const notes = input.notes.map((n) => prepareNote(lib, files, views, n))
  resolveImages(
    lib.history,
    notes.map((n) => n.location),
    () => files,
  )
  const first = lib.catalog.create(artifact, current.commit, pinned, notes, author, input.request_id)
  return { ref: pinned, notes: notes.map((_, i) => shortRef({ id: artifact.name, note: String(first + i) })) }
}

export function change(lib: Library, input: string, message: string | null, author = 'web') {
  const ref = parseRef(input, lib.origin)
  requireValue(ref.note, 'NOTE_REQUIRED', 'Choose a discussion.')
  const { id, name } = lib.catalog.hosted(ref.id)
  lib.catalog.change(id, ref.note, message, author)
  return { note_ref: shortRef({ id: name, note: ref.note }) }
}

export function annotate(lib: Library, input: AnnotationInput, author = 'cli', web = false) {
  const ref = parseRef(input.ref, lib.origin)
  const { action, request_id } = input
  const message = input.message?.trim()
  requireValue(message || (action && input.message === undefined), 'EMPTY_MESSAGE', 'Write a non-empty message.')
  const artifact = lib.catalog.hosted(ref.id)
  const { id, name } = artifact
  let note = ref.note
  let pinned: string
  let status: Annotation['status'] = 'open'
  if (note) {
    requireValue(input.target === undefined, 'INVALID_TARGET', 'Replies inherit the original target.')
    const [current] = lib.catalog.notes(id, undefined, note)
    pinned = fixed({ id: name, version: lib.history.number(current.commit) })
    const note_ref = shortRef({ id: name, note })
    status = lib.catalog.append(
      id,
      note,
      { action: action ?? 'reply', text: message, author },
      request_id,
      web ? { ref: pinned, note_ref } : undefined,
    )
  } else {
    requireValue(!web && !action, 'NOTE_REQUIRED', 'Choose a discussion, e.g. night-review/note@5.')
    pinned = fixed({ ...ref, id: name })
    const { current, files, views } = lib.revision(ref)
    const entry = prepareNote(lib, files, views, { target: input.target ?? ref.file, message: message! })
    note = String(lib.catalog.create(artifact, current.commit, pinned, [entry], author))
  }
  return {
    ref: pinned,
    id: note,
    note_ref: shortRef({ id: name, note }),
    status,
    url: link(lib.origin, { id: name, note }),
  }
}

function results(lib: Library, id: string, name: string, versions: Version[]) {
  const labels = new Map(versions.map((v) => [v.commit, fixed({ id: name, version: v.version })]))
  return lib.catalog.results(id).flatMap(({ commit, ...row }) => {
    const ref = labels.get(commit)
    return ref ? [{ ...row, ref }] : []
  })
}

export function submitResult(
  lib: Library,
  input: string,
  target: string,
  key: string,
  payload: unknown,
  requestId?: string,
  author = 'web',
) {
  const ref = parseRef(input, lib.origin)
  fixed(ref)
  const { files, current, artifact } = lib.revision(ref)
  const pinned = fixed({ ...ref, id: artifact.name })
  requireValue(
    format(target) === 'html' && files.some((f) => f.path === target),
    'FILE_NOT_FOUND',
    'Choose an HTML page in this delivery.',
  )
  return {
    ref: pinned,
    id: lib.catalog.submit(artifact.id, current.commit, { target, key, payload, author }, pinned, requestId),
  }
}

/** Everything said about an Artifact, in the pieces a server accepts. */
export function* exported(lib: Library, id: string, versions: Version[]): Generator<ImportInput> {
  for (const { ref, ...result } of results(lib, id, id, versions)) yield { ref, notes: [], results: [result] }
  for (const { commit, version } of versions) {
    const ref = fixed({ id, version })
    for (const { commit: _, replies, ...row } of lib.catalog.notes(id, commit)) {
      const note = { ...row, replies: replies.map(({ stamp, ...reply }) => reply) }
      const png = note.screenshot && Buffer.from(lib.catalog.screenshot(id, note.id)).toString('base64')
      yield { ref, notes: [png ? { ...note, png } : note], results: [] }
    }
  }
}

export function importFeedback(lib: Library, input: ImportInput, sender: string) {
  const ref = parseRef(input.ref, lib.origin)
  const pinned = fixed(ref)
  const { id } = lib.catalog.find(ref.id)
  const { commit } = select(lib.history.versions(id), ref.version)
  const entries = lib.history.files(commit)
  const files = new Set(entries.map((f) => f.path))
  requireValue(
    [...input.notes, ...input.results].every(({ target }) => target === undefined || files.has(target)),
    'FILE_NOT_FOUND',
    'This feedback is about files the delivery does not have.',
  )
  for (const note of input.notes) note.positions = location(lib, entries, note).positions
  lib.catalog.import(id, commit, input, sender)
  return { ref: pinned }
}
