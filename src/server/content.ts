import { readFile } from 'node:fs/promises'
import type { Library } from '../app/library.ts'
import { entry, type FileEntry, type Revision, requireValue, webFileLimit } from '../core/model.ts'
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

  view(key: string): Revision {
    if (key.startsWith('draft-')) {
      const artifact = this.lib.catalog.find(key.slice(6))
      const root = directory(artifact.directory, this.lib.home)
      requireValue(root === artifact.directory, 'NO_DIRECTORY', 'The working directory has moved.')
      const files = inventory(root).map(({ path, size, stamp }) => ({ path, size, oid: stamp }))
      return { ref: key, name: artifact.name, entry: entry(files), message: '', files, versions: [] }
    }
    const { artifact, current, versions, files } = this.lib.revision(parseRef(key, this.lib.origin))
    const ref = fixed({ id: artifact.id, version: current.version })
    // Cache file indexes by immutable ref. The version menu can still discover new deliveries.
    if (!this.manifests.has(ref)) {
      if (this.manifests.size >= 8) this.manifests.delete(this.manifests.keys().next().value!)
      this.manifests.set(ref, new Map(files.map((f) => [f.path, f])))
    }
    return { ref, name: artifact.name, message: current.message, entry: entry(files), files, versions }
  }

  async file(key: string, path: string) {
    if (key.startsWith('draft-')) {
      const { directory } = this.lib.catalog.find(key.slice(6))
      const current = await workingFile(directory, path)
      checkSize(current.size)
      return readFile(current.file)
    }
    if (!this.manifests.has(key)) {
      requireValue(this.view(key).ref === key, 'VERSION_REQUIRED', 'Use a fixed delivery or a preview URL.')
    }
    const file = this.manifests.get(key)?.get(path)
    requireValue(file, 'FILE_NOT_FOUND', 'The file is not in this version.')
    checkSize(file.size)
    return this.reader.read(file)
  }

  close() {
    this.reader.close()
  }
}
