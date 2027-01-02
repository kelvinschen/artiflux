import { readFile } from 'node:fs/promises'
import { draftViews, type Library } from '../app/library.ts'
import { type FileEntry, type Revision, requireValue, webFileLimit } from '../core/model.ts'
import { fixed, parseRef } from '../core/refs.ts'
import { BlobReader } from '../storage/batch.ts'
import { directory, inventory, workingFile } from '../storage/files.ts'

function checkSize(size: number) {
  requireValue(
    size <= webFileLimit,
    'TOO_LARGE',
    'Web preview limit is 32 MiB in this build. Use show to read the original.',
  )
}

export class Content {
  private readonly lib: Library
  private readonly reader: BlobReader
  private readonly manifests = new Map<string, Map<string, FileEntry>>()

  constructor(lib: Library) {
    this.lib = lib
    this.reader = new BlobReader(lib.history)
  }

  /**
   * The sandbox sends no cookies, so the address itself has to carry the permission to read.
   * It opens this one revision, whose content its holder could already copy.
   */
  private address = (key: string) => `/content/${key}.${this.lib.catalog.seal(`content:${key}`)}/`

  private draft(key: string) {
    const { name, title, directory } = this.lib.catalog.draft(key.slice(6))
    requireValue(directory && !this.lib.shared, 'NOT_FOUND', 'No working directory for this artifact.')
    return { name: title ?? name, directory }
  }

  view(key: string): Revision {
    if (key.startsWith('draft:')) {
      const artifact = this.draft(key)
      const root = directory(artifact.directory, this.lib.home)
      requireValue(root === artifact.directory, 'NO_DIRECTORY', 'The working directory has moved.')
      const files = inventory(root).map(({ path, size, stamp }) => ({ path, size, oid: stamp }))
      return {
        ref: key,
        id: key.slice(6),
        content: this.address(`draft-${key.slice(6)}`),
        name: artifact.name,
        views: draftViews(root, files, artifact.name),
        message: '',
        files,
        versions: [],
      }
    }
    const target = parseRef(key, this.lib.origin)
    const { artifact, current, versions, files, views } = this.lib.revision(target)
    return {
      id: artifact.id,
      ref: fixed({ id: artifact.name, version: current.version }),
      content: this.address(`${artifact.id}@${current.commit}`),
      name: artifact.title ?? artifact.name,
      message: current.message,
      views,
      files,
      versions,
    }
  }

  async file(sealed: string, path: string) {
    const [key, seal = ''] = sealed.split('.')
    requireValue(
      this.lib.catalog.sealed(`content:${key}`, seal),
      'DENIED',
      'Open this file from its review window.',
    )
    if (key.startsWith('draft-')) {
      const { directory } = this.draft(key)
      const current = await workingFile(directory, path)
      checkSize(current.size)
      return readFile(current.file)
    }
    // A removed artifact stays readable neither from this cache nor from Git.
    const [id, commit] = key.split('@')
    this.lib.catalog.hosted(id)
    let files = this.manifests.get(key)
    if (!files) {
      const { history } = this.lib
      requireValue(history.contains(history.head(id), commit), 'NOT_FOUND', 'This delivery was removed.')
      files = new Map(history.files(commit).map((f) => [f.path, f]))
      if (this.manifests.size >= 8) this.manifests.delete(this.manifests.keys().next().value!)
      this.manifests.set(key, files)
    }
    const file = files.get(path)
    requireValue(file, 'FILE_NOT_FOUND', 'The file is not in this version.')
    checkSize(file.size)
    return this.reader.read(file)
  }

  close() {
    this.reader.close()
  }
}
