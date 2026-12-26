import React, { useState } from 'react'
import { extension, shelf, transform } from './extensions.mjs'
const key = 'modesk.extensions.v1'
function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(raw)) return raw.slice(0, 24).map(extension)
  } catch {}
  return []
}
export default function ExtensionShelf() {
  const [list, update] = useState(read)
  const [active, select] = useState(list[0])
  const [text, change] = useState('')
  const [out, show] = useState('')
  const [status, say] = useState('')
  function persist(items) {
    localStorage.setItem(key, JSON.stringify(items))
    update(items)
    show('')
    select(items[0])
  }
  function install(data: unknown) {
    try {
      const item = extension(data)
      if (list.length >= 24 || list.some((p) => p.name === item.name))
        throw Error('已安装同名扩展或达到 24 个安装上限。')
      persist([item, ...list])
      say('已安装 ' + item.name)
    } catch (e) {
      say(e.message)
    }
  }
  return (
    <div className="ops-layout">
      <section className="ops-card ops-form">
        <h3>推荐扩展</h3>
        {shelf.map((item) => (
          <div key={item.name} className="ops-row">
            <div className="ops-flex">
              <b>{item.name}</b>
              <button disabled={list.some((v) => v.name === item.name)} onClick={() => install(item)}>
                {list.some((v) => v.name === item.name) ? '已安装' : '安装'}
              </button>
            </div>
            <p>{item.steps.join(' → ')}</p>
          </div>
        ))}
        <label>
          导入扩展 JSON
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files[0]
              e.target.value = ''
              if (!file) return
              if (file.size > 4096) return say('文件超过 4 KiB。')
              try {
                install(JSON.parse(await file.text()))
              } catch {
                say('不能读取扩展文件。')
              }
            }}
          />
        </label>
        <details>
          <summary>扩展格式</summary>
          <pre>{JSON.stringify(shelf[0], null, 2)}</pre>
          <p>可选 trim、clean、unique、lowercase、uppercase、sort、errors、json。禁用脚本和外部请求。</p>
        </details>
        {status && <p role="status">{status}</p>}
      </section>
      <section className="ops-card ops-form">
        <h3>已安装 · {list.length} / 24</h3>
        {active ? (
          <>
            <div className="ops-flex">
              <select
                aria-label="当前扩展"
                value={active.name}
                onChange={(e) => {
                  select(list.find((p) => p.name === e.target.value))
                  show('')
                }}
              >
                {list.map((p) => (
                  <option key={p.name}>{p.name}</option>
                ))}
              </select>
              <a
                className="md-light"
                download="extension.json"
                href={
                  'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(active))
                }
              >
                导出
              </a>
              <button
                className="md-light"
                onClick={() => {
                  try {
                    persist(list.filter((p) => p.name !== active.name))
                    say('已卸载')
                  } catch {
                    say('未能更新浏览器存储。')
                  }
                }}
              >
                卸载
              </button>
            </div>
            <p>{active.steps.join(' → ')}</p>
            <label>
              输入
              <textarea
                value={text}
                onChange={(e) => {
                  change(e.target.value)
                  show('')
                }}
                rows={6}
                maxLength={65536}
              />
            </label>
            <button
              className="md-primary"
              onClick={() => {
                try {
                  show(transform(active, text))
                  say('已处理')
                } catch (e) {
                  say(e.message)
                }
              }}
            >
              在本地运行
            </button>
            <label>
              输出
              <textarea readOnly value={out} rows={6} />
            </label>
          </>
        ) : (
          <p>请先安装或导入扩展。文本内容只在当前页面处理。</p>
        )}
      </section>
    </div>
  )
}
