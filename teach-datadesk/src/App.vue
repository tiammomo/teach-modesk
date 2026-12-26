<script setup>
import { ref, computed, watch, onMounted, nextTick, onBeforeUnmount, defineAsyncComponent } from 'vue'
import {
  Database, Waypoints, ChartNoAxesColumn, ListTree, History, Star, Plus, Search, RefreshCw, FolderOpen, Folder, Table2, PanelsTopLeft, KeyRound,
  ChevronDown, ChevronRight, Unplug, FileCode2, Play, Square, X, WandSparkles, ShieldCheck,
  Maximize2, Minimize2, PanelBottomOpen, PanelBottomClose, TextCursorInput, Hash, Type, CalendarClock, Trash2, FileInput, Save, WrapText, CopyPlus, PencilLine, CircleAlert,
} from '@lucide/vue'
import Shell from './Shell.vue'
import { orderExample, api, notify, closeSidebar } from './client'

import Grid from './dbGrid.vue'
import Relations from './dbRelations.vue'
import { tableId, tableLabel as key } from './dbRelations'
import Connect from './dbConnect.vue'
import Scripts from './dbScripts.vue'
import { layoutForRun, newLayout } from './dbLayout'
import { engines, orders, products, revenue, sampleSQL, tab, dirty } from './db'
import './db.css'

const Editor=defineAsyncComponent(() => import('./dbEditor.vue'))
const runHint=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ ↵':'Ctrl ↵'
const nav = [
  {id:'database',label:'连接',icon:Database},
  {id:'star',label:'收藏',icon:Star},
  {id:'history',label:'历史',icon:History},
]
const panel = ref('database')
const search = ref('')
const openTable = ref('')
const collapsed = ref({table:false, view:false})
const connections = ref([])
const connection = ref()
const tabs = computed(() => connection.value?.tabs || [])
const active = computed(() => tabs.value.find(item => item.id===connection.value.active))
const editor = ref()
const resultGrid = ref()
function readComparison() {
  const item=active.value
  if (item?.result && item.pane==='result' && maximized.value!=='editor' && resultGrid.value) return resultGrid.value.readComparison()
  if (!item?.sql.trim()) throw new Error('请先输入 SQL 或打开查询结果。')
  return {text:item.sql,label:'SQL 脚本'}
}
const dialog = ref()
const relations = ref()
function explore(table=active.value?.table) {
  if (connection.value) relations.value.open(table)
}
function addDraft(title,sql) {
  add(title,sql,null,true)
}
const line = ref(1)
const column = ref(1)
const editorHeight = ref(null)
const maximized = ref('')
const split = ref()
const loadingError = ref('')
const tabbar = ref()
const scripts=ref()
const compact=window.matchMedia('(max-width: 600px)')
const wrapping=ref(compact.matches)
let manualWrap=false
function adaptWrap() {
  if (!manualWrap) wrapping.value=compact.matches
}
function toggleWrap() {
  manualWrap=true
  wrapping.value=!wrapping.value
}
const switchTabs=computed(() => tabs.value.map(item => ({
  id:item.id, label:item.title+'.sql', active:item===active.value, run:() => pick(item, true),
})))
const actions=computed(() => [
  {id:'connect',label:'新建数据库连接',icon:Database,run:() => dialog.value.open()},
  ...(active.value ? [
    {id:'relations',label:'打开表关系图',alias:'ERD 外键 结构 索引 JOIN',icon:Waypoints,run:()=>explore()},
    {id:'query',label:'新建 SQL 查询',alias:'新建查询',icon:Plus,run:() => add()},
    {id:'copy',label:'复制当前查询页签',icon:CopyPlus,run:() => scripts.value.duplicate()},
    {id:'rename',label:'重命名查询',icon:PencilLine,run:() => scripts.value.manage()},
    {id:'file',label:'打开 SQL 文件',icon:FileInput,run:() => scripts.value.openFile()},
    {id:'download',label:'下载 SQL 文件',icon:Save,run:() => scripts.value.saveFile()},
    {id:'format',label:'格式化 SQL',icon:WandSparkles,run:() => editor.value?.prettify()},
    ...(!active.value.busy && !connection.value.expired && !connection.value.closing ? [
      {id:'plan',label:'查看执行计划',alias:'EXPLAIN',icon:ListTree,run:explain},
    ] : []),
    ...(active.value.pane==='result' && maximized.value!=='editor' && active.value.result?.rows.length ? [
      {id:'summary',label:'列统计',alias:'值分布',icon:ChartNoAxesColumn,run:() => resultGrid.value?.showSummary()},
    ] : []),
    {id:'wrap',label:'切换自动换行',icon:WrapText,run:toggleWrap},
  ] : []),
])
let sequence = 0

