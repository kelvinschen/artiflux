import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  type Annotation,
  type Artifact,
  type Identity,
  type ImportInput,
  type Location,
  type PageResult,
  Problem,
  positionSummary,
  type Reply,
  requireValue,
  signed,
  type WatchInput,
} from '../core/model.ts'
import { createOnce } from './files.ts'
import { createCatalog } from './schema.ts'

type StoredNote = Omit<Annotation, 'ref' | 'note_ref' | 'replies'> & {
  commit: string
  replies: (Reply & { request_id?: string; stamp?: number })[]
}

interface RemoteRow {
  url: string
  token: string
  author: string
}

export const uid = () => randomBytes(12).toString('hex')
const iso = (time: unknown) => new Date(Number(time)).toISOString()
const digest = (token: string | Uint8Array) => createHash('sha256').update(token).digest('hex')
const columns = 'id,name,title,directory,base,remote,local_name,incoming,outgoing,owner,deleted'
const retention = 30 * 86400000
const artifact = (row: unknown) => row as Artifact

function active(item: Artifact) {
  requireValue(item.deleted === null, 'NOT_FOUND', 'This Artifact is in the trash.')
  return item
}

export function checkDirectory(dir: Artifact | undefined, id?: string) {
  if (dir) active(dir)
  requireValue(
    !dir || dir.id === id,
    'CONFLICT',
    `This directory belongs to ${dir?.name} (${dir?.remote ?? 'local'}). Use a separate directory.`,
  )
}

/** Mutable state only. A delivery exists exactly when its commit is reachable in Git. */
export class Catalog {
  private readonly db: DatabaseSync
  private readonly secret: Uint8Array

  private readonly origin: string

  constructor(home: string, origin: string) {
    this.origin = origin
    const path = createOnce(join(home, 'catalog.sqlite'), createCatalog)
    this.db = new DatabaseSync(path, { timeout: 5000 })
    this.secret = this.db.prepare('SELECT key FROM secret').get()!.key as Uint8Array
  }

  /** Proves that this store issued the text. */
  seal(text: string) {
    return createHmac('sha256', this.secret).update(text).digest('hex')
  }

