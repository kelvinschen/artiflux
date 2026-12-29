import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import {
  type Annotation,
  type Artifact,
  type ImportInput,
  type Location,
  type PageResult,
  type Reply,
  type Review,
  requireValue,
  signed,
} from '../core/model.ts'
import { createOnce } from './files.ts'
import { createCatalog } from './schema.ts'

type StoredNote = Omit<Annotation, 'ref' | 'note_ref' | 'replies'> & {
  commit: string
  replies: (Reply & { request_id?: string })[]
}

interface RemoteRow {
  url: string
  name: string
  token: string
  author: string
}

const uid = () => randomBytes(5).toString('hex')
const iso = (time: unknown) => new Date(Number(time)).toISOString()
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const columns = 'id,directory,name,remote'
const artifact = ({ id, directory, name, remote }: Record<string, unknown>) =>
  ({ id, directory, name, remote }) as Artifact

/** Mutable state only. A delivery exists exactly when its commit is reachable in Git. */
export class Catalog {
  private readonly db: DatabaseSync
  private readonly secret: Uint8Array

  constructor(home: string) {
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

  register(dir: string): Artifact {
    const row = this.db
      .prepare(`
      INSERT INTO artifacts(id,directory,name,touched) VALUES (?,?,?,?)
      ON CONFLICT(directory) DO UPDATE SET touched=excluded.touched
      RETURNING ${columns}
    `)
      .get(uid(), dir, basename(dir), Date.now())!
    return artifact(row)
  }

  /** Record an Artifact that has no directory here: one pushed to this server, or one followed on another. */
  follow(id: string, name: string, remote: string | null): Artifact {
    this.db
      .prepare(`
      INSERT INTO artifacts(id,name,remote,touched) VALUES (?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET touched=excluded.touched
    `)
      .run(id, name, remote, Date.now())
    const saved = this.find(id)
    requireValue(saved.remote === remote, 'CONFLICT', `${id} already belongs to ${saved.remote ?? 'this store'}.`)
    return saved
  }

  /** Change an Artifact at its home. It cannot move to a server at the same moment. */
  write<T>(id: string, work: () => T): T {
    return this.transaction(() => {
      this.hosted(id)
      return work()
    })
  }

  /** Give an Artifact its new home. `move` prepares the local copy under the same lock. */
  bind(id: string, remote: string, move: () => void) {
    this.transaction(() => {
      if (this.find(id).remote === remote) return
      this.hosted(id)
      this.db.prepare('UPDATE artifacts SET remote=? WHERE id=?').run(remote, id)
      move()
    })
  }

  /** Continue an Artifact from another directory. An undelivered preview of that directory gives way. */
  rebind(id: string, dir: string, delivered: (id: string) => boolean): Artifact {
    this.find(id)
    const row = this.db.prepare('SELECT id FROM artifacts WHERE directory=? AND id<>?').get(dir, id)
    if (row) {
      const other = String(row.id)
      requireValue(!delivered(other), 'CONFLICT', `This directory already belongs to ${other}.`)
      this.db.prepare('DELETE FROM artifacts WHERE id=?').run(other)
    }
    this.db.prepare('UPDATE artifacts SET directory=?,touched=? WHERE id=?').run(dir, Date.now(), id)
    return this.find(id)
  }

  known(id: string): Artifact | undefined {
    const row = this.db.prepare(`SELECT ${columns} FROM artifacts WHERE id=?`).get(id)
    return row && artifact(row)
  }

  find(id: string): Artifact {
    const found = this.known(id)
    requireValue(found, 'NOT_FOUND', `Unknown Artifact: ${id}. Use its full link if it lives on a server.`)
    return found
  }

  /** Feedback has one home. Refuse to answer for an Artifact that moved to a server. */
  hosted(id: string): Artifact {
    const found = this.find(id)
    requireValue(!found.remote, 'PUBLISHED', `This artifact moved to ${found.remote}/a/${id}`)
    return found
  }

  list(query: string, directories: boolean): (Artifact & { open: number })[] {
    return this.db
      .prepare(`
      SELECT ${columns},(SELECT count(*) FROM notes WHERE artifact=artifacts.id AND status='open') AS open
      FROM artifacts
      WHERE remote IS NULL AND (id=? OR instr(lower(name),lower(?)) OR (? AND instr(lower(directory),lower(?))))
      ORDER BY touched DESC, rowid DESC LIMIT 200
    `)
      .all(query, query, Number(directories), query)
      .map((row) => ({ ...artifact(row), open: Number(row.open) }))
  }

  /** Published Artifacts whose directory here matches. Their server knows nothing about directories. */
  copies(remote: string, directory: string) {
    return this.db
      .prepare('SELECT id FROM artifacts WHERE remote=? AND instr(lower(directory),lower(?))')
      .all(remote, directory)
      .map((row) => String(row.id))
  }

  /** Changes whenever feedback does, so an open review window knows when to read again. */
  stamp(id: string) {
    const row = this.db
      .prepare(`
      SELECT concat_ws(':', count(*), max(updated),
        (SELECT max(rowid) FROM results WHERE artifact=?1), (SELECT max(rowid) FROM reviews WHERE artifact=?1)) AS stamp
      FROM notes WHERE artifact=?1
    `)
      .get(id)!
    return String(row.stamp)
  }

  create(
    id: string,
    commit: string,
    location: Location,
    text: string,
    author: string,
    note = uid(),
    image?: Buffer,
  ): string {
    return this.write(id, () => {
      const data = JSON.stringify(location)
      const now = Date.now()
      const { changes } = this.db
        .prepare(`
        INSERT INTO notes(id,artifact,commit_sha,location,text,status,author,created,updated)
        VALUES (?,?,?,?,?,'open',?,?,?) ON CONFLICT(id) DO NOTHING
      `)
        .run(note, id, commit, data, text, author, now, now)
      if (!changes) {
        const saved = this.db
          .prepare('SELECT location,text FROM notes WHERE id=? AND artifact=? AND commit_sha=?')
          .get(note, id, commit)
        requireValue(
          saved?.text === text &&
            isDeepStrictEqual(JSON.parse(String(saved.location)), location) &&
            (!image || image.equals(this.screenshot(note))),
          'CONFLICT',
          'The previous submission changed. Refresh and check it.',
        )
      } else if (image) this.db.prepare('INSERT INTO screenshots VALUES (?,?)').run(note, image)
      return note
    })
  }

  screenshot(note: string) {
    const row = this.db.prepare('SELECT png FROM screenshots WHERE note=?').get(note)
    requireValue(row, 'IMAGE_NOT_FOUND', 'No screenshot for this note.')
    return row.png as Uint8Array<ArrayBuffer>
  }

  /** The review window edits only its own notes. A discussion keeps its replies when the original is withdrawn. */
  change(id: string, commit: string, note: string, message: string | null, author: string) {
    this.write(id, () => {
      const [saved] = this.notes(id, commit, note)
      requireValue(saved.author === author, 'DENIED', 'Only its author can change this note. Reply to it instead.')
      if (message === null && !saved.replies.length) {
        this.db.prepare('DELETE FROM notes WHERE id=?').run(note)
        return
      }
      requireValue(
        message === null || !saved.replies.length,
        'CONFLICT',
        'The thread now has replies. Reply to the discussion instead.',
      )
      this.db
        .prepare("UPDATE notes SET text=?1,updated=?2,status=iif(?3 IS NULL,'resolved',status) WHERE id=?4")
        .run(message ?? '', Date.now(), message, note)
    })
  }

  /** Resolve/reopen and the optional message are one mutation, even with concurrent clients. */
  append(id: string, commit: string, note: string, reply: Omit<Reply, 'created_at'>, request_id?: string) {
    this.write(id, () => {
      const [saved] = this.notes(id, commit, note)
      const prior = request_id && saved.replies.find((r) => r.request_id === request_id)
      if (prior) {
        requireValue(
          prior.action === reply.action && prior.text === reply.text,
          'CONFLICT',
          'This request already recorded a different reply.',
        )
        return
      }
      const status = { reply: saved.status, resolve: 'resolved', reopen: 'open' }[reply.action]
      requireValue(
        reply.action === 'reply' || status !== saved.status,
        'CONFLICT',
        'This note is already in the requested state. Read it again.',
      )
      const now = Date.now()
      const replies = [...saved.replies, { ...reply, created_at: iso(now), request_id }]
      this.db
        .prepare('UPDATE notes SET status=?,replies=?,updated=? WHERE id=?')
        .run(status, JSON.stringify(replies), now, note)
    })
  }

  /** Omit the commit for the Artifact's open issues across the entire history. */
  notes(id: string, commit?: string, note?: string): StoredNote[] {
    const base = 'SELECT id,commit_sha,location,text,status,replies,author,created FROM notes WHERE artifact=? '
    const rows = note
      ? this.db.prepare(`${base}AND commit_sha=? AND id=?`).all(id, commit!, note)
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

  confirm(
    id: string,
    commit: string,
    { target, key, payload, author }: Omit<PageResult, 'id' | 'created_at'>,
    result = uid(),
  ): string {
    return this.write(id, () => {
      const { changes } = this.db
        .prepare('INSERT INTO results VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
        .run(result, id, commit, target, key, JSON.stringify(payload), author, Date.now())
      if (!changes) {
        const previous = this.db
          .prepare('SELECT payload FROM results WHERE id=? AND artifact=? AND commit_sha=? AND target=? AND key=?')
          .get(result, id, commit, target, key)
        requireValue(
          previous && isDeepStrictEqual(JSON.parse(String(previous.payload)), payload),
          'CONFLICT',
          'This request already recorded a different result.',
        )
      }
      return result
    })
  }

  /** A repeated answer to the same question replaces the earlier one. */
  results(id: string, commit: string): PageResult[] {
    return this.db
      .prepare(`
      SELECT * FROM (
        SELECT *,rowid AS place,row_number() OVER (PARTITION BY target,key ORDER BY created DESC,rowid DESC) AS age
        FROM results WHERE artifact=? AND commit_sha=?
      ) WHERE age=1 ORDER BY created,place
    `)
      .all(id, commit)
      .map((row) => ({
        id: String(row.id),
        target: String(row.target),
        key: String(row.key),
        payload: JSON.parse(String(row.payload)),
        author: String(row.author),
        created_at: iso(row.created),
      }))
  }

  conclude(id: string, commit: string, review: Omit<Review, 'id' | 'created_at'>, request = uid()) {
    const { verdict, message = '', author } = review
    this.write(id, () => {
      const { changes } = this.db
        .prepare('INSERT INTO reviews VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
        .run(request, id, commit, verdict, message, author, Date.now())
      if (changes) return
      const previous = this.db
        .prepare('SELECT 1 FROM reviews WHERE id=? AND artifact=? AND commit_sha=? AND verdict=? AND message=?')
        .get(request, id, commit, verdict, message)
      requireValue(previous, 'CONFLICT', 'This request already recorded a different review.')
    })
  }

  review(id: string, commit: string): Review | undefined {
    const row = this.db
      .prepare('SELECT * FROM reviews WHERE artifact=? AND commit_sha=? ORDER BY created DESC,rowid DESC LIMIT 1')
      .get(id, commit)
    if (!row) return
    return {
      id: String(row.id),
      verdict: row.verdict as Review['verdict'],
      ...(row.message ? { message: String(row.message) } : {}),
      author: String(row.author),
      created_at: iso(row.created),
    }
  }

  /** Commits of this Artifact that carry feedback. */
  discussed(id: string) {
    return this.db
      .prepare(`SELECT commit_sha FROM notes WHERE artifact=?1 UNION SELECT commit_sha FROM results WHERE artifact=?1
        UNION SELECT commit_sha FROM reviews WHERE artifact=?1`)
      .all(id)
      .map((row) => String(row.commit_sha))
  }

  /** Repeating an import adds nothing. Every name gains the name the server knows its sender by. */
  import(id: string, commit: string, { notes, results, reviews }: ImportInput, name: string) {
    // A clock that runs ahead must not keep old answers on top of later ones.
    const time = (value: string) => Math.min(Date.parse(value), Date.now())
    this.write(id, () => {
      for (const { id: note, text, status, replies, author, created_at, png, ...location } of notes) {
        const { changes } = this.db
          .prepare('INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
          .run(
            note,
            id,
            commit,
            JSON.stringify(location),
            text,
            status,
            JSON.stringify(replies.map((r) => ({ ...r, author: signed(name, r.author) }))),
            signed(name, author),
            time(created_at),
            time(replies.at(-1)?.created_at ?? created_at),
          )
        if (changes && png)
          this.db.prepare('INSERT INTO screenshots VALUES (?,?)').run(note, Buffer.from(png, 'base64'))
      }
      for (const r of results)
        this.db
          .prepare('INSERT INTO results VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
          .run(
            r.id,
            id,
            commit,
            r.target,
            r.key,
            JSON.stringify(r.payload),
            signed(name, r.author),
            time(r.created_at),
          )
      for (const r of reviews)
        this.db
          .prepare('INSERT INTO reviews VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
          .run(r.id, id, commit, r.verdict, r.message ?? '', signed(name, r.author), time(r.created_at))
    })
  }

  private clear(id: string) {
    for (const table of ['notes', 'results', 'reviews'])
      this.db.prepare(`DELETE FROM ${table} WHERE artifact=?`).run(id)
  }

  /** Drop the local originals once the server has all of them. */
  moved(id: string) {
    this.transaction(() => this.clear(id))
  }

  remove(id: string) {
    this.transaction(() => {
      this.clear(id)
      this.db.prepare('DELETE FROM artifacts WHERE id=?').run(id)
    })
  }

  // Servers this store can publish to. Adding one again replaces its token.
  addRemote(name: string, url: string, token: string, author: string) {
    const taken = this.db.prepare('SELECT 1 FROM remotes WHERE name=? AND url<>?').get(name, url)
    requireValue(!taken, 'CONFLICT', `Another server is already called ${name}.`)
    this.db
      .prepare('INSERT OR REPLACE INTO remotes(url,name,token,author) VALUES (?,?,?,?)')
      .run(url, name, token, author)
  }

  remotes() {
    return this.db
      .prepare('SELECT url,name,token,author FROM remotes ORDER BY name')
      .all() as unknown as RemoteRow[]
  }

  removeRemote(name: string) {
    const { changes } = this.db.prepare('DELETE FROM remotes WHERE name=?').run(name)
    requireValue(changes, 'NOT_FOUND', `No server is called ${name}.`)
  }

  // People and agents who can sign in to this server. Only a digest of each token is kept.
  addToken(name: string) {
    const token = `artiflux_${randomBytes(32).toString('base64url')}`
    const { changes } = this.db
      .prepare('INSERT INTO tokens VALUES (?,?,?) ON CONFLICT(name) DO NOTHING')
      .run(name, digest(token), Date.now())
    requireValue(changes, 'CONFLICT', `${name} already has a token. Remove it first to issue another.`)
    return token
  }

  tokens() {
    return this.db
      .prepare('SELECT name,created FROM tokens ORDER BY name')
      .all()
      .map((row) => ({ name: String(row.name), created_at: iso(row.created) }))
  }

  removeToken(name: string) {
    const { changes } = this.db.prepare('DELETE FROM tokens WHERE name=?').run(name)
    requireValue(changes, 'NOT_FOUND', `${name} has no token.`)
  }

  holder(token: string) {
    return this.db.prepare('SELECT name FROM tokens WHERE hash=?').get(digest(token))?.name as string | undefined
  }

  /** What a browser session vouches for. It ends early when its token is removed or replaced. */
  session(name: string, expires: number) {
    const row = this.db.prepare('SELECT hash FROM tokens WHERE name=?').get(name)
    return row && `session:${expires}:${row.hash}:${name}`
  }
}