const groups = computed(() => {
  const term = search.value.toLowerCase()
  const list = connection.value?.schema.filter(table =>
    key(table).toLowerCase().includes(term) || table.columns.some(c => c.name.toLowerCase().includes(term))) || []
  return [
    {id:'table',label:'表',icon:Table2,items:list.filter(t => t.kind==='table')},
    {id:'view',label:'视图',icon:PanelsTopLeft,items:list.filter(t => t.kind==='view')},
  ]
})
const snippets = computed(() => {
  const list = connection.value?.[panel.value] || []
  const term = search.value.toLowerCase()
  return list.filter(item => (item.sql+item.title).toLowerCase().includes(term))
})
const saved = computed(() => connection.value?.star.find(item => item.sql === active.value?.sql))
const label = computed(() => nav.find(item => item.id===panel.value).label)

watch(panel, () => {search.value=''})
watch(active, () => {
  line.value=1
  column.value=1
  nextTick(() => tabbar.value?.querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'}))
})
function position(row,col) {
  line.value=row
  column.value=col
}
function fieldIcon(type) {
  if (/(int|float|real|dec|num|double)/i.test(type)) return Hash
  if (/(time|date)/i.test(type)) return CalendarClock
  return Type
}
function select(source) {
  connection.value=source
  openTable.value=active.value?.table ? tableId(active.value.table) : ''
  search.value=''
  collapsed.value={table:false,view:false}
  panel.value='database'
  maximized.value=''
}
function pick(item, focusEditor=false) {
  if (!tabs.value.includes(item)) return
  if (maximized.value==='result' && (focusEditor || item.id!==connection.value.active)) maximized.value=''
  connection.value.active=item.id
  closeSidebar()
  // The keyed CodeMirror instance has been replaced. Restore keyboard
  // continuity without stealing focus on pointer-driven tab changes.
  if (focusEditor) nextTick(() => {
    if (active.value?.id!==item.id) return
    if (split.value) split.value.scrollTop=0
    editor.value?.focus()
  })
}
function updateSchema(source,schema) {
  source.schema=schema
  for (const item of source.tabs) {
    item.table=schema.find(t => item.table && tableId(t)===tableId(item.table))
    if (!item.table && item.pane==='fields') item.pane='result'
  }
}
function stopTasks(source) {
  source.refresh?.abort()
  for (const item of source.tabs) item.controller?.abort()
}
function sourceTitle(source) {
  const profile=source.profile
  if (!profile) return source.name
  const endpoint=source.engine==='sqlite'?profile.path:profile.host+':'+profile.port
  return source.name+' · '+endpoint
}
const exampleSQL = `SELECT o.order_no, c.name AS customer, c.city,
       o.amount, o.status, o.created_at
FROM orders AS o
JOIN customers AS c ON c.id = o.customer_id
WHERE o.order_no = 'MO20261208108';`
function connected({id,schema,engine,name,profile},previous) {
  if (previous) {
    if (!connections.value.includes(previous)) return
    stopTasks(previous)
    Object.assign(previous,{id,expired:false,profile})
    updateSchema(previous,schema)
    for (const item of previous.tabs) {
      item.error=''
      item.result=null
      item.layout={...newLayout(),pageSize:item.layout.pageSize}
      item.lastColumns=null
      item.lastSQL=''
      item.plan=null
      item.pane='result'
    }
    notify('已重新连接。请手动运行查询。')
    return
  }
  const table = schema.find(t => t.name==='orders') || schema[0]
  const demo = engine==='demo'
  const first = demo
    ? orderExample ? tab('订单核对', exampleSQL, table) : tab('订单明细', orders, table)
    : tab('查询 '+(++sequence),table ? sampleSQL(engine,table) : '',table)
  const sales = tab('商品销量', products, schema.find(t => t.name==='product_sales'))
  const base=name
  let count=1
  while (connections.value.some(c => c.name===name)) name=base+' ('+(++count)+')'
  connections.value.push({
    id,name,engine,schema,profile,tabs:demo?[first,sales]:[first],active:first.id,
    history:[],star:demo?[{title:'每日销售额',sql:revenue}]:[],
  })
  // A slow automatic demo load should not steal focus from a user connection.
  if (demo && connection.value) return
  const next=connections.value.at(-1)
  if (demo) {
    // Preserve the drawer and any search entered while the demo was loading.
    connection.value=next
    openTable.value=active.value?.table ? tableId(active.value.table) : ''
    run(false)
  } else {
    select(next)
    closeSidebar()
    notify('已连接 '+name)
  }
}
async function initDemo() {
  loadingError.value=''
  try {
    const data = await api('/api/connect',{engine:'demo'})
    connected({...data,engine:'demo',name:'moyuan_store'})
  } catch (error) { loadingError.value=error.message }
}
function keyShortcut(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
      !(event.ctrlKey || event.metaKey) || !active.value || document.querySelector('dialog[open], .overlay')) return
  const key=event.key.toLowerCase()
  if (key==='s') scripts.value.saveFile()
  else if (key==='o') scripts.value.openFile()
  else return
  event.preventDefault()
}
function beforeUnload(event) {
  if (!connections.value.some(source => source.tabs.some(dirty))) return
  event.preventDefault()
  event.returnValue=true
}
onMounted(() => {
  initDemo()
  compact.addEventListener('change',adaptWrap)
  window.addEventListener('keydown',keyShortcut)
  window.addEventListener('beforeunload',beforeUnload)
})
onBeforeUnmount(() => {
  compact.removeEventListener('change',adaptWrap)
  window.removeEventListener('keydown',keyShortcut)
  window.removeEventListener('beforeunload',beforeUnload)
  connections.value.forEach(stopTasks)
})

