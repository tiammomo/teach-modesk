import React, { useRef, useState, useLayoutEffect } from 'react'
import { ArrowDown, ArrowUp, Check, Plus, X, Trash2, Upload } from 'lucide-react'
import { byId } from './catalog.mjs'
import {
  presets,
  builtins,
  maxImportBytes,
  moveItem,
  validateDraft,
  importSuite,
  maxSuites,
} from './suites.mjs'
import Symbol from './Symbol'

export type Selection = { name: string; list: string[] }
export type Personal = Selection & { id: string }
export type Suite = Personal & { hint?: string; label?: string }
interface Props {
  initial: Personal
  saved: Personal[]
  close: () => void
  apply: (items: Personal[], next: string) => void
}

export function exportFile(contents: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'modesk-suite.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1200)
}

export default function SuiteEditor({ initial, saved, apply, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const ordered = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(initial.name)
  const [list, setList] = useState(initial.list)
  const [confirm, setConfirm] = useState(false)
  const [fault, setFault] = useState('')
  const [reading, setReading] = useState(false)
  const [imported, setImported] = useState(false)
  useLayoutEffect(() => {
    const modal = dialog.current
    modal.showModal()
    return () => modal.close()
  }, [])
  const source = saved.find((item) => item.id === initial.id)
  const changed = initial.id && (initial.name !== source?.name || initial.list.join() !== source.list.join())
  function edit() {
    setConfirm(false)
    setFault('')
  }
  function toggle(id: string) {
    edit()
    setList(list.includes(id) ? list.filter((old) => old !== id) : [...list, id])
  }
  function move(id: string, direction: number) {
    const from = list.indexOf(id)
    const to = from + direction
    setList(moveItem(list, from, to))
    edit()
    requestAnimationFrame(() => {
      ordered.current?.querySelector<HTMLElement>('[data-id="' + id + '"]')?.focus()
    })
  }
  async function load(file: File) {
    if (!file) return
    setReading(true)
    edit()
    try {
      if (file.size > maxImportBytes) throw Error('请选择 16 KiB 以内的组合文件。')
      const data = importSuite(await file.text())
      setName(data.name)
      setList(data.list)
      setImported(true)
    } catch (error) {
      setFault(error.message || '读取失败，请检查文件。')
    } finally {
      setReading(false)
    }
  }
  function save() {
    if (changed) return
    try {
      if (!initial.id && saved.length >= maxSuites)
        throw Error('已保存 ' + maxSuites + ' 个组合，请先删除一个旧组合。')
      const draft = validateDraft({ name, list }, [...builtins, ...saved.filter((s) => s.id !== initial.id)])
      // randomUUID needs a secure context. getRandomValues also works in a
      // classroom served from a local network address over plain HTTP.
      const id =
        initial.id ||
        'user-' +
          (crypto.randomUUID?.() ??
            Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) =>
              n.toString(16).padStart(2, '0'),
            ).join(''))
      const item = { ...draft, id }
      apply(initial.id ? saved.map((s) => (s.id === item.id ? item : s)) : [...saved, item], item.id)
    } catch (error) {
      setFault(error.message)
    }
  }
  function remove() {
    if (!confirm) return setConfirm(true)
    apply(
      saved.filter((s) => s.id !== initial.id),
      'start',
    )
  }
  return (
    <dialog ref={dialog} aria-labelledby="suite-editor-title" onCancel={close} className="md-editor">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!confirm && !reading) save()
        }}
      >
        <div className="md-modal-title">
          <h2 id="suite-editor-title">{initial.id ? '编辑组合' : '新建组合'}</h2>
          {!initial.id && (
            <label className="md-import">
              <Upload size={15} />
              导入组合
              <input
                type="file"
                accept=".json,application/json"
                aria-label="导入组合"
                disabled={reading}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  void load(file)
                }}
              />
            </label>
          )}
          <button type="button" className="md-square" aria-label="关闭" onClick={close}>
            <X size={19} />
          </button>
        </div>
        <div className="md-editor-scroll">
          <label className="md-name">
            组合名称
            <input
              maxLength={32}
              placeholder="例如，后端开发实验课"
              value={name}
              disabled={reading}
              onChange={(e) => {
                edit()
                setName(e.target.value)
              }}
            />
          </label>
          {imported && (
            <p className="md-sub" role="status">
              已读取组合。核对名称和工具后保存。
            </p>
          )}
          <div className="md-columns">
            <div>
              {presets.map((p) => (
                <section key={p.id}>
                  <h3>{p.name}</h3>
                  <div className="md-choices">
                    {p.list.map((id) => {
                      const selected = list.includes(id)
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={selected}
                          title={byId[id].title}
                          disabled={reading}
                          onClick={() => toggle(id)}
                        >
                          {selected ? <Check size={14} /> : <Plus size={14} />}
                          {byId[id].name}
                        </button>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
            <div ref={ordered} className="md-order">
              <h3>工具顺序 · {list.length}</h3>
              {!list.length && <p className="md-sub">先选择工具，再用箭头调整顺序。</p>}
              <ol>
                {list.map((id, index) => {
                  const { name, icon } = byId[id]
                  return (
                    <li key={id} tabIndex={-1} data-id={id}>
                      <Symbol name={icon} size={16} />
                      {name}
                      <button
                        type="button"
                        onClick={() => move(id, -1)}
                        disabled={!index || reading}
                        aria-label={'上移 ' + name}
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(id, 1)}
                        disabled={index === list.length - 1 || reading}
                        aria-label={'下移 ' + name}
                      >
                        <ArrowDown size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggle(id)}
                        disabled={reading}
                        aria-label={'移除 ' + name}
                      >
                        <X size={15} />
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>
          </div>
        </div>
        {changed && (
          <p className="md-error" role="alert">
            此组合已在其他页面被修改或删除。请关闭并重新打开。
          </p>
        )}
        {fault && !changed && (
          <p className="md-error" role="alert">
            {fault}
          </p>
        )}
        {confirm && (
          <p className="md-error" role="status">
            仅删除这个组合。原工具、收藏和学习记录都会保留。
          </p>
        )}
        <div className="md-dialog-actions">
          {initial.id && (
            <button type="button" className="md-delete" disabled={!!changed} onClick={remove}>
              <Trash2 size={15} />
              {confirm ? '确认删除组合' : '删除组合'}
            </button>
          )}
          <button type="button" className="md-light" onClick={() => (confirm ? setConfirm(false) : close())}>
            取消
          </button>
          {!confirm && (
            <button type="submit" className="md-primary" disabled={reading || !!changed}>
              保存组合
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