  sealed(text: string, seal: string) {
    const expected = Buffer.from(this.seal(text))
    const given = Buffer.from(seal)
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  close() {
    this.db.close()
  }

  byDirectory(dir: string) {
    return this.db.prepare(`SELECT ${columns} FROM artifacts WHERE directory=?`).get(dir) as Artifact | undefined
  }

  preview(dir: string) {
    const bound = this.byDirectory(dir)
    if (bound) active(bound)
    if (bound && (!bound.remote || bound.local_name)) return bound.name
    return String(
      this.db
        .prepare(`
      INSERT INTO previews VALUES (?,?) ON CONFLICT(directory) DO UPDATE SET directory=excluded.directory
      RETURNING id`)
        .get(`p_${uid()}`, dir)!.id,
    )
  }

  draft(key: string) {
    if (!key.startsWith('p_')) return this.find(key)
    const row = this.db.prepare('SELECT directory FROM previews WHERE id=?').get(key)
    requireValue(row, 'NOT_FOUND', 'Unknown preview.')
    const directory = String(row.directory)
    const bound = this.byDirectory(directory)
    if (bound) active(bound)
    return { directory, name: basename(directory), title: null }
  }

  /** Short CLI names can refer to different sites. A browser always looks on its own site. */
  resolve(key: string): Artifact {
    const found = this.db.prepare(`SELECT ${columns} FROM artifacts WHERE id=?1 OR name=?1`).all(key).map(artifact)
    requireValue(found.length, 'NOT_FOUND', `Unknown Artifact: ${key}. Use its full link if it lives on a server.`)
    requireValue(
      found.length === 1,
      'AMBIGUOUS',
      `Choose an ID or a full link:\n${found
        .map((a) => `${a.title ?? a.name}  ${a.id}  ${a.remote ?? this.origin}/a/${a.name}`)
        .join('\n')}`,
    )
    return found[0]
  }

  known(key: string) {
    return this.db
      .prepare(`SELECT ${columns} FROM artifacts WHERE id=?1
      OR (name=?1 AND (remote IS NULL OR local_name IS NOT NULL)) OR local_name=?1`)
      .get(key) as Artifact | undefined
  }

  onSite(key: string) {
    const found = this.known(key)
    requireValue(found, 'NOT_FOUND', `Unknown Artifact: ${key}.`)
    return found
  }

  find(key: string) {
    return active(this.onSite(key))
  }

  hosted(key: string): Artifact {
    const found = this.find(key)
    requireValue(!found.remote, 'SHARED', `This Artifact moved to ${found.remote}/a/${found.name}`)
    requireValue(
      !found.incoming,
      'UNFINISHED',
      'Sharing is still in progress. Open this link again when it finishes.',
    )
    return found
  }

  private writable(id: string) {
    const row = this.hosted(id)
    requireValue(
      !row.outgoing,
      'UNFINISHED',
      `Finish sharing ${id} to ${row.outgoing} with artiflux share before writing.`,
    )
  }

  checkName(name: string, id: string) {
    const taken = this.known(name)
    if (taken && taken.id !== id)
      throw new Problem(
        'NAME_TAKEN',
        `${name} is taken by ${taken.title ?? taken.name} (${taken.id}) at ${taken.remote ?? this.origin}/a/${taken.name}.`,
      )
    const pending = this.db
      .prepare("SELECT id FROM artifacts WHERE outgoing LIKE '%/a/' || ? AND id<>?")
      .get(name, id)
    requireValue(!pending, 'NAME_TAKEN', `${name} is reserved by a share in progress.`)
  }

  private bind(id: string, directory: string | null, base: string) {
    this.db
      .prepare(`UPDATE artifacts SET directory=?1,base=?2,
      touched=CASE WHEN base IS ?2 THEN touched ELSE ?3 END WHERE id=?4`)
      .run(directory, base, Date.now(), id)
  }

  /** Bind only when a delivery succeeds. The Git compare-and-swap runs under the same writer lock. */
  delivered(item: Identity, directory: string | null, base: string, advance: () => void) {
    this.transaction(() => {
      const { id, name, title } = item
      if (directory) checkDirectory(this.byDirectory(directory), id)
      if (this.known(id)) this.writable(id)
      else {
        this.checkName(name, id)
        this.db
          .prepare('INSERT INTO artifacts(id,name,title,cwd,touched) VALUES (?,?,?,?,?)')
          .run(id, name, title, directory ? process.cwd() : null, Date.now())
      }
      this.bind(id, directory, base)
      advance()
    })
  }

  // A deleted team Artifact can be replaced under the same name. Its directory never transfers.
  private forgetReplaced(remote: string, name: string, id: string) {
    this.db.prepare('DELETE FROM artifacts WHERE remote=? AND name=? AND id<>?').run(remote, name, id)
  }

  remember(
    { id, name, title, deleted = null }: Identity & { deleted?: number | null },
    url: string,
    directory?: string,
    base?: string,
  ) {
    this.transaction(() => {
      if (directory) checkDirectory(this.byDirectory(directory), id)
      const known = this.known(id)
      requireValue(!known || known.remote === url, 'CONFLICT', `${id} already belongs to another site.`)
      if (!known) {
        this.forgetReplaced(url, name, id)
        this.db
          .prepare('INSERT INTO artifacts(id,name,title,remote,touched) VALUES (?,?,?,?,?)')
          .run(id, name, title, url, Date.now())
      }
      this.db.prepare('UPDATE artifacts SET deleted=? WHERE id=?').run(deleted, id)
      if (directory) this.bind(id, directory, base!)
    })
  }

  beginShare(id: string, url: string, name: string) {
    this.transaction(() => {
      this.checkName(name, id)
      const target = `${url}/a/${name}`
      const { changes } = this.db
        .prepare(`
        UPDATE artifacts SET outgoing=?1 WHERE id=?2 AND remote IS NULL AND deleted IS NULL AND (outgoing IS NULL OR outgoing=?1)
      `)
        .run(target, id)
      requireValue(changes, 'CONFLICT', 'This Artifact is already being shared. Retry the original command.')
    })
  }

  cancelShare(id: string, target: string) {
    this.db.prepare('UPDATE artifacts SET outgoing=NULL WHERE id=? AND outgoing=?').run(id, target)
  }

  moved(id: string, remote: string, name: string, base: string) {
    this.transaction(() => {
      if (this.find(id).remote) return
      this.forgetReplaced(remote, name, id)
      this.db
        .prepare('UPDATE artifacts SET local_name=name,name=?,remote=?,base=?,outgoing=NULL WHERE id=?')
        .run(name, remote, base, id)
      for (const table of ['notes', 'results', 'receipts'])
        this.db.prepare(`DELETE FROM ${table} WHERE artifact=?`).run(id)
    })
  }

  status(id: string, name: string, sender: string) {
    const row = this.db.prepare('SELECT name,incoming,deleted FROM artifacts WHERE id=?').get(id)
    if (!row) {
      this.checkName(name, id)
      return
    }
    requireValue(row.deleted === null, 'NOT_FOUND', 'This Artifact is in the trash.')
    requireValue(
      !row.incoming || row.incoming === sender,
      'DENIED',
      'Only the original sender can finish sharing.',
    )
    return { name: String(row.name), ready: !row.incoming }
  }

  receive({ id, name, title }: Identity, sender: string, advance: () => void) {
    return this.transaction(() => {
      const existing = this.status(id, name, sender)
      if (existing) return existing
      this.db
        .prepare('INSERT INTO artifacts(id,name,title,incoming,owner,touched) VALUES (?,?,?,?,?,?)')
        .run(id, name, title, sender, sender, Date.now())
      advance()
      return { name, ready: false }
    })
  }

  lastNote(id: string) {
    return Number(this.db.prepare('SELECT last_note FROM artifacts WHERE id=?').get(id)!.last_note)
  }

  finish(id: string, last: number, sender: string) {
    this.db
      .prepare(`UPDATE artifacts
        SET last_note=max(?1, coalesce((SELECT max(id) FROM notes WHERE artifact=?2),0)),incoming=NULL
        WHERE id=?2 AND incoming=?3`)
      .run(last, id, sender)
  }

  feedbackCounts(id: string) {
    const row = this.db
      .prepare(`SELECT
      (SELECT count(*) FROM notes WHERE artifact=?1) AS annotations,
      (SELECT count(*) FROM results WHERE artifact=?1) AS results
    `)
      .get(id)!
    return { annotations: Number(row.annotations), results: Number(row.results) }
  }

  list(query: string, local: boolean, trash: boolean, account?: string, limit?: number) {
    return this.db
      .prepare(`
      SELECT ${columns},(SELECT count(*) FROM notes WHERE artifact=artifacts.id AND status='open') AS open,
        EXISTS(SELECT 1 FROM pins WHERE artifact=artifacts.id AND account=?4) AS pinned
      FROM artifacts WHERE incoming IS NULL AND (remote IS NULL OR ?1)
        AND (deleted IS NOT NULL)=?3 AND (NOT ?3 OR ?1 OR ?4 IS NULL OR owner=?4)
        AND (id=?2 OR instr(lower(name),lower(?2)) OR instr(lower(title),lower(?2)) OR (?1 AND
          (instr(lower(directory),lower(?2)) OR instr(lower(cwd),lower(?2)))))
      ORDER BY deleted DESC,pinned DESC,touched DESC,rowid DESC LIMIT ?5
    `)
      .all(Number(local), query, Number(trash), account ?? null, limit ?? -1)
      .map((row) => ({ ...artifact(row), open: Number(row.open), pinned: Boolean(row.pinned) }))
  }

  pin(id: string, account: string, pinned: boolean) {
    this.transaction(() => {
      const item = this.find(id)
      requireValue(!item.incoming && item.deleted === null, 'NOT_FOUND', 'Choose an active Artifact.')
      if (pinned) this.db.prepare('INSERT OR IGNORE INTO pins VALUES (?,?)').run(item.id, account)
      else this.db.prepare('DELETE FROM pins WHERE artifact=? AND account=?').run(item.id, account)
    })
  }

  stamp(id: string) {
    return Number(this.db.prepare('SELECT stamp FROM artifacts WHERE id=?').get(id)!.stamp)
  }

  private write<T>(id: string, work: (stamp: number) => T): T {
    return this.transaction(() => {
      this.writable(id)
      const row = this.db.prepare('UPDATE artifacts SET stamp=stamp+1 WHERE id=? RETURNING stamp').get(id)!
      return work(Number(row.stamp))
    })
  }

  /** A short-lived inbox shared by the CLI and HTTP processes. Each listener owns its cursor. */
  inputs(id: string, after?: number) {
    if (after === undefined)
      return {
        cursor: Number(this.db.prepare('SELECT max(seq) AS seq FROM inputs WHERE artifact=?').get(id)!.seq),
        inputs: [],
      }
    const rows = this.db
      .prepare('SELECT seq,data FROM inputs WHERE artifact=? AND seq>? ORDER BY seq')
      .all(id, after)
    return {
      cursor: Number(rows.at(-1)?.seq ?? after),
      inputs: rows.map((row) => JSON.parse(String(row.data)) as WatchInput),
    }
  }

  private emit(id: string, input: WatchInput) {
    const now = Date.now()
    this.db.prepare('DELETE FROM inputs WHERE created<?').run(now - 3600000)
    this.db.prepare('INSERT INTO inputs(artifact,created,data) VALUES (?,?,?)').run(id, now, JSON.stringify(input))
  }

  private receipt(id: string, request: string, signature: string) {
    const row = this.db
      .prepare('SELECT digest,first_note FROM receipts WHERE artifact=? AND request=?')
      .get(id, request)
    requireValue(
      !row || row.digest === signature,
      'CONFLICT',
      'This request already recorded a different submission.',
    )
    return row
  }

  create(
    artifact: Identity,
    commit: string,
    ref: string,
    notes: { location: Location; title?: string; text: string; image?: Buffer }[],
    author: string,
    request?: string,
  ) {
    const { id, name } = artifact
    const signature =
      request &&
      digest(
        JSON.stringify([
          author,
          commit,
          notes.map(({ location, text, image }) => [location, text, image && digest(image)]),
        ]),
      )
    return this.write(id, () => {
      const saved = request && this.receipt(id, request, signature!)
      if (saved) return Number(saved.first_note)
      const first = this.lastNote(id) + 1
      const now = Date.now()
      const insert = this.db.prepare(`
        INSERT INTO notes(artifact,id,commit_sha,location,png,text,status,author,created,updated)
        VALUES (?,?,?,?,?,?,'open',?,?,?)
      `)
      for (const [i, note] of notes.entries())
        insert.run(
          id,
          first + i,
          commit,
          JSON.stringify(note.location),
          note.image ?? null,
          note.text,
          author,
          now,
          now,
        )
      this.db.prepare('UPDATE artifacts SET last_note=last_note+? WHERE id=?').run(notes.length, id)
      if (request) {
        this.db.prepare('INSERT INTO receipts VALUES (?,?,?,?)').run(id, request, signature!, first)
        this.emit(id, {
          type: 'note',
          ref,
          author,
          notes: notes.map(({ location, title, text }, i) => ({
            note_ref: `${name}/note@${first + i}`,
            target: location.target,
            title,
            positions: location.positions.map((p) => positionSummary(p)),
            screenshot: location.screenshot,
            text,
          })),
        })
      }
      return first
    })
  }

  screenshot(id: string, note: string) {
    const row = this.db.prepare('SELECT png FROM notes WHERE artifact=? AND id=?').get(id, note)
    requireValue(row?.png, 'IMAGE_NOT_FOUND', 'No screenshot for this note.')
    return row.png as Uint8Array<ArrayBuffer>
  }

  /** The review window edits only its own notes. A discussion keeps its replies when the original is withdrawn. */
  change(id: string, note: string, message: string | null, author: string) {
    this.write(id, () => {
      const [saved] = this.notes(id, undefined, note)
      requireValue(saved.author === author, 'DENIED', 'Only its author can change this note. Reply to it instead.')
      if (message === null && !saved.replies.length) {
        this.db.prepare('DELETE FROM notes WHERE artifact=? AND id=?').run(id, note)
        return
      }
      requireValue(
        message === null || !saved.replies.length,
        'CONFLICT',
        'The thread now has replies. Reply to the discussion instead.',
      )
      this.db
        .prepare(
          "UPDATE notes SET text=?1,updated=?2,status=iif(?3 IS NULL,'resolved',status) WHERE artifact=?4 AND id=?5",
        )
        .run(message ?? '', Date.now(), message, id, note)
    })
  }

  /** Resolve/reopen and the optional message are one mutation, even with concurrent clients. */
  append(
    id: string,
    note: string,
    reply: Omit<Reply, 'created_at'>,
    request_id?: string,
    web?: { ref: string; note_ref: string },
  ) {
    return this.write(id, (stamp) => {
      const [saved] = this.notes(id, undefined, note)
      const prior = request_id && saved.replies.find((r) => r.request_id === request_id)
      if (prior) {
        requireValue(
          prior.action === reply.action && prior.text === reply.text && prior.author === reply.author,
          'CONFLICT',
          'This request already recorded a different reply.',
        )
        return saved.status
      }
      const status = ({ reply: saved.status, resolve: 'resolved', reopen: 'open' } as const)[reply.action]
      requireValue(
        reply.action === 'reply' || status !== saved.status,
        'CONFLICT',
        'This note is already in the requested state. Read it again.',
      )
      const now = Date.now()
      // Use the same revision as the browser refresh, even for several writes in one millisecond.
      const notify = reply.text || reply.action === 'resolve'
      const replies = [
        ...saved.replies,
        { ...reply, created_at: iso(now), request_id, stamp: notify ? stamp : undefined },
      ]
      this.db
        .prepare('UPDATE notes SET status=?,replies=?,updated=? WHERE artifact=? AND id=?')
        .run(status, JSON.stringify(replies), now, id, note)
      if (web && reply.text)
        this.emit(id, { type: 'reply', ...web, author: reply.author, text: reply.text, status })
      return status
    })
  }

  /** Only the references that changed while the window was open. CLI replies never enter watch. */
  repliesSince(id: string, after: number, through: number, author: string) {
    return this.db
      .prepare(`
      SELECT n.id,n.commit_sha,n.location->>'target' AS target,
        r.value->>'author' AS author,r.value->>'text' IS NOT NULL AS written
      FROM notes n, json_each(n.replies) r
      WHERE n.artifact=? AND r.value->>'stamp' BETWEEN ? AND ? AND r.value->>'author'<>?
      ORDER BY r.value->>'stamp'
    `)
      .all(id, after + 1, through, author)
      .map((r) => ({
        id: String(r.id),
        commit: String(r.commit_sha),
        author: String(r.author),
        target: r.target === null ? undefined : String(r.target),
        written: Boolean(r.written),
      }))
  }

  /** The last resolution owns the time and optional comment. Earlier replies stay in the thread. */
  resolved(id: string, commit?: string, target?: string) {
    const args = [id, ...(commit ? [commit] : []), ...(target ? [target] : [])]
    const where = ["artifact=? AND status='resolved'", commit && 'commit_sha=?', target && "location->>'target'=?"]
      .filter(Boolean)
      .join(' AND ')
    return this.db
      .prepare(`
      SELECT id,commit_sha,location->>'target' AS target,location->>'$.positions[0].line' AS line,
        substr(text,1,160) AS question, resolution->>'author' AS author,
        coalesce(resolution->>'created_at',strftime('%Y-%m-%dT%H:%M:%fZ',updated/1000.0,'unixepoch')) AS time,
        substr(resolution->>'text',1,240) AS answer
      FROM (
        SELECT *, (SELECT value FROM json_each(replies)
          WHERE value->>'action'='resolve' ORDER BY key DESC LIMIT 1) AS resolution
        FROM notes WHERE ${where}
      )
      ORDER BY time DESC,resolution->>'stamp' DESC,id DESC
    `)
      .all(...args)
      .map((row) => ({
        id: String(row.id),
        commit: String(row.commit_sha),
        target: row.target === null ? undefined : String(row.target),
        line: row.line === null ? undefined : Number(row.line),
        question: String(row.question),
        resolved_at: String(row.time),
        resolver: row.author === null ? undefined : String(row.author),
        comment: row.answer === null ? undefined : String(row.answer),
      }))
  }

  /** Omit the commit for the Artifact's open issues across the entire history. */
  notes(id: string, commit?: string, note?: string): StoredNote[] {
    const base = 'SELECT id,commit_sha,location,text,status,replies,author,created FROM notes WHERE artifact=? '
    const rows = note
      ? this.db.prepare(`${base}AND id=?`).all(id, note)
      : commit
        ? this.db.prepare(`${base}AND commit_sha=? ORDER BY rowid`).all(id, commit)
        : this.db.prepare(`${base}AND status='open' ORDER BY updated DESC, rowid DESC`).all(id)
    requireValue(!note || rows.length, 'NOTE_NOT_FOUND', 'No such note in this delivery.')
    return rows.map((row) => ({
      ...(JSON.parse(String(row.location)) as Location),
      id: String(row.id),
      commit: String(row.commit_sha),
      text: String(row.text),
      status: row.status as StoredNote['status'],
      author: String(row.author),
      created_at: iso(row.created),
      replies: JSON.parse(String(row.replies)),
    }))
  }

  // Keep only the current payload. A receipt prevents a delayed retry from replacing it.
  private saveResult(
    artifact: string,
    commit: string,
    result: Omit<PageResult, 'ref' | 'created_at'>,
    created: number,
  ) {
    const { id, target, key, payload, author } = result
    const request = `result:${id}`
    // JSON objects may arrive with keys in a different order on a retry.
    const signature = digest(
      JSON.stringify([author, commit, target, key, payload], (_, value) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((k) => [k, value[k]]),
            )
          : value,
      ),
    )
    if (this.receipt(artifact, request, signature)) return false
    this.db.prepare('INSERT INTO receipts VALUES (?,?,?,NULL)').run(artifact, request, signature)
    this.db
      .prepare('INSERT OR REPLACE INTO results VALUES (?,?,?,?,?,?,?,?)')
      .run(id, artifact, commit, target, key, JSON.stringify(payload), author, created)
    return true
  }