async function disconnect(source) {
  if (source.closing) return
  source.closing=true
  stopTasks(source)
  try { await api('/api/disconnect',{id:source.id}) }
  catch (e) { if (e.status!==410) return notify(e.message,'error') }
  finally { source.closing=false }
  connections.value=connections.value.filter(c => c!==source)
  if (connection.value===source) select(connections.value[0])
  if (!connection.value) initDemo()
}

async function reconnect(source) {
  if (source.engine!=='demo') return dialog.value.open(source)
  if (source.refresh) return
  const task=new AbortController()
  source.refresh=task
  try {
    const data=await api('/api/connect',{engine:'demo'},{signal:task.signal})
    if (!task.signal.aborted) connected(data,source)
  } catch (e) {
    if (!task.signal.aborted) notify(e.message,'error')
  } finally { source.refresh=null }
}
async function refresh() {
  const source=connection.value
  if (!source || source.refresh || source.closing) return
  if (source.expired) return reconnect(source)
  const task=new AbortController()
  source.refresh=task
  try {
    const data=await api('/api/schema',{id:source.id},{signal:task.signal})
    if (task.signal.aborted) return
    updateSchema(source,data.schema)
    notify('已刷新 '+source.name+' 的结构')
  } catch (e) {
    if (task.signal.aborted) return
    if (e.status===410) source.expired=true
    notify(e.message,'error')
  } finally { source.refresh=null }
}

