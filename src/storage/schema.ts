import { randomBytes } from 'node:crypto'
import { chmodSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export function createCatalog(path: string) {
  using db = new DatabaseSync(path)
  chmodSync(path, 0o600)
  db.exec(`
  PRAGMA journal_mode = WAL;
  BEGIN;
  CREATE TABLE artifacts (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, title TEXT, directory TEXT UNIQUE, cwd TEXT, base TEXT,
    remote TEXT, local_name TEXT UNIQUE, outgoing TEXT, incoming TEXT,
    owner TEXT, deleted INTEGER,
    last_note INTEGER NOT NULL DEFAULT 0, stamp INTEGER NOT NULL DEFAULT 0, touched INTEGER NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX local_names ON artifacts(name) WHERE remote IS NULL OR local_name IS NOT NULL;
  CREATE UNIQUE INDEX team_names ON artifacts(remote, name);
  CREATE INDEX recycle ON artifacts(deleted) WHERE deleted IS NOT NULL AND remote IS NULL;
  CREATE TABLE pins (
    artifact TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, account TEXT NOT NULL,
    PRIMARY KEY (artifact,account)
  ) STRICT;
  CREATE TABLE previews (id TEXT PRIMARY KEY, directory TEXT UNIQUE NOT NULL) STRICT;
  CREATE TABLE notes (
    artifact TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, id INTEGER NOT NULL,
    commit_sha TEXT NOT NULL, location TEXT NOT NULL, png BLOB,
    text TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','resolved')),
    replies TEXT NOT NULL DEFAULT '[]', author TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
    PRIMARY KEY (artifact,id)
  ) STRICT;
  CREATE TABLE receipts (
    artifact TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, request TEXT NOT NULL,
    digest TEXT NOT NULL, first_note INTEGER, PRIMARY KEY (artifact,request)
  ) STRICT;
  CREATE TABLE results (
    id TEXT NOT NULL, artifact TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, commit_sha TEXT NOT NULL,
    target TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL, author TEXT NOT NULL, created INTEGER NOT NULL,
    PRIMARY KEY(artifact,key)
  ) STRICT;
  CREATE TABLE inputs (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, artifact TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
    created INTEGER NOT NULL, data TEXT NOT NULL
  ) STRICT;
  CREATE INDEX watch ON inputs(artifact,seq);
  CREATE TABLE remotes (url TEXT PRIMARY KEY, token TEXT NOT NULL, author TEXT NOT NULL) STRICT;
  CREATE TABLE tokens (hash TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER) STRICT;
  CREATE UNIQUE INDEX permanent ON tokens(name) WHERE expires IS NULL;
  CREATE TABLE secret (key BLOB NOT NULL) STRICT;
  CREATE INDEX pending ON notes(artifact, status, updated DESC);
  CREATE INDEX notes_by_commit ON notes(artifact, commit_sha);
  CREATE INDEX results_by_key ON results(artifact, key);
  COMMIT;
  `)
  db.prepare('INSERT INTO secret VALUES (?)').run(randomBytes(32))
}
