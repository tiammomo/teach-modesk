import React, { useLayoutEffect, useRef, useState } from 'react'
import { Check, Columns2, X } from 'lucide-react'
import { byId } from './catalog.mjs'
import { presets } from './suites.mjs'
import { benchLimit } from './bench.mjs'
import Symbol from './Symbol'
import './bench.css'

export default function BenchPicker({
  initial,
  mounted = [],
  close,
  apply,
}: {
  initial: string[]
  mounted?: string[]
  close: () => void
  apply: (list: string[]) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [list, select] = useState(initial)
  const modifying = mounted.length > 0
  const removed = mounted.filter((id) => !list.includes(id))
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="md-bench-picker"
      ref={dialog}
      aria-labelledby="bench-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="md-modal-title">
        <h2 id="bench-title">
          <Columns2 size={18} /> {modifying ? '调整联查工具' : '并排联查'}
        </h2>
        <button className="md-square" aria-label="关闭联查设置" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <div className="md-bench-body">
        <p>选 2 至 {benchLimit} 个工具，电脑并排打开前两个，手机先打开第一个。默认使用示例。完整版可在接口、数据库、终端面板手动切换到本机服务。</p>
        {presets.map((group) => (
          <section key={group.id}>
            <h3>{group.name}</h3>
            <div className="md-bench-choices">
              {group.list.map((id) => {
                const item = byId[id],
                  index = list.indexOf(id),
                  checked = index !== -1
                return (
                  <button
                    key={id}
                    aria-label={item.name}
                    aria-pressed={checked}
                    disabled={!checked && list.length >= benchLimit}
                    onClick={() => select(checked ? list.filter((key) => key !== id) : [...list, id])}
                  >
                    <Symbol name={item.icon} size={18} />
                    <span>
                      {item.title}
                      <small>{item.name}</small>
                    </span>
                    {checked && <b>{index + 1}</b>}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      {removed.length > 0 && (
        <p className="md-bench-warn" role="alert">
          移除 {removed.map((id) => byId[id].name).join('、')} 将关闭页面，未保存的内容会丢失。
        </p>
      )}
      <div className="md-dialog-actions">
        <span>
          已选 {list.length} / {benchLimit}
        </span>
        <button className="md-light" onClick={close}>
          取消
        </button>
        <button className="md-primary" onClick={() => apply(list)} disabled={list.length < 2}>
          <Check size={16} />
          {removed.length ? '确认移除并应用' : modifying ? '应用更改' : '开始联查'}
        </button>
      </div>
    </dialog>
  )
}
