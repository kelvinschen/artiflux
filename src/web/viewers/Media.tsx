import { useQuery } from '@tanstack/react-query'
import { Maximize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { type PointerEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import type { Position } from '../../core/model.ts'
import { Pin } from '../annotation/Pin.tsx'
import type { Pick, Surface } from '../annotation/surface.ts'
import { clock } from '../format.ts'
import { Tool } from '../ui/index.tsx'
import { Picture, toggle, wholeFrame } from './Picture.tsx'
import './Media.css'

type Span = Extract<Position, { type: 'time' }>
/** Decoding expands a file many times over, so a long recording gets a plain track. */
const waveformLimit = 12 * 1024 * 1024

function spanOf(p?: Position): Span | undefined {
  if (p?.type === 'time') return p
  if (!p || !('time' in p) || p.time === undefined) return
  return { type: 'time', start: p.time, end: p.end_time ?? p.time }
}

function useRecording(media: RefObject<HTMLMediaElement | null>, s: Surface) {
  const [state, setState] = useState({ time: 0, duration: 0, playing: false, muted: false })
  useEffect(() => {
    const node = media.current!
    const controller = new AbortController()
    let frame = 0
    function read() {
      cancelAnimationFrame(frame)
      const { currentTime: time, duration, paused, muted } = node
      setState({ time, duration: Number.isFinite(duration) ? duration : 0, playing: !paused, muted })
      if (!paused) frame = requestAnimationFrame(read)
    }
    for (const event of ['durationchange', 'play', 'pause', 'seeking', 'volumechange'])
      node.addEventListener(event, read, { signal: controller.signal })
    read()
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
    }
  }, [])
  // Marking begins at what was just seen or heard.
  useEffect(() => {
    if (s.mark) media.current!.pause()
  }, [s.mark])
  useEffect(() => {
    const span = spanOf(s.focus?.spot)
    if (!span) return
    media.current!.pause()
    media.current!.currentTime = span.start
  }, [s.focus])
  // The event that confirms a seek comes later than the next key press.
  function seek(time: number) {
    media.current!.currentTime = time
    setState((now) => ({ ...now, time }))
  }
  return { ...state, seek }
}

interface TimelineProps {
  ref?: RefObject<HTMLDivElement | null>
  surface: Surface
  media: RefObject<HTMLMediaElement | null>
  state: ReturnType<typeof useRecording>
  /** Seconds per arrow key. */
  step: number
  /** Mark the current moment. */
  onEnter: () => void
  /** While marking, a click or a drag on the track selects instead of seeking. */
  onSpan?: (span: Span, track: DOMRect) => void
  /** Let the selected frame last until a later moment. */
  onExtend?: (end: number) => void
  children?: ReactNode
}

function Timeline({ ref, surface: s, media, state, step, onEnter, onSpan, onExtend, children }: TimelineProps) {
  const { time, duration, playing, muted } = state
  const track = useRef<HTMLDivElement>(null)
  const range = useRef<HTMLInputElement>(null)
  const start = useRef<number>(undefined)
  const grip = useRef(0)
  const [drag, setDrag] = useState<Span>()
  const selecting = s.mark && !!onSpan && !!duration
  const at = (seconds: number) => `${duration ? (seconds / duration) * 100 : 0}%`
  useEffect(() => {
    start.current = undefined
    setDrag(undefined)
    if (s.keys && !s.selection) range.current!.focus()
  }, [s.mark, s.keys, !s.selection])
  function under(x: number) {
    const { left, width } = track.current!.getBoundingClientRect()
    return Math.round(Math.min(1, Math.max(0, (x - left) / width)) * duration * 1000) / 1000
  }
  function span(e: PointerEvent): Span {
    const from = start.current!
    const to = Math.abs(e.clientX - from) < 5 ? from : e.clientX
    return { type: 'time', start: under(Math.min(from, to)), end: under(Math.max(from, to)) }
  }
  const picked = spanOf(s.selection?.positions[0])
  const shown = drag ?? picked ?? spanOf(s.focus?.spot)
  return (
    <div className="timeline" ref={ref}>
      <Tool label={playing ? '暂停' : '播放'} onClick={() => toggle(media.current!)}>
        {playing ? <Pause /> : <Play />}
      </Tool>
      <div
        className="track"
        ref={track}
        data-mark={selecting || undefined}
        onPointerDown={(e) => {
          if (!selecting || e.button !== 0 || !e.isPrimary || (e.target as Element).closest('button')) return
          e.preventDefault()
          start.current = e.clientX
          setDrag(span(e))
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (start.current !== undefined) setDrag(span(e))
        }}
        onPointerUp={(e) => {
          if (start.current === undefined) return
          const selected = span(e)
          start.current = undefined
          setDrag(undefined)
          onSpan!(selected, track.current!.getBoundingClientRect())
        }}
        onPointerCancel={() => {
          start.current = undefined
          setDrag(undefined)
        }}
      >
        {children}
        <div className="played" style={{ width: at(time) }} />
        {shown && (
          <div className="time-ink" style={{ left: at(shown.start), width: at(shown.end - shown.start) }} />
        )}
        <input
          ref={range}
          type="range"
          aria-label="播放位置"
          aria-valuetext={clock(time)}
          min={0}
          max={duration}
          step={step}
          value={time}
          disabled={!duration}
          onChange={(e) => state.seek(Number(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === ' ') toggle(media.current!)
            else if (e.key === 'Enter' && s.mark) onEnter()
            else return
            e.preventDefault()
          }}
        />
        {picked && onExtend && (
          <div
            className="time-handle"
            data-adjusts="drag"
            role="slider"
            tabIndex={0}
            aria-label="结束时刻"
            aria-valuemin={picked.start}
            aria-valuemax={duration}
            aria-valuenow={picked.end}
            aria-valuetext={clock(picked.end)}
            style={{ left: at(picked.end) }}
            // The words being written keep the focus.
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              const { left, width } = e.currentTarget.getBoundingClientRect()
              grip.current = e.clientX - left - width / 2
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) onExtend(under(e.clientX - grip.current))
            }}
            onKeyDown={(e) => {
              const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
              if (!direction) return
              e.preventDefault()
              onExtend(Math.min(duration, picked.end + direction * step))
            }}
          />
        )}
        {s.pins.map((n) => {
          const p = spanOf(n.positions[0])
          return (
            p && (
              <Pin
                key={n.id}
                note={n}
                at={clock(p.start)}
                style={{ left: at(p.start) }}
                onClick={() => s.onFocus(n)}
              />
            )
          )
        })}
      </div>
      <code>
        {clock(time)} / {clock(duration)}
      </code>
      <Tool
        label={muted ? '取消静音' : '静音'}
        onClick={() => {
          media.current!.muted = !muted
        }}
      >
        {muted ? <VolumeX /> : <Volume2 />}
      </Tool>
      {!onSpan && (
        <Tool label="全屏" onClick={() => media.current!.requestFullscreen()}>
          <Maximize />
        </Tool>
      )}
    </div>
  )
}

