import { DatabaseSync } from 'node:sqlite'

export function createCatalog(path: string) {
  using db = new DatabaseSync(path)
  db.exec(`
  PRAGMA journal_mode = WAL;
  BEGIN;
  CREATE TABLE artifacts (
    id TEXT PRIMARY KEY, directory TEXT NOT NULL UNIQUE, name TEXT NOT NULL, touched INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE notes (
    id TEXT PRIMARY KEY, artifact TEXT NOT NULL REFERENCES artifacts(id),
    commit_sha TEXT NOT NULL, location TEXT NOT NULL,
    text TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('open','resolved')),
    replies TEXT NOT NULL DEFAULT '[]', author TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE results (
    id TEXT PRIMARY KEY, artifact TEXT NOT NULL REFERENCES artifacts(id), commit_sha TEXT NOT NULL,
    target TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE reviews (
    id TEXT PRIMARY KEY, artifact TEXT NOT NULL REFERENCES artifacts(id), commit_sha TEXT NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('approved','changes_requested')), message TEXT NOT NULL,
    author TEXT NOT NULL, created INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE screenshots (
    note TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE, png BLOB NOT NULL
  ) STRICT;
  CREATE INDEX pending ON notes(artifact, status, updated DESC);
  CREATE INDEX notes_by_commit ON notes(artifact, commit_sha);
  CREATE INDEX results_by_commit ON results(artifact, commit_sha);
  CREATE INDEX reviews_by_commit ON reviews(artifact, commit_sha);
  COMMIT;
  `)
}
