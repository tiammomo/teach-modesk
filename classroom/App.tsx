import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CheckCircle2, CircleAlert, X } from 'lucide-react'
import { lazyView } from '../packages/web/state'
import { byId } from './catalog.mjs'
import { storeKey, readPreferences, rememberTools, restore } from './progress.mjs'
import './App.module-view.css'

const Ops = lazyView(() => import('./Ops.tsx'))
const Suites = lazyView(() => import('./Suites.tsx'))
const Workspace = lazyView(() => import('./Workspace.tsx'))
const Bench = lazyView(() => import('./Bench.tsx'))

// Normalize old bookmarks in place so the back button still leaves the page.
const url = new URL(location.href)
if (url.pathname === '/courses' || url.pathname === '/courses/' || url.searchParams.has('lesson')) {
  if (url.pathname.startsWith('/courses')) url.pathname = '/'
  url.searchParams.delete('lesson')
  history.replaceState(history.state, '', url)
}
const [, route, panelId] = url.pathname.split('/')
const panel = route === 'panel' && window.parent !== window
const id = route === 'panel' ? panelId : route
const Portal = route === 'bench' ? Bench : route==='ops'?Ops:Suites
const tool = Object.hasOwn(byId, id) ? byId[id] : null
const pref = window.matchMedia('(prefers-color-scheme: dark)')
const load = () => readPreferences({ getItem: (key: string) => localStorage.getItem(key) })
type Preferences = ReturnType<typeof restore>

export default function App() {
  const [state, update] = useState(load)
  const [dark, setDark] = useState(pref.matches)
  const theme = state.theme || (dark ? 'dark' : 'light')
  const [message, show] = useState<{ text: string; failed: boolean } | null>(null)
  const [warning, warn] = useState(false)
  const unsaved = useRef(false)
  const timer = useRef<number>(undefined)

  function save(next: Preferences) {
    const prefs = restore(next)
    update(prefs)
    try {
      const json = JSON.stringify(prefs)
      if (localStorage.getItem(storeKey) !== json) localStorage.setItem(storeKey, json)
      unsaved.current = false
    } catch {
      unsaved.current = true
    }
    warn(unsaved.current)
  }
  function notice(text: string, failed = false) {
    show({ text, failed })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => show(null), 3400)
  }
  function toggle() {
    save({ ...state, theme: theme === 'light' ? 'dark' : 'light' })
  }

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useLayoutEffect(() => {
    if (tool) {
      document.title = tool.name + ' · ' + tool.title + ' | MoDesk'
      document.documentElement.style.setProperty('--brand', tool.color)
      if (!panel) save(rememberTools(state, [id]))
    }
  }, [])
  useEffect(() => {
    const match = () => setDark(pref.matches)
    const sync = () => {
      if (!unsaved.current) update(load())
    }
    const storage = (e: StorageEvent) => {
      if (e.key === storeKey || e.key === null) sync()
    }
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) sync()
    }
    pref.addEventListener('change', match)
    window.addEventListener('storage', storage)
    window.addEventListener('pageshow', back)
    return () => {
      clearTimeout(timer.current)
      pref.removeEventListener('change', match)
      window.removeEventListener('storage', storage)
      window.removeEventListener('pageshow', back)
    }
  }, [])

  return (
    <>
      {tool ? (
        <Workspace
          tool={tool}
          panel={panel}
          progress={state}
          theme={theme}
          onToggle={toggle}
          onUpdate={save}
        />
      ) : (
        <Portal progress={state} theme={theme} onToggle={toggle} onNotice={notice} onUpdate={save} />
      )}
      {warning ? (
        <div role="alert" className="hub-notice storage-alert">
          <CircleAlert size={17} />
          浏览器无法保存偏好设置，本次更改仅在当前页面有效。
          <button onClick={() => save(state)}>重试保存</button>
          <button aria-label="关闭提示" onClick={() => warn(false)}>
            <X size={16} />
          </button>
        </div>
      ) : message ? (
        <div role="status" className="hub-notice">
          {message.failed ? <CircleAlert size={17} /> : <CheckCircle2 size={17} />}
          {message.text}
        </div>
      ) : null}
    </>
  )
}
