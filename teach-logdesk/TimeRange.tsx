import React, { useLayoutEffect, useRef, useState } from 'react'
import { CalendarRange, X } from 'lucide-react'
import { dateTime } from './model.mjs'
import { parseRange, rangeTotals, trailingRange } from './timeRange.mjs'
import './TimeRange.css'

type Range = { start: number; end: number }
type Props = {
  rows: { time: number | null; level: string }[]
  bounds: Range & { undated: number }
  value: Range | null
  onChange: (value: Range | null) => void
  onClose: () => void
}
const field = (time: number) => dateTime(time).replace(' ', 'T')

export default function TimeRange({ rows, bounds, value, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [from, setFrom] = useState(field((value ?? bounds).start))
  const [to, setTo] = useState(field((value ?? bounds).end - 1))
  const { range, error } = parseRange(from, to)
  const { total, warnings, errors } = rangeTotals(rows, range)
  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])
  function preset(next: Range) {
    setFrom(field(next.start))
    setTo(field(next.end - 1))
  }
  function commit(next: Range | null) {
    onChange(next)
    dialog.current?.close()
  }
  return (
    <dialog ref={dialog} className="log-period" aria-labelledby="log-period-title" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (range) commit(range)
        }}
        noValidate
      >
        <header>
          <CalendarRange size={18} />
          <h2 id="log-period-title">时间范围</h2>
          <small>UTC+8</small>
          <button type="button" aria-label="关闭时间范围" onClick={() => dialog.current?.close()}>
            <X size={17} />
          </button>
        </header>
        <p>从这份日志的最后一条带时间记录往前选取，包含起止两端。</p>
        <div className="log-period-presets">
          {[1, 5, 15, 60].map((m) => (
            <button type="button" key={m} onClick={() => preset(trailingRange(bounds, m))}>
              {m === 60 ? '最后 1 小时' : '最后 ' + m + ' 分钟'}
            </button>
          ))}
          <button type="button" onClick={() => preset(bounds)}>
            全部时段
          </button>
        </div>
        <div className="log-period-fields">
          <label>
            开始时间
            <input
              type="datetime-local"
              step="0.001"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            结束时间
            <input type="datetime-local" step="0.001" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <div role="status" className="log-period-totals">
            <span>
              匹配 <b>{total}</b> 条
            </span>
            <span>
              错误 <b>{errors}</b>
            </span>
            <span>
              警告 <b>{warnings}</b>
            </span>
          </div>
        )}
        <p>
          预览已叠加当前检索条件。
          {bounds.undated
            ? '此文件有 ' + bounds.undated + ' 条无时间记录，选定时段将排除这些记录。'
            : '也可在分布图上拖选多根柱子。'}
        </p>
        <footer>
          <button type="button" disabled={!value} onClick={() => commit(null)}>
            清除时间
          </button>
          <button type="button" onClick={() => dialog.current?.close()}>
            取消
          </button>
          <button type="submit" disabled={!range}>
            应用
          </button>
        </footer>
      </form>
    </dialog>
  )
}
