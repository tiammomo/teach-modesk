import * as React from 'react'
import { observable } from 'mobx'
import * as deskUI from '../../packages/web/state'
import {
  Database,
  Waypoints,
  ChartNoAxesColumn,
  ListTree,
  History,
  Star,
  Plus,
  Search,
  RefreshCw,
  FolderOpen,
  Folder,
  Table2,
  PanelsTopLeft,
  KeyRound,
  ChevronDown,
  ChevronRight,
  Unplug,
  FileCode2,
  Play,
  Square,
  X,
  WandSparkles,
  ShieldCheck,
  Maximize2,
  Minimize2,
  PanelBottomOpen,
  PanelBottomClose,
  TextCursorInput,
  Hash,
  Type,
  CalendarClock,
  Trash2,
  FileInput,
  Save,
  WrapText,
  CopyPlus,
  PencilLine,
  CircleAlert,
} from 'lucide-react'
import Shell from '../../packages/core/Shell.tsx'
import { managed, orderExample, api, notify, closeSidebar } from '../../packages/shared/client'
import Grid from './dbGrid.tsx'
import Relations from './dbRelationsPanel.tsx'
import { tableId, tableLabel as key } from './dbRelations'
import Connect from './dbConnect.tsx'
import { openProfile, releaseProfile } from './dbSession'
import Scripts from './dbScripts.tsx'
import { layoutForRun, newLayout } from './dbLayout'
import { engines, orders, products, revenue, sampleSQL, tab, dirty } from './db'
import './db.css'

const EditData = React.lazy(() => import('./dbEdit'))
const ImportCSV = React.lazy(() => import('./dbImport'))

export type Engine = keyof typeof engines
export type Cell<T> = { value: T }
type TableKey = { namespace: string; name: string }
export type SchemaTable = TableKey & {
  kind: 'table' | 'view'
  columns: { name: string; type: string; pk: boolean }[]
  foreignKeys: { name: string | null; columns: string[]; target: TableKey; targetColumns: string[] }[]
  indexes: { name: string; columns: (string | null)[]; primary: boolean; unique: boolean; partial: boolean }[]
  metadataIncomplete?: boolean
}
export type Profile = {
  path: string
  host: string
  port: number | string
  user: string
  database: string
  tls: boolean
  needsCA: boolean
}
type Connected = { allowEdit?: boolean; allowImport?: boolean; id: string; name: string; engine: Engine; schema: SchemaTable[]; profile?: Profile }
type Snippet = { title: string; sql: string; time?: string }
export type Result = {
  columns: string[]
  rows: (number | string | boolean | null)[][]
  truncated: boolean
  ms: number
}
export type QueryTab = Snippet & {
  id: string
  original: string
  table?: SchemaTable
  layout: ReturnType<typeof newLayout>
  result?: Result
  controller?: AbortController
  error: string
  busy: boolean
  pane: string
  editorAtRun?: string
  lastSQL?: string
  lastColumns?: string[]
  planning?: boolean
  plan?: {
    at: string
    sql: string
    error: string
    data: Result | null
    search: string
    selected: number
    collapsed: Set<number>
  }
}
export type Connection = Connected & {
  active: string
  tabs: QueryTab[]
  history: Snippet[]
  star: Snippet[]
  expired?: boolean
  refresh?: AbortController
  closing?: boolean
}

