import { dequal } from 'dequal/lite'
import { useCallback, useEffect, useState } from 'react'
import { Composer } from './Composer.tsx'
import { Receipt } from './Receipt.tsx'
import { ResultDialog } from './ResultDialog.tsx'
import { markShortcut, type Pick, type Result } from './surface.ts'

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
export function useAnnotating(reference: string, file: string, side: boolean) {
  const [mark, setMark] = useState<'pointer' | 'keys'>()
  const [note, setNote] = useState<Pick & { closing?: boolean }>()
  const [result, setResult] = useState<Result>()
  const [receipt, setReceipt] = useState<DOMRect>()
  const selection = note?.closing ? undefined : note
  const busy = Boolean(selection || result)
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
    if (result) return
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
      reference={reference}
      file={file}
      inline={side}
      closing={note.closing}
      onCancel={() => setNote({ ...note, closing: true })}
      onFinish={(rect) => {
        if (rect) setReceipt(rect)
        setNote(undefined)
      }}
    />
  )
  return {
    mark,
    setMark,
    /** The selection being written about. */
    selection,
    busy,
    pick,
    propose,
    /** End the closing animation of a cancelled note, before the panel moves. */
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
