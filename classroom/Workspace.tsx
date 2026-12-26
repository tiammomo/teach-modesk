import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  CircleAlert,
  Moon,
  RotateCcw,
  Search,
  Star,
  Sun,
} from 'lucide-react'
import { lazyView } from '../packages/web/state'
import { byId, courses, simulators } from './catalog.mjs'
import { searchTools } from './suites.mjs'
import { ids } from './progress.mjs'
import type { SuiteProps } from './Suites'
import Symbol from './Symbol'
import './Workspace.module-view.css'

type Tool = (typeof courses)[number]
type Props = Omit<SuiteProps, 'onNotice'> & { tool: Tool; panel: boolean }

const local = import.meta.glob('../teach-*desk/App.tsx')
const inline = Object.fromEntries(Object.entries(local).map(([file, load]) => [file, lazyView(load)]))

function Switcher({ tool, progress }: Pick<Props, 'tool' | 'progress'>) {
  const [open, show] = useState(false)
  const [filter, search] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const ordered = ids([...progress.stars, ...progress.recent, ...courses.map((item) => item.id)])
  const matches = open ? searchTools(filter, ordered).map((id) => byId[id]) : []
  function close() {
    show(false)
    search('')
  }
  function cancel() {
    close()
    trigger.current?.focus()
  }
  useLayoutEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>('[aria-current]')?.focus()
    function outside(event: Event) {
      const target = event.target as Node
      if (!menu.current?.contains(target) && !trigger.current?.contains(target)) close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('blur', close)
    }
  }, [open])
  function key(event: React.KeyboardEvent) {
    if (!open || event.nativeEvent.isComposing) return
    // A shortcut entered in the switcher must not affect the tool underneath.
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      return cancel()
    }
    if (event.key === '/' && event.target !== input.current) {
      event.preventDefault()
      return input.current?.focus()
    }
    const links = Array.from(menu.current.querySelectorAll('a'))
    if (!links.length) return
    if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault()
      links[0].click()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const index = links.findIndex((link) => link === event.target)
      const next = event.key === 'ArrowDown' ? index + 1 : index <= 0 ? links.length - 1 : index - 1
      links[next % links.length].focus()
    }
  }
  return (
    <div className="desk-switch" onKeyDown={key}>
      <button
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? 'desk-switch-list' : undefined}
        aria-label="切换工作台"
        className="choose"
        onClick={() => (open ? close() : show(true))}
      >
        <Symbol name={tool.icon} size={19} />
        <b>{tool.name}</b>
        <span>{tool.title}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <nav ref={menu} aria-label="选择工作台" id="desk-switch-list">
          <label>
            <Search size={15} />
            <input
              type="search"
              ref={input}
              aria-label="筛选工作台"
              placeholder="搜索工具"
              value={filter}
              onChange={(event) => search(event.target.value)}
            />
            {!filter && <kbd>/</kbd>}
          </label>
          <div>
            {matches.map((item) => (
              <a
                key={item.id}
                href={'/' + item.id + '/'}
                aria-current={item.id === tool.id ? 'page' : undefined}
                onClick={(event) => {
                  if (
                    item.id !== tool.id ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return
                  event.preventDefault()
                  cancel()
                }}
              >
                <Symbol name={item.icon} size={17} />
                <b>{item.name}</b>
                {progress.stars.includes(item.id) && <Star fill="currentColor" size={12} aria-hidden />}
                <span>{item.title}</span>
              </a>
            ))}
            {!matches.length && <p role="status">未找到工具</p>}
          </div>
        </nav>
      )}
    </div>
  )
}