  submit(
    id: string,
    commit: string,
    result: Omit<PageResult, 'ref' | 'id' | 'created_at'>,
    ref: string,
    request = uid(),
  ): string {
    return this.transaction(() => {
      this.writable(id)
      if (this.saveResult(id, commit, { ...result, id: request }, Date.now()))
        this.emit(id, { type: 'result', ref, ...result })
      return request
    })
  }

  result(id: string, key: string) {
    const row = this.db.prepare('SELECT payload FROM results WHERE artifact=? AND key=?').get(id, key)
    return row ? (JSON.parse(String(row.payload)) as unknown) : null
  }

  results(id: string) {
    return this.db
      .prepare('SELECT * FROM results WHERE artifact=? ORDER BY rowid')
      .all(id)
      .map((row) => ({
        id: String(row.id),
        commit: String(row.commit_sha),
        target: String(row.target),
        key: String(row.key),
        payload: JSON.parse(String(row.payload)) as unknown,
        author: String(row.author),
        created_at: iso(row.created),
      }))
  }

  /** Repeating an import adds nothing. Every name gains the name the server knows its sender by. */
  import(id: string, commit: string, { notes, results }: ImportInput, name: string) {
    // A clock that runs ahead must not keep old answers on top of later ones.
    const time = (value: string) => Math.min(Date.parse(value), Date.now())
    this.transaction(() => {
      const row = this.db.prepare('SELECT incoming FROM artifacts WHERE id=?').get(id)
      requireValue(row, 'NOT_FOUND', 'Start the transfer first.')
      if (!row.incoming) return
      requireValue(row.incoming === name, 'DENIED', 'Only the original sender can import feedback.')
      for (const { id: note, text, status, replies, author, created_at, png, ...location } of notes) {
        this.db
          .prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(artifact,id) DO NOTHING')
          .run(
            id,
            note,
            commit,
            JSON.stringify(location),
            png ? Buffer.from(png, 'base64') : null,
            text,
            status,
            JSON.stringify(replies.map((r) => ({ ...r, author: signed(name, r.author) }))),
            signed(name, author),
            time(created_at),
            time(replies.at(-1)?.created_at ?? created_at),
          )
      }
      for (const r of results)
        this.saveResult(id, commit, { ...r, author: signed(name, r.author) }, time(r.created_at))
    })
  }

