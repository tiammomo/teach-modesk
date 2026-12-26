import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import {
  ArrowLeft,
  ArrowLeftRight,
  Columns2,
  GripVertical,
  Maximize2,
  MemoryStick,
  Moon,
  Settings2,
  Sun,
} from 'lucide-react'
import { byId } from './catalog.mjs'
import { arrange, backgroundTabs, benchLink, readBench, switchTab } from './bench.mjs'
import type { SuiteProps } from './Suites'
import { rememberTools } from './progress.mjs'
import Symbol from './Symbol'
import BenchPicker from './BenchPicker'
import './suites.css'
import './bench.css'
import { currentServices, isLocal, operate, useLocalServices, localHints } from './suite-runtime'

const bounds = (width: number) => Math.max(25, Math.ceil(32000 / Math.max(820, width)))

const Panel = React.memo(function Panel({
  id,
  side,
  active,
  managed,
}: {
  id: string
  side: string
  active: boolean
  managed: boolean
}) {
  const [failed, setFailed] = useState(false)
  const [target, setTarget] = useState('')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const modal = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController>(null)
  const name = byId[id].name
  const supported = managed && ['api', 'data', 'shell'].includes(id) && isLocal(id)
  useEffect(() => () => request.current?.abort(), [])
  useLayoutEffect(() => {
    if (!asking) return
    const el = modal.current
    el.showModal()
    return () => el.close()
  }, [asking])
  function cancel() {
    request.current?.abort()
    setAsking(false)
    setBusy(false)
    setProblem('')
  }
  async function change() {
    if (target) {
      setTarget('')
      setFailed(false)
      cancel()
      return
    }
    if (!isLocal(id) || busy) return
    const run = new AbortController()
    request.current = run
    setBusy(true)
    setProblem('')
    try {
      const state = await currentServices(run.signal)
      if (!state) throw Error('未找到完整版服务，请检查本机启动器。')
      const url = await operate(state, id, 'open', run.signal)
      if (!run.signal.aborted) {
        setFailed(false)
        setTarget(url)
        setAsking(false)
      }
    } catch (e) {
      if (!run.signal.aborted) setProblem(e.message || '未能连接到启动器，请重试。')
    } finally {
      if (!run.signal.aborted) setBusy(false)
    }
  }
  return (
    <section
      className="bench-pane"
      data-side={side}
      data-active={active}
      hidden={!side}
      aria-label={byId[id].name + ' 工作区'}
    >
      {supported && (
        <div className="bench-mode" data-live={!!target}>
          <span>{target ? '本机服务 · ' + name : '示例环境'}</span>
          <button
            type="button"
            onClick={() => setAsking(true)}
            aria-label={(target ? '切回示例 ' : '切换到本机 ') + name}
          >
            {target ? '切回示例' : '使用本机服务'}
          </button>
        </div>
      )}
      {asking && (
        <dialog ref={modal} className="md-confirm" aria-labelledby={'switch-' + id} onCancel={cancel}>
          <div className="md-modal-title">
            <h2 id={'switch-' + id}>
              {target ? '切回示例' : '打开本机'} {name}
            </h2>
          </div>
          <div className="md-confirm-body">
            {!target && <strong>{localHints[id]}</strong>}
            <p>
              切换将关闭此面板当前页面，未保存的内容会丢失。
              {target
                ? '已打开的会话会断开，本机服务继续运行。'
                : '工具会在当前面板打开，需手动发送请求或连接。联查链接只记录工具顺序。'}
            </p>
            {problem && <p role="alert">{problem}</p>}
          </div>
          <div className="md-dialog-actions">
            <button className="md-light" onClick={cancel}>
              取消
            </button>
            <button className="md-primary" disabled={busy} onClick={change}>
              {busy ? '正在打开…' : target ? '确认切回' : '确认打开'}
            </button>
          </div>
        </dialog>
      )}
      {failed ? (
        <div role="alert">
          页面未能加载。
          <button className="md-light" onClick={() => setFailed(false)}>
            重试 {byId[id].name}
          </button>
        </div>
      ) : (
        <iframe
          key={target || 'sample'}
          src={target || '/panel/' + id + '/'}
          title={byId[id].name + ' 面板'}
          allow="clipboard-read; clipboard-write"
          onLoad={(e) => {
            if (!target && !e.currentTarget.contentDocument?.getElementById('app')) setFailed(true)
          }}
        />
      )}
    </section>
  )
})

