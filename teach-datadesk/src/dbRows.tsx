import * as React from 'react'
import type { Result } from './App'

type Props = {
  rows: Result['rows']
  visible: number[]
  offset: number
  orderColumns?: string[]
  inspect: (index: number, column?: number) => void
  keyCell: (event: React.KeyboardEvent, row: number, column: number) => void
}

const statusColor = { 已完成: 'green', 运输中: 'blue', 待发货: 'orange', 已退款: 'red' }

function display(value: Result['rows'][number][number], sampleColumn?: string) {
  if (value === null) return <em>NULL</em>
  if (value === '') return <em>空字符串</em>
  if (sampleColumn === 'status' && typeof value === 'string' && Object.hasOwn(statusColor, value))
    return <span className="db-badge" style={{ color: 'var(--' + statusColor[value] + ')' }}>{value}</span>
  if (sampleColumn === 'amount' && typeof value === 'number')
    return <span className="db-money">{value.toFixed(2)}</span>
  return String(value).slice(0, 500)
}

// A query result is immutable. Narrowing a search often returns the same rows
// inside a fresh page array. Keep those cells mounted when their inputs match.
type RowProps = Pick<Props, 'visible' | 'orderColumns' | 'inspect'> & {
  row: Result['rows'][number]
  index: number
}
const ResultRow = React.memo(function ResultRow({ row, index, visible, orderColumns, inspect }: RowProps) {
  return (
    <tr>
      <td>
        <button title={'查看第 ' + (index + 1) + ' 行详情'} onClick={() => inspect(index)}>
          {index + 1}
        </button>
      </td>
      {visible.map(i => (
        <td key={i} title="双击查看和复制值" tabIndex={-1}>{display(row[i], orderColumns?.[i])}</td>
      ))}
    </tr>
  )
})

// A page can contain 12,800 values. Keep editor, resize and focus updates
// outside the cell render path. Delegate events to the body, including clicks
// on a nested status badge. The leading row-detail button owns its own focus.
export default React.memo(function ResultRows({ rows, visible, offset, orderColumns, inspect, keyCell }: Props) {
  const body = React.useRef<HTMLTableSectionElement>(null)
  const current = React.useRef<HTMLTableCellElement>(null)
  function tabStop(next: HTMLTableCellElement | null) {
    if (next === current.current) return
    if (current.current) current.current.tabIndex = -1
    if (next) next.tabIndex = 0
    current.current = next
  }
  React.useLayoutEffect(() => {
    const node = body.current
    const active = document.activeElement
    const retained = active instanceof HTMLTableCellElement && node.contains(active)
    tabStop(retained ? active : node.rows[0]?.cells[1] ?? null)
  }, [rows, visible])

  function dataCell(target: EventTarget) {
    const cell = target instanceof Element && target.closest('td')
    return cell && cell.cellIndex > 0 ? cell : null
  }
  return (
    <tbody
      ref={body}
      onFocus={event => {
        const cell = dataCell(event.target)
        if (cell) tabStop(cell)
      }}
      onDoubleClick={event => {
        const cell = dataCell(event.target)
        if (cell) inspect(offset + cell.closest('tr').sectionRowIndex, visible[cell.cellIndex - 1])
      }}
      onKeyDown={event => {
        const cell = dataCell(event.target)
        if (cell) keyCell(event, cell.closest('tr').sectionRowIndex, cell.cellIndex - 1)
      }}
    >
      {rows.map((row, n) => (
        <ResultRow
          key={n}
          index={offset + n}
          row={row}
          visible={visible}
          orderColumns={orderColumns}
          inspect={inspect}
        />
      ))}
    </tbody>
  )
})