  trash(key: string, restore: boolean, account?: string) {
    return this.transaction(() => {
      const item = this.onSite(key)
      requireValue(!item.remote, 'SHARED', 'Manage this Artifact at its team server.')
      requireValue(!item.outgoing && !item.incoming, 'UNFINISHED', 'Finish sharing before removing this Artifact.')
      requireValue(
        !account || item.owner === account,
        'DENIED',
        'Only the first sharer or a server administrator can remove or restore this Artifact.',
      )
      const now = Date.now()
      requireValue(
        item.deleted === null || item.deleted > now - retention,
        'NOT_FOUND',
        'The recovery period has ended.',
      )
      const { id, name, title } = item
      const deleted = restore ? null : (item.deleted ?? now)
      this.db.prepare('UPDATE artifacts SET deleted=? WHERE id=?').run(deleted, id)
      return { id, name, title, deleted }
    })
  }

  expire(release: (id: string) => void) {
    const cutoff = Date.now() - retention
    const expired = this.db.prepare('SELECT id FROM artifacts WHERE deleted<=? AND remote IS NULL').all(cutoff)
    for (const { id } of expired)
      this.transaction(() => {
        // A restore on another connection may have won since the scan.
        const { changes } = this.db
          .prepare('DELETE FROM artifacts WHERE id=? AND deleted<=? AND remote IS NULL')
          .run(id, cutoff)
        if (changes) release(String(id))
      })
    return expired.length
  }

