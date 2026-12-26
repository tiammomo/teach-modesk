import * as React from 'react'
import * as deskUI from '../packages/web/state'
import { CheckCircle2, CircleAlert } from 'lucide-react'
import { byId, courses } from './catalog.mjs'
import { storeKey, readProgress, ids, restore, downloadReport } from './progress.mjs'
import './App.module-view.css'

export default deskUI.view('App', ($input, $send) => {
  const Suites = deskUI.lazyView(() => import('./Suites.tsx'))
  const Home = deskUI.lazyView(() => import('./Home.tsx'))
  const Workspace = deskUI.lazyView(() => import('./Workspace.tsx'))
  const Bench = deskUI.lazyView(() => import('./Bench.tsx'))
  const [, route, panelId] = location.pathname.split('/')
  const panel = route === 'panel' && window.parent !== window
  const id = route === 'panel' ? panelId : route
  const Portal = route === 'bench' ? Bench : id === 'courses' ? Home : Suites
  const course = Object.hasOwn(byId, id) ? byId[id] : null
  const pref = window.matchMedia('(prefers-color-scheme: dark)')
  const state = deskUI.cell(
    readProgress({
      getItem: (k) => localStorage.getItem(k),
    }),
  )
  const dark = deskUI.cell(pref.matches)
  const theme = deskUI.derive(() => state.value.theme || (dark.value ? 'dark' : 'light'))
  const unsaved = deskUI.cell(false)
  const message = deskUI.cell('')
  const error = deskUI.cell(false)
  let timer
  function notice(text, failed = false) {
    error.value = failed
    message.value = text
    clearTimeout(timer)
    timer = setTimeout(() => (message.value = ''), 3400)
  }
  function toggle() {
    state.value.theme = theme.value === 'light' ? 'dark' : 'light'
  }
  pref.addEventListener('change', (event) => (dark.value = event.matches))
  deskUI.track(theme, (t) => (document.documentElement.dataset.theme = t), {
    immediate: true,
  })
  deskUI.track(
    state,
    (value) => {
      try {
        const json = JSON.stringify(value)
        if (localStorage.getItem(storeKey) !== json) localStorage.setItem(storeKey, json)
        unsaved.value = false
      } catch {
        unsaved.value = true
      }
    },
    {
      deep: true,
      flush: 'sync',
    },
  )
  function syncProgress() {
    if (!unsaved.value) state.value = readProgress({ getItem: (k) => localStorage.getItem(k) })
  }
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) syncProgress()
  })
  window.addEventListener('storage', (e) => {
    if (e.key === storeKey || e.key === null) syncProgress()
  })
  if (course) {
    document.title = course.name + ' · ' + course.title + ' | 墨圆实训室'
    document.documentElement.style.setProperty('--brand', course.color)
    deskUI.mountEffect(() => {
      if (!panel) state.value.recent = ids([id, ...state.value.recent])
    })
  }
  function complete() {
    if (!course) return
    if (panel) syncProgress()
    if (state.value.done.includes(id)) return
    state.value.done = [...state.value.done, id]
    notice(course.name + ' 练习已完成 · ' + state.value.done.length + '/' + courses.length)
  }
  return () => (
    <>
      {course ? (
        <Workspace
          {...deskUI.attributeProps($input)}
          course={course}
          panel={panel}
          progress={state.value}
          theme={theme.value}
          onToggle={toggle}
          onComplete={complete}
        />
      ) : (
        <Portal
          {...deskUI.attributeProps($input)}
          progress={state.value}
          theme={theme.value}
          onToggle={toggle}
          onNotice={notice}
          onUpdate={($event: any) => {
            state.value = restore($event)
          }}
        />
      )}
      {unsaved.value ? (
        <div {...deskUI.attributeProps($input)} role={'alert'} className={'hub-notice storage-alert'}>
          <CircleAlert size={17} />
          {'进度暂未保存，离开前请导出。 '}
          <button
            onClick={($event: any) => {
              downloadReport(state.value)
            }}
          >
            {'导出学习记录'}
          </button>
        </div>
      ) : message.value ? (
        <div {...deskUI.attributeProps($input)} role={'status'} className={'hub-notice'}>
          <deskUI.Dynamic as={error.value ? CircleAlert : CheckCircle2} size={17} />
          {deskUI.text(message.value)}
        </div>
      ) : null}
    </>
  )
})
