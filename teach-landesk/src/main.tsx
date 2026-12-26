import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { version } from '../package.json'
import { Desk } from './store'
import { App } from './App'
import type { Host } from './types'

declare global {
  interface Window {
    demoApi: (path: string, body: object) => Promise<unknown>
    LanAdvisor: { ask: Host['ask'] }
  }
}

const classroom = import.meta.env.MODE === 'classroom'
const token = classroom
  ? undefined
  : document.querySelector<HTMLMetaElement>('meta[name="landesk-local"]')?.content
const host: Host = {
  demo: !token,
  initial: classroom && window.parent !== window ? 'devices' : 'home',
  ask: window.LanAdvisor.ask,
  async request(path, body, site) {
    if (!token) {
      const result = await window.demoApi(path, body)
      return path === 'state' || path === 'refresh' ? { ...(result as object), version } : result
    }
    const res = await fetch('/api/' + path, {
      method: 'POST',
      mode: 'same-origin',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'X-LanDesk': token,
        'X-LanDesk-Site': encodeURIComponent(site),
      },
      body: JSON.stringify(body),
    })
    if (res.status === 403) throw Error('会话已过期，请刷新页面')
    const value = await res.json()
    if (!res.ok) throw Error(value.error || '操作未完成')
    return value
  },
}

const desk = new Desk(host)
const root = createRoot(document.getElementById('workspace')!)
// The enclosing classroom checks the rendered inventory when the frame loads.
void desk.sync().then(() => flushSync(() => root.render(<App desk={desk} />)))
