<script setup>
import { computed, ref, watch, nextTick, onUnmounted } from 'vue'
import {
  Boxes, Box, Layers, Search, Container, ChevronDown, ChevronRight, Server, Database,
  Activity, RefreshCw, Play, Square, RotateCw, RotateCcw, CircleAlert, X, Monitor,
  Radio, Globe, Workflow, Network, ScrollText, List, Cable, Unplug, Clipboard, Maximize2, Minimize2, HardDrive, Stethoscope, ArrowLeft
} from '@lucide/vue'
import Shell from './Shell.vue'
import DockLogs from './DockLogs.vue'
import DockStats from './DockStats.vue'
import DockDiagnostic from './DockDiagnostic.vue'
import ComposeContainers from './ComposeContainers.vue'
import { issueFor, projectRows, projectServices } from './compose.mjs'
import { api, notify, closeSidebar } from './client'
import { actionsFor, groupProjects, imageMatches, reference, states, verbs } from './docker.mjs'
import { demo, simulate, demoHeartbeat } from './demo.mjs'

const nav = [
  {id:'containers',label:'容器',icon:Container},
  {id:'images',label:'镜像',icon:Layers},
  {id:'projects',label:'项目',icon:Boxes},
  {id:'networks',label:'网络',icon:Network},
  {id:'volumes',label:'数据卷',icon:HardDrive}
]
const icons = { start:Play, stop:Square, restart:RotateCw }
function iconFor(c) {
  const name = c.image.toLowerCase()
  if (/postgres|mysql|mongo/.test(name)) return Database
  if (/redis|memcached/.test(name)) return Layers
  if (/worker/.test(name)) return Workflow
  if (/nginx|caddy/.test(name)) return Globe
  if (/grafana|prometheus/.test(name)) return Activity
  return Server
}

const data = ref(demo())
const panel = ref('containers')
const local = ref(false)
const busy = ref(false)
const detail = ref('logs')
const focus = ref(false)
const selectedId = ref(data.value.containers[0].id)
const revision = ref(0)
const generation = ref(0)
const sideQuery = ref('')
const query = ref('')
const state = ref('all')
const project = ref('')
const service = ref(null)
const priority = ref(true)
const image = ref(null)
const updated = ref(new Date())
const failure = ref('')
const dialog = ref(null)
const transition = ref(null)
const dialogError = ref('')
const connecting = ref(false)
const controlling = ref(false)
const projects = computed(() => groupProjects(data.value.containers))
const groups = computed(() => [
  ...projects.value,
  { name:'', members:data.value.containers.filter(c=>!c.project) }
].filter(g => g.members.length).map(g => ({
  ...g, members:g.members.filter(c => match([c.name,c.id,c.image,c.project,c.service], sideQuery.value))
})).filter(g => g.members.length))
const collapsed = ref(new Set())
const scoped = computed(() => data.value.containers.filter(c =>
  (!project.value || project.value === c.project) && (!image.value || imageMatches(image.value,c))
))
const services = computed(() => projectServices(scoped.value))
const projectEntries = computed(() => projectRows(services.value,{
  service:service.value,state:state.value,query:query.value,priority:priority.value
}))
watch(services, current=>{
  if (service.value!==null && !current.some(g=>g.name===service.value)) service.value=null
})
const filters = computed(() => {
  const members = service.value===null ? scoped.value : scoped.value.filter(c=>c.service===service.value)
  const all = members.length
  const running = members.filter(c=>c.state==='running').length
  return [
    {value:'all', label:'全部', count:all},
    {value:'up', label:'运行中', count:running},
    {value:'off', label:'未运行', count:all-running},
    ...(project.value ? [{value:'issue',label:'异常',count:members.filter(issueFor).length}] : [])
  ]
})
function match(fields, needle) {
  return fields.some(f => f.toLowerCase().includes(needle.trim().toLowerCase()))
}
const rows = computed(() => project.value ? projectEntries.value.map(entry=>entry.c) : scoped.value.filter(c =>
  (state.value === 'all' || (c.state === 'running') === (state.value === 'up')) &&
  match([c.name,c.image,c.id,c.project,c.ports,c.service,c.state],query.value)))