function add(title = '查询 '+(++sequence), sql='', table=null, duplicate=false) {
  const item=tab(title,sql,table)
  if (duplicate) item.original=''
  tabs.value.push(item)
  pick(item, true)
  maximized.value=''
}
function close(item) {
  const i=tabs.value.indexOf(item)
  if (i<0) return
  item.controller?.abort()
  tabs.value.splice(i,1)
  if (tabs.value.length===0) add()
  else if (connection.value.active===item.id) pick(tabs.value[Math.max(i-1,0)])
}
function preview(table) {
  if (connection.value.expired) return reconnect(connection.value)
  const stmt=sampleSQL(connection.value.engine,table)
  const found=tabs.value.find(t => t.sql===stmt)
  if (found) {
    found.table=table
    pick(found)
  } else add(table.name,stmt,table)
  openTable.value=tableId(table)
  maximized.value=''
  if (!active.value.busy) run(false)
}
function save() {
  const list=connection.value.star
  if (saved.value) {
    list.splice(list.indexOf(saved.value),1)
    return notify('已取消收藏')
  }
  list.unshift({title:active.value.title,sql:active.value.sql})
  notify('已收藏到当前会话')
}
function queryTable(source, sql) {
  // Only associate a schema when the executed text matches a known query.
  // A file name, alias or previous result cannot identify an arbitrary JOIN.
  const text=sql.trim()
  const demoName=source.engine==='demo' && (
    (text===orders || text===exampleSQL) ? 'orders' : text===products ? 'product_sales' : text===revenue ? 'daily_sales' : null
  )
  return source.schema.find(table => demoName
    ? table.name===demoName
    : sampleSQL(source.engine,table)===text)
}
async function run(useSelection=true) {
  const item=active.value
  const source=connection.value
  if (!item || item.busy || source.closing) return
  if (source.expired) return reconnect(source)
  const selected=useSelection ? editor.value?.selection() : null
  const sql=selected ?? item.sql
  if (!sql.trim()) return notify('请输入或选中一条查询语句。','info')
  const task=new AbortController()
  const sourceId=source.id
  item.editorAtRun=item.sql
  item.table=queryTable(source,sql)
  item.busy=true
  item.error=''
  item.result=null
  item.pane='result'
  maximized.value=''
  item.controller=task
  try {
    const data=await api('/api/query',{id:sourceId,sql},{signal:task.signal})
    if (sourceId!==source.id) return
    if (task.signal.aborted) {
      item.error='查询已停止'
      return
    }
    item.layout=layoutForRun(item.lastColumns,data.columns,item.layout,item.lastSQL===sql)
    item.lastSQL=sql
    item.lastColumns=data.columns
    item.result=data
    source.history.unshift({title:item.title,sql,time:new Date().toLocaleTimeString('zh-CN')})
    if (source.history.length>50) source.history.pop()
  } catch (e) {
    if (sourceId!==source.id) return
    if (!task.signal.aborted && e.status===410) source.expired=true
    item.error=task.signal.aborted ? '查询已停止' : e.message
  } finally {item.busy=false; item.controller=null}
}
async function explain() {
  const item=active.value
  const source=connection.value
  if (!item || item.busy || source.closing || source.expired) return
  const sql=editor.value?.selection() ?? item.sql
  if (!sql.trim()) return notify('请输入或选中一条查询语句。','info')
  const task=new AbortController()
  const id=source.id
  item.plan={at:item.sql,sql,error:'',data:null,search:'',selected:0,collapsed:new Set()}
  item.pane='plan'
  item.busy=true
  item.planning=true
  item.controller=task
  if (maximized.value==='editor') maximized.value=''
  try {
    const data=await api('/api/plan',{id,sql},{signal:task.signal})
    if (source.id!==id) return
    if (task.signal.aborted) item.plan.error='分析已停止'
    else item.plan.data=data
  } catch (e) {
    if (source.id!==id) return
    if (!task.signal.aborted && e.status===410) source.expired=true
    item.plan.error=task.signal.aborted ? '分析已停止' : e.message
  } finally {
    item.busy=false
    item.planning=false
    item.controller=null
  }
}
function togglePane(pane) {
  maximized.value=maximized.value===pane ? '' : pane
  split.value.scrollTop=0
}
function adjustSplit(event) {
  if (!['ArrowDown','ArrowUp','Enter'].includes(event.key)) return
  event.preventDefault()
  editorHeight.value=event.key==='Enter'?null:Math.max(18,Math.min(70,(editorHeight.value??35)+(event.key==='ArrowUp'?-5:5)))
}
function resize(event) {
  if (event.type==='pointerdown') event.currentTarget.setPointerCapture(event.pointerId)
  else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
  const bounds=split.value.getBoundingClientRect()
  editorHeight.value=Math.round(Math.max(18,Math.min(70,100*(event.clientY-bounds.top+split.value.scrollTop)/bounds.height)))
}
</script>

