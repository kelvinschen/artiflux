import { parse } from 'csv-parse/browser/esm/sync'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Search } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import type { Surface } from '../annotation/surface.ts'
import { Button } from '../ui/index.tsx'
import { TextReview } from './TextReview.tsx'

type RecordInfo = { record: string[]; raw: string; info: { lines: number } }
/** A number whose JavaScript value would no longer read like the delivered file. */
class Literal {
  readonly source: string
  constructor(source: string) {
    this.source = source
  }
}
const exact = (_: string, value: unknown, context?: { source: string }) =>
  typeof value === 'number' && context && String(value) !== context.source ? new Literal(context.source) : value
type Row = { values: string[]; record: number; line: number; end: number }
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function rows(text: string, delimiter: string): Row[] {
  // csv-parse's sync overload omits its {info,raw} envelope for columnless input.
  // The parser counts a CRLF inside a quoted cell twice.
  const data = parse(text.replaceAll('\r\n', '\n'), {
    delimiter,
    bom: true,
    info: true,
    raw: true,
    skip_empty_lines: true,
    relax_column_count: true,
  }) as unknown as RecordInfo[]
  return data.map(({ record, raw, info }, i) => ({
    values: record,
    record: i,
    line: info.lines - raw.trim().split(/\r|\n/).length + 1,
    end: info.lines,
  }))
}

function DataTable({ data, term }: { data: Row[]; term: string }) {
  const [sort, setSort] = useState<{ column: number; order: number }>()
  const [head, ...body] = data
  if (!head) return <p className="empty">表格为空</p>
  const matches = body.filter((row) => !term || row.values.some((v) => v.toLowerCase().includes(term)))
  if (sort)
    matches.sort((a, b) => sort.order * collator.compare(a.values[sort.column] ?? '', b.values[sort.column] ?? ''))
  return (
    <table className="grid-data">
      <thead>
        <tr>
          {head.values.map((v, i) => {
            const order = sort?.column === i ? sort.order : 0
            const Icon = order === 1 ? ArrowUp : order === -1 ? ArrowDown : ArrowUpDown
            return (
              <th key={i} aria-sort={order === 1 ? 'ascending' : order === -1 ? 'descending' : 'none'}>
                <Button onClick={() => setSort(order === -1 ? undefined : { column: i, order: order ? -1 : 1 })}>
                  {v || `C${i + 1}`}
                  <Icon />
                </Button>
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody>
        {matches.map((row) => (
          <tr key={row.record} data-record={row.record} data-line={row.line} data-end={row.end}>
            {row.values.map((v, i) => (
              <td key={i}>{v}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function jsonNode(value: unknown, term: string, name = '', pointer = ''): ReactNode {
  const label = pointer && <span className="json-key">{name}: </span>
  const query = name.toLowerCase().includes(term) ? '' : term
  if (value === null || typeof value !== 'object' || value instanceof Literal) {
    const literal = value instanceof Literal ? value.source : JSON.stringify(value)
    if (query && !literal.toLowerCase().includes(query)) return null
    return (
      <div key={pointer} data-pointer={pointer} data-value={literal.slice(0, 2048)}>
        {label}
        <span className={typeof value === 'string' ? 'string' : 'literal'}>{literal}</span>
      </div>
    )
  }
  const entries = Object.entries(value)
  const children = entries.map(([key, child]) =>
    jsonNode(child, query, key, `${pointer}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`),
  )
  if (query && !children.some(Boolean)) return null
  return (
    <details open key={pointer}>
      <summary data-pointer={pointer}>
        <ChevronRight className="disclosure" />
        {label}
        <span className="count">{Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}</span>
      </summary>
      <div className="json-children">{children}</div>
    </details>
  )
}

export default function Data({ surface: s, text }: { surface: Surface; text: string }) {
  const [query, setQuery] = useState('')
  const [last, setLast] = useState(s.focus)
  if (s.focus !== last) {
    setLast(s.focus)
    if (s.focus) setQuery('')
  }
  const data = useMemo(() => {
    try {
      if (/\.json$/i.test(s.file)) return { json: JSON.parse(text, exact) as unknown }
      return { rows: rows(text, /\.tsv$/i.test(s.file) ? '\t' : ',') }
    } catch (error) {
      return { error: (error as Error).message }
    }
  }, [s.file, text])
  const term = query.trim().toLowerCase()
  const json = useMemo(() => ('json' in data ? jsonNode(data.json, term) : null), [data, term])
  if (data.error)
    return (
      <p role="alert" className="empty">
        解析失败 · {data.error}
      </p>
    )
  return (
    <>
      <div className="data-tools">
        <Search />
        <input
          aria-label="筛选数据"
          type="search"
          value={query}
          placeholder="筛选数据…"
          onChange={(e) => setQuery(e.target.value)}
        />
        {data.rows && (
          <small>
            {Math.max(0, data.rows.length - 1)} 行 · {data.rows[0]?.values.length ?? 0} 列
          </small>
        )}
      </div>
      <TextReview surface={s} source={false}>
        {data.rows ? <DataTable data={data.rows} term={term} /> : <div className="json">{json}</div>}
      </TextReview>
    </>
  )
}
