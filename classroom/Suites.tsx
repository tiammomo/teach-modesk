import React, { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import * as Tooltip from '@radix-ui/react-tooltip'
import {
  ArrowRight,
  Columns2,
  History,
  Box,
  Blocks,
  CheckCircle2,
  Cpu,
  ChevronRight,
  Folder,
  PanelsTopLeft,
  HardDrive,
  Layers,
  LayoutGrid,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Sun,
  Download,
  X,
} from 'lucide-react'
import { byId, simulators } from './catalog.mjs'
import { rememberTools } from './progress.mjs'
import {
  presets,
  builtins,
  allTools,
  suiteStorageKey,
  readSuites,
  searchTools,
  exportSuite,
} from './suites.mjs'
import { localHints, useLocalServices, type LocalService, type Operation } from './suite-runtime'
import ComputeStatus from './ComputeStatus'
import { ServiceControls, ServiceDialog, StopSelection } from './SuiteConnections'
import SuiteEditor, { exportFile, type Personal, type Suite } from './SuiteEditor'
import BenchPicker from './BenchPicker'
import { benchLink } from './bench.mjs'
import Symbol from './Symbol'
import './suites.css'

function Hint({ text, children }: { text: string; children: React.ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="md-tip" sideOffset={6} collisionPadding={10}>
          {text}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function Stack() {
  return (
    <svg viewBox="0 0 360 200" className="md-plates" aria-hidden="true">
      <defs>
        <pattern id="mesh" width="48" height="24" patternUnits="userSpaceOnUse">
          <path
            d="M0 0L48 24M0 24L48 0"
            fill="none"
            stroke="#B9ECE0"
            strokeOpacity=".17"
            strokeWidth=".7"
          />
        </pattern>
        <linearGradient id="plate" x2="1" y2="1">
          <stop stopColor="#d0fa9f" />
          <stop offset="1" stopColor="#50c6a0" />
        </linearGradient>
      </defs>
      <rect width="360" height="200" fill="url(#mesh)" />
      <g stroke="#9bcfb5" strokeWidth="1.2" fill="none">
        <path d="M8 70L114 123M295 80L351 52M40 190L87 166L115 180L280 97L350 132" />
        {[
          [8, 70],
          [40, 190],
          [87, 166],
          [351, 52],
          [350, 132],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="3.2" fill="#d2fa9b" />
        ))}
      </g>
      {[2, 1, 0].map((i) => (
        <g key={i} transform={'translate(0 ' + i * 28 + ')'} strokeLinejoin="round">
          <path
            d="M91 66L188 17L285 66V76L188 125L91 76Z"
            fill={i ? '#133f3c' : '#5aba97'}
            stroke="#82d3ae"
          />
          <path d="M91 66L188 17L285 66L188 115Z" fill={i ? '#1a5e53' : 'url(#plate)'} stroke="#b4edc1" />
          <path d="M188 115V124M111 80v4m6-1v4m6-1v4" stroke="#c7ffac" strokeWidth="2" />
        </g>
      ))}
      <g
        transform="matrix(1 .5 -1 .5 188 66)"
        stroke="#1d6150"
        strokeWidth="5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M-17 -12L-29 0L-17 12M17 -12L29 0L17 12M6 -19L-6 19" />
      </g>
    </svg>
  )
}
const tabs = { start: Blocks, systems: Box, compute: Cpu, all: LayoutGrid }
type Progress = { stars: string[]; recent: string[]; recentLocal?: string[]; theme: string }
export interface SuiteProps {
  progress: Progress
  theme: 'light' | 'dark'
  onToggle: () => void
  onNotice: (message: string, failed?: boolean) => void
  onUpdate: (progress: Progress) => void
}

function requestedSuite() {
  const requested = new URLSearchParams(location.search).get('suite')
  return builtins.find((s) => s.id === requested)?.id
}

function initialSelection() {
  const state = readSuites({ getItem: (key) => localStorage.getItem(key) })
  const current = requestedSuite() ?? state.current
  return { current, mine: state.mine as Personal[] }
}

function canOpen(service?: LocalService) {
  return service?.state === 'stopped' || service?.state === 'ready'
}

export default observer(function Suites({ progress, theme, onToggle, onNotice, onUpdate }: SuiteProps) {
  const [selection, save] = useState(initialSelection)
  const [memory, limited] = useState(false)
  const [draft, edit] = useState<Personal | null>(null)
  const [query, search] = useState('')
  const [bench, pick] = useState<string[] | null>(null)
  const [filter, setFilter] = useState('')
  const [local, switchLocal] = useState(false)
  const [request, ask] = useState<{ action: Operation; service: LocalService } | null>(null)
  const [batch, chooseBatch] = useState<LocalService[] | null>(null)
  const { status, refresh, loading, failed } = useLocalServices()
  const input = useRef<HTMLInputElement>(null)
  const lastWorkspace = useRef('start')
  const { mine, current } = selection
  const groups: Suite[] = [...builtins, ...mine]
  const group = groups.find((c) => c.id === current) || presets[0]
  const user = current.startsWith('user-')
  const compute = current === 'compute'
  const developing = local && !!status
  const running = status?.services.filter((s) => s.state === 'ready') || []
  const q = query.trim()
  const candidates = developing ? status.services.map((s) => s.id) : allTools.list
  const selectionList = q ? searchTools(q, candidates) : developing ? candidates : group.list
  const visible =
    filter === 'stars'
      ? progress.stars.filter((id) => selectionList.includes(id))
      : filter === 'recent'
        ? progress.recent.filter((id) => selectionList.includes(id))
        : filter === 'ready'
          ? status?.services
              .filter((s) => s.state === 'ready' && selectionList.includes(s.id))
              .map((s) => s.id) || []
          : selectionList
  const services = new Map<string, LocalService>(status?.services.map((s) => [s.id, s]))
  const readyCount = running.filter((s) => selectionList.includes(s.id)).length
  function launch(id: string) {
    const service = services.get(id)
    if (service && simulators.has(id)) {
      if (canOpen(service)) ask({ action: 'open', service })
    } else if (!loading || !simulators.has(id)) location.assign('/' + id + '/')
  }
  useEffect(() => {
    if (!compute) lastWorkspace.current = current
  }, [compute, current])
  useEffect(() => {
    document.title = 'MoDesk · 墨圆工作台'
    // Remember deep-linked groups just like an explicit selection in the sidebar.
    if (requestedSuite()) persist(selection)
    function focus(e: KeyboardEvent) {
      if (
        !document.querySelector('dialog[open]') &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', focus)
    return () => document.removeEventListener('keydown', focus)
  }, [])
  useEffect(() => {
    // Share edits across tabs while keeping each tab on its own active suite.
    function sync(event: StorageEvent) {
      if (memory || (event.key !== suiteStorageKey && event.key !== null)) return
      const next = readSuites({ getItem: (key) => localStorage.getItem(key) })
      save((previous) => ({
        mine: next.mine,
        current: [...builtins, ...next.mine].some((group) => group.id === previous.current)
          ? previous.current
          : 'start',
      }))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [memory])
  useEffect(() => {
    if (!status) {
      ask(null)
      chooseBatch(null)
      switchLocal(false)
      if (filter === 'ready') setFilter('')
    }
  }, [status])
  useEffect(() => {
    if ((!developing && !running.length) || request || batch || loading) return
    const check = () => {
      if (!document.hidden) void refresh()
    }
    document.addEventListener('visibilitychange', check)
    const timer = setTimeout(check, 10000)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [developing, running.length, request, batch, loading, refresh])
  function persist(next: typeof selection) {
    try {
      localStorage.setItem(suiteStorageKey, JSON.stringify(next))
      limited(false)
    } catch {
      limited(true)
    }
  }
  function change(id: string, items = mine) {
    const next = { current: id, mine: items }
    save(next)
    persist(next)
    switchLocal(false)
    search('')
    setFilter('')
    if (location.search) history.replaceState(null, '', '/')
    window.scrollTo(0, 0)
  }
  function connect() {
    setFilter('')
    switchLocal(true)
    search('')
    void refresh()
    window.scrollTo(0, 0)
  }
  function navigation(g: Suite) {
    const Icon = tabs[g.id] || Folder
    return (
      <button
        key={g.id}
        onClick={() => change(g.id)}
        aria-pressed={!q && !developing && g.id === current}
        title={g.name}
      >
        <Icon size={18} />
        <span>{g.name}</span>
        <small>{g.list.length}</small>
      </button>
    )
  }
  function download() {
    exportFile(exportSuite(group))
    onNotice('已导出组合名称和工具顺序。')
  }
  function toggleStar(id: string) {
    const stars = progress.stars.includes(id)
      ? progress.stars.filter((k) => k !== id)
      : [id, ...progress.stars]
    onUpdate({ ...progress, stars })
  }
  function finish(message?: string) {
    ask(null)
    chooseBatch(null)
    if (message) onNotice(message)
    void refresh()
  }
  return (
    <div className="md-shell">
      <header className="md-header">
        <a href="/" className="md-logo" aria-label="MoDesk 首页">
          <span>
            <Layers size={22} />
          </span>
          MoDesk
        </a>
        <nav className="md-modes" aria-label="运行方式">
          <button
            aria-pressed={!developing && !compute}
            onClick={() =>
              change(groups.some((s) => s.id === lastWorkspace.current) ? lastWorkspace.current : 'start')
            }
          >
            <PanelsTopLeft size={17} />
            工作台
          </button>
          {status && (
            <button aria-pressed={developing} onClick={connect}>
              <HardDrive size={16} />
              开发连接
            </button>
          )}
          <button aria-pressed={!developing && compute} onClick={() => change('compute')}>
            <Cpu size={16} />
            智能计算
          </button>
        </nav>
        <div className="md-search">
          <Search size={17} />
          <input
            type="search"
            ref={input}
            onKeyDown={(e) => {
              if (e.key === 'Escape') search('')
              if (e.key === 'Enter' && q && visible.length && !developing && !e.nativeEvent.isComposing)
                launch(visible[0])
            }}
            aria-label="搜索工具"
            placeholder={developing ? '搜索本机服务' : '搜索全部工具'}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query ? (
            <button
              onClick={() => {
                search('')
                input.current.focus()
              }}
              aria-label="清空搜索"
            >
              <X size={16} />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </div>
        <Hint text={theme === 'dark' ? '切换到浅色' : '切换到深色'}>
          <button className="md-square" onClick={onToggle} aria-label="切换主题">
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </Hint>
      </header>
      <div className="md-frame">
        <aside aria-label="工具组合">
          <h2>工具组合</h2>
          <nav aria-label="内置组合">{builtins.map(navigation)}</nav>
          {status && <a className="md-ops-entry" href="/ops/"><Blocks size={17}/>运维与协作<ChevronRight size={15}/></a>}
          <h2>我的组合</h2>
          <nav aria-label="我的组合">{mine.map(navigation)}</nav>
          <button className="md-create" onClick={() => edit({ name: '', list: [], id: '' })}>
            <Plus size={16} />
            新建或导入组合
          </button>
          {progress.recent.length > 0 && (
            <div className="md-quick">
              <h2>最近打开</h2>
              <nav aria-label="最近打开">
                {progress.recent.slice(0, 4).map((id) => {
                  const t = byId[id]
                  const service = services.get(id)
                  const managed = progress.recentLocal?.includes(id)
                  const sample = !managed && simulators.has(id)
                  return (
                    <button
                      key={id}
                      aria-label={'再次打开 ' + t.name + (sample ? ' 示例环境' : '')}
                      disabled={managed && !canOpen(service)}
                      onClick={() => {
                        if (!managed) location.assign('/' + id + '/')
                        else if (canOpen(service)) ask({ action: 'open', service })
                      }}
                    >
                      <Symbol name={t.icon} size={16} />
                      <span>{t.name}</span>
                      {managed || sample ? (
                        <small>{managed ? '本机' : '示例环境'}</small>
                      ) : (
                        <ArrowRight size={14} />
                      )}
                    </button>
                  )
                })}
              </nav>
            </div>
          )}
        </aside>
        <main>
          <div className="md-path">
            <span>工作台</span>
            <ChevronRight size={15} />
            <strong>{q ? '搜索结果' : developing ? '开发连接' : group.name}</strong>
            {!q && !developing && user && (
              <button className="md-light" onClick={() => edit(group)}>
                <Pencil size={15} />
                编辑组合
              </button>
            )}
            {!q && !developing && (
              <Hint text="仅导出名称和工具顺序">
                <button className="md-light" onClick={download} aria-label="导出组合">
                  <Download size={15} />
                  <span>导出组合</span>
                </button>
              </Hint>
            )}
            <button className="md-light" onClick={() => edit({ id: '', name: '', list: [] })}>
              <Plus size={16} />
              自定义组合
            </button>
          </div>
          {memory && (
            <p className="md-error" role="status">
              暂时无法保存组合，关闭前可导出组合文件。
            </p>
          )}
          {failed && (
            <p className="md-status" role="status">
              本机服务暂时不可用，可使用离线工具和示例环境。
              <button onClick={refresh} disabled={loading}>
                重新检查
              </button>
            </p>
          )}
          {!q && (
            <section className={'md-hero ' + (developing ? 'local' : group.id)}>
              <Stack />
              <div className="md-copy">
                <div className="md-label">{developing ? 'MoDesk Local' : group.label || '我的组合'}</div>
                <h1>{developing ? '开发连接' : group.name}</h1>
                <p>
                  {developing
                    ? '独立工具可访问真实数据。手动确认后启动本机服务，使用结束可单独停止。'
                    : group.hint || '按工作流程组合工具，随时可以调整。'}
                </p>
                <div className="md-note">
                  <Layers size={15} />
                  {selectionList.length} 个工具
                  {status && selectionList.some((id) => services.has(id)) ? (
                    <>
                      <i />
                      <CheckCircle2 size={15} />
                      {readyCount ? readyCount + ' 个服务运行中' : '服务按需启动'}
                    </>
                  ) : null}
                </div>
              </div>
            </section>
          )}
          {!q && compute && !developing && <ComputeStatus />}
          <section className="md-section">
            {q ? <h1>搜索结果</h1> : <h2>{developing ? '本机服务' : '工作台'}</h2>}
            <strong aria-live="polite">{visible.length}</strong>
            {developing ? (
              <button className="md-light" disabled={loading} onClick={refresh}>
                <RefreshCw size={15} />
                刷新状态
              </button>
            ) : null}
          </section>
          <div className="md-options">
            <div role="group" aria-label="筛选工作台">
              {(developing
                ? [
                    ['', '全部'],
                    ['ready', '运行中'],
                  ]
                : [
                    ['', '全部'],
                    ['stars', '已收藏'],
                    ['recent', '最近使用'],
                  ]
              ).map(([key, title]) => (
                <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  {key === 'stars' ? <Star size={14} /> : key === 'recent' ? <History size={14} /> : null}
                  {title}
                </button>
              ))}
            </div>
            {developing && running.length > 0 && (
              <button className="md-light" disabled={loading} onClick={() => chooseBatch(running)}>
                选择要停止的服务
              </button>
            )}
            {!developing && (
              <button className="md-light" onClick={() => pick(visible.slice(0, 2))}>
                <Columns2 size={16} />
                并排联查
              </button>
            )}
          </div>
          <div className="md-grid">
            {visible.map((id) => {
              const t = byId[id]
              const service = services.get(id)
              const starred = progress.stars.includes(id)
              const managed = service && simulators.has(id)
              const lab = presets[2].list.includes(id)
              const title = (developing || managed) && id === 'shell' ? 'SSH 终端' : t.title
              return (
                <article key={id} aria-label={t.name}>
                  <div className="md-top">
                    <div className="md-icon" style={{ '--tool': t.color } as React.CSSProperties}>
                      <Symbol name={t.icon} size={23} />
                    </div>
                    <div>
                      <h3>{title}</h3>
                      <span>{t.name}</span>
                    </div>
                    <span className="md-tag">{developing ? '本机 ' + service.port : t.tag}</span>
                    {!developing && (
                      <Hint text={starred ? '取消收藏' : '收藏工具'}>
                        <button
                          className="md-star md-square"
                          aria-label={(starred ? '取消收藏 ' : '收藏 ') + t.name}
                          aria-pressed={starred}
                          onClick={() => toggleStar(id)}
                        >
                          <Star size={17} fill={starred ? 'currentColor' : 'none'} />
                        </button>
                      </Hint>
                    )}
                  </div>
                  <p>{developing ? localHints[service.id] : t.summary}</p>
                  {developing ? (
                    <ServiceControls service={service} request={(action) => ask({ action, service })} />
                  ) : (
                    <div className="md-foot">
                      {managed ? (
                        <>
                          <a
                            href={'/' + id + '/'}
                            className="md-sample"
                            aria-label={'查看 ' + t.name + ' 示例环境'}
                          >
                            示例环境
                          </a>
                          <button
                            className="md-open"
                            aria-label={'打开本机 ' + t.name}
                            disabled={!canOpen(service)}
                            onClick={() => launch(id)}
                          >
                            {service.state === 'ready'
                              ? '进入工具'
                              : service.state === 'starting'
                                ? '启动中'
                                : service.state === 'unavailable'
                                  ? '暂不可用'
                                  : '启动并打开'}
                            <ArrowRight size={15} />
                          </button>
                        </>
                      ) : simulators.has(id) && loading ? (
                        <span className="md-sub">正在检查本机服务…</span>
                      ) : (
                        <>
                          <span className="md-sub">
                            {simulators.has(id)
                              ? '示例环境'
                              : lab
                                ? '本机计算'
                                : ['cache', 'queue'].includes(id)
                                  ? status ? '只读连接 · 本地模拟' : '本地模拟'
                                  : '浏览器本地'}
                          </span>
                          <a href={'/' + id + '/'} className="md-open" aria-label={'打开 ' + t.name}>
                            {simulators.has(id) ? '打开示例' : '打开工具'}
                            <ArrowRight size={15} />
                          </a>
                        </>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
          {!visible.length && (
            <p className="md-empty" role="status">
              {filter ? (
                <>
                  当前筛选没有匹配项。
                  <button className="md-light" onClick={() => setFilter('')}>
                    清除筛选
                  </button>
                </>
              ) : (
                '没有匹配的工具。试试 API、SQL 或 SSH。'
              )}
            </p>
          )}
        </main>
      </div>
      {bench && (
        <BenchPicker
          initial={bench}
          close={() => pick(null)}
          apply={(list) => location.assign(benchLink(list))}
        />
      )}
      {draft && (
        <SuiteEditor
          initial={draft}
          saved={mine}
          close={() => edit(null)}
          apply={(items, id) => {
            change(id, items)
            edit(null)
          }}
        />
      )}
      {batch && status && (
        <StopSelection services={batch} status={status} close={() => chooseBatch(null)} finish={finish} />
      )}
      {request && status && (
        <ServiceDialog
          {...request}
          opened={() => onUpdate(rememberTools(progress, [request.service.id], true))}
          status={status}
          close={() => ask(null)}
          finish={finish}
        />
      )}
    </div>
  )
})
