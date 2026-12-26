import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  TableProperties,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { api } from '../../packages/shared/client'
import './dbEdit.css'

type Field = { name: string; type: string; required: boolean; hasDefault: boolean }
type Row = { values: (string | null)[]; revision: string }
type Page = { name: string; schema: number; columns: Field[]; pk: number; rows: Row[]; more: boolean }
type Values = Record<string, string | null>
type Change = { op: 'insert' | 'update' | 'delete'; key?: string; revision?: string; values?: Values }
type Draft = { row?: Row; index: number; values: Values }
type Review = { token: string; diffs: { before?: Row; after?: Row }[] }
type Result = { table: string; count: number }
type Props = {
  id: string
  path: string
  tables: string[]
  preferred?: string
  disabled: boolean
  onCommitted: (out: Result) => void
}
const opName = { insert: '新增', update: '修改', delete: '删除' }
const pageSize = 40
const maxBatch = 100
const has = (obj: Values, key: string) => Object.hasOwn(obj, key)

function valueText(v: string | null) {
  if (v === null) return <em>NULL</em>
  if (v === '') return <em>空字符串</em>
  return v
}

export default function EditData(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn db-edit-open"
        title="编辑数据"
        aria-label="编辑数据"
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        <TableProperties size={16} />
        <span>编辑数据</span>
      </button>
      {open && createPortal(<Editor {...props} close={() => setOpen(false)} />, document.body)}
    </>
  )
}

