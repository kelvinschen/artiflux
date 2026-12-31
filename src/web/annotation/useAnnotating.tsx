import { dequal } from 'dequal/lite'
import { useCallback, useEffect, useState } from 'react'
import { Composer } from './Composer.tsx'
import { Receipt } from './Receipt.tsx'
import { ResultDialog } from './ResultDialog.tsx'
import { markShortcut, type Pick, type Result } from './surface.ts'
import { type Batch, useBatch } from './useBatch.ts'

function extend(current: Pick, next: Pick) {
  const picked = next.positions[0]
  const match = current.positions.findIndex((p) => dequal(p, picked))
  const positions = match < 0 ? [...current.positions, picked] : current.positions.filter((_, i) => i !== match)
  return positions.length ? { ...next, positions } : undefined
}

/**
 * Marking, what is open, and the receipt. A single note or page result is open at a time.
 * With `side`, the note is written inside the notes panel instead of beside its selection.
 */
export function useAnnotating(reference: string, file: string, side: boolean, moved: boolean) {
  const [mark, setMark] = useState<'pointer' | 'keys'>()
  const [extending, setExtending] = useState(false)
  const batch = useBatch(reference, moved, () => setMark(undefined))
  const [note, setNote] = useState<Pick & { closing?: Batch }>()
  const [result, setResult] = useState<Result>()
  const [receipt, setReceipt] = useState<DOMRect>()
  const selection = note?.closing ? undefined : note
  const busy = Boolean(selection || result)
  // Shift may already be held before the first pick. A tap or a typing shortcut leaves the editor alone.
  useEffect(() => {
    if (!mark || side) return
    let timer: number
    function release() {
      clearTimeout(timer)
      setExtending(false)
    }
    function press(e: KeyboardEvent) {
      if (e.repeat) return
      release()
      if (e.key === 'Shift' && !e.isComposing && !e.ctrlKey && !e.altKey && !e.metaKey)
        timer = window.setTimeout(() => setExtending(true), 350)
    }
    window.addEventListener('keydown', press)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', press)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', release)
      release()
    }
  }, [mark, side])
  useEffect(() => {
    if (busy || !mark) return
    function onKey(e: KeyboardEvent) {
      if ((e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) || markShortcut(e)) setMark(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, mark])
  const leave = useCallback(() => {
    setMark(undefined)
    setNote(undefined)
    setResult(undefined)
  }, [])
  function pick(next: Pick, more?: boolean) {
    if (result || batch.save.locked) return
    setReceipt(undefined)
    setNote(more && selection ? extend(selection, next) : next)
  }
  function propose(next: Result) {
    if (busy) return next.answer(false)
    setReceipt(undefined)
    setNote(undefined)
    setResult(next)
  }
  const composer = note && (
    <Composer
      pick={note}
      batch={note.closing ?? batch}
      file={file}
      inline={side}
      extending={extending && note.extendable && !batch.save.locked}
      closing={!!note.closing}
      // Keep the editor's count still while the new draft appears on the button.
      onCollapse={() => setNote({ ...note, closing: batch })}
      onFinish={(rect) => {
        if (rect) setReceipt(rect)
        setNote(undefined)
      }}
    />
  )
  return {
    batch,
    mark,
    setMark,
    /** The selection being written about. */
    selection,
    busy,
    pick,
    propose,
    /** Finish folding the editor before the panel moves. */
    settle: () => setNote(undefined),
    /** Close what is open and stop marking. */
    leave,
    /** For the notes panel. */
    inline: side && composer,
    /** For the window. */
    floating: (
      <>
        {!side && composer}
        {result && (
          <ResultDialog result={result} reference={reference} file={file} onDone={() => setResult(undefined)} />
        )}
        {receipt && <Receipt from={receipt} onDone={() => setReceipt(undefined)} />}
      </>
    ),
  }
}
