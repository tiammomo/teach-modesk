import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Filter, ListChecks, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { columnChoices, matchRows } from './dbResults'
import { isNumeric, maxInput, maxRules, needsValue, operators, ruleError, ruleRows } from './dbConditions'
import type { Result } from './App'
import './dbColumnFilter.module-view.css'

type Cell = Result['rows'][number][number]
type Facets = Map<number, Set<Cell>>
type Rule = { column: number; op: string; value: string; upper: string }
type Conditions = { items: Rule[]; any: boolean }

interface Props {
  rows: Result['rows']
  labels: string[]
  initialColumn: number
  editRules: boolean
  filters: Facets
  conditions: Conditions
  onApply: (filters: Facets, conditions: Conditions) => void
  onClose: () => void
}

export default function ColumnFilter({
  rows,
  labels,
  initialColumn,
  editRules,
  filters,
  conditions,
  onApply,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [column, setColumn] = useState(Math.max(0, initialColumn))
  const [search, setSearch] = useState('')
  const [advanced, setAdvanced] = useState(editRules)
  // Keep drafts separate from the tab. Only Apply changes its grid and exports.
  const [draft, setDraft] = useState(() => new Map(filters))
  const [rules, setRules] = useState(() => conditions.items.map((rule) => ({ ...rule })))
  const [any, setAny] = useState(conditions.any)
  const errors = rules.map(ruleError)
  const valid = !errors.some(Boolean)
  const constrained = useMemo(
    () => valid ? ruleRows(rows, { items: rules, any }) : rows,
    [valid, rows, rules, any],
  )
  const choices = useMemo(
    () => advanced ? [] : columnChoices(constrained, draft, column),
    [advanced, constrained, draft, column],
  )
  const count = useMemo(() => matchRows(constrained, draft).length, [constrained, draft])
  const selected = draft.get(column)
  const term = search.toLowerCase()
  const visible = choices.filter((item) => item.label.toLowerCase().includes(term))
  const summary = [
    draft.size || !rules.length ? draft.size + ' 列' : '',
    rules.length ? rules.length + ' 条' : '',
  ]
    .filter(Boolean)
    .join(' + ')

  useLayoutEffect(() => {
    dialog.current?.showModal()
  }, [])
  function changeFacet(values: Set<Cell>) {
    const next = new Map(draft)
    if (values.size) next.set(column, values)
    else next.delete(column)
    setDraft(next)
  }
  function toggle(value: Cell) {
    const values = new Set(selected)
    if (values.has(value)) values.delete(value)
    else values.add(value)
    changeFacet(values)
  }
  function update(index: number, patch: Partial<Rule>) {
    setRules(rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)))
  }
  function add() {
    setRules([...rules, { column, op: 'contains', value: '', upper: '' }])
    requestAnimationFrame(() =>
      dialog.current?.querySelector<HTMLSelectElement>('.db-rule:last-child select')?.focus(),
    )
  }
  function remove(index: number) {
    setRules(rules.filter((_, i) => i !== index))
    requestAnimationFrame(() => {
      const next = dialog.current?.querySelectorAll<HTMLButtonElement>('.db-rule-remove')[index]
      const target = next ?? dialog.current?.querySelector<HTMLButtonElement>('.db-add-rule')
      target?.focus()
    })
  }
  function apply() {
    if (!valid) return
    onApply(draft, { items: rules, any: rules.length > 1 && any })
    dialog.current?.close()
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="filter-title"
      className="modal db-dialog db-column-dialog"
      onClose={onClose}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          apply()
        }
      }}
    >
      <div className="db-flex">
        <Filter size={17} color="var(--accent)" />
        <strong id="filter-title">按列筛选</strong>
        <span className="spacer" />
        <button aria-label="关闭筛选" className="icon-btn" onClick={() => dialog.current?.close()}>
          <X size={17} />
        </button>
      </div>
      <div role="group" aria-label="筛选方式" className="db-filter-modes">
        <button
          aria-pressed={!advanced}
          onClick={() => {
            if (rules.length === 1 && rules[0].op === 'contains' && !rules[0].value) setRules([])
            setAdvanced(false)
          }}
        >
          <ListChecks size={15} />
          勾选列值{draft.size ? ' · ' + draft.size : ''}
        </button>
        <button
          aria-pressed={advanced}
          title="文本、数值及空值比较"
          onClick={() => {
            if (!advanced && !rules.length) add()
            setAdvanced(true)
          }}
        >
          <SlidersHorizontal size={15} />
          组合条件{rules.length ? ' · ' + rules.length : ''}
        </button>
      </div>
      {advanced ? (
        <>
          <div role="group" aria-label="条件关系" className="db-flex db-match-mode">
            <span>满足</span>
            <button aria-pressed={!any} onClick={() => setAny(false)}>
              全部条件
            </button>
            <button aria-pressed={any} onClick={() => setAny(true)}>
              任意条件
            </button>
          </div>
          <div className="db-rules">
            {rules.map(({ column: field, op, value, upper }, i) => (
              <div key={i} className="db-rule" role="group" aria-label={'条件 ' + (i + 1)}>
                <select
                  aria-label="字段"
                  value={field}
                  className="input"
                  onChange={(e) => update(i, { column: Number(e.target.value) })}
                >
                  {labels.map((label, n) => (
                    <option key={n} value={n}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="比较方式"
                  className="input"
                  value={op}
                  onChange={(e) => update(i, { op: e.target.value, value: '', upper: '' })}
                >
                  {Object.entries(operators).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
                <div className="db-flex db-rule-input">
                  {needsValue(op) && (
                    <>
                      <input
                        className="input"
                        maxLength={maxInput}
                        value={value}
                        aria-label={op === 'range' ? '下限' : '比较值'}
                        placeholder={op === 'range' ? '下限' : isNumeric(op) ? '输入数字' : '输入文本'}
                        aria-invalid={!!errors[i]}
                        aria-describedby={errors[i] ? 'rule-error-' + i : undefined}
                        onChange={(e) => update(i, { value: e.target.value })}
                      />
                      {op === 'range' && (
                        <>
                          至
                          <input
                            className="input"
                            maxLength={maxInput}
                            value={upper}
                            placeholder="上限"
                            aria-label="上限"
                            aria-invalid={!!errors[i]}
                            aria-describedby={errors[i] ? 'rule-error-' + i : undefined}
                            onChange={(e) => update(i, { upper: e.target.value })}
                          />
                        </>
                      )}
                    </>
                  )}
                </div>
                <button
                  aria-label={'移除条件 ' + (i + 1)}
                  className="icon-btn db-rule-remove"
                  onClick={() => remove(i)}
                >
                  <X size={15} />
                </button>
                {errors[i] && (
                  <span id={'rule-error-' + i} className="db-rule-hint">
                    {errors[i]}
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="db-flex db-rule-footer">
            <button className="btn sm db-add-rule" disabled={rules.length >= maxRules} onClick={add}>
              <Plus size={14} />
              添加条件
            </button>
            <span>
              {rules.length} / {maxRules}
            </span>
            <span className="spacer" />
            <button className="btn sm ghost" disabled={!rules.length} onClick={() => setRules([])}>
              清空条件
            </button>
          </div>
          <p className="muted">
            与勾选列值、全列搜索同时生效。文本忽略大小写，数值区间包含两端。仅筛选已读取的行。
          </p>
        </>
      ) : (
        <>
          <p className="muted">
            同一列可选多个值，不同列的条件需同时满足。
            {rules.length ? (valid ? '计数已包含组合条件。' : '未完成的组合条件暂不计入。') : ''}
          </p>
          <select
            value={column}
            aria-label="筛选列"
            className="input"
            onChange={(e) => {
              setColumn(Number(e.target.value))
              setSearch('')
            }}
          >
            {labels.map((name, i) => (
              <option key={i} value={i}>
                {name}
                {draft.has(i) ? ' · 已选 ' + draft.get(i).size + ' 项' : ''}
              </option>
            ))}
          </select>
          <label className="db-filter">
            <Search size={15} />
            <input
              value={search}
              type="search"
              aria-label="查找列值"
              placeholder="查找列值"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="db-flex db-choice-head">
            <span>
              已选 {selected?.size || 0} / {choices.length} 项
            </span>
            <button disabled={!selected} onClick={() => changeFacet(new Set())}>
              清空本列
            </button>
            <span className="spacer" />
            匹配行数
          </div>
          <div
            role="group"
            aria-label={labels[column]}
            key={column}
            className="db-values"
            style={{ '--items': choices.length } as React.CSSProperties}
          >
            {visible.map(({ value, count: frequency, label }, i) => (
              <label key={i} title={label}>
                <input
                  type="checkbox"
                  checked={selected?.has(value) || false}
                  aria-label={label}
                  onChange={() => toggle(value)}
                />
                <span className="truncate">{label}</span>
                <span className="db-value-meter">
                  <i style={{ width: (100 * frequency) / (choices[0].count || 1) + '%' }} />
                </span>
                <span className="db-value-count">{frequency}</span>
              </label>
            ))}
            {!visible.length && <p className="muted">{search ? '找不到这个值' : '当前条件下没有可选值'}</p>}
          </div>
        </>
      )}
      <div className="db-flex db-apply">
        <span role="status">{valid ? summary + ' · 匹配 ' + count + ' 行' : '请补全组合条件'}</span>
        <span className="spacer" />
        <button className="btn" onClick={() => dialog.current?.close()}>
          取消
        </button>
        <button className="btn primary" title="Ctrl / ⌘ + Enter" disabled={!valid} onClick={apply}>
          应用
        </button>
      </div>
    </dialog>
  )
}
