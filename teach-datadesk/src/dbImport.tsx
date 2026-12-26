import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Database, FileSpreadsheet, FileUp, Loader2, ShieldCheck, X } from 'lucide-react'
import { api } from '../../packages/shared/client'
import './dbImport.css'

type ImportResult = { table: string; count: number }
type Preview = ImportResult & { columns: string[]; sample: string[][]; token: string }
type Props = {
  id: string
  path: string
  disabled: boolean
  onImported: (result: ImportResult) => void
}

export default function ImportCSV(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn db-import-open"
        disabled={props.disabled}
        title="导入 CSV"
        aria-label="导入 CSV"
        onClick={() => setOpen(true)}
      >
        <FileUp size={16} />
        <span>导入 CSV</span>
      </button>
      {open && createPortal(<ImportDialog {...props} close={() => setOpen(false)} />, document.body)}
    </>
  )
}

function ImportDialog({ id, path, disabled, onImported, close }: Props & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController>(null)
  const [file, setFile] = useState<File>(null)
  const [table, setTable] = useState('')
  const [preview, setPreview] = useState<Preview & { csv: string }>(null)
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const committing = busy && !!preview

  useEffect(() => {
    const element = modal.current
    element.showModal()
    return () => {
      task.current?.abort()
      element.close()
    }
  }, [])

  function edit() {
    setPreview(null)
    setConfirm('')
    setError('')
  }

  function choose(next: File) {
    if (!next) return
    edit()
    if (!next.size || next.size > 1024 * 1024) {
      setFile(null)
      return setError('请选择 1 MiB 以内的非空 CSV 文件。')
    }
    setFile(next)
    const name = next.name.replace(/\.csv$/i, '').replace(/[^\p{L}\p{N}_]/gu, '_')
    setTable((/^[\p{N}]|^sqlite/iu.test(name) ? 'data_' + name : name).slice(0, 64))
  }

  async function submit() {
    if (!file || !table || task.current || disabled || (preview && confirm !== preview.table)) return
    const controller = new AbortController()
    task.current = controller
    const { signal } = controller
    setBusy(true)
    setError('')
    try {
      if (!preview) {
        const csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
        signal.throwIfAborted()
        const data = await api<Preview>('/api/import/preview', { id, table, csv }, { signal })
        if (!signal.aborted) setPreview({ ...data, csv })
        return
      }
      const result = await api<ImportResult>(
        '/api/import/commit',
        { id, table: preview.table, csv: preview.csv, token: preview.token, confirm },
        { signal },
      )
      if (!signal.aborted) {
        close()
        onImported(result)
      }
    } catch (e) {
      if (signal.aborted) return
      if (preview) edit()
      if (e.status) setError(e.message)
      else if (preview) setError('未收到导入结果。请先刷新数据库结构核对新表，避免重复导入。')
      else
        setError(
          e instanceof TypeError || e instanceof DOMException
            ? '文件读取失败，请检查 UTF-8 编码。'
            : e.message,
        )
    } finally {
      task.current = null
      if (!signal.aborted) setBusy(false)
    }
  }

  return (
    <dialog
      className="modal db-dialog db-import"
      ref={modal}
      aria-labelledby="db-import-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!committing) close()
      }}
    >
      <header className="db-flex">
        <FileUp color="var(--accent)" size={19} />
        <strong id="db-import-title">{preview ? '确认新表与数据' : '从 CSV 新建表'}</strong>
        <span className="spacer" />
        <button
          type="button"
          className="icon-btn"
          aria-label="关闭导入"
          disabled={committing}
          onClick={close}
        >
          <X size={17} />
        </button>
      </header>
      <div className="db-import-target">
        <Database size={15} />
        <span>SQLite</span>
        <code>{path}</code>
      </div>
      {preview ? (
        <>
          <div className="db-import-name">
            <strong>{preview.table}</strong>
            <span>
              {preview.count.toLocaleString()} 行 · {preview.columns.length} 列
            </span>
          </div>
          <p className="muted">
            {file.name} · 预览前 {preview.sample.length} 行
          </p>
          <div className="db-import-grid" tabIndex={0} role="region" aria-label="CSV 数据预览">
            <table>
              <thead>
                <tr>
                  {preview.columns.map((column) => (
                    <th key={column} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sample.map((row, i) => (
                  <tr key={i}>
                    {row.map((value, j) => (
                      <td key={j} title={value.slice(0, 500)}>
                        {value === '' ? <em>空字符串</em> : value.slice(0, 500)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="db-hint">
            <ShieldCheck size={16} />
            仅新建一张表。全部列写为 TEXT，空单元格保留为空字符串。确认后将写入上述数据库文件。
          </div>
          <label>
            输入新表名确认 · 预览 2 分钟内有效
            <input
              className="input mono"
              autoComplete="off"
              placeholder={preview.table}
              value={confirm}
              maxLength={64}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={busy}
            />
          </label>
        </>
      ) : (
        <>
          <input
            ref={picker}
            type="file"
            aria-label="CSV 文件"
            hidden
            accept=".csv,text/csv"
            onChange={(e) => {
              choose(e.currentTarget.files?.[0])
              e.currentTarget.value = ''
            }}
          />
          <button
            type="button"
            className="db-import-file"
            disabled={busy}
            onClick={() => picker.current.click()}
          >
            <FileSpreadsheet size={24} />
            <span>
              <b>{file?.name || '选择 CSV 文件'}</b>
              <small>{file ? '点击重新选择' : 'UTF-8 · 首行为列名 · 文件最大 1 MiB'}</small>
            </span>
          </button>
          <label>
            新表名
            <input
              className="input mono"
              placeholder="例如 orders_2026"
              spellCheck={false}
              value={table}
              maxLength={64}
              disabled={busy}
              onChange={(e) => {
                setTable(e.target.value)
                setError('')
              }}
            />
          </label>
          <p className="muted">最多 10,000 行、128 列、100,000 个单元格。预览只读取数据，不会修改数据库。</p>
        </>
      )}
      {error && (
        <p className="db-error-text" role="alert">
          {error}
        </p>
      )}
      <footer className="db-flex">
        <span className="spacer" />
        <button type="button" className="btn" onClick={preview ? edit : close} disabled={committing}>
          {preview ? '返回修改' : '取消'}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy || disabled || !file || !table || (!!preview && confirm !== preview.table)}
          onClick={submit}
        >
          {busy && <Loader2 size={15} className="db-spin" />}
          {preview ? (busy ? '写入中…' : '确认导入并查看') : busy ? '检查中…' : '预览数据'}
        </button>
      </footer>
    </dialog>
  )
}