const selected = computed(() => rows.value.find(c=>c.id === selectedId.value) || rows.value[0])
const imageRows = computed(() => data.value.images.map(i=>({
  ...i, count:data.value.containers.filter(c=>imageMatches(i,c)).length
})))
const imageFilter = needle => imageRows.value.filter(i => match([reference(i),i.id], needle))
const projectList = computed(() => projects.value
  .filter(g=>match([g.name,...g.members.flatMap(c=>[c.name,c.service])],query.value))
  .map(g=>({...g, issues:g.members.filter(issueFor).length,
    services:projectServices(g.members).map(s=>s.name||'无服务标签').join(' · ')}))
  .sort((a,b)=>b.issues-a.issues))
const counts = computed(() => ({
  containers:data.value.containers.length, images:data.value.images.length,
  projects:projects.value.length, networks:data.value.networks?.length, volumes:data.value.volumes?.length
}))
const resourceTab = computed(() => ['networks','volumes'].includes(panel.value))
const category = computed(() => nav.find(n=>n.id===panel.value))
const resourcesPending = ref(false)
const resourceError = ref('')
const resourceKey = ref('')
const linked = ref(null)
const resources = needle => (data.value[panel.value] || []).filter(r=>match(Object.values(r),needle))
const visibleResources = computed(() => resources(query.value).filter(r=>!linked.value || r.name===linked.value.name))
const resource = computed(() => visibleResources.value.find(r=>r.name===resourceKey.value) || visibleResources.value[0])
let resourcesRequest
function stopResources() {
  resourcesRequest?.abort()
  resourcesRequest = undefined
  resourcesPending.value = false
}
async function loadResources() {
  stopResources()
  resourceError.value = ''
  if (!local.value || !resourceTab.value) return
  const type = panel.value
  const task = new AbortController()
  resourcesRequest = task
  resourcesPending.value = true
  const signal = AbortSignal.any([task.signal,AbortSignal.timeout(15000)])
  try {
    const result = await api('/api/docker/'+type, {}, {signal})
    signal.throwIfAborted()
    data.value[type] = result.items
  } catch (error) {
    if (!task.signal.aborted) resourceError.value = signal.aborted ? '读取超时，请刷新重试。' : error.message
  } finally {
    if (resourcesRequest === task) stopResources()
  }
}
watch(panel,loadResources)
async function inspectResource(type,name) {
  const origin = {id:selected.value.id, name, focus:focus.value}
  switchTab(type)
  linked.value = origin
  await nextTick()
  document.querySelector('.back-diagnostic')?.focus()
}
async function backToDiagnostic() {
  const origin = linked.value
  const target = data.value.containers.find(c=>c.id===origin.id)
  if (!target) return notify('原容器已不在列表中，请刷新后重试。','error')
  await showContainer(target)
  focus.value = origin.focus
  detail.value = 'diagnostic'
  await nextTick()
  document.querySelector('.diagnostic')?.focus()
}
function pickResource(item) {
  linked.value = null
  query.value = ''
  resourceKey.value = item.name
  closeSidebar()
}
async function copyResource() {
  try {
    await navigator.clipboard.writeText(resource.value.name)
    notify('已复制资源名称')
  } catch { notify('无法写入剪贴板，请在详情里手动选择。','error') }
}
const tabs = computed(() => nav.map(n => ({...n, active:panel.value===n.id, run:()=>switchTab(n.id)})))
const commands = computed(() => [
  {id:'connect',label:local.value?'返回本地演示':'连接本机 Docker',icon:Cable,run:chooseHost,disabled:busy.value},
  {id:'refresh',label:local.value?'重置订单演示':'刷新 Docker 数据',icon:RefreshCw,run:refresh,disabled:busy.value},
  ...data.value.containers.map(c=>({id:'container-'+c.id,label:'查看容器 '+c.name,alias:c.project+' '+c.image,icon:Box,run:()=>showContainer(c)}))
])
function clearFilters() {
  focus.value = false
  query.value = sideQuery.value = project.value = resourceKey.value = ''
  image.value = null
  linked.value = null
  service.value = null
  priority.value = true
  state.value = 'all'
}
watch(panel, clearFilters, {flush:'sync'})
watch(() => selected.value?.id, () => {
  if (local.value) detail.value = 'detail'
})
function switchTab(id) {
  panel.value = id
  clearFilters()
  closeSidebar()
}
async function showContainer(c) {
  switchTab('containers')
  selectedId.value = c.id
  await nextTick()
  document.querySelector('.container-list .picked')?.scrollIntoView({block:'nearest'})
}
async function showProject(g) {
  // Project navigation uses the existing list only. Never re-open an old
  // log, diagnostics or monitoring tab on behalf of a new selection.
  detail.value = 'detail'
  switchTab('containers')
  project.value = g.name
  selectedId.value = projectEntries.value[0]?.c.id || ''
  await nextTick()
  document.querySelector('.project-toolbar select')?.focus()
}
function selectMember(id) {
  detail.value = 'detail'
  selectedId.value = id
}
async function backToProjects() {
  const name = project.value
  switchTab('projects')
  await nextTick()
  const row = Array.from(document.querySelectorAll('button.project-row')).find(el=>el.dataset.project===name)
  row?.focus()
}
function showImage(i) {
  switchTab('containers')
  image.value = i
}
function toggle(name) {
  if (collapsed.value.has(name)) collapsed.value.delete(name)
  else collapsed.value.add(name)
}
function reset(next, real) {
  stopResources()
  generation.value++
  local.value = real
  data.value = next
  selectedId.value = next.containers[0]?.id
  failure.value = ''
  collapsed.value.clear()
  switchTab('containers')
  updated.value = new Date()
  detail.value = real ? 'detail' : 'logs'
}
function chooseHost() {
  if (import.meta.env.MODE === 'classroom') return notify('课堂版使用合成数据。请在演示环境中查看容器、日志和项目。', 'info')
  if (controlling.value || connecting.value) return
  if (local.value) {
    cancelList()
    return reset(demo(), false)
  }
  transition.value = null
  dialogError.value = ''
  dialog.value.showModal()
}
let listRequest
function cancelList() {
  listRequest?.abort()
  listRequest = undefined
  busy.value = connecting.value = false
}
function closeConnect() {
  if (connecting.value) cancelList()
  dialog.value.close()
}
onUnmounted(() => { stopResources(); cancelList() })
async function readList(first=false) {
  const request = new AbortController()
  listRequest = request
  busy.value = true
  connecting.value = first
  dialogError.value = ''
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(27000)])
  try {
    const result = await api('/api/docker/list', {}, {signal})
    signal.throwIfAborted()
    if (first) {
      reset(result,true)
      dialog.value.close()
    } else {
      data.value = result
      updated.value = new Date()
      failure.value = ''
      revision.value++
      if (resourceTab.value) loadResources()
    }
  } catch (error) {
    if (request.signal.aborted) return
    const message = signal.aborted ? '获取列表超时，请重试。' : error.message
    if (first) dialogError.value = message
    else failure.value = '当前为上次快照。' + message
  } finally {
    if (request === listRequest) cancelList()
  }
}
async function refresh() {
  if (busy.value) return
  if (!local.value) {
    reset(demo(),false)
    return notify('订单演示已重置')
  }
  if (resourceTab.value) return loadResources()
  return readList()
}
function ask(c, action) {
  if (busy.value || failure.value || !data.value.control) return
  const { id, name, state } = c
  transition.value = {id, name, state, action}
  dialogError.value = ''
  dialog.value.showModal()
}
async function confirm() {
  if (busy.value) return
  if (!transition.value) return readList(true)
  controlling.value = busy.value = true
  dialog.value.close()
  const request = transition.value
  try {
    if (local.value) {
      await api('/api/docker/control',{...request, confirm:true})
    } else {
      simulate(data.value.containers.find(c=>c.id===request.id),request.action)
      updated.value = new Date()
    }
    notify(request.name+' 已'+verbs[request.action])
  } catch (err) {
    notify(err.message,'error')
  } finally {
    if (local.value) await readList()
    controlling.value = busy.value = false
  }
}
async function copyId() {
  try {
    await navigator.clipboard.writeText(selected.value.id)
    notify('已复制容器 ID')
  } catch { notify('无法写入剪贴板，请在详情里手动复制。','error') }
}
function statusColor(c) { return c.state === 'running' ? 'up' : c.state === 'exited' ? 'off' : 'other' }
function short(id) { return id.replace(/^sha256:/,'').slice(0,12) }
</script>

