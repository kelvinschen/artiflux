import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Note, numbered } from './annotation/note.ts'
import { format, hasSource } from './format.ts'
import { notify } from './ui/index.tsx'
import type { Delivery } from './useDelivery.ts'

/** Where to go in a file. */
export interface Place {
  hash?: string
  note?: Note
  /** Which position of the note. */
  index?: number
  source?: boolean
}

/** The file and the note on screen. The address keeps both, so a reload or a shared link leads back. */
export function usePlace(view: Delivery, original?: Delivery) {
  const [{ params, index, hash }, setSelection] = useState(() => ({
    params: new URLSearchParams(location.search),
    index: 0,
    hash: '',
  }))
  const files = useMemo(() => new Set(view.files.map((f) => f.path)), [view.files])
  const notes = useMemo(
    () => [...numbered(view.annotations), ...numbered(original?.annotations)],
    [view.annotations, original?.annotations],
  )
  const comment = params.get('comment') ?? undefined
  const linked = notes.find((n) => n.id === comment)
  const focus = useMemo(
    () => (linked ? { note: linked, spot: linked.positions[index] } : undefined),
    // A refreshed thread still points at the same immutable position.
    [linked?.id, params, index],
  )
  const has = (path: string) => files.has(path) || original?.files.some((f) => f.path === path)
  const requested = linked?.target || params.get('file')
  const file = requested && has(requested) ? requested : view.entry
  const source =
    format(file) === 'text' || ((params.has('source') || focus?.spot?.type === 'source') && hasSource(file))

  /** False when the delivery has no such file. */
  const open = useCallback(
    (path: string, { hash = '', note, index = 0, source }: Place = {}) => {
      if (!has(path)) {
        notify('本次交付里找不到该文件')
        return false
      }
      const url = new URL(location.href)
      const set = (name: string, value?: string | false) =>
        value ? url.searchParams.set(name, value) : url.searchParams.delete(name)
      set('file', path)
      set('comment', note?.id)
      set('side', original && (note ? note.ref === original.ref : !files.has(path)) && 'base')
      set('source', (source || note?.positions[index]?.type === 'source') && '1')
      history.replaceState(null, '', url)
      setSelection({ params: url.searchParams, index, hash })
      return true
    },
    [files, original?.files, original?.ref],
  )
  const last = useRef<{ id: string; file: string; source: boolean }>(undefined)
  useEffect(() => {
    if (comment && !linked) {
      // The note was deleted while its file was open. Stay there.
      if (last.current?.id === comment) open(last.current.file, { source: last.current.source })
      else notify('找不到这条标注')
    }
    last.current = linked ? { id: linked.id, file, source } : undefined
  }, [comment, linked?.id, file, source, open])
  return { files, notes, file, source, comment, focus, hash, open }
}