const hint = '拖动进度条上的把手，可标到之后的某一刻'

export function Video({ surface: s, src }: { surface: Surface; src: string }) {
  const media = useRef<HTMLVideoElement>(null)
  const timeline = useRef<HTMLDivElement>(null)
  const state = useRecording(media, s)
  // On the picture a mark belongs to its frame. The track keeps all of them.
  const pins = s.pins.filter((n) => {
    const span = spanOf(n.positions[0])
    return span && state.time > span.start - 0.25 && state.time < span.end + 0.25
  })
  // The handle that extends the note is on the timeline.
  const onPick = (pick: Pick) => s.onPick({ ...pick, above: timeline.current!, hint })
  function extend(end: number) {
    const pick = s.selection!
    const spot = pick.positions[0]
    if (!('time' in spot) || spot.time === undefined) return
    state.seek(Math.max(spot.time, end))
    const later = end > spot.time
    s.onPick({
      ...pick,
      positions: [{ ...spot, end_time: later ? end : undefined }],
      hint: later ? undefined : hint,
    })
  }
  return (
    <>
      <Picture surface={{ ...s, pins, onPick }} src={src} video={media} />
      <Timeline
        ref={timeline}
        surface={s}
        media={media}
        state={state}
        step={1 / 30}
        onEnter={() => onPick(wholeFrame(media.current!))}
        onExtend={extend}
      />
    </>
  )
}

const bars = 360
async function waveform(src: string, signal: AbortSignal) {
  const file = await (await fetch(src, { signal })).arrayBuffer()
  const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(file)
  const peaks = new Array<number>(bars).fill(0)
  for (let channel = 0; channel < audio.numberOfChannels; channel++)
    audio.getChannelData(channel).forEach((value, i) => {
      const bar = Math.floor((i / audio.length) * bars)
      peaks[bar] = Math.max(peaks[bar], Math.abs(value))
    })
  const top = Math.max(...peaks) || 1
  return peaks.map((peak, i) => `M${i + 0.5} ${-peak / top}V${peak / top}`).join('')
}

export function Sound({ surface: s, src, size }: { surface: Surface; src: string; size: number }) {
  const media = useRef<HTMLAudioElement>(null)
  const state = useRecording(media, s)
  const [error, setError] = useState(false)
  const { data: path } = useQuery({
    queryKey: ['waveform', src],
    queryFn: ({ signal }) => waveform(src, signal),
    enabled: size <= waveformLimit,
    staleTime: Infinity,
  })
  function pick(span: Span, track: DOMRect) {
    const x = track.x + (span.start / state.duration) * track.width
    const width = ((span.end - span.start) / state.duration) * track.width
    state.seek(span.start)
    s.onPick({
      positions: [span],
      x: x + width / 2,
      y: track.bottom,
      box: new DOMRect(x, track.y, width, track.height),
    })
  }
  const root = useRef<HTMLElement>(null)
  return (
    <section className="sound" ref={root} aria-label={s.file}>
      {error && <p role="alert">无法播放此音频</p>}
      {/* biome-ignore lint/a11y/useMediaCaption: the reviewed file is what it is */}
      <audio ref={media} src={src} preload="auto" onError={() => setError(true)} />
      <Timeline
        surface={s}
        media={media}
        state={state}
        step={0.1}
        onSpan={pick}
        onEnter={() =>
          pick(
            { type: 'time', start: state.time, end: state.time },
            root.current!.querySelector('.track')!.getBoundingClientRect(),
          )
        }
      >
        <svg viewBox={`0 -1 ${bars} 2`} preserveAspectRatio="none" aria-hidden="true">
          <path d={path ?? `M0 0H${bars}`} />
        </svg>
      </Timeline>
    </section>
  )
}