<template>
  <Shell v-model:panel="panel" :nav="nav" :actions="commands" :open-tabs="tabs">
    <template #tools>
      <button class="btn sm host" :disabled="connecting || controlling" @click="chooseHost">
        <component :is="local?Unplug:Cable" :size="15"/>{{local?'返回演示':'连接 Docker'}}
      </button>
    </template>
    <template #sidebar>
      <div class="side-head"><span>资源管理器</span>
        <button class="icon-btn" :disabled="busy" :aria-label="local?'刷新':'重置演示'" :title="local?'刷新':'重置演示'" @click="refresh">
          <component :is="local?RefreshCw:RotateCcw" :size="16"/>
        </button>
      </div>
      <label class="side-search"><Search :size="14" />
        <input v-model="sideQuery" type="search" aria-label="搜索侧栏资源" placeholder="搜索资源…"/>
      </label>
      <div class="tree">
        <button class="tree-row all" :class="{active:!project && !image}" @click="switchTab(panel)">
          <List :size="16" />全部{{nav.find(n=>n.id===panel).label}} <span class="spacer"></span>{{counts[panel]??'—'}}
        </button>
        <template v-if="resourceTab">
          <div class="group-heading">{{category.label}}</div>
          <button v-for="r in resources(sideQuery)" :key="r.id||r.name" class="tree-row" :class="{active:r===resource}" @click="pickResource(r)">
            <component :is="category.icon" :size="15"/><span class="truncate">{{r.name}}</span>
          </button>
          <p v-if="!resourcesPending && !resources(sideQuery).length" class="empty">没有匹配的资源</p>
        </template>
        <template v-else-if="panel!=='images'">
          <div class="group-heading">Compose 项目</div>
          <div v-for="g in groups" :key="g.name" class="group">
            <button v-if="panel==='containers'" class="tree-row group-button" :aria-expanded="!collapsed.has(g.name)" @click="toggle(g.name)">
              <component :is="collapsed.has(g.name)?ChevronRight:ChevronDown" :size="14"/>
              <Boxes :size="16" /><span class="truncate">{{g.name || '独立容器'}}</span><span class="spacer"></span>{{g.members.length}}
            </button>
            <button v-else-if="g.name" class="tree-row" @click="showProject(g)">
              <Boxes :size="16"/><span class="truncate">{{g.name}}</span>
            </button>
            <template v-if="panel==='containers' && !collapsed.has(g.name)">
              <button v-for="c in g.members" :key="c.id" class="tree-row item" :class="{active:selected?.id===c.id}" @click="showContainer(c)">
                <Box :size="15"/><span class="truncate">{{c.name}}</span><span class="spacer"></span>
                <span class="state-dot" :class="statusColor(c)" :title="states[c.state] || c.state"></span>
              </button>
            </template>
          </div>
          <p v-if="!groups.some(g=>g.name || panel==='containers')" class="empty">没有匹配的资源</p>
        </template>
        <template v-else>
          <div class="group-heading">本地镜像</div>
          <button v-for="i of imageFilter(sideQuery)" :key="i.id+reference(i)" class="tree-row" @click="showImage(i)">
            <Layers :size="15"/><span class="truncate">{{reference(i)}}</span>
          </button>
          <p v-if="!imageFilter(sideQuery).length" class="empty">没有匹配的镜像</p>
        </template>
      </div>
      <div class="host-info"><Monitor :size="18"/><div>
        <strong>{{local?'本机 Docker':'订单系统演示'}}</strong><p>{{local?(data.control?'可控制容器':'只读连接'):'离线样例 · 可重置'}}</p>
      </div></div>
    </template>

    <nav class="tabbar" aria-label="资源类别">
      <button v-for="tab in tabs" :key="tab.id" class="tab" :class="{active:tab.active}" :aria-pressed="tab.active" @click="tab.run">
        <component :is="tab.icon" :size="15"/>{{tab.id==='projects'?'Compose':tab.label}} <span v-if="counts[tab.id]!=null" class="total">{{counts[tab.id]}}</span>
      </button>
    </nav>
    <div class="dock">
      <div v-if="failure" role="alert" class="alert"><CircleAlert :size="16"/>{{failure}}</div>
      <div class="tools">
        <div v-if="panel==='containers'" class="filters" :class="{'project-filters':project}">
          <button v-for="f in filters" :key="f.value" :aria-pressed="state===f.value" @click="state=f.value">{{f.label}} <strong>{{f.count}}</strong></button>
        </div>
        <h1 v-else>{{panel==='images'?'本地镜像':panel==='projects'?'Compose 项目':category.label}}</h1>
        <div class="spacer"></div>
        <label class="input query"><Search :size="15"/><input type="search" v-model="query" :placeholder="panel==='containers'?'筛选名称、镜像、端口…':'筛选当前列表…'" aria-label="筛选当前列表"/></label>
        <button class="btn refresh" :disabled="busy" :title="local?'刷新数据':'重置演示数据'" :aria-label="local?'刷新数据':'重置演示数据'" @click="refresh">
          <component :is="local?RefreshCw:RotateCcw" :size="14"/><span>{{busy?'请稍候':local?'刷新':'重置演示'}}</span>
        </button>
      </div>
      <div v-if="image" class="constraint">
        <button class="btn sm" @click="clearFilters"><span class="truncate">镜像 · {{reference(image)}}</span><X :size="14"/></button>
      </div>
      <ComposeContainers v-if="project" :project="project" :groups="services" :entries="projectEntries"
        :selected="selected?.id" :focus="focus" v-model:service="service" v-model:priority="priority"
        @back="backToProjects" @clear="clearFilters" @select="selectMember"/>
      <section v-else-if="panel==='containers'" v-show="!focus || !selected" class="container-list" :class="{full:!selected}" aria-label="容器列表" tabindex="0">
        <div class="row heading">
          <span>容器名称</span><span>状态</span><span class="image-col">镜像</span><span class="port-col">端口</span><span class="duration-col">运行状态</span>
        </div>
        <button v-for="c in rows" :key="c.id" class="row" :class="{picked:c.id===selected?.id}" :aria-pressed="c.id===selected?.id" @click="selectedId=c.id">
          <span class="name"><span class="symbol" :class="statusColor(c)"><component :is="iconFor(c)" :size="17"/></span><span class="truncate">{{c.name}}<small class="mono">{{short(c.id)}}</small></span></span>
          <span class="state" :class="statusColor(c)"><span class="state-dot"></span>{{states[c.state]||c.state}}</span>
          <span class="image-col truncate" :title="c.image">{{c.image}}</span><span class="port-col mono truncate" :title="c.ports">{{c.ports||'—'}}</span>
          <span class="duration-col truncate" :title="c.status">{{c.status}}</span>
        </button>
        <div class="empty" v-if="!selected">没有匹配的容器 <button class="btn sm" @click="clearFilters">清空筛选</button></div>
      </section>

      <template v-if="panel==='containers' && selected">
        <header class="inspector">
          <strong class="truncate">{{selected.name}}</strong>
          <button class="icon-btn" title="复制容器 ID" aria-label="复制容器 ID" @click="copyId"><Clipboard :size="15"/></button>
          <div class="spacer"></div>
          <button class="icon-btn" :title="focus?'显示列表':'展开面板'" :aria-label="focus?'显示列表':'展开面板'" @click="focus=!focus">
            <component :is="focus?Minimize2:Maximize2" :size="15"/>
          </button>
          <span v-if="!data.control" class="muted">只读</span>
          <button v-for="a in actionsFor(selected.state)" v-else :key="a" class="btn sm" :class="{stop:a==='stop',primary:a==='start'}" :disabled="busy || !!failure" @click="ask(selected,a)">
            <component :is="icons[a]" :size="13"/>{{verbs[a]}}
          </button>
        </header>
        <div class="inspect-tabs">
          <button :aria-pressed="detail==='logs'" @click="detail='logs'"><ScrollText :size="15"/>日志</button>
          <button :aria-pressed="detail==='stats'" @click="detail='stats'"><Activity :size="15"/>资源监控</button>
          <button :aria-pressed="detail==='diagnostic'" @click="detail='diagnostic'"><Stethoscope :size="15"/>诊断</button>
          <button :aria-pressed="detail==='detail'" @click="detail='detail'"><Network :size="15"/>详情</button>
        </div>
        <DockLogs v-if="detail==='logs'" :key="generation+selected.id" :container="selected" :local="local" :revision="revision" @tick="demoHeartbeat(selected,data.containers)"/>
        <template v-else-if="detail==='stats'">
          <DockStats v-if="selected.state==='running'" :key="generation+selected.id" :container="selected" :local="local" :revision="revision"/>
          <p v-else class="empty">当前容器未运行。运行中的容器才提供实时采样。</p>
        </template>
        <DockDiagnostic v-else-if="detail==='diagnostic'" :key="generation+selected.id" :container="selected" :local="local" :revision="revision" @resource="inspectResource"/>
        <dl v-else class="container-info">
          <dt>容器 ID</dt><dd class="mono">{{selected.id}}</dd>
          <dt>状态</dt><dd>{{selected.status}}</dd>
          <dt>镜像</dt><dd>{{selected.image}}</dd>
          <dt>端口</dt><dd>{{selected.ports||'—'}}</dd>
          <dt>项目</dt><dd>{{selected.project||'—'}}</dd>
          <dt>服务</dt><dd>{{selected.service||'—'}}</dd>
        </dl>
      </template>

      <template v-if="resourceTab">
        <div v-if="linked" class="constraint linked">
          <button class="btn sm back-diagnostic" @click="backToDiagnostic"><ArrowLeft :size="14"/>返回容器诊断</button>
          <button class="btn sm" aria-label="取消资源限定" @click="linked=null"><span class="truncate">{{linked.name}}</span><X :size="14"/></button>
        </div>
        <p v-if="resourceError" class="alert" role="alert">{{resourceError}} {{data[panel]?'保留上次快照。':''}}</p>
        <p v-if="resourcesPending" role="status" class="resource-pending">正在读取{{category.label}}…</p>
        <section class="resource-list" :aria-label="category.label+'列表'" tabindex="0">
          <div class="row resource-row heading"><span>名称</span><span>驱动</span><span class="scope-col">作用域</span><span class="project-col">Compose 项目</span></div>
          <button v-for="r in visibleResources" :key="r.id||r.name" class="row resource-row" :class="{picked:resource===r}" :aria-pressed="resource===r" @click="resourceKey=r.name">
            <span class="name"><span class="symbol"><component :is="category.icon" :size="16"/></span>
              <span class="truncate" :title="r.name">{{r.name}}<small v-if="r.id" class="mono">{{short(r.id)}}</small></span>
            </span>
            <span class="truncate">{{r.driver}}</span><span class="scope-col truncate">{{r.scope}}</span><span class="project-col truncate">{{r.project||'—'}}</span>
          </button>
          <p v-if="!resource && !resourcesPending && !resourceError" class="empty">没有匹配的{{category.label}}。{{linked?'请核对资源是否仍存在，或取消资源限定。':''}}</p>
        </section>
        <template v-if="resource">
          <div class="inspector"><strong>{{category.label}}详情</strong>
            <button class="icon-btn" aria-label="复制资源名称" title="复制资源名称" @click="copyResource"><Clipboard :size="15"/></button>
            <div class="spacer"></div>
            <button v-if="resource.project" class="btn sm" @click="showProject({name:resource.project})">查看同项目容器</button>
          </div>
          <dl class="container-info resource-detail">
            <dt>名称</dt><dd>{{resource.name}}</dd>
            <dt v-if="resource.id">网络 ID</dt><dd v-if="resource.id" class="mono">{{resource.id}}</dd>
            <dt>驱动</dt><dd>{{resource.driver}}</dd>
            <dt>作用域</dt><dd>{{resource.scope}}</dd>
            <dt>项目标签</dt><dd>{{resource.project||'—'}}</dd>
          </dl>
        </template>
      </template>
      <section v-if="panel==='images'" class="list" aria-label="镜像列表" tabindex="0">
        <div class="row image-row heading"><span>镜像 / 标签</span><span>关联容器</span><span class="size-col">大小</span><span class="age-col">创建时间</span></div>
        <button v-for="i in imageFilter(query)" :key="i.id+reference(i)" class="row image-row" @click="showImage(i)">
          <span class="name"><span class="symbol"><Layers :size="16"/></span><span class="truncate" :title="reference(i)">{{reference(i)}}<small class="mono">{{short(i.id)}}</small></span></span>
          <span>{{i.count}} 个容器</span><span class="size-col">{{i.size}}</span><span class="age-col">{{i.age}}</span>
        </button>
        <p v-if="!imageFilter(query).length" class="empty">没有匹配的镜像</p>
      </section>
      <section v-if="panel==='projects'" class="list" aria-label="Compose 项目列表" tabindex="0">
        <div class="row project-row heading"><span>项目名称</span><span>运行容器</span><span>异常</span><span class="services">服务</span></div>
        <button v-for="g in projectList" :key="g.name" class="row project-row" :data-project="g.name" @click="showProject(g)">
          <span class="name truncate"><span class="symbol"><Boxes :size="18"/></span>{{g.name}}</span>
          <span class="state" :class="g.running===g.members.length?'up':'other'">{{g.running}} / {{g.members.length}}</span>
          <span class="issue-count" :class="{warn:g.issues}"><CircleAlert v-if="g.issues" :size="13"/>{{g.issues}}</span>
          <span class="services truncate">{{g.services}}</span>
        </button>
        <p v-if="!projectList.length" class="empty">没有匹配的 Compose 项目</p>
      </section>
    </div>
    <template #status>
      <Radio :size="13"/><span>{{local ? (data.control?'本机 Docker · 可控制':'本机 Docker · 只读') : '本地演示'}}</span>
      <span class="optional">{{local?data.host:'订单系统'}} · {{updated.toLocaleTimeString('zh-CN')}} 更新</span>
    </template>
    <template #help>选择容器，在日志中跟随或按级别筛选。资源监控可暂停采样。诊断可核对健康状态与关联资源。点击镜像或 Compose 项目筛选容器，网络和数据卷通过项目标签查找同项目容器。</template>
  </Shell>

  <dialog ref="dialog" class="modal dock-dialog" aria-labelledby="ask-title" @cancel="connecting && cancelList()">
    <h2 id="ask-title">{{transition?'确认'+verbs[transition.action]+'容器':'连接本机 Docker'}}</h2>
    <template v-if="transition">
      <p><strong>{{transition.name}}</strong> · <code>{{short(transition.id)}}</code></p>
      <p v-if="!local">此操作仅影响当前页面的演示数据，可随时重置。</p>
      <p v-else>将在 <code>{{data.host}}</code> 对真实容器执行{{verbs[transition.action]}}。操作可能影响服务或写入数据，请核对目标及权限。</p>
    </template>
    <template v-else>
      <p>使用本机 Docker CLI 读取容器、镜像和 Compose 项目。日志、资源监控、诊断、网络和数据卷按需读取。默认只读。</p>
      <p>仅连接本机默认 Docker 套接字或 Windows 命名管道。请确认当前用户有访问权限。</p>
      <p v-if="dialogError" class="alert" role="alert">{{dialogError}}</p>
    </template>
    <div class="dialog-actions">
      <button class="btn" autofocus @click="closeConnect">取消</button>
      <button class="btn primary" :disabled="connecting" @click="confirm">{{transition?'确认'+verbs[transition.action]:connecting?'连接中…':'确认连接'}}</button>
    </div>
  </dialog>
</template>