function ToolFrame({ tool, theme }: Pick<Props, 'tool' | 'theme'>) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [address, connect] = useState('')
  const [state, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const lan = tool.id === 'lan'

  useEffect(() => {
    if (state !== 'loading') return
    const request = new AbortController()
    let origin = ''
    const timeout = setTimeout(fail, 8000)
    function fail() {
      if (request.signal.aborted) return
      request.abort()
      setStatus('error')
    }
    function ready() {
      clearTimeout(timeout)
      if (!request.signal.aborted) setStatus('ready')
    }
    function receive(event: MessageEvent) {
      if (
        !origin ||
        event.origin !== origin ||
        !frame.current ||
        event.source !== frame.current.contentWindow
      )
        return
      if (event.data?.type === 'desk-ready') ready()
    }
    async function open() {
      try {
        const response = await fetch('/classroom.json', {
          mode: 'same-origin',
          redirect: 'error',
          signal: request.signal,
        })
        if (!response.ok) return fail()
        const mapping = await response.json()
        const url = mapping[tool.id]
        if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) return fail()
        if (request.signal.aborted) return
        origin = url
        connect(url)
      } catch {
        fail()
      }
    }
    if (lan) connect('/lan-demo/index.html')
    else {
      window.addEventListener('message', receive)
      void open()
    }
    return () => {
      window.removeEventListener('message', receive)
      clearTimeout(timeout)
      request.abort()
    }
  }, [tool, lan, state])

  useEffect(() => {
    if (state === 'ready' && !lan)
      frame.current?.contentWindow?.postMessage({ type: 'classroom-theme', theme }, address)
  }, [state, theme, lan, address])

  if (state === 'error')
    return (
      <div role="alert" className="issue">
        <CircleAlert size={28} />
        <h2>暂时无法打开工作台</h2>
        <p>请检查 MoDesk 服务是否已启动，然后重新加载。</p>
        <button onClick={() => location.reload()}>
          <RotateCcw size={15} />
          重新加载
        </button>
      </div>
    )
  return (
    <div className="frame-host">
      {address && (
        <iframe
          ref={frame}
          title={tool.name}
          src={address}
          onLoad={
            lan
              ? () => {
                  // Cross-origin tools confirm via desk-ready. A browser also dispatches
                  // load for a failed navigation, so check the local app actually mounted.
                  setStatus(
                    frame.current?.contentDocument?.querySelector('#filters [data-filter]')
                      ? 'ready'
                      : 'error',
                  )
                }
              : undefined
          }
          inert={state === 'loading'}
          allow="clipboard-read; clipboard-write"
        />
      )}
      {state === 'loading' && (
        <div role="status" className="issue">
          正在打开 {tool.name}…
        </div>
      )}
    </div>
  )
}

export default function Workspace({ tool, panel, theme, progress, onToggle, onUpdate }: Props) {
  const { id, name } = tool
  const Component = inline['../teach-' + id + 'desk/App.tsx']
  const starred = progress.stars.includes(id)
  const environment = simulators.has(id) ? '示例环境' : ['queue', 'cache'].includes(id) ? '本地模拟' : ''
  const starLabel = (starred ? '取消收藏 ' : '收藏 ') + name
  function toggleStar() {
    const stars = starred ? progress.stars.filter((item) => item !== id) : [id, ...progress.stars]
    onUpdate({ ...progress, stars })
  }
  return (
    <div className={panel ? 'desk-workspace in-bench' : 'desk-workspace'}>
      <header className="classhead">
        {panel ? (
          <a
            className="bench-pop"
            href={'/' + id + '/'}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={'单独打开 ' + name}
            title="在新标签页打开，不带入草稿"
          >
            <Symbol name={tool.icon} size={16} />
            {tool.title}
            <ArrowUpRight size={14} />
          </a>
        ) : (
          <>
            <a href="/" aria-label="返回 MoDesk 工作台" className="back">
              <ArrowLeft size={17} />
              <img src="/icon.svg" alt="" />
              <span>MoDesk</span>
            </a>
            <Switcher tool={tool} progress={progress} />
          </>
        )}
        <div className="desk-controls">
          {environment && <span className="desk-sample">{environment}</span>}
          <button aria-label={starLabel} title={starLabel} aria-pressed={starred} onClick={toggleStar}>
            <Star size={16} fill={starred ? 'currentColor' : 'none'} />
          </button>
          {id !== 'lan' && !panel && (
            <button aria-label="切换主题" title="切换主题" onClick={onToggle}>
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          )}
        </div>
      </header>
      <div className="tool">{Component ? <Component /> : <ToolFrame tool={tool} theme={theme} />}</div>
    </div>
  )
}