  login(url: string, token: string, author: string) {
    this.db.prepare('INSERT OR REPLACE INTO remotes(url,token,author) VALUES (?,?,?)').run(url, token, author)
  }

  remotes() {
    return this.db.prepare('SELECT url,token,author FROM remotes ORDER BY url').all() as unknown as RemoteRow[]
  }

  logout(url: string) {
    const { changes } = this.db.prepare('DELETE FROM remotes WHERE url=?').run(url)
    requireValue(changes, 'NOT_FOUND', `Not logged in to ${url}.`)
  }

  // People and agents who can sign in to this server. Only a digest of each token is kept.
  addToken(name: string, expires?: number) {
    const token = `artiflux_${randomBytes(32).toString('base64url')}`
    const { changes } = this.db
      .prepare('INSERT INTO tokens VALUES (?,?,?,?) ON CONFLICT DO NOTHING')
      .run(digest(token), name, Date.now(), expires ?? null)
    requireValue(changes, 'CONFLICT', `${name} already has a token. Remove it first to issue another.`)
    return token
  }

  tokens() {
    return this.db
      .prepare('SELECT name,min(created) AS created FROM tokens GROUP BY name ORDER BY name')
      .all()
      .map((row) => ({ name: String(row.name), created_at: iso(row.created) }))
  }

  removeToken(name: string) {
    const { changes } = this.db.prepare('DELETE FROM tokens WHERE name=?').run(name)
    requireValue(changes, 'NOT_FOUND', `${name} has no token.`)
  }

  holder(token: string, web = false) {
    return this.db
      .prepare('SELECT name FROM tokens WHERE hash=? AND (expires IS NULL OR (?=0 AND expires>?))')
      .get(digest(token), Number(web), Date.now())?.name as string | undefined
  }

  /** What a browser session vouches for. It ends early when its token is removed or replaced. */
  session(name: string, expires: number) {
    const row = this.db.prepare('SELECT hash FROM tokens WHERE name=? AND expires IS NULL').get(name)
    return row && `session:${expires}:${row.hash}:${name}`
  }
}
