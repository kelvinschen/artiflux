import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef } from 'react'
import type { Note } from './annotation/note.ts'
import { annotations, missing, urlFor } from './client.ts'
import { notify } from './ui/index.tsx'
import { type Delivery, draft, type OpenFile, type Visit } from './useDelivery.ts'

export const narrow = matchMedia('(max-width:899px)')

export function usePlace(view: Delivery, visit: Visit, showPins: boolean, setVisit: (next: Visit) => void) {
  const note = visit.note?.id
  const name = view.ref.split('/')[0]
  const last = useRef<Note>(undefined)
  const pending = view.pending?.find((n) => n.id === note)
  const detail = useQuery(annotations(note && !pending ? `${name}/note@${note}` : ''))
  // Keep the current file steady when a reply moves the selected thread to resolved.
  const linked =
    pending ?? detail.data?.[0] ?? (detail.isPending && last.current?.id === note ? last.current : undefined)
  // Only a new request to locate a note should replay its page and selection.
  const focus = useMemo(
    () => (linked && visit.note ? { note: linked, spot: linked.positions[visit.note.index] } : undefined),
    [linked?.id, visit.note],
  )
  useEffect(() => {
    if (linked) last.current = linked
  }, [linked])
  useEffect(() => {
    if (!note || pending || !missing(detail.error)) return
    const next = { ...visit, note: undefined, file: last.current?.target ?? visit.file }
    history.replaceState(next, '', address(next))
    setVisit(next)
  }, [detail.error, note, pending])
  const requested = linked?.target ?? visit.file
  const entry =
    view.views.find((v) => v.path === requested) ??
    (visit.view ? view.views.find((v) => v.path === visit.view) : view.views[0])
  const file = requested ?? entry?.path ?? ''
  const exists = view.files.some((f) => f.path === file)
  const pins = useQuery(annotations(showPins && exists && !draft ? view.ref : '', file))
  return {
    file,
    linked,
    focus,
    pins: pins.data ?? [],
    missing: !exists,
    waiting: !!note && !pending && detail.isPending && !linked,
  }
}

function address(next: Visit) {
  const name = next.ref.split('/')[0]
  const url = new URL(
    draft ? location.pathname : urlFor(next.note ? `${name}/note@${next.note.id}` : next.stable ? name : next.ref),
    location.origin,
  )
  if (next.file && !next.note) url.searchParams.set('file', next.file)
  else if (next.view && !next.note) url.searchParams.set('view', next.view)
  if (next.search && !next.note) url.searchParams.set('query', next.search)
  if (next.hash) url.hash = next.hash
  return url
}

export function useNavigation(
  view: Delivery,
  visit: Visit,
  setVisit: (next: Visit) => void,
  file: string,
  { side, source }: Pick<Visit, 'side' | 'source'>,
  leave: (crossVersion: boolean) => boolean,
) {
  const entry = view.views.find((v) => v.path === file)
  const name = view.ref.split('/')[0]
  const title = entry?.title ?? file
  const current = { ref: view.ref, stable: visit.stable }
  // The workspace belongs to one revision. Only the View switcher resumes a saved position.
  const canvases = useRef(new Map<string, Pick<Visit, 'camera' | 'board'>>())
  const camera = useRef<Visit['camera']>(undefined)
  const frameScroll = useRef<Visit['scroll']>(undefined)
  const overview = () => (visit.board ? visit.camera : camera.current)
  function remember() {
    const place = { camera: overview(), board: visit.board }
    if (place.camera) canvases.current.set(file, place)
    return place
  }
  const pop = useEffectEvent((event: PopStateEvent) => {
    const next = event.state as Visit | null
    if (!next?.ref) return
    if (!leave(next.ref !== view.ref)) {
      history.pushState(visit, '', address(visit))
      return
    }
    remember()
    setVisit(next)
  })
  useEffect(() => {
    const back = (e: PopStateEvent) => pop(e)
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  function go(next: Visit, push = false) {
    if (!leave(next.ref !== view.ref)) return
    const place = remember()
    if (push) {
      const reader = document.querySelector('.stage > .reader')
      const scroll = reader ? { top: reader.scrollTop, left: reader.scrollLeft } : frameScroll.current
      const discussion = document.querySelector('.discussion')?.scrollTop
      history.replaceState({ ...visit, ref: view.ref, scroll, ...place, side, source, discussion }, '')
      history.pushState(next, '', address(next))
    } else history.replaceState(next, '', address(next))
    setVisit(next)
  }
  function choose(path: string) {
    if (path !== file)
      go({ ...current, view: path === view.views[0].path ? undefined : path, ...canvases.current.get(path) })
  }
  function focusBoard(board?: string) {
    go({ ...visit, camera: overview(), board })
  }
  // Keep Markdown nodes (and the user's selection) in place while the editor changes.
  const navigate = useRef(go)
  useLayoutEffect(() => {
    navigate.current = go
  })
  const open = useCallback<OpenFile>(
    (path, { hash, search } = {}) => {
      if (!view.files.some((f) => f.path === path)) return notify('本次交付里找不到该文件')
      const target = view.views.find((v) => v.path === path)
      navigate.current(
        {
          ...current,
          view: target?.path ?? entry?.path ?? visit.view,
          file: target ? undefined : path,
          hash,
          search,
          back: path === file ? visit.back : title,
        },
        true,
      )
    },
    [view.files, view.views, visit, file],
  )
  function focus(note: Note, index: number) {
    const cross = note.ref !== view.ref
    const push = cross || (!!note.target && note.target !== file)
    go(
      {
        ref: note.ref,
        stable: !cross && visit.stable,
        note: { id: note.id, index },
        search: push ? undefined : visit.search,
        hash: push ? undefined : visit.hash,
        file: note.target ?? (cross ? undefined : file),
        ...(!push && visit.board && visit.board === note.positions[index]?.node?.id
          ? { board: visit.board, camera: visit.camera }
          : {}),
        back: cross ? view.ref.split('/')[1] : push ? title : visit.back,
        side: !narrow.matches,
      },
      push,
    )
  }
  function version(version: number, latest: boolean) {
    go(
      {
        ref: latest ? name : `${name}/v${version}`,
        stable: latest,
        view: entry?.path ?? visit.view,
        viewTitle: entry?.title ?? visit.viewTitle,
        side,
      },
      true,
    )
  }
  const first = view.views[0]
  const back = visit.board
    ? { label: '返回画布', run: () => focusBoard() }
    : visit.back
      ? { label: `返回 ${visit.back}`, run: () => history.back() }
      : !entry && file && view.files.some((f) => f.path === file)
        ? { label: `打开${first.title}`, run: () => choose(first.path) }
        : undefined
  return { open, choose, focus, focusBoard, version, back, frameScroll, camera }
}
