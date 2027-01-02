import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { format } from '../core/model.ts'
import type { Note } from './annotation/note.ts'
import { annotations } from './client.ts'
import { hasSource } from './format.ts'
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
export function usePlace(view: Delivery, original: Delivery | undefined, showPins: boolean) {
  const [{ params, index, hash, comment }, setSelection] = useState(() => ({
    params: new URLSearchParams(location.search),
    comment: location.pathname.split('/note@')[1] as string | undefined,
    index: 0,
    hash: '',
  }))
  const files = useMemo(() => new Set(view.files.map((f) => f.path)), [view.files])
  const last = useRef<{ note: Note; file: string; source: boolean }>(undefined)
  const pending = view.pending?.find((n) => n.id === comment)
  const detail = useQuery(annotations(comment && !pending ? `${view.ref.split('/')[0]}/note@${comment}` : ''))
  // Resolving the selected note moves it out of pending while the full thread loads.
  const linked =
    pending ??
    (detail.isPending && last.current?.note.id === comment
      ? last.current?.note
      : detail.isError
        ? undefined
        : detail.data?.[0])
  const focus = useMemo(
    () => (linked ? { note: linked, spot: linked.positions[index] } : undefined),
    // A refreshed thread still points at the same immutable position.
    [linked?.id, params, index],
  )
  const has = (path: string) => files.has(path) || original?.files.some((f) => f.path === path)
  const requested = linked?.target || params.get('file')
  const file = requested && has(requested) ? requested : view.entry
  const pins = useQuery(annotations(showPins && files.has(file) ? view.ref : '', file))
  const left = useQuery(
    annotations(showPins && original?.files.some((f) => f.path === file) ? original.ref : '', file),
  )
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
      if (view.versions.length) url.pathname = `/a/${note?.note_ref ?? view.ref}`
      set('file', !note?.target && path)
      set('compare', original && note && view.ref.split('/v')[1])
      set('source', (source || note?.positions[index]?.type === 'source') && '1')
      history.replaceState(null, '', url)
      setSelection({ params: url.searchParams, index, hash, comment: note?.id })
      return true
    },
    [files, original?.files, original?.ref, view.ref],
  )
  useEffect(() => {
    if (comment && !linked && !detail.isPending) {
      // The note was deleted while its file was open. Stay there.
      if (last.current?.note.id === comment) open(last.current.file, { source: last.current.source })
      else notify('找不到这条标注')
    }
    last.current = linked ? { note: linked, file, source } : undefined
  }, [comment, linked?.id, detail.isPending, file, source, open])
  return { files, pins: [...(pins.data ?? []), ...(left.data ?? [])], file, source, linked, focus, hash, open }
}