export default deskUI.view('App', ($input) => {
  const Editor = deskUI.lazyView(() => import('./dbEditor.tsx'))
  const runHint = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ ↵' : 'Ctrl ↵'
  const nav = [
    {
      id: 'database',
      label: '连接',
      icon: Database,
    },
    {
      id: 'star',
      label: '收藏',
      icon: Star,
    },
    {
      id: 'history',
      label: '历史',
      icon: History,
    },
  ]
  const panel = deskUI.cell('database')
  const search = deskUI.cell('')
  const openTable = deskUI.cell('')
  const collapsed = deskUI.cell({
    table: false,
    view: false,
  })
  const connections: Cell<Connection[]> = deskUI.cell([])
  const connection: Cell<Connection> = deskUI.cell()
  const tabs: Cell<QueryTab[]> = deskUI.derive(() => connection.value?.tabs || [])
  const active: Cell<QueryTab> = deskUI.derive(() =>
    tabs.value.find((item) => item.id === connection.value.active),
  )
  const editor: Cell<{ selection(): string | null; focus(): void; prettify(): Promise<void> }> = deskUI.cell()
  const resultGrid = deskUI.cell()
  function readComparison() {
    const item = active.value
    if (item?.result && item.pane === 'result' && maximized.value !== 'editor' && resultGrid.value)
      return resultGrid.value.readComparison()
    if (!item?.sql.trim()) throw new Error('请先输入 SQL 或打开查询结果。')
    return {
      text: item.sql,
      label: 'SQL 脚本',
    }
  }
  const dialog: Cell<{ open(previous?: Connection): void }> = deskUI.cell()
  const relations: Cell<{ open(table?: SchemaTable): void }> = deskUI.cell()
  function explore(table = active.value?.table) {
    if (connection.value) relations.value.open(table)
  }
  function addDraft(title: string, sql: string) {
    add(title, sql, null, true)
  }
  const line = deskUI.cell(1)
  const column = deskUI.cell(1)
  const editorHeight: Cell<number | null> = deskUI.cell(null)
  const maximized = deskUI.cell('')
  const split: Cell<HTMLDivElement> = deskUI.cell()
  const loadingError = deskUI.cell('')
  const tabbar: Cell<HTMLDivElement> = deskUI.cell()
  const scripts = deskUI.cell()
  const compact = window.matchMedia('(max-width: 600px)')
  const wrapping = deskUI.cell(compact.matches)
  let manualWrap = false
  function adaptWrap() {
    if (!manualWrap) wrapping.value = compact.matches
  }
  function toggleWrap() {
    manualWrap = true
    wrapping.value = !wrapping.value
  }
  const switchTabs = deskUI.derive(() =>
    tabs.value.map((item) => ({
      id: item.id,
      label: item.title + '.sql',
      active: item === active.value,
      run: () => pick(item, true),
    })),
  )
  const actions = deskUI.derive(() => [
    {
      id: 'connect',
      label: '新建数据库连接',
      icon: Database,
      run: () => dialog.value.open(),
    },
    ...(active.value
      ? [
          {
            id: 'relations',
            label: '打开表关系图',
            alias: 'ERD 外键 结构 索引 JOIN',
            icon: Waypoints,
            run: () => explore(),
          },
          {
            id: 'query',
            label: '新建 SQL 查询',
            alias: '新建查询',
            icon: Plus,
            run: () => add(),
          },
          {
            id: 'copy',
            label: '复制当前查询页签',
            icon: CopyPlus,
            run: () => scripts.value.duplicate(),
          },
          {
            id: 'rename',
            label: '重命名查询',
            icon: PencilLine,
            run: () => scripts.value.manage(),
          },
          {
            id: 'file',
            label: '打开 SQL 文件',
            icon: FileInput,
            run: () => scripts.value.openFile(),
          },
          {
            id: 'download',
            label: '下载 SQL 文件',
            icon: Save,
            run: () => scripts.value.saveFile(),
          },
          {
            id: 'format',
            label: '格式化 SQL',
            icon: WandSparkles,
            run: () => editor.value?.prettify(),
          },
          ...(!active.value.busy && !connection.value.expired && !connection.value.closing
            ? [
                {
                  id: 'plan',
                  label: '查看执行计划',
                  alias: 'EXPLAIN',
                  icon: ListTree,
                  run: explain,
                },
              ]
            : []),
          ...(active.value.pane === 'result' &&
          maximized.value !== 'editor' &&
          active.value.result?.rows.length
            ? [
                {
                  id: 'summary',
                  label: '列统计',
                  alias: '值分布',
                  icon: ChartNoAxesColumn,
                  run: () => resultGrid.value?.showSummary(),
                },
              ]
            : []),
          {
            id: 'wrap',
            label: '切换自动换行',
            icon: WrapText,
            run: toggleWrap,
          },
        ]
      : []),
  ])
  let sequence = 0
  const groups = deskUI.derive(() => {
    const term = search.value.toLowerCase()
    const list =
      connection.value?.schema.filter(
        (table) =>
          key(table).toLowerCase().includes(term) ||
          table.columns.some((c) => c.name.toLowerCase().includes(term)),
      ) || []
    return [
      {
        id: 'table',
        label: '表',
        icon: Table2,
        items: list.filter((t) => t.kind === 'table'),
      },
      {
        id: 'view',
        label: '视图',
        icon: PanelsTopLeft,
        items: list.filter((t) => t.kind === 'view'),
      },
    ]
  })
  const snippets = deskUI.derive(() => {
    const list = connection.value?.[panel.value] || []
    const term = search.value.toLowerCase()
    return list.filter((item) => (item.sql + item.title).toLowerCase().includes(term))
  })
  const saved = deskUI.derive(() => connection.value?.star.find((item) => item.sql === active.value?.sql))
  const label = deskUI.derive(() => nav.find((item) => item.id === panel.value).label)
  deskUI.track(panel, () => {
    search.value = ''
  })
  deskUI.track(active, () => {
    line.value = 1
    column.value = 1
    deskUI.afterPaint(() =>
      tabbar.value?.querySelector('.active')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      }),
    )
  })
  function position(row: number, col: number) {
    line.value = row
    column.value = col
  }
  function fieldIcon(type: string) {
    if (/(int|float|real|dec|num|double)/i.test(type)) return Hash
    if (/(time|date)/i.test(type)) return CalendarClock
    return Type
  }
  function select(source: Connection) {
    connection.value = source
    openTable.value = active.value?.table ? tableId(active.value.table) : ''
    search.value = ''
    collapsed.value = {
      table: false,
      view: false,
    }
    panel.value = 'database'
    maximized.value = ''
  }
  function pick(item: QueryTab, focusEditor = false) {
    if (!tabs.value.includes(item)) return
    if (maximized.value === 'result' && (focusEditor || item.id !== connection.value.active))
      maximized.value = ''
    connection.value.active = item.id
    closeSidebar()
    // The keyed CodeMirror instance has been replaced. Restore keyboard
    // continuity without stealing focus on pointer-driven tab changes.
    if (focusEditor)
      deskUI.afterPaint(() => {
        if (active.value?.id !== item.id) return
        if (split.value) split.value.scrollTop = 0
        editor.value?.focus()
      })
  }
  function updateSchema(source: Connection, schema: SchemaTable[]) {
    source.schema = schema
    for (const item of source.tabs) {
      item.table = schema.find((t) => item.table && tableId(t) === tableId(item.table))
      if (!item.table && item.pane === 'fields') item.pane = 'result'
    }
  }
  function stopTasks(source: Connection) {
    source.refresh?.abort()
    for (const item of source.tabs) item.controller?.abort()
  }
  function sourceTitle(source: Connection) {
    const profile = source.profile
    if (!profile) return source.name
    const endpoint = source.engine === 'sqlite' ? profile.path : profile.host + ':' + profile.port
    return source.name + ' · ' + endpoint
  }
  const exampleSQL = `SELECT o.order_no, c.name AS customer, c.city,
       o.amount, o.status, o.created_at
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
WHERE o.order_no = 'MO20261208108';`
  // Unloading may discard ordinary fetches. Release only handles owned by this
  // page, with the same session checks as an explicit disconnect. A page in
  // the browser's back/forward cache can still resume its current queries.
  function leavePage(event: PageTransitionEvent) {
    if (event.persisted) return
    for (const source of connections.value) {
      stopTasks(source)
      releaseProfile({ id: source.id })
    }
  }
  function connected({ id, schema, engine, name, profile = null, allowImport = false, allowEdit = false }: Connected, previous: Connection = null) {
    if (previous) {
      if (!connections.value.includes(previous)) return releaseProfile({ id })
      stopTasks(previous)
      if (!previous.expired && previous.id !== id) releaseProfile({ id: previous.id })
      Object.assign(previous, {
        id,
        expired: false,
        allowImport,
        allowEdit,
        profile,
      })
      updateSchema(previous, schema)
      for (const item of previous.tabs) {
        item.error = ''
        item.result = null
        item.layout = {
          ...newLayout(),
          pageSize: item.layout.pageSize,
        }
        item.lastColumns = null
        item.lastSQL = ''
        item.plan = null
        item.pane = 'result'
      }
      notify('已重新连接。请手动运行查询。')
      return
    }
    const table = schema.find((t) => t.name === 'orders') || schema[0]
    const demo = engine === 'demo'
    const first = demo
      ? orderExample
        ? tab('订单核对', exampleSQL, table)
        : tab('订单明细', orders, table)
      : tab('查询 ' + ++sequence, table ? sampleSQL(engine, table) : '', table)
    const sales = tab(
      '商品销量',
      products,
      schema.find((t) => t.name === 'product_sales'),
    )
    const base = name
    let count = 1
    while (connections.value.some((c) => c.name === name)) name = base + ' (' + ++count + ')'
    connections.value.push({
      id,
      name,
      engine,
      schema,
      profile,
      allowImport,
      allowEdit,
      tabs: demo ? [first, sales] : [first],
      active: first.id,
      history: [],
      star: demo
        ? [
            {
              title: '每日销售额',
              sql: revenue,
            },
          ]
        : [],
    })
    // A slow automatic demo load should not steal focus from a user connection.
    if (demo && connection.value) return
    const next = connections.value.at(-1)
    if (demo) {
      // Preserve the drawer and any search entered while the demo was loading.
      connection.value = next
      openTable.value = active.value?.table ? tableId(active.value.table) : ''
      run(false)
    } else {
      select(next)
      closeSidebar()
      notify('已连接 ' + name)
    }
  }
  async function initDemo() {
    loadingError.value = ''
    try {
      const data = await openProfile({ engine: 'demo' })
      connected({
        ...data,
        engine: 'demo',
        name: 'moyuan_store',
      })
    } catch (error) {
      loadingError.value = error.message
    }
  }
  function keyShortcut(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      !(event.ctrlKey || event.metaKey) ||
      !active.value ||
      document.querySelector('dialog[open], .overlay')
    )
      return
    const key = event.key.toLowerCase()
    if (key === 's') scripts.value.saveFile()
    else if (key === 'o') scripts.value.openFile()
    else return
    event.preventDefault()
  }
  function beforeUnload(event: BeforeUnloadEvent) {
    if (!connections.value.some((source) => source.tabs.some(dirty))) return
    event.preventDefault()
    event.returnValue = true
  }
  deskUI.mountEffect(() => {
    if (managed) dialog.value.open()
    else initDemo()
    compact.addEventListener('change', adaptWrap)
    window.addEventListener('keydown', keyShortcut)
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener('pagehide', leavePage)
  })
  deskUI.cleanupEffect(() => {
    compact.removeEventListener('change', adaptWrap)
    window.removeEventListener('keydown', keyShortcut)
    window.removeEventListener('beforeunload', beforeUnload)
    window.removeEventListener('pagehide', leavePage)
    connections.value.forEach(stopTasks)
  })
  async function disconnect(source: Connection) {
    if (source.closing) return
    source.closing = true
    stopTasks(source)
    try {
      await api('/api/disconnect', {
        id: source.id,
      })
    } catch (e) {
      if (e.status !== 410) return notify(e.message, 'error')
    } finally {
      source.closing = false
    }
    connections.value = connections.value.filter((c) => c !== source)
    if (connection.value === source) select(connections.value[0])
    if (!connection.value && !managed) initDemo()
  }
  async function reconnect(source: Connection) {
    if (source.engine !== 'demo') return dialog.value.open(source)
    if (source.refresh) return
    const task = new AbortController()
    source.refresh = task
    try {
      const data = await openProfile({ engine: 'demo' }, task.signal)
      if (!task.signal.aborted) connected(data, source)
    } catch (e) {
      if (!task.signal.aborted) notify(e.message, 'error')
    } finally {
      source.refresh = null
    }
  }
  async function refresh(imported?: {table: string; count: number}) {
    const source = connection.value
    if (!source || source.refresh || source.closing) return
    if (source.expired) return reconnect(source)
    const task = new AbortController()
    source.refresh = task
    try {
      const data = await api(
        '/api/schema',
        {
          id: source.id,
        },
        {
          signal: task.signal,
        },
      )
      if (task.signal.aborted) return
      updateSchema(source, data.schema)
      if (imported) {
        const table = source.schema.find(t => t.name === imported.table)
        if (table && connection.value === source) preview(table)
        notify('已新建 ' + imported.table + ' 并导入 ' + imported.count + ' 行')
      } else notify('已刷新 ' + source.name + ' 的结构')
    } catch (e) {
      if (task.signal.aborted) return
      if (e.status === 410) source.expired = true
      notify(imported ? '导入已成功，但未能刷新结构。请手动刷新并核对新表。' : e.message, 'error')
    } finally {
      source.refresh = null
    }
  }
  function add(title = '查询 ' + ++sequence, sql = '', table = null, duplicate = false) {
    const item = tab(title, sql, table)
    if (duplicate) item.original = ''
    tabs.value.push(item)
    pick(tabs.value.at(-1), true)
    maximized.value = ''
  }
  function close(item: QueryTab) {
    const i = tabs.value.indexOf(item)
    if (i < 0) return
    item.controller?.abort()
    tabs.value.splice(i, 1)
    if (tabs.value.length === 0) add()
    else if (connection.value.active === item.id) pick(tabs.value[Math.max(i - 1, 0)])
  }
  function preview(table: SchemaTable) {
    if (connection.value.expired) return reconnect(connection.value)
    const stmt = sampleSQL(connection.value.engine, table)
    const found = tabs.value.find((t) => t.sql === stmt)
    if (found) {
      found.table = table
      pick(found)
    } else add(table.name, stmt, table)
    openTable.value = tableId(table)
    maximized.value = ''
    if (!active.value.busy) run(false)
  }
  function save() {
    const list = connection.value.star
    if (saved.value) {
      list.splice(list.indexOf(saved.value), 1)
      return notify('已取消收藏')
    }
    list.unshift({
      title: active.value.title,
      sql: active.value.sql,
    })
    notify('已收藏到当前会话')
  }
  function queryTable(source: Connection, sql: string) {
    // Only associate a schema when the executed text matches a known query.
    // A file name, alias or previous result cannot identify an arbitrary JOIN.
    const text = sql.trim()
    const demoName =
      source.engine === 'demo' &&
      (text === orders || text === exampleSQL
        ? 'orders'
        : text === products
          ? 'product_sales'
          : text === revenue
            ? 'daily_sales'
            : null)
    return source.schema.find((table) =>
      demoName ? table.name === demoName : sampleSQL(source.engine, table) === text,
    )
  }
  async function run(useSelection = true) {
    const item = active.value
    const source = connection.value
    if (!item || item.busy || source.closing) return
    if (source.expired) return reconnect(source)
    const selected = useSelection ? editor.value?.selection() : null
    const sql = selected ?? item.sql
    if (!sql.trim()) return notify('请输入或选中一条查询语句。', 'info')
    const task = new AbortController()
    const sourceId = source.id
    item.editorAtRun = item.sql
    item.table = queryTable(source, sql)
    item.busy = true
    item.error = ''
    item.result = null
    item.pane = 'result'
    maximized.value = ''
    item.controller = task
    try {
      const data = await api(
        '/api/query',
        {
          id: sourceId,
          sql,
        },
        {
          signal: task.signal,
        },
      )
      if (sourceId !== source.id) return
      if (task.signal.aborted) {
        item.error = '查询已停止'
        return
      }
      item.layout = layoutForRun(item.lastColumns, data.columns, item.layout, item.lastSQL === sql)
      item.lastSQL = sql
      item.lastColumns = data.columns
      // Query results are replaced as a whole. Keep up to 500 × 128
      // read-only values out of the per-cell observable graph.
      item.result = observable.object(data, {}, { deep: false })
      source.history.unshift({
        title: item.title,
        sql,
        time: new Date().toLocaleTimeString('zh-CN'),
      })
      if (source.history.length > 50) source.history.pop()
    } catch (e) {
      if (sourceId !== source.id) return
      if (!task.signal.aborted && e.status === 410) source.expired = true
      item.error = task.signal.aborted ? '查询已停止' : e.message
    } finally {
      item.busy = false
      item.controller = null
    }
  }
  async function explain() {
    const item = active.value
    const source = connection.value
    if (!item || item.busy || source.closing || source.expired) return
    const sql = editor.value?.selection() ?? item.sql
    if (!sql.trim()) return notify('请输入或选中一条查询语句。', 'info')
    const task = new AbortController()
    const id = source.id
    item.plan = {
      at: item.sql,
      sql,
      error: '',
      data: null,
      search: '',
      selected: 0,
      collapsed: new Set(),
    }
    item.pane = 'plan'
    item.busy = true
    item.planning = true
    item.controller = task
    if (maximized.value === 'editor') maximized.value = ''
    try {
      const data = await api(
        '/api/plan',
        {
          id,
          sql,
        },
        {
          signal: task.signal,
        },
      )
      if (source.id !== id) return
      if (task.signal.aborted) item.plan.error = '分析已停止'
      else item.plan.data = data
    } catch (e) {
      if (source.id !== id) return
      if (!task.signal.aborted && e.status === 410) source.expired = true
      item.plan.error = task.signal.aborted ? '分析已停止' : e.message
    } finally {
      item.busy = false
      item.planning = false
      item.controller = null
    }
  }
  function togglePane(pane: string) {
    maximized.value = maximized.value === pane ? '' : pane
    split.value.scrollTop = 0
  }
  function adjustSplit(event: React.KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
    event.preventDefault()
    editorHeight.value =
      event.key === 'Enter'
        ? null
        : Math.max(18, Math.min(70, (editorHeight.value ?? 35) + (event.key === 'ArrowUp' ? -5 : 5)))
  }
  function resize(event: React.PointerEvent) {
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId)
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const bounds = split.value.getBoundingClientRect()
    editorHeight.value = Math.round(
      Math.max(
        18,
        Math.min(70, (100 * (event.clientY - bounds.top + split.value.scrollTop)) / bounds.height),
      ),
    )
  }
  return () => (
    <>
      <Shell
        {...deskUI.attributeProps($input)}
        readComparison={readComparison}
        panel={panel.value}
        onUpdatePanel={($value: string) => {
          panel.value = $value
        }}
        nav={nav}
        actions={actions.value}
        openTabs={switchTabs.value}
        tools={
          <>
            <span className="db-readonly optional">
              <ShieldCheck size={15} />
              {connection.value?.allowImport || connection.value?.allowEdit ? ' SQL 只读' : ' 只读模式'}
            </span>
            {import.meta.env.MODE !== 'classroom' && connection.value?.allowEdit && (
              <React.Suspense fallback={null}>
                <EditData
                  key={connection.value.id}
                  id={connection.value.id}
                  path={connection.value.profile.path}
                  tables={connection.value.schema.filter(t => t.kind === 'table' && t.columns.filter(c => c.pk).length === 1).map(t => t.name)}
                  preferred={active.value?.table?.name}
                  disabled={!!connection.value.refresh || connection.value.closing || connection.value.expired}
                  onCommitted={({table, count}) => {
                    const changed = connection.value.schema.find(t => t.name === table)
                    if (changed) preview(changed)
                    notify(table + ' 已提交 ' + count + ' 项变更，其他查询结果请按需重新运行。')
                  }}
                />
              </React.Suspense>
            )}
            {import.meta.env.MODE !== 'classroom' && connection.value?.allowImport && (
              <React.Suspense fallback={null}>
                <ImportCSV
                  key={connection.value.id}
                  id={connection.value.id}
                  path={connection.value.profile.path}
                  disabled={!!connection.value.refresh || connection.value.closing || connection.value.expired}
                  onImported={refresh}
                />
              </React.Suspense>
            )}
            <button
              title="表关系图"
              aria-label="表关系图"
              disabled={!connection.value}
              className="btn db-erd"
              onClick={() => {
                explore()
              }}
            >
              <Waypoints size={16} />
              <span>{'关系图'}</span>
            </button>
            <button
              className="btn primary"
              onClick={() => {
                dialog.value.open()
              }}
            >
              <Plus size={16} />
              {'新建连接'}
            </button>
          </>
        }
        sidebar={
          <>
            <div className="side-head">
              {deskUI.text(panel.value === 'database' ? '数据库导航' : label.value)}{' '}
              {panel.value === 'database' ? (
                <button
                  title="刷新结构"
                  disabled={!connection.value || !!connection.value.refresh}
                  className="icon-btn"
                  onClick={() => {
                    refresh()
                  }}
                >
                  <RefreshCw
                    size={15}
                    className={deskUI.classes({
                      'db-spin': connection.value?.refresh,
                    })}
                  />
                </button>
              ) : panel.value === 'history' && connection.value ? (
                <button
                  title="清空历史"
                  className="icon-btn"
                  onClick={() => {
                    connection.value.history = []
                  }}
                >
                  <Trash2 size={15} />
                </button>
              ) : null}
            </div>
            <label className="side-search">
              <Search size={15} />
              <input
                value={search.value ?? ''}
                type="search"
                placeholder={panel.value === 'database' ? '搜索表、视图或字段' : '搜索查询'}
                onChange={($event) => {
                  search.value = $event.target.value
                }}
              />
            </label>
            {panel.value === 'database' ? (
              <div className="tree db-tree">
                {deskUI.entries(connections.value).map(([source], $index0) => (
                  <div key={source.id}>
                    <div className="db-flex db-source">
                      <button
                        aria-expanded={connection.value === source}
                        className="tree-row"
                        onClick={() => {
                          select(source)
                        }}
                      >
                        <deskUI.Dynamic
                          as={connection.value === source ? ChevronDown : ChevronRight}
                          size={14}
                        />
                        <Database size={16} color="var(--accent)" />
                        <strong title={sourceTitle(source)} className="truncate">
                          {deskUI.text(source.name)}
                        </strong>
                        <small>{deskUI.text(source.expired ? '已过期' : engines[source.engine])}</small>
                      </button>
                      {source.engine !== 'demo' ? (
                        <button
                          title="断开连接并清空本连接的查询记录"
                          className="icon-btn"
                          onClick={() => {
                            scripts.value.disconnect(source)
                          }}
                        >
                          <Unplug size={14} />
                        </button>
                      ) : null}
                    </div>
                    {connection.value === source ? (
                      <div className="db-groups">
                        {deskUI.entries(groups.value).map(([group], $index1) => (
                          <div key={group.id}>
                            <button
                              aria-expanded={!collapsed.value[group.id]}
                              className="tree-row db-folder"
                              onClick={() => {
                                collapsed.value[group.id] = !collapsed.value[group.id]
                              }}
                            >
                              <deskUI.Dynamic
                                as={collapsed.value[group.id] ? ChevronRight : ChevronDown}
                                size={14}
                              />
                              <deskUI.Dynamic
                                as={collapsed.value[group.id] ? Folder : FolderOpen}
                                size={16}
                                color="#cf8e2e"
                              />{' '}
                              {deskUI.text(group.label)}
                              <small>{deskUI.text(group.items.length)}</small>
                            </button>
                            {!collapsed.value[group.id] ? (
                              <React.Fragment>
                                {deskUI.entries(group.items).map(([table], $index2) => (
                                  <div key={tableId(table)}>
                                    <div
                                      className={deskUI.classes('db-table-row', {
                                        on:
                                          active.value.table &&
                                          tableId(table) === tableId(active.value.table),
                                      })}
                                    >
                                      <button
                                        aria-expanded={openTable.value === tableId(table)}
                                        title={'查看字段 · ' + key(table)}
                                        className="icon-btn"
                                        onClick={() => {
                                          openTable.value =
                                            openTable.value === tableId(table) ? '' : tableId(table)
                                        }}
                                      >
                                        <deskUI.Dynamic
                                          as={openTable.value === tableId(table) ? ChevronDown : ChevronRight}
                                          size={14}
                                        />
                                      </button>
                                      <button
                                        title="查询前 100 行"
                                        className="tree-row"
                                        onClick={() => {
                                          preview(table)
                                        }}
                                      >
                                        <deskUI.Dynamic
                                          as={group.icon}
                                          size={15}
                                          color={group.id === 'view' ? '#9674d7' : 'var(--blue)'}
                                        />
                                        <span title={key(table)} className="truncate">
                                          {deskUI.text(key(table))}
                                        </span>
                                      </button>
                                      {group.id === 'table' ? (
                                        <button
                                          title={'查看关系图 · ' + key(table)}
                                          className="icon-btn db-table-graph"
                                          onClick={() => {
                                            explore(table)
                                          }}
                                        >
                                          <Waypoints size={14} />
                                        </button>
                                      ) : null}
                                    </div>
                                    {openTable.value === tableId(table) ? (
                                      <div className="db-fields">
                                        {deskUI.entries(table.columns).map(([c], $index3) => (
                                          <div
                                            key={c.name}
                                            title={c.name + ' · ' + c.type}
                                            className="db-field"
                                          >
                                            <deskUI.Dynamic
                                              as={c.pk ? KeyRound : fieldIcon(c.type)}
                                              size={13}
                                              color={c.pk ? '#c98118' : 'var(--faint)'}
                                            />
                                            <span className="truncate">{deskUI.text(c.name)}</span>
                                            <small className="truncate">{deskUI.text(c.type)}</small>
                                          </div>
                                        ))}
                                      </div>
                                    ) : null}
                                  </div>
                                ))}
                              </React.Fragment>
                            ) : null}
                          </div>
                        ))}
                        {groups.value.every((g) => !g.items.length) ? (
                          <div className="db-empty">{'没有匹配的表或视图'}</div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="tree db-snippets">
                {deskUI.entries(snippets.value).map(([item, i], $index4) => (
                  <button
                    key={i}
                    className="tree-row"
                    onClick={() => {
                      add(item.title, item.sql)
                    }}
                  >
                    <deskUI.Dynamic as={panel.value === 'star' ? Star : History} size={14} />
                    <strong className="truncate">{deskUI.text(item.title)}</strong>
                    {item.time ? <small>{deskUI.text(item.time)}</small> : null}
                    <span className="mono truncate">{deskUI.text(item.sql.replace(/^--[^\n]*\n/, ''))}</span>
                  </button>
                ))}
                {!snippets.value.length ? (
                  <p className="db-empty">
                    {'暂无'}
                    {deskUI.text(label.value)}
                  </p>
                ) : null}
              </div>
            )}
          </>
        }
        status={
          <>
            {connection.value ? (
              <React.Fragment>
                <span
                  className={deskUI.classes('dot', {
                    'db-unsaved': connection.value.expired,
                  })}
                />
                {deskUI.text(engines[connection.value.engine])}
                {' · '}
                {deskUI.text(connection.value.engine === 'demo' ? '本地示例' : connection.value.name)}{' '}
                <span className="db-position optional">
                  <TextCursorInput size={12} />
                  {'行 '}
                  {deskUI.text(line.value)}
                  {'，列 '}
                  {deskUI.text(column.value)}
                </span>
                <span className="optional">{'UTF-8'}</span>
              </React.Fragment>
            ) : null}
          </>
        }
        help={
          <>
            <p>
              {'在编辑器中按 '}
              <kbd>{'Ctrl / ⌘ + Enter'}</kbd>
              {' 运行选区或整条查询。只允许一条 SELECT 或 WITH 查询。'}
            </p>
            <p>
              {'按 '}
              <kbd>{'Ctrl / ⌘ + Shift + Enter'}</kbd>
              {' 查看选区或整条查询的执行计划。计划独立显示，保留之前的查询结果。'}
            </p>
            <p>
              {'点击「关系图」浏览当前表的外键和索引。点击关联表标题可跳转，生成的 JOIN 草稿需手动运行。'}
            </p>
            <p>
              {
                '点击表名预览前 100 行，展开箭头查看字段。双击结果单元格可查看和复制值，拖动中间分隔线可调整编辑器高度。窗口较矮时可上下滚动分栏或使用「最大化结果」。'
              }
            </p>
            <p>
              {'使用 '}
              <kbd>{'Ctrl / ⌘ + O'}</kbd>
              {' 打开 SQL 文件，'}
              <kbd>{'Ctrl / ⌘ + S'}</kbd>
              {' 下载脚本。双击页签可重命名或复制。'}
            </p>
            <p>{'点击行号查看整行。方向键可移动当前单元格。拖动列分界线调整宽度，双击适应内容。'}</p>
            <p>
              {
                '查询和收藏仅保留在当前页面。连接空闲 15 分钟后过期，可在编辑器上方重新连接，SQL 不会自动执行。'
              }
            </p>
          </>
        }
      >
        {connection.value ? (
          <React.Fragment>
            <div className="db-tabline">
              <div ref={deskUI.attach(tabbar)} className="tabbar">
                {deskUI.entries(tabs.value).map(([item], $index5) => (
                  <div
                    key={item.id}
                    className={deskUI.classes('tab db-tab', {
                      active: item === active.value,
                    })}
                  >
                    <button
                      title={item.title + ' · 双击重命名'}
                      onClick={() => {
                        pick(item)
                      }}
                      onDoubleClick={() => {
                        scripts.value.manage(item)
                      }}
                    >
                      <FileCode2 size={15} color="var(--accent)" />
                      <span className="truncate">
                        {deskUI.text(item.title)}
                        {'.sql'}
                      </span>
                    </button>
                    {dirty(item) ? <span title="未下载的修改" className="db-unsaved" /> : null}
                    <button
                      title={'关闭 ' + item.title}
                      className="icon-btn"
                      onClick={() => {
                        scripts.value.closeTab(item)
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                title="新建查询"
                className="icon-btn db-plus"
                onClick={() => {
                  add()
                }}
              >
                <Plus size={17} />
              </button>
              <Scripts
                ref={deskUI.attach(scripts)}
                source={connection.value}
                item={active.value}
                onAdd={add}
                onClose={close}
                onDisconnect={disconnect}
              />
            </div>
            {connection.value.expired ? (
              <div role="alert" className="db-flex db-expired">
                <CircleAlert size={16} />
                {'连接已过期，SQL 已保留。'}
                <span className="spacer" />
                <button
                  disabled={!!connection.value.refresh}
                  className="btn sm"
                  onClick={() => {
                    reconnect(connection.value)
                  }}
                >
                  {'重新连接'}
                </button>
              </div>
            ) : null}
            <div className="db-toolbar">
              {active.value.busy ? (
                <button
                  className="btn sm db-stop"
                  onClick={() => {
                    active.value.controller.abort()
                  }}
                >
                  <Square size={12} fill="currentColor" />
                  {'停止'}
                </button>
              ) : (
                <button
                  disabled={connection.value.expired || connection.value.closing}
                  title={'运行所选 SQL 或整个查询 (Ctrl / ⌘ + Enter)'}
                  className="btn primary sm db-go"
                  onClick={() => {
                    run()
                  }}
                >
                  <Play size={13} fill="currentColor" />
                  {'运行'}
                  <span className="db-key">{deskUI.text(runHint)}</span>
                </button>
              )}
              <button
                title={'查看执行计划 (Ctrl / ⌘ + Shift + Enter)'}
                aria-label="查看执行计划"
                disabled={active.value.busy || connection.value.expired || connection.value.closing}
                className="btn ghost sm db-explain"
                onClick={() => {
                  explain()
                }}
              >
                <ListTree size={15} />
                <span>{'执行计划'}</span>
              </button>
              <button
                title="格式化 SQL"
                className="btn ghost sm"
                onClick={() => {
                  editor.value?.prettify()
                }}
              >
                <WandSparkles size={15} />
                <span>{'格式化'}</span>
              </button>
              <button
                disabled={!active.value.sql.trim()}
                title={saved.value ? '取消收藏' : '收藏查询'}
                className="btn ghost sm"
                onClick={() => {
                  save()
                }}
              >
                <Star size={15} fill={saved.value ? 'var(--orange)' : 'none'} />
                <span>{deskUI.text(saved.value ? '已收藏' : '收藏')}</span>
              </button>
              <i />
              <label title={sourceTitle(connection.value)} className="db-switch">
                <Database size={14} />
                <span className="truncate">{deskUI.text(connection.value.name)}</span>
                <ChevronDown size={13} />
                <select
                  aria-label="切换数据库"
                  value={connection.value.id}
                  onChange={($event) => {
                    select(connections.value.find((c) => c.id === $event.target.value))
                  }}
                >
                  {deskUI.entries(connections.value).map(([c], $index6) => (
                    <option key={c.id} value={c.id}>
                      {deskUI.text(sourceTitle(c))}
                      {' · '}
                      {deskUI.text(engines[c.engine])}
                    </option>
                  ))}
                </select>
              </label>
              <span className="spacer" />
              <button
                title="自动换行"
                aria-pressed={wrapping.value}
                className={deskUI.classes('icon-btn', {
                  'db-on': wrapping.value,
                })}
                onClick={() => {
                  toggleWrap()
                }}
              >
                <WrapText size={16} />
              </button>
              <button
                title={maximized.value === 'editor' ? '恢复分栏' : '最大化编辑器'}
                aria-pressed={maximized.value === 'editor'}
                className="icon-btn"
                onClick={() => {
                  togglePane('editor')
                }}
              >
                <deskUI.Dynamic as={maximized.value === 'editor' ? Minimize2 : Maximize2} size={15} />
              </button>
              <button
                title={maximized.value === 'result' ? '恢复分栏' : '最大化结果'}
                aria-pressed={maximized.value === 'result'}
                className="icon-btn"
                onClick={() => {
                  togglePane('result')
                }}
              >
                <deskUI.Dynamic
                  as={maximized.value === 'result' ? PanelBottomClose : PanelBottomOpen}
                  size={15}
                />
              </button>
            </div>
            <div ref={deskUI.attach(split)} className="db-split">
              <div
                className="db-code-area"
                style={deskUI.styles(maximized.value !== 'result' ? {} : { display: 'none' }, {
                  height:
                    maximized.value === 'editor'
                      ? '100%'
                      : editorHeight.value
                        ? editorHeight.value + '%'
                        : undefined,
                })}
              >
                <Editor
                  ref={deskUI.attach(editor)}
                  key={active.value.id}
                  modelValue={active.value.sql}
                  onUpdateModelValue={($value: string) => {
                    active.value.sql = $value
                  }}
                  tab={active.value}
                  wrap={wrapping.value}
                  engine={connection.value.engine}
                  schema={connection.value.schema}
                  onPlan={explain}
                  onPosition={position}
                  onRun={() => {
                    run()
                  }}
                />
              </div>
              <div
                role="separator"
                aria-label="调整编辑器高度"
                tabIndex={0}
                aria-valuenow={editorHeight.value ?? 35}
                aria-valuemin={18}
                aria-valuemax={70}
                className="db-grip"
                style={deskUI.styles(!maximized.value ? {} : { display: 'none' })}
                onKeyDown={adjustSplit}
                onPointerDown={resize}
                onPointerMove={resize}
                onDoubleClick={() => {
                  editorHeight.value = null
                }}
              />
              <div
                className="db-result-area"
                style={deskUI.styles(maximized.value !== 'editor' ? {} : { display: 'none' })}
              >
                <Grid
                  ref={deskUI.attach(resultGrid)}
                  key={active.value.id}
                  tab={active.value}
                  engine={connection.value.engine}
                  demo={connection.value.engine === 'demo'}
                />
              </div>
            </div>
          </React.Fragment>
        ) : (
          <div className="db-placeholder">
            {managed ? (
              <button className="btn primary" onClick={() => dialog.value.open()}>连接数据库</button>
            ) : deskUI.text(loadingError.value || '准备本地示例…')}{' '}
            {loadingError.value ? (
              <button
                className="btn"
                onClick={() => {
                  initDemo()
                }}
              >
                {'重新连接'}
              </button>
            ) : null}
          </div>
        )}
      </Shell>
      <Relations
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(relations)}
        source={connection.value}
        onDraft={addDraft}
      />
      <Connect {...deskUI.attributeProps($input)} ref={deskUI.attach(dialog)} onConnected={connected} />
    </>
  )
})