function Editor({
  id,
  path,
  tables,
  preferred,
  disabled,
  onCommitted,
  close,
}: Props & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const task = useRef<AbortController>(null)
  const [table, setTable] = useState(tables.includes(preferred) ? preferred : tables[0])
  const [page, setPage] = useState<Page>()
  const [schema, setSchema] = useState<number>()
  const [offset, setOffset] = useState(0)
  const find = useRef<HTMLInputElement>(null)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [changes, setChanges] = useState<Change[]>([])
  const [review, setReview] = useState<Review>()
  const [confirmation, setConfirmation] = useState('')
  const [draft, setDraft] = useState<Draft>()
  const [discard, setDiscard] = useState(false)
  const committing = !!review && busy
  const full = changes.length >= maxBatch
  const dirty = !!changes.length || !!draft
  const count = changes.length

  useEffect(() => {
    const el = modal.current
    el.showModal()
    if (table) load(table, 0, '')
    return () => {
      task.current?.abort()
      task.current = null
      el.close()
    }
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function leave() {
    if (committing) return
    if (discard) setDiscard(false)
    else if (dirty) setDiscard(true)
    else close()
  }
  async function request<T>(action: string, payload: object, ok: (out: T) => void) {
    if (task.current || disabled) return
    const controller = new AbortController()
    task.current = controller
    setBusy(true)
    setError('')
    try {
      const result = await api<T>('/api/edit/' + action, { id, ...payload }, { signal: controller.signal })
      if (!controller.signal.aborted) ok(result)
    } catch (e) {
      if (controller.signal.aborted) return
      if (action === 'commit') {
        setReview(undefined)
        setConfirmation('')
        if (!e.status) {
          // Never leave a repeatable batch after losing the commit response.
          setPage(undefined)
          setSchema(undefined)
          setChanges([])
          setError('未收到提交结果。请刷新并核对实际数据，避免重复写入。')
          return
        }
      }
      setError(e.message)
    } finally {
      if (task.current === controller) {
        task.current = null
        setBusy(false)
      }
    }
  }
  function load(name: string, start: number, query: string) {
    if (task.current || !name || disabled) return
    if (name !== table) setPage(undefined)
    setTable(name)
    if (find.current) find.current.value = query
    request<Page>('rows', { table: name, offset: start, ...(query ? { find: query } : {}) }, (result) => {
      if (count && result.schema !== schema) {
        setError('表结构已变化，请放弃变更后重新加载。')
        return
      }
      setPage(result)
      setOffset(start)
      setFilter(query)
      if (!count) setSchema(result.schema)
    })
  }
  function remove(index: number) {
    setChanges(changes.filter((_, i) => i !== index))
    setError('')
  }
  function stage(change: Change, index = -1) {
    const next = index < 0 ? [...changes, change] : changes.map((item, i) => (index === i ? change : item))
    if (next.length > maxBatch) return setError('本批已满，请先预览并提交。')
    if (new TextEncoder().encode(JSON.stringify(next)).length > 510 * 1024)
      return setError('变更集过大，请拆分为多个批次。')
    setChanges(next)
    setDraft(undefined)
    setError('')
  }
  function saveDraft() {
    const { row, index, values } = draft
    if (!row) return stage({ op: 'insert', values }, index)
    const modified = Object.fromEntries(
      page.columns.flatMap(({ name }, i) =>
        has(values, name) && values[name] !== row.values[i] ? [[name, values[name]]] : [],
      ),
    )
    if (!Object.keys(modified).length)
      return setError('请修改至少一个字段。要还原原始值，请在表格中撤销该项变更。')
    stage({ op: 'update', key: row.values[page.pk], revision: row.revision, values: modified }, index)
  }
  function check() {
    if (!count || draft || busy) return
    request<Review>('preview', { table, schema, changes }, (out) => {
      setReview(out)
      setConfirmation('')
    })
  }
  function commit() {
    if (confirmation !== table || !review || busy) return
    request<Result>(
      'commit',
      { table, schema, changes, confirm: confirmation, token: review.token },
      (out) => {
        close()
        onCommitted(out)
      },
    )
  }
  function back() {
    setDraft(undefined)
    setError('')
    setReview(undefined)
    setConfirmation('')
  }
  const actionsDisabled = busy || disabled || discard
  const heading = discard
    ? '放弃未提交的变更？'
    : review
      ? '确认提交事务'
      : draft
        ? draft.row
          ? '修改一行'
          : '新增一行'
        : '编辑数据'
  return (
    <dialog
      ref={modal}
      className="modal db-dialog db-edit"
      aria-labelledby="db-edit-heading"
      onCancel={(e) => {
        e.preventDefault()
        leave()
      }}
    >
      <header className="db-flex">
        <span className="de-logo">
          <TableProperties size={19} />
        </span>
        <div className="de-heading">
          <strong id="db-edit-heading">{heading}</strong>
          <small title={path} className={review ? 'de-path' : 'truncate'}>
            <Database size={12} />
            SQLite · {path}
          </small>
        </div>
        <span className="spacer" />
        {busy && <Loader2 className="db-spin" size={16} />}
        <button className="icon-btn" aria-label="关闭编辑" disabled={committing} onClick={leave}>
          <X size={18} />
        </button>
      </header>
      {discard ? (
        <div className="de-content">
          <p>将清空当前表的变更和未暂存的输入。已提交的数据不会改变。</p>
          <footer>
            <button className="btn" onClick={() => setDiscard(false)}>
              继续编辑
            </button>
            <button className="btn de-delete" onClick={close}>
              确认放弃并关闭
            </button>
          </footer>
        </div>
      ) : !tables.length ? (
        <div className="de-content">
          <p>没有带单列主键的普通表。无主键、复合主键和视图仅支持查询。</p>
        </div>
      ) : (
        <>
          {!review && !draft ? (
            <div className="de-tools">
              <select
                className="input mono"
                aria-label="编辑目标表"
                value={table}
                disabled={!!count || actionsDisabled}
                onChange={(e) => load(e.target.value, 0, '')}
              >
                {tables.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <form
                className="de-search"
                onSubmit={(e) => {
                  e.preventDefault()
                  load(table, 0, find.current.value)
                }}
              >
                <input
                  className="input"
                  type="search"
                  aria-label="按主键定位"
                  placeholder="输入主键精确查找"
                  ref={find}
                  defaultValue={filter}
                  disabled={actionsDisabled}
                />
                <button
                  type="submit"
                  className="icon-btn"
                  title="查找主键"
                  aria-label="查找主键"
                  disabled={actionsDisabled}
                >
                  <Search size={15} />
                </button>
              </form>
              <button
                className="icon-btn"
                title="刷新数据"
                aria-label="刷新数据"
                onClick={() => load(table, 0, '')}
                disabled={!!count || actionsDisabled}
              >
                <RefreshCw size={15} />
              </button>
              <button
                className="btn de-add"
                onClick={() => {
                  setError('')
                  setDraft({ index: -1, values: {} })
                }}
                disabled={!page || full || actionsDisabled}
              >
                <Plus size={15} />
                新增行
              </button>
            </div>
          ) : (
            <div className="de-step">
              <span className="mono">{table}</span>
              <span>
                {review
                  ? count + ' 项变更 · 1 个事务'
                  : draft.row
                    ? '按主键修改 · 主键不可变'
                    : '未填写的列将使用数据库默认行为'}
              </span>
            </div>
          )}
          {!!error && (
            <div role="alert" className="de-error">
              {error}
            </div>
          )}
          {draft ? (
            <RowForm page={page} draft={draft} setDraft={setDraft} />
          ) : review ? (
            <DiffList page={page} review={review} changes={changes} />
          ) : (
            page && (
              <>
                <div className="de-table" role="region" aria-label="可编辑数据" tabIndex={0}>
                  <table>
                    <thead>
                      <tr>
                        <th>操作</th>
                        {page.columns.map((col, i) => (
                          <th key={col.name} title={col.name}>
                            {i === page.pk && <KeyRound color="var(--accent)" size={13} />} {col.name}{' '}
                            <small>{col.type}</small>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {page.rows.map((row) => {
                        const key = row.values[page.pk]
                        const index = changes.findIndex((c) => c.key === key)
                        const item = changes[index]
                        const stale = item && item.revision !== row.revision
                        return (
                          <tr key={row.revision} className={item ? 'de-' + item.op : ''}>
                            <td>
                              {item ? (
                                <>
                                  {item.op === 'update' && !stale ? (
                                    <button
                                      className="de-revise"
                                      title="继续修改此行"
                                      aria-label={'继续修改 ' + key}
                                      disabled={actionsDisabled}
                                      onClick={() => {
                                        setError('')
                                        setDraft({ row, index, values: item.values })
                                      }}
                                    >
                                      修改
                                    </button>
                                  ) : (
                                    <b>{stale ? '冲突' : opName[item.op]}</b>
                                  )}
                                  <button
                                    className="icon-btn"
                                    aria-label={'撤销 ' + key}
                                    title="撤销此项"
                                    onClick={() => remove(index)}
                                    disabled={actionsDisabled}
                                  >
                                    <Undo2 size={14} />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    className="icon-btn"
                                    aria-label={'修改 ' + key}
                                    title="修改行"
                                    disabled={actionsDisabled || full}
                                    onClick={() => {
                                      setError('')
                                      setDraft({ row, index, values: {} })
                                    }}
                                  >
                                    <Pencil size={14} />
                                  </button>
                                  <button
                                    className="icon-btn de-trash"
                                    aria-label={'删除 ' + key}
                                    title="暂存删除"
                                    disabled={actionsDisabled || full}
                                    onClick={() => stage({ op: 'delete', key, revision: row.revision })}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </>
                              )}
                            </td>
                            {page.columns.map(({ name }, i) => {
                              const changed = item?.values && !stale && has(item.values, name)
                              const value = changed ? item.values[name] : row.values[i]
                              return (
                                <td
                                  key={name}
                                  className={changed ? 'de-changed' : ''}
                                  title={value?.slice(0, 500)}
                                >
                                  {valueText(value)}
                                </td>
                              )
                            })}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  {!page.rows.length && (
                    <p>
                      {filter ? '没有匹配的行，清空主键后可重新查询。' : '当前页没有数据，可在上方新增行。'}
                    </p>
                  )}
                </div>
                <div className="de-pager">
                  <span className="truncate">
                    {filter
                      ? '主键 · ' + filter
                      : page.rows.length
                        ? '第 ' + (offset + 1) + ' – ' + (offset + page.rows.length) + ' 行'
                        : '0 行'}
                  </span>
                  <span className="spacer" />
                  <button
                    className="icon-btn"
                    aria-label="上一页数据"
                    disabled={actionsDisabled || !offset}
                    onClick={() => load(table, Math.max(0, offset - pageSize), '')}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="下一页数据"
                    disabled={actionsDisabled || !page.more}
                    onClick={() => load(table, offset + pageSize, '')}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
                {count > 0 && (
                  <div className="de-tray" aria-label="已暂存的变更">
                    {changes.map((change, i) => (
                      <span key={i} className={'de-chip de-' + change.op}>
                        {change.op === 'insert' ? (
                          <button
                            onClick={() => {
                              setError('')
                              setDraft({ index: i, values: change.values })
                            }}
                            disabled={actionsDisabled}
                            title="继续修改新增行"
                            aria-label={'继续修改第 ' + (i + 1) + ' 项'}
                          >
                            新增 #{i + 1}
                          </button>
                        ) : (
                          <span className="truncate">
                            {opName[change.op]} {change.key}
                          </span>
                        )}
                        <button
                          onClick={() => remove(i)}
                          disabled={actionsDisabled}
                          title="移除此变更"
                          aria-label={'移除第 ' + (i + 1) + ' 项'}
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )
          )}
          {review && (
            <div className="de-content de-confirm">
              <p>
                <ShieldCheck size={16} />
                预览事务已回滚。提交时将再次核对每一行，任何冲突都会取消整批变更。
              </p>
              <label>
                输入表名确认 · 预览 2 分钟内有效
                <input
                  className="input mono"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmation}
                  placeholder={table}
                  onChange={(e) => setConfirmation(e.target.value)}
                  disabled={actionsDisabled}
                />
              </label>
            </div>
          )}
          <footer>
            {review || draft ? (
              <button className="btn" onClick={back} disabled={committing}>
                <ArrowLeft size={14} />
                {review ? '返回修改' : '取消此行'}
              </button>
            ) : (
              <button className="btn ghost" onClick={leave} disabled={busy}>
                {count ? '放弃变更' : '关闭'}
              </button>
            )}
            <span className="spacer" />
            {!review && !draft && <small>{count ? count + ' 项待提交' : '尚未写入'}</small>}
            {review ? (
              <button
                className="btn primary"
                disabled={actionsDisabled || confirmation !== table}
                onClick={commit}
              >
                <Check size={15} />
                {committing ? '提交中…' : '提交事务'}
              </button>
            ) : draft ? (
              <button className="btn primary" disabled={actionsDisabled} onClick={saveDraft}>
                <Check size={15} />
                暂存此行
              </button>
            ) : (
              <button className="btn primary" disabled={actionsDisabled || !count} onClick={check}>
                预览变更
                <ArrowRight size={14} />
              </button>
            )}
          </footer>
        </>
      )}
    </dialog>
  )
}

function RowForm({ page, draft, setDraft }: { page: Page; draft: Draft; setDraft: (v: Draft) => void }) {
  const { row, values } = draft
  const set = (key: string, val?: string | null) => {
    const next = { ...values, [key]: val }
    if (val === undefined) delete next[key]
    setDraft({ ...draft, values: next })
  }
  return (
    <div className="de-fields">
      {page.columns.map(({ name, type, required, hasDefault }, i) => {
        const locked = !!row && i === page.pk
        const unchanged = !has(values, name)
        const value = unchanged ? row?.values[i] : values[name]
        return (
          <div className="de-field" key={name}>
            <label htmlFor={'de-input-' + i}>
              <span>
                {i === page.pk && <KeyRound size={12} />} {name}
              </span>
              <small>
                {type || '任意类型'} {required ? '· 必填' : ''} {hasDefault ? '· 有默认值' : ''}
              </small>
            </label>
            <textarea
              className="input mono"
              rows={1}
              id={'de-input-' + i}
              aria-label={name}
              value={value ?? ''}
              disabled={locked || (!unchanged && value === null)}
              maxLength={16384}
              spellCheck={false}
              placeholder={
                value === null
                  ? 'NULL'
                  : value === undefined
                    ? '数据库默认值'
                    : value === ''
                      ? '空字符串'
                      : ''
              }
              onChange={(e) => set(name, e.target.value)}
            />
            <select
              className="input"
              aria-label={name + ' 写入方式'}
              value={unchanged ? 'default' : value === null ? 'null' : 'value'}
              disabled={locked}
              onChange={(e) =>
                set(
                  name,
                  e.target.value === 'default' ? undefined : e.target.value === 'null' ? null : (value ?? ''),
                )
              }
            >
              <option value="default">{row ? '保持原值' : '默认'}</option>
              <option value="value">指定值</option>
              {!required && i !== page.pk && <option value="null">NULL</option>}
            </select>
          </div>
        )
      })}
    </div>
  )
}

const DiffList = React.memo(function DiffList({
  page,
  review,
  changes,
}: {
  page: Page
  review: Review
  changes: Change[]
}) {
  const [start, setStart] = useState(0)
  const end = Math.min(start + 10, changes.length)
  return (
    <>
      {changes.length > 10 && (
        <div className="de-pager">
          <span>
            第 {start + 1} – {end} 项 · 共 {changes.length} 项
          </span>
          <span className="spacer" />
          <button
            className="icon-btn"
            aria-label="上一页变更"
            disabled={!start}
            onClick={() => setStart(start - 10)}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className="icon-btn"
            aria-label="下一页变更"
            disabled={end === changes.length}
            onClick={() => setStart(end)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
      <div key={start} className="de-diffs" tabIndex={0} role="region" aria-label="变更前后对比">
        {review.diffs.slice(start, end).map(({ before, after }, j) => {
          const i = start + j
          const change = changes[i]
          const key = (after || before).values[page.pk]
          return (
            <section key={i}>
              <h3>
                <b className={'de-chip de-' + change.op}>{opName[change.op]}</b>
                <code>
                  {page.columns[page.pk].name} = {key}
                </code>
              </h3>
              {page.columns.map(({ name }, j) => {
                if (before && after && !has(change.values, name)) return null
                return (
                  <div key={name}>
                    <span>{name}</span>
                    {before && <code className="de-from">{valueText(before.values[j])}</code>}
                    {before && after && <ArrowRight size={14} />}
                    {after && <code className="de-to">{valueText(after.values[j])}</code>}
                  </div>
                )
              })}
            </section>
          )
        })}
      </div>
    </>
  )
})
