import { randomBytes } from 'node:crypto'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import {
  type Annotation,
  type Artifact,
  type Location,
  type PageResult,
  Problem,
  type Reply,
  type Review,
  requireValue,
} from '../core/model.ts'
import { createOnce } from './files.ts'
import { createCatalog } from './schema.ts'

type StoredNote = Omit<Annotation, 'ref' | 'note_ref' | 'replies'> & {
  commit: string
  replies: (Reply & { request_id?: string })[]
}

const uid = () => randomBytes(5).toString('hex')
const iso = (time: unknown) => new Date(Number(time)).toISOString()
function artifact(row: Record<string, unknown>): Artifact {
  return { id: String(row.id), directory: String(row.directory), name: String(row.name) }
}

/** Mutable state only. A delivery exists exactly when its commit is reachable in Git. */
export class Catalog {
  private readonly db: DatabaseSync

  constructor(home: string) {
    const path = createOnce(join(home, 'catalog.sqlite'), createCatalog)
    this.db = new DatabaseSync(path, { timeout: 5000 })
  }

  close() {
    this.db.close()
  }

  register(dir: string): Artifact {
    const row = this.db
      .prepare(`
      INSERT INTO artifacts(id,directory,name,touched) VALUES (?,?,?,?)
      ON CONFLICT(directory) DO UPDATE SET touched=excluded.touched
      RETURNING id,directory,name
    `)
      .get(uid(), dir, basename(dir), Date.now())!
    return artifact(row)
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

  find(id: string): Artifact {
    const row = this.db.prepare('SELECT id,directory,name FROM artifacts WHERE id=?').get(id)
    requireValue(row, 'NOT_FOUND', `Unknown Artifact: ${id}`)
    return artifact(row)
  }

  list(query: string): (Artifact & { open: number })[] {
    return this.db
      .prepare(`
      SELECT id,directory,name,(SELECT count(*) FROM notes WHERE artifact=artifacts.id AND status='open') AS open
      FROM artifacts
      WHERE id=? OR instr(lower(name),lower(?)) OR instr(lower(directory),lower(?))
      ORDER BY touched DESC, rowid DESC
    `)
      .all(query, query, query)
      .map((row) => ({ ...artifact(row), open: Number(row.open) }))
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
    this.db.exec('BEGIN IMMEDIATE')
    try {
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
      this.db.exec('COMMIT')
      return note
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  screenshot(note: string) {
    const row = this.db.prepare('SELECT png FROM screenshots WHERE note=?').get(note)
    requireValue(row, 'IMAGE_NOT_FOUND', 'No screenshot for this note.')
    return row.png as Uint8Array<ArrayBuffer>
  }

  /** The review window edits only its own notes. A discussion keeps its replies when the original is withdrawn. */
  change(id: string, commit: string, note: string, message: string | null) {
    const [{ author }] = this.notes(id, commit, note)
    requireValue(author === 'web', 'DENIED', 'Only its author can change this note. Reply to it instead.')
    if (
      message === null &&
      this.db
        .prepare("DELETE FROM notes WHERE artifact=? AND commit_sha=? AND id=? AND replies='[]'")
        .run(id, commit, note).changes
    )
      return
    const row = this.db
      .prepare(`UPDATE notes SET text=?1,updated=?2,status=iif(?3 IS NULL,'resolved',status)
      WHERE artifact=?4 AND commit_sha=?5 AND id=?6 AND (replies='[]' OR ?3 IS NULL) RETURNING id`)
      .get(message ?? '', Date.now(), message, id, commit, note)
    requireValue(row, 'CONFLICT', 'The thread now has replies. Reply to the discussion instead.')
  }

  /** Resolve/reopen and the optional message are one mutation, even with concurrent clients. */
  append(id: string, commit: string, note: string, reply: Omit<Reply, 'created_at'>, request_id?: string) {
    const now = Date.now()
    const next = { reply: null, resolve: 'resolved', reopen: 'open' }[reply.action]
    const row = this.db
      .prepare(`
      UPDATE notes SET status=coalesce(?,status),
        replies=json_insert(replies,'$[#]',json(?)), updated=?
      WHERE artifact=? AND commit_sha=? AND id=? AND (? IS NULL OR status<>?)
        AND NOT EXISTS (SELECT 1 FROM json_each(replies) WHERE json_extract(value,'$.request_id')=?)
      RETURNING id
    `)
      .get(
        next,
        JSON.stringify({ ...reply, created_at: iso(now), request_id }),
        now,
        id,
        commit,
        note,
        next,
        next,
        request_id ?? null,
      )
    if (!row) {
      const [current] = this.notes(id, commit, note)
      const prior = request_id && current.replies.find((r) => r.request_id === request_id)
      if (prior) {
        requireValue(
          prior.action === reply.action && prior.text === reply.text,
          'CONFLICT',
          'This request already recorded a different reply.',
        )
        return
      }
      throw new Problem('CONFLICT', 'This note is already in the requested state. Read it again.')
    }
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

  confirm(id: string, commit: string, target: string, key: string, payload: unknown, result = uid()): string {
    const { changes } = this.db
      .prepare('INSERT INTO results VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
      .run(result, id, commit, target, key, JSON.stringify(payload), Date.now())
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
  }

  /** A repeated answer to the same question replaces the earlier one. */
  results(id: string, commit: string): PageResult[] {
    return this.db
      .prepare(`
      SELECT id,target,key,payload,created FROM results WHERE rowid IN (
        SELECT max(rowid) FROM results WHERE artifact=? AND commit_sha=? GROUP BY target,key
      ) ORDER BY rowid
    `)
      .all(id, commit)
      .map((row) => ({
        id: String(row.id),
        target: String(row.target),
        key: String(row.key),
        payload: JSON.parse(String(row.payload)),
        created_at: iso(row.created),
      }))
  }

  conclude(id: string, commit: string, review: Omit<Review, 'created_at'>, request = uid()) {
    const { verdict, message = '', author } = review
    const { changes } = this.db
      .prepare('INSERT INTO reviews VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
      .run(request, id, commit, verdict, message, author, Date.now())
    if (changes) return
    const previous = this.db
      .prepare('SELECT 1 FROM reviews WHERE id=? AND artifact=? AND commit_sha=? AND verdict=? AND message=?')
      .get(request, id, commit, verdict, message)
    requireValue(previous, 'CONFLICT', 'This request already recorded a different review.')
  }

  review(id: string, commit: string): Review | undefined {
    const row = this.db
      .prepare('SELECT * FROM reviews WHERE artifact=? AND commit_sha=? ORDER BY rowid DESC LIMIT 1')
      .get(id, commit)
    if (!row) return
    return {
      verdict: row.verdict as Review['verdict'],
      ...(row.message ? { message: String(row.message) } : {}),
      author: String(row.author),
      created_at: iso(row.created),
    }
  }
}
