import { type Artifact, Problem } from '../core/model.ts'
import { link } from '../core/refs.ts'
import { exported } from './annotations.ts'
import { type Library, validName } from './library.ts'
import type { Remote } from './remote.ts'

export async function share(
  lib: Library,
  artifact: Artifact,
  remote: Remote,
  account: string,
  options: { yes?: boolean; as?: string },
) {
  const { catalog, history } = lib
  const { id, title } = artifact
  const requested = validName(options.as ?? artifact.name)
  catalog.checkName(requested, id)
  const { transfer } = await remote.check(id, requested).catch((error) => {
    if (error instanceof Problem && error.code === 'NAME_TAKEN')
      catalog.cancelShare(id, link(remote.url, { id: requested }))
    throw error
  })
  const name = transfer?.name ?? requested
  const url = link(remote.url, { id: name })
  const local = catalog.find(id)
  if (local.remote)
    return { id, name: local.name, url: link(local.remote, { id: local.name }), shared: true as const }
  if (!options.yes) {
    const versions = history.versions(id)
    const latest = versions.at(-1)!.commit
    const files = new Set(Object.values(history.changes(latest)).flatMap((changes) => changes.map((f) => f.path)))
    const { annotations, results } = catalog.feedbackCounts(id)
    return {
      id,
      name,
      url,
      shared: false as const,
      server: remote.url,
      versions: versions.length,
      annotations,
      results,
      files: [...files].sort(),
    }
  }

  // Block local writes before reading the history and feedback. A lost receipt is recovered by ID.
  catalog.beginShare(id, remote.url, name)
  let accepted = !!transfer
  try {
    const versions = history.versions(id)
    const head = transfer?.ready
      ? (await remote.revision(`${id}/v${versions.length}`)).current.commit
      : history.sign(versions, account)
    const status = transfer ?? (await remote.push({ id, name, title }, head, history.pack(head)))
    accepted = true
    if (!status.ready) {
      for (const piece of exported(lib, id, versions)) await remote.import(piece)
      await remote.finish(id, catalog.lastNote(id))
    }
    catalog.moved(id, remote.url, name, head)
    history.remove(id)
    return { id, name, url, shared: true as const }
  } catch (error) {
    if (!accepted && error instanceof Problem && error.code !== 'UNREACHABLE') catalog.cancelShare(id, url)
    throw error
  }
}