function ReleaseDialog({
  names,
  close,
  release,
}: {
  names: string[]
  close: () => void
  release: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="md-confirm"
      ref={dialog}
      aria-labelledby="release-title"
      aria-describedby="release-note"
      onCancel={close}
    >
      <div className="md-modal-title">
        <h2 id="release-title">
          <MemoryStick size={18} /> 释放后台面板
        </h2>
      </div>
      <div className="md-confirm-body" id="release-note">
        <strong>{names.join('、')}</strong>
        <p>
          关闭这些面板将丢失其中未保存的内容，运行中的任务可能中断。工具仍在联查列表中，切换时会重新加载。
        </p>
      </div>
      <div className="md-dialog-actions">
        <button className="md-light" onClick={close}>
          取消
        </button>
        <button className="md-primary" onClick={release}>
          确认释放
        </button>
      </div>
    </dialog>
  )
}

export default observer(function Bench({ progress, theme, onToggle, onUpdate }: SuiteProps) {
  const [layout, setLayout] = useState(() => {
    const tools = readBench(location.search)
    return tools ? arrange([], tools, tools[0], tools[1], tools[0], window.innerWidth < 820) : null
  })
  const { status } = useLocalServices()
  const [releasing, release] = useState(false)
  const [editing, edit] = useState(false)
  const [solo, setSolo] = useState(false)
  const [width, resize] = useState(window.innerWidth)
  const [percent, setPercent] = useState(50)
  const [dragging, drag] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const adjust = useRef<HTMLButtonElement>(null)
  const dragBounds = useRef<DOMRect | null>(null)
  const min = bounds(width)
  const clamp = (value: number) => Math.max(min, Math.min(100 - min, Math.round(value)))
  const ratio = clamp(percent)
  const compact = width < 820
  const split = !compact && !solo
  useLayoutEffect(() => {
    // Removing the separator during a resize can lose the pointer-capture event.
    if (!split) {
      dragBounds.current = null
      drag(false)
    }
    // A narrow screen never loads its hidden pane. Mount it on the first split.
    if (
      split &&
      layout &&
      (!layout.mounted.includes(layout.left) || !layout.mounted.includes(layout.right))
    ) {
      setLayout(arrange(layout.mounted, layout.tools, layout.left, layout.right, layout.active))
    }
    release(false)
  }, [split])
  useEffect(() => {
    const measure = () => {
      resize(window.innerWidth)
      if (dragBounds.current && grid.current) dragBounds.current = grid.current.getBoundingClientRect()
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  useEffect(() => {
    document.title = '并排联查 · MoDesk'
    if (layout) {
      const next = rememberTools(progress, [layout.active, ...layout.mounted])
      if (
        next.recent.join() !== progress.recent.join() ||
        next.recentLocal?.join() !== progress.recentLocal?.join()
      )
        onUpdate(next)
    }
  }, [layout?.active, layout?.mounted])
  if (!layout)
    return (
      <main className="md-shell bench-invalid">
        <Columns2 size={36} />
        <h1>联查链接无效</h1>
        <p>请从工作台选择 2 至 4 个不同的工具。</p>
        <a href="/" className="md-primary">
          <ArrowLeft size={16} />
          返回 MoDesk
        </a>
      </main>
    )

  const { left, right, active, tools, mounted } = layout
  const background = backgroundTabs(layout, !split)
  const switchTo = (id: string) => setLayout(switchTab(layout, id, !split))
  function move(e: React.PointerEvent) {
    const rect = dragBounds.current
    if (!rect) return
    setPercent(clamp((100 * (e.clientX - rect.left - 6)) / (rect.width - 12)))
  }
  return (
    <div className="md-shell bench">
      <header>
        <a
          href="/"
          className="bench-home"
          aria-label="返回 MoDesk 工作台"
          title="返回首页，关闭本次联查"
        >
          <ArrowLeft size={18} />
          <span>MoDesk</span>
        </a>
        <nav aria-label="联查工具">
          {tools.map((id) => {
            const pos = id === left ? '左' : id === right ? '右' : ''
            return (
              <button
                key={id}
                onClick={() => switchTo(id)}
                aria-pressed={active === id}
                aria-label={'切换至 ' + byId[id].name}
                title={'在当前栏查看' + byId[id].title}
              >
                <Symbol name={byId[id].icon} size={16} />
                {byId[id].name}
                {split && pos && <small>{pos}</small>}
              </button>
            )
          })}
        </nav>
        <div className="bench-controls">
          {split && (
            <button
              title="交换左右栏"
              aria-label="交换左右栏"
              onClick={() => {
                setLayout({ ...layout, left: right, right: left })
                setPercent(100 - ratio)
              }}
            >
              <ArrowLeftRight size={16} />
            </button>
          )}
          {!compact && (
            <button
              aria-label={solo ? '恢复双栏' : '专注当前栏'}
              title={solo ? '恢复双栏' : '专注当前栏'}
              onClick={() => setSolo(!solo)}
            >
              {solo ? <Columns2 size={16} /> : <Maximize2 size={16} />}
            </button>
          )}
          {background.length > 0 && (
            <button
              className="bench-release"
              aria-label="释放后台面板"
              title={'释放后台面板 · ' + background.map((id) => byId[id].name).join('、')}
              onClick={() => release(true)}
            >
              <MemoryStick size={17} />
              {background.length}
            </button>
          )}
          <button onClick={onToggle} aria-label="切换主题" title="切换主题">
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button ref={adjust} className="md-light" onClick={() => edit(true)} aria-label="调整联查工具">
            <Settings2 size={16} />
            调整工具
          </button>
        </div>
      </header>
      <main
        ref={grid}
        aria-label="联查工作区"
        data-dragging={dragging}
        style={{
          gridTemplateColumns: split
            ? 'minmax(0,' + ratio + 'fr) 12px minmax(0,' + (100 - ratio) + 'fr)'
            : 'minmax(0,1fr)',
        }}
      >
        {mounted.map((id) => (
          <Panel
            key={id}
            managed={!!status}
            id={id}
            active={id === active}
            side={
              split ? (id === left ? 'left' : id === right ? 'right' : '') : id === active ? 'left' : ''
            }
          />
        ))}
        {split && (
          <div
            className="bench-separator"
            role="separator"
            aria-orientation="vertical"
            tabIndex={0}
            aria-label="调整左右栏宽度"
            aria-valuenow={ratio}
            aria-valuemin={min}
            aria-valuemax={100 - min}
            aria-valuetext={'左栏 ' + ratio + '%'}
            title="拖动调整宽度，双击等分"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              dragBounds.current = grid.current.getBoundingClientRect()
              e.currentTarget.setPointerCapture(e.pointerId)
              drag(true)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
            }}
            onLostPointerCapture={() => {
              dragBounds.current = null
              drag(false)
            }}
            onDoubleClick={() => setPercent(50)}
            onKeyDown={(e) => {
              const values = {
                ArrowLeft: ratio - 2,
                ArrowRight: ratio + 2,
                Home: min,
                End: 100 - min,
                Enter: 50,
              }
              if (Object.hasOwn(values, e.key)) {
                e.preventDefault()
                setPercent(clamp(values[e.key]))
              }
            }}
          >
            <GripVertical size={14} />
          </div>
        )}
      </main>
      {releasing && background.length > 0 && (
        <ReleaseDialog
          names={background.map((id) => byId[id].name)}
          close={() => release(false)}
          release={() => {
            setLayout({ ...layout, mounted: mounted.filter((id) => !background.includes(id)) })
            release(false)
            requestAnimationFrame(() => adjust.current?.focus())
          }}
        />
      )}
      {editing && (
        <BenchPicker
          initial={tools}
          mounted={mounted}
          close={() => edit(false)}
          apply={(items) => {
            history.replaceState(null, '', benchLink(items))
            setLayout(arrange(mounted, items, items[0], items[1], active, !split))
            edit(false)
          }}
        />
      )}
    </div>
  )
})
