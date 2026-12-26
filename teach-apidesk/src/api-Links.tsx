import { ArrowRight, Plus, Unlink2, Workflow } from 'lucide-react'
import { linkLimit } from './api-links.mjs'
import './api-Links.css'

export type Transfer = { from: number; path: string; to: number; key: string }
type Row = { name: string; method: string }
interface Props {
  rows: Row[]
  links: Transfer[]
  issue: string
  onChange: (next: Transfer[]) => void
}

export function Links({ rows, links, issue, onChange }: Props) {
  if (rows.length < 2) return null
  function patch(index: number, change: Partial<Transfer>) {
    onChange(links.map((link, i) => i === index ? { ...link, ...change } : link))
  }
  const first = rows.findIndex(row => row.method !== 'HEAD')
  const next = rows.findIndex((row, i) => i > first && row.method === 'GET')
  if (!links.length && (first < 0 || next < 0)) return null
  return (
    <section className="api-flows" aria-label="响应传值">
      <div className="api-flow-title">
        <Workflow size={16} />
        <strong>响应传值</strong>
        <small>{links.length ? links.length + ' 条' : '可选'}</small>
        <button
          type="button"
          disabled={links.length >= linkLimit || first < 0 || next < 0}
          onClick={() => onChange([...links, { from: first, path: '', to: next, key: '' }])}
        >
          <Plus size={15} /> 添加传值
        </button>
      </div>
      {!links.length ? <p>把前一个响应的 JSON 字段传给后续 GET 请求。</p> : (
        <>
          <p>只取校验通过的响应。查询参数同名时替换，仅限同源、本次运行。参数可能写入服务器日志，请勿使用敏感数据。</p>
          {links.map(({ from, path, to, key }, i) => (
            <div className="api-flow-rule" role="group" aria-label={'传值 ' + (i + 1)} key={i}>
              <label>来源请求
                <select value={from} onChange={e => patch(i, { from: Number(e.target.value) })}>
                  {rows.map((row, j) => (
                    <option key={j} value={j} disabled={row.method === 'HEAD' || j >= to}>
                      {j + 1}. {row.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>响应字段
                <input value={path} placeholder="/data/0/id" autoComplete="off" spellCheck={false}
                  maxLength={512} onChange={e => patch(i, { path: e.target.value })} />
              </label>
              <ArrowRight className="api-flow-arrow" size={16} />
              <label>目标请求
                <select value={to} onChange={e => patch(i, { to: Number(e.target.value) })}>
                  {rows.map((row, j) => (
                    <option key={j} value={j} disabled={row.method !== 'GET' || j <= from}>
                      {j + 1}. {row.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>查询参数名
                <input value={key} placeholder="order_id" autoComplete="off" spellCheck={false}
                  maxLength={64} onChange={e => patch(i, { key: e.target.value })} />
              </label>
              <button type="button" aria-label={'移除传值 ' + (i + 1)}
                onClick={() => onChange(links.filter((_, j) => j !== i))}>
                <Unlink2 size={15} />
              </button>
            </div>
          ))}
          {issue && <p role="alert">{issue}</p>}
        </>
      )}
    </section>
  )
}