<template>
  <Shell :read-comparison="readComparison" v-model:panel="panel" :nav="nav" :actions="actions" :open-tabs="switchTabs">
    <template #tools>
      <span class="db-readonly optional"><ShieldCheck :size="15"/> 只读模式</span>
      <button class="btn db-erd" title="表关系图" aria-label="表关系图" :disabled="!connection" @click="explore()"><Waypoints :size="16"/><span>关系图</span></button>
      <button class="btn primary" @click="dialog.open()"><Plus :size="16"/>新建连接</button>
    </template>
    <template #sidebar>
      <div class="side-head">
        {{ panel==='database'?'数据库导航':label }}
        <button v-if="panel==='database'" class="icon-btn" title="刷新结构" @click="refresh" :disabled="!connection || !!connection.refresh">
          <RefreshCw :size="15" :class="{'db-spin':connection?.refresh}"/>
        </button>
        <button v-else-if="panel==='history' && connection" class="icon-btn" title="清空历史" @click="connection.history=[]"><Trash2 :size="15"/></button>
      </div>
      <label class="side-search"><Search :size="15"/><input v-model="search" type="search" :placeholder="panel==='database'?'搜索表、视图或字段':'搜索查询'"/></label>
      <div v-if="panel==='database'" class="tree db-tree">
        <div v-for="source in connections" :key="source.id">
          <div class="db-flex db-source">
            <button class="tree-row" :aria-expanded="connection===source" @click="select(source)">
              <component :is="connection===source?ChevronDown:ChevronRight" :size="14"/>
              <Database :size="16" color="var(--accent)"/>
              <strong class="truncate" :title="sourceTitle(source)">{{ source.name }}</strong>
              <small>{{source.expired?'已过期':engines[source.engine]}}</small>
            </button>
            <button v-if="source.engine!=='demo'" title="断开连接并清空本连接的查询记录" class="icon-btn" @click="scripts.disconnect(source)"><Unplug :size="14"/></button>
          </div>
          <div v-if="connection===source" class="db-groups">
            <div v-for="group in groups" :key="group.id">
              <button class="tree-row db-folder" :aria-expanded="!collapsed[group.id]" @click="collapsed[group.id]=!collapsed[group.id]">
                <component :is="collapsed[group.id]?ChevronRight:ChevronDown" :size="14"/>
                <component :is="collapsed[group.id]?Folder:FolderOpen" :size="16" color="#cf8e2e"/>
                {{ group.label }}<small>{{ group.items.length }}</small>
              </button>
              <template v-if="!collapsed[group.id]">
                <div v-for="table in group.items" :key="tableId(table)">
                  <div class="db-table-row" :class="{on:active.table && tableId(table)===tableId(active.table)}">
                    <button class="icon-btn" :aria-expanded="openTable===tableId(table)" :title="'查看字段 · '+key(table)"
                      @click="openTable=openTable===tableId(table)?'':tableId(table)">
                      <component :is="openTable===tableId(table)?ChevronDown:ChevronRight" :size="14"/>
                    </button>
                    <button class="tree-row" title="查询前 100 行" @click="preview(table)">
                      <component :is="group.icon" :size="15" :color="group.id==='view'?'#9674d7':'var(--blue)'"/>
                      <span class="truncate" :title="key(table)">{{key(table)}}</span>
                    </button>
                    <button v-if="group.id==='table'" class="icon-btn db-table-graph" :title="'查看关系图 · '+key(table)" @click="explore(table)"><Waypoints :size="14"/></button>
                  </div>
                  <div v-if="openTable===tableId(table)" class="db-fields">
                    <div v-for="c in table.columns" :key="c.name" class="db-field" :title="c.name+' · '+c.type">
                      <component :is="c.pk?KeyRound:fieldIcon(c.type)" :size="13" :color="c.pk?'#c98118':'var(--faint)'"/>
                      <span class="truncate">{{ c.name }}</span><small class="truncate">{{ c.type }}</small>
                    </div>
                  </div>
                </div>
              </template>
            </div>
            <div v-if="groups.every(g => !g.items.length)" class="db-empty">没有匹配的表或视图</div>
          </div>
        </div>
      </div>
      <div v-else class="tree db-snippets">
        <button v-for="(item,i) in snippets" class="tree-row" :key="i" @click="add(item.title,item.sql)">
          <component :is="panel==='star'?Star:History" :size="14"/>
          <strong class="truncate">{{ item.title }}</strong>
          <small v-if="item.time">{{item.time}}</small>
          <span class="mono truncate">{{ item.sql.replace(/^--[^\n]*\n/,'') }}</span>
        </button>
        <p v-if="!snippets.length" class="db-empty">暂无{{label}}</p>
      </div>
    </template>
    <template v-if="connection">
      <div class="db-tabline">
        <div ref="tabbar" class="tabbar">
          <div v-for="item in tabs" :key="item.id" class="tab db-tab" :class="{active:item===active}">
            <button @click="pick(item)" @dblclick="scripts.manage(item)" :title="item.title+' · 双击重命名'"><FileCode2 :size="15" color="var(--accent)"/><span class="truncate">{{item.title}}.sql</span></button>
            <span v-if="dirty(item)" class="db-unsaved" title="未下载的修改"></span>
            <button class="icon-btn" :title="'关闭 '+item.title" @click="scripts.closeTab(item)"><X :size="13"/></button>
          </div>
        </div>
        <button class="icon-btn db-plus" title="新建查询" @click="add()"><Plus :size="17"/></button>
        <Scripts ref="scripts" :source="connection" :item="active" @add="add" @close="close" @disconnect="disconnect"/>
      </div>
      <div v-if="connection.expired" class="db-flex db-expired" role="alert">
        <CircleAlert :size="16"/>连接已过期，SQL 已保留。<span class="spacer"></span>
        <button class="btn sm" :disabled="!!connection.refresh" @click="reconnect(connection)">重新连接</button>
      </div>
      <div class="db-toolbar">
        <button v-if="active.busy" class="btn sm db-stop" @click="active.controller.abort()"><Square :size="12" fill="currentColor"/>停止</button>
        <button v-else :disabled="connection.expired || connection.closing" class="btn primary sm db-go" title="运行所选 SQL 或整个查询 (Ctrl / ⌘ + Enter)" @click="run()">
          <Play :size="13" fill="currentColor"/>运行<span class="db-key">{{runHint}}</span>
        </button>
        <button class="btn ghost sm db-explain" title="查看执行计划 (Ctrl / ⌘ + Shift + Enter)" aria-label="查看执行计划"
          :disabled="active.busy || connection.expired || connection.closing" @click="explain"><ListTree :size="15"/><span>执行计划</span></button>
        <button class="btn ghost sm" title="格式化 SQL" @click="editor?.prettify()"><WandSparkles :size="15"/><span>格式化</span></button>
        <button class="btn ghost sm" :disabled="!active.sql.trim()" :title="saved?'取消收藏':'收藏查询'" @click="save"><Star :size="15" :fill="saved?'var(--orange)':'none'"/><span>{{saved?'已收藏':'收藏'}}</span></button>
        <i></i>
        <label class="db-switch" :title="sourceTitle(connection)">
          <Database :size="14"/><span class="truncate">{{connection.name}}</span><ChevronDown :size="13"/>
          <select aria-label="切换数据库" :value="connection.id" @change="select(connections.find(c=>c.id===$event.target.value))">
            <option v-for="c in connections" :value="c.id" :key="c.id">{{sourceTitle(c)}} · {{engines[c.engine]}}</option>
          </select>
        </label>
        <span class="spacer"></span>
        <button class="icon-btn" title="自动换行" :class="{'db-on':wrapping}" :aria-pressed="wrapping" @click="toggleWrap"><WrapText :size="16"/></button>
        <button class="icon-btn" :title="maximized==='editor'?'恢复分栏':'最大化编辑器'" :aria-pressed="maximized==='editor'"
          @click="togglePane('editor')"><component :is="maximized==='editor'?Minimize2:Maximize2" :size="15"/></button>
        <button class="icon-btn" :title="maximized==='result'?'恢复分栏':'最大化结果'" :aria-pressed="maximized==='result'"
          @click="togglePane('result')"><component :is="maximized==='result'?PanelBottomClose:PanelBottomOpen" :size="15"/></button>
      </div>
      <div class="db-split" ref="split">
        <div v-show="maximized!=='result'" class="db-code-area" :style="{height:maximized==='editor'?'100%':editorHeight?editorHeight+'%':undefined}">
          <Editor ref="editor" :key="active.id" v-model="active.sql" :tab="active" :wrap="wrapping" :engine="connection.engine" :schema="connection.schema" @run="run()" @plan="explain" @position="position"/>
        </div>
        <div v-show="!maximized" class="db-grip" role="separator" aria-label="调整编辑器高度" tabindex="0" :aria-valuenow="editorHeight??35"
          aria-valuemin="18" aria-valuemax="70" @keydown="adjustSplit" @pointerdown="resize" @pointermove="resize" @dblclick="editorHeight=null"></div>
        <div v-show="maximized!=='editor'" class="db-result-area">
          <Grid ref="resultGrid" :key="active.id" :tab="active" :engine="connection.engine" :demo="connection.engine==='demo'"/>
        </div>
      </div>
    </template>
    <div v-else class="db-placeholder">{{ loadingError||'准备本地示例…' }}
      <button class="btn" v-if="loadingError" @click="initDemo">重新连接</button>
    </div>
    <template #status>
      <template v-if="connection">
        <span class="dot" :class="{'db-unsaved':connection.expired}"></span>{{ engines[connection.engine] }} · {{connection.engine==='demo'?'本地示例':connection.name}}
        <span class="db-position optional"><TextCursorInput :size="12"/>行 {{line}}，列 {{column}}</span>
        <span class="optional">UTF-8</span>
      </template>
    </template>
    <template #help>
      <p>在编辑器中按 <kbd>Ctrl / ⌘ + Enter</kbd> 运行选区或整条查询。只允许一条 SELECT 或 WITH 查询。</p>
      <p>按 <kbd>Ctrl / ⌘ + Shift + Enter</kbd> 查看选区或整条查询的执行计划。计划独立显示，保留之前的查询结果。</p>
      <p>点击「关系图」浏览当前表的外键和索引。点击关联表标题可跳转，生成的 JOIN 草稿需手动运行。</p>
      <p>点击表名预览前 100 行，展开箭头查看字段。双击结果单元格可查看和复制值，拖动中间分隔线可调整编辑器高度。窗口较矮时可上下滚动分栏或使用「最大化结果」。</p>
      <p>使用 <kbd>Ctrl / ⌘ + O</kbd> 打开 SQL 文件，<kbd>Ctrl / ⌘ + S</kbd> 下载脚本。双击页签可重命名或复制。</p>
      <p>点击行号查看整行。方向键可移动当前单元格。拖动列分界线调整宽度，双击适应内容。</p>
      <p>查询和收藏仅保留在当前页面。连接空闲 15 分钟后过期，可在编辑器上方重新连接，SQL 不会自动执行。</p>
    </template>
  </Shell>
  <Relations ref="relations" :source="connection" @draft="addDraft"/>
  <Connect ref="dialog" @connected="connected"/>
</template>
