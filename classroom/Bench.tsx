import React, { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import {
  ArrowLeft,
  ArrowLeftRight,
  Columns2,
  GripVertical,
  Maximize2,
  Moon,
  Settings2,
  Sun,
} from 'lucide-react'
import { byId } from './catalog.mjs'
import { arrange, benchLink, readBench, switchTab } from './bench.mjs'
import type { SuiteProps } from './Suites'
import { ids } from './progress.mjs'
import Symbol from './Symbol'
import BenchPicker from './BenchPicker'
import './suites.css'
import './bench.css'

const bounds = (width: number) => Math.max(25, Math.ceil(32000 / Math.max(820, width)))

function Panel({ id, side, active }: { id: string; side: string; active: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <section
      className="bench-pane"
      data-side={side}
      data-active={active}
      hidden={!side}
      aria-label={byId[id].name + ' 工作区'}
    >
      {failed ? (
        <div role="alert">
          页面未能加载。
          <button className="md-light" onClick={() => setFailed(false)}>
            重试 {byId[id].name}
          </button>
        </div>
      ) : (
        <iframe
          src={'/panel/' + id + '/'}
          title={byId[id].name + ' 面板'}
          allow="clipboard-read; clipboard-write"
          onLoad={(e) => {
            if (!e.currentTarget.contentDocument?.getElementById('app')) setFailed(true)
          }}
        />
      )}
    </section>
  )
}

export default observer(function Bench({ progress, theme, onToggle, onUpdate }: SuiteProps) {
  const [layout, setLayout] = useState(() => {
    const tools = readBench(location.search)
    return tools ? arrange([], tools, tools[0], tools[1], tools[0]) : null
  })
  const [editing, edit] = useState(false)
  const [solo, setSolo] = useState(false)
  const [width, resize] = useState(window.innerWidth)
  const [percent, setPercent] = useState(50)
  const [dragging, drag] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const min = bounds(width)
  const clamp = (value: number) => Math.max(min, Math.min(100 - min, Math.round(value)))
  const ratio = clamp(percent)
  const compact = width < 820
  const split = !compact && !solo
  useEffect(() => {
    const measure = () => resize(window.innerWidth)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  useEffect(() => {
    document.title = '并排联查 · MoDesk'
    if (layout) {
      const recent = ids([layout.active, ...layout.mounted, ...progress.recent])
      if (recent.join() !== progress.recent.join()) onUpdate({ ...progress, recent })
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
  const switchTo = (id: string) => setLayout(switchTab(layout, id))
  function move(e: React.PointerEvent) {
    const rect = grid.current.getBoundingClientRect()
    setPercent(clamp((100 * (e.clientX - rect.left - 6)) / (rect.width - 12)))
  }
  return (
    <div className="md-shell bench">
      <header>
        <a href="/" className="bench-home" aria-label="返回 MoDesk 工作台" title="返回首页，关闭本次联查">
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
          <button onClick={onToggle} aria-label="切换主题" title="切换主题">
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button className="md-light" onClick={() => edit(true)} aria-label="调整联查工具">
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
              e.currentTarget.setPointerCapture(e.pointerId)
              drag(true)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
            }}
            onLostPointerCapture={() => drag(false)}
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
      {editing && (
        <BenchPicker
          initial={tools}
          mounted={mounted}
          close={() => edit(false)}
          apply={(items) => {
            history.replaceState(null, '', benchLink(items))
            setLayout(arrange(mounted, items, items[0], items[1], active))
            edit(false)
          }}
        />
      )}
    </div>
  )
})
