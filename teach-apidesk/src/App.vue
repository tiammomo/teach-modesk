<script setup>
import { computed, ref, nextTick, onMounted, onBeforeUnmount } from 'vue'
import {
  ArrowDownToLine, ArrowRight, ChevronDown, ChevronRight, Clock3, CodeXml,
  Copy, CornerDownLeft, Database, Expand, Folder, FolderOpen, Folders, Globe2, History,
  LoaderCircle, Minimize2, Plus, Save, Search, Send, Server, Settings2, Shield,
  FileInput, CirclePlay, Square, Trash2, X, CircleAlert, CircleCheck, Braces, Layers3, CopyPlus, ClipboardPaste,
} from '@lucide/vue'
import Shell from './Shell.vue'
import Pairs from './api-Pairs.vue'
import Code from './api-Code.vue'
import CurlImport from './api-Import.vue'
import Documents from './api-Documents.vue'
import Runner from './api-Runner.vue'
import Checks from './api-Checks.vue'
import { createChecks } from './response-checks.mjs'
import { orderExample, api, closeSidebar, notify } from './client.js'
import { compile, curl, field, formatJSON, methods, syncParams, request, samples, withParams, withoutAuth, hasSensitiveFields, messageSnapshot } from './api-model.mjs'
import {
  copyEnvironment, initialEnvironments, restoreTemplates, serializeTemplates, templateKey, validVariableName,
} from './api-environments.mjs'
import './api.css'

const panel = ref('collection')
const nav = [
  { id: 'collection', label: '集合', icon: Folders },
  { id: 'history', label: '历史', icon: History },
  { id: 'env', label: '环境', icon: Layers3 },
]
const runner = ref()
function showRunner() {
  closeSidebar()
  runner.value.open()
}
const documents = ref()
function showDocuments() {
  closeSidebar()
  documents.value.open()
}
function importDocuments(entries, target) {
  if (target === 'tabs') {
    const drafts = entries.map(entry => makeTab(entry, true))
    tabs.value.push(...drafts)
    selectTab(drafts[0].id)
    notify('已打开 ' + drafts.length + ' 个草稿，请核对后再发送。','info')
  } else {
    const records = entries.map(entry => ({
      ...clone(entry), local: true, persist: false, temporary: true, id: crypto.randomUUID(),
    }))
    saved.value.unshift(...records)
    records.forEach(record => folded.value.delete(record.group))
    panel.value = 'collection'
    query.value = ''
    open(records[0])
    notify('已导入 ' + records.length + ' 个临时请求，刷新后清除。','info')
  }
}
const actions = [
  { id: 'documents', label: '导入接口文档', alias: 'Postman OpenAPI JSON', icon: FileInput, run: showDocuments },
  { id: 'runner', label: '集合运行器', icon: CirclePlay, run: showRunner },
  { id: 'new', label: '新建请求', icon: Plus, run: () => open() },
  { id: 'import', label: '导入 cURL', icon: ClipboardPaste, run: () => beginImport() },
  { id: 'duplicate', label: '创建请求副本', icon: CopyPlus, run: () => duplicate() },
  { id: 'environment', label: '管理环境变量', icon: Globe2, run: () => editEnvironment() },
]
const query = ref('')
const folded = ref(new Set())
const history = ref([])
const storeKey = 'apidesk.saved.v1'
function loadSaved() {
  try {
    const items = JSON.parse(localStorage.getItem(storeKey) || '[]')
    const validRow = row => row && typeof row.key === 'string' && typeof row.value === 'string'
    return items.filter(item => item && ['id', 'name', 'group', 'url'].every(k => typeof item[k] === 'string') &&
      item.id && item.name && item.group && methods.includes(item.method) && typeof item.body === 'string' &&
      [item.params, item.headers, item.form ?? []].every(rows => Array.isArray(rows) && rows.every(validRow))
    ).map(withoutAuth)
  } catch { return [] }
}
const saved = ref(loadSaved())
const groups = computed(() => {
  const result = new Map()
  const match = query.value.trim().toLowerCase()
  for (const item of [...saved.value, ...samples]) {
    if (![item.name, item.method, item.url, item.group].join(' ').toLowerCase().includes(match)) continue
    if (!result.has(item.group)) result.set(item.group, [])
    result.get(item.group).push(item)
  }
  return result
})
function fold(group) {
  if (folded.value.has(group)) folded.value.delete(group)
  else folded.value.add(group)
}
const isOpen = group => !!query.value || !folded.value.has(group)
const clone = item => JSON.parse(JSON.stringify(item))

const localHost = location.host
const baseUrl = location.origin + '/demo'
const defaults = initialEnvironments(baseUrl)
const environments = ref([...defaults])
try {
  environments.value.push(...restoreTemplates(localStorage.getItem(templateKey), defaults))
} catch { /* Keep built-in environments if browser storage is unavailable. */ }
const activeEnvId = ref('local')
const env = computed(() => environments.value.find(item => item.id === activeEnvId.value))
const envDraft = ref(null)
const draftBefore = ref('')
const draftIndex = ref(0)
const envName = ref()
const editingEnv = computed(() => mode.value === '环境管理' && JSON.stringify(envDraft.value) !== draftBefore.value)

let nextId = 0
function makeTab(data, draft = false) {
  const spec = clone(data)
  spec.form ??= []
  return {
    id: ++nextId, spec, baseline: draft ? '' : JSON.stringify(spec), pane: '查询参数', response: null,
    controller: null, error: '', detail: '响应体', pretty: true, sent: '', env: null,
    checks: createChecks(spec.id),
  }
}
const tabs = ref([makeTab(samples[orderExample ? 1 : 0]), makeTab(samples[2])])
const active = ref(tabs.value[0].id)
const tab = computed(() => tabs.value.find(t => t.id === active.value))
const switchTabs = computed(() => tabs.value.map(t => ({
  id: t.id, label: t.spec.method + ' ' + t.spec.name, active: active.value === t.id, run: () => selectTab(t.id),
})))
const spec = computed(() => tab.value.spec)
const response = computed(() => tab.value.response)
function readComparison() {
  if (!response.value?.body || response.value.binary) throw new Error('请先发送请求并获取非空文本响应。')
  return { text: response.value.body, label: '响应体 · ' + response.value.status }
}
const dirty = t => JSON.stringify(t.spec) !== t.baseline
const stale = computed(() => tab.value.env !== activeEnvId.value || tab.value.sent !== messageSnapshot(spec.value))
const panes = computed(() => [
  { name: '查询参数', count: spec.value.params.filter(p => p.enabled && p.key).length },
  { name: '请求头', count: spec.value.headers.filter(p => p.enabled && p.key).length },
  { name: '请求体', count: spec.value.bodyType !== '无' && !noBody.value ? 1 : 0 },
  { name: '认证', icon: Shield }, { name: '设置', icon: Settings2 },
])
const noBody = computed(() => ['GET', 'HEAD'].includes(spec.value.method))
const urlInput = ref()
const focusUrl = ref(false)
const maximized = ref(false)
const tabbar = ref()
const editor = ref()
const composerHeight = ref(null)
const composer = ref()
const composerPercent = ref(46)
const observeSize = new ResizeObserver(() => {
  if (composer.value && editor.value?.clientHeight) {
    composerPercent.value = Math.round(composer.value.offsetHeight / editor.value.scrollHeight * 100)
  }
})

function selectTab(id) {
  active.value = id
  maximized.value = false
  nextTick(() => tabbar.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
}
function open(specification = request(), draft = false) {
  let found = specification.id && tabs.value.find(t => t.spec.id === specification.id)
  if (!found) {
    found = makeTab(specification, draft)
    tabs.value.push(found)
  }
  selectTab(found.id)
  closeSidebar()
  if (!specification.url) nextTick(() => urlInput.value?.focus())
}
function duplicate() {
  const next = withoutAuth(spec.value)
  if (hasSensitiveFields(next)) {
    return notify('参数或正文可能包含明文凭证，请改用环境变量后再复制。', 'error')
  }
  delete next.id
  delete next.group
  delete next.local
  delete next.persist
  delete next.temporary
  next.name = next.name.slice(0, 55) + ' 副本'
  next.replay = false
  const pane = tab.value.pane
  open(next, true)
  tab.value.pane = pane
  notify('已创建副本，未复制认证凭据和常见密钥请求头。', 'info')
}
const pendingClose = ref(null)
function closeTab(t) {
  if (dirty(t) || t.controller) {
    pendingClose.value = t
    show('关闭请求')
    return
  }
  discard(t)
}
function discard(t) {
  t.controller?.abort()
  const index = tabs.value.indexOf(t)
  tabs.value.splice(index, 1)
  if (!tabs.value.length) open()
  else if (active.value === t.id) selectTab(tabs.value[Math.max(0, index - 1)].id)
}
function editUrl(value) {
  spec.value.url = value
  spec.value.params = syncParams(value, spec.value.params)
}
function updateUrl() {
  spec.value.url = withParams(spec.value.url, spec.value.params)
}
function formatBody() {
  try { spec.value.body = formatJSON(spec.value.body) }
  catch { notify('请检查 JSON 格式及格式化后的大小（不超过 1 MiB）', 'error') }
}

const modal = ref()
const mode = ref('')
const dialogError = ref('')
const saveDraft = ref({})
const curlText = ref('')
const importSource = ref('')
const code = ref()
function beginImport(source = '') {
  importSource.value = source
  show('导入 cURL')
}
function pasteCurl(event) {
  const text = event.clipboardData?.getData('text/plain')
  if (!/^\s*curl(?:\.exe)?\s/.test(text)) return
  event.preventDefault()
  beginImport(text)
}
function importRequest(data) {
  modal.value.close()
  open(data, true)
  if (data.bodyType !== '无') tab.value.pane = '请求体'
  notify('已导入草稿，请核对地址和凭证后手动发送。', 'info')
}
function resetDialog() {
  curlText.value = ''
  importSource.value = ''
  pendingClose.value = null
  envDraft.value = null
  draftBefore.value = ''
  mode.value = ''
}
function findResponse() {
  closeSidebar()
  tab.value.detail = '响应体'
  nextTick(() => code.value?.openFind())
}
function show(kind) {
  dialogError.value = ''
  mode.value = kind
  nextTick(() => { if (!modal.value.open) modal.value.showModal() })
}
function canDiscardEnvironment() {
  return !editingEnv.value || confirm('当前环境有未应用的修改。放弃修改吗？')
}
function closeDialog() {
  if (canDiscardEnvironment()) modal.value.close()
}
function editEnvironment(index = environments.value.findIndex(e => e.id === activeEnvId.value), copy = false) {
  if (!canDiscardEnvironment()) return false
  const source = environments.value[draftIndex.value]
  draftIndex.value = index
  envDraft.value = index < environments.value.length
    ? clone(environments.value[index])
    : copy ? copyEnvironment(source, environments.value)
    : { id: crypto.randomUUID(), name: '新环境', remember: false, variables: [field('baseUrl')] }
  draftBefore.value = JSON.stringify(envDraft.value)
  show('环境管理')
  if (index >= environments.value.length) nextTick(() => { envName.value?.focus(); envName.value?.select() })
  return true
}
function changeEnvironment(event) {
  if (!editEnvironment(Number(event.target.value))) event.target.value = draftIndex.value
}
function replaceEnvironments(next) {
  try {
    const templates = serializeTemplates(next)
    if (templates !== serializeTemplates(environments.value)) {
      if (templates === '[]') localStorage.removeItem(templateKey)
      else localStorage.setItem(templateKey, templates)
    }
  } catch {
    dialogError.value = '无法更新浏览器模板，请检查存储空间或权限。'
    return false
  }
  environments.value = next
  return true
}
function removeEnvironment() {
  const item = environments.value[draftIndex.value]
  if (!item || item.builtin) return
  const active = item.id === activeEnvId.value
  const fallback = active ? '将切换至本地示例，已有响应仍会保留。' : ''
  if (!confirm('确认删除「' + item.name + '」及其本机模板吗？本次编辑也会丢弃。' + fallback)) return
  const next = environments.value.filter(e => e.id !== item.id)
  if (!replaceEnvironments(next)) return
  if (active) activeEnvId.value = 'local'
  modal.value.close()
  notify(active ? '已删除环境，已切换至本地示例。' : '已删除环境。')
}
function commitEnv() {
  const draft = envDraft.value
  if (draft.id !== 'local') {
    const variables = draft.variables.filter(v => v.key)
    if (draft.variables.some(v => !v.key && v.value)) return dialogError.value = '请补全变量名。'
    if (variables.some(v => !validVariableName(v.key)) || new Set(variables.map(v => v.key)).size !== variables.length) {
      return dialogError.value = '变量名仅支持字母、数字、下划线、点和短横线，且不能重复。'
    }
    const name = draft.name.trim()
    if (!name || environments.value.some(e => e.id !== draft.id && e.name === name)) {
      return dialogError.value = '请填写不重复的环境名称。'
    }
    const previous = environments.value[draftIndex.value]
    const next = [...environments.value]
    next[draftIndex.value] = { ...draft, name, variables }
    if (!replaceEnvironments(next)) return
    if (previous && JSON.stringify(previous.variables) !== JSON.stringify(variables)) {
      tabs.value.filter(t => t.env === draft.id).forEach(t => { t.env = null })
    }
  }
  activeEnvId.value = draft.id
  modal.value.close()
  closeSidebar()
  notify('已切换至' + env.value.name)
}
function beginSave() {
  if (pendingClose.value) selectTab(pendingClose.value.id)
  saveDraft.value = { name: spec.value.name, group: (spec.value.local || spec.value.documentSource) && spec.value.group || '我的接口', persist: !!spec.value.persist }
  show('保存请求')
}
function store(items) {
  try {
    const persistent = entries => JSON.stringify(entries.filter(item => item.persist))
    if (persistent(items) !== persistent(saved.value)) localStorage.setItem(storeKey, persistent(items))
  } catch {
    dialogError.value = '无法写入浏览器存储，请检查存储空间或权限'
    return false
  }
  saved.value = items
  return true
}
function save() {
  const { name, group, persist } = saveDraft.value
  if (!name.trim() || !group.trim()) return dialogError.value = '请填写请求名称和集合'
  const id = spec.value.local ? spec.value.id : crypto.randomUUID()
  const meta = { local: true, temporary: false, id, name: name.trim(), group: group.trim(), persist }
  const record = { ...withoutAuth(spec.value), ...meta }
  if (hasSensitiveFields(record)) {
    dialogError.value = '参数或正文可能包含明文凭证，请改用环境变量后再保存。'
    return
  }
  if (URL.canParse(record.url) && (new URL(record.url).username || new URL(record.url).password)) {
    dialogError.value = '请先将地址中的凭证移至认证面板'
    return
  }
  if (!store([record, ...saved.value.filter(item => item.id !== id)])) return
  Object.assign(spec.value, meta)
  tab.value.baseline = JSON.stringify(spec.value)
  query.value = ''
  folded.value.delete(meta.group)
  panel.value = 'collection'
  if (pendingClose.value) discard(pendingClose.value)
  modal.value.close()
  notify(persist ? '已保存到当前浏览器' : '已保存到当前会话')
}
function remove(item) {
  if (!confirm('确认从集合中删除「' + item.name + '」吗？')) return
  if (!store(saved.value.filter(s => s.id !== item.id))) return
  const t = tabs.value.find(t => t.spec.id === item.id)
  if (t) { delete t.spec.id; delete t.spec.local; delete t.spec.persist }
}

function clearTemporary() {
  const ids = new Set(saved.value.filter(s => s.temporary && !s.persist).map(s => s.id))
  if (!confirm('移除本页临时导入的 ' + ids.size + ' 个请求？已打开的标签将保留为未保存草稿。')) return
  saved.value = saved.value.filter(s => !ids.has(s.id))
  for (const { spec } of tabs.value) {
    if (!ids.has(spec.id)) continue
    delete spec.id
    delete spec.local
    delete spec.temporary
  }
}
async function send() {
  const t = tab.value
  if (t.controller) return t.controller.abort()
  const controller = new AbortController()
  try {
    const payload = compile(t.spec, env.value.variables)
    const destination = new URL(payload.url)
    const local = destination.origin === location.origin && destination.pathname.startsWith('/demo/')
    if (t.spec.documentSource) {
      // Confirm the resolved host, without revealing private environment values in the path.
      const template = t.spec.url.trim().split('?')[0]
      const path = env.value.id === 'local' ? template.replace(/^\{\{baseUrl\}\}/,'') : template
      const target = destination.origin + (path.includes('{{') ? '/…' : destination.pathname)
      const prompt = '请核对导入请求的实际目标（不展示查询参数）。\n' + payload.method + '  ' + target +
        '\n\n请确认参数、正文及认证信息可发送至该服务。'
      if (!confirm(prompt)) return
    } else if (!local && !['GET', 'HEAD', 'OPTIONS'].includes(payload.method) && t.spec.example) {
      if (!confirm('示例请求已指向其他服务。确认向 ' + destination.origin + ' 发送 ' + payload.method + ' 吗？')) return
    }
    t.controller = controller
    t.error = ''
    t.response = null
    if (t.detail !== '校验') t.detail = '响应体'
    t.sent = messageSnapshot(t.spec)
    t.env = activeEnvId.value
    const original = JSON.stringify(t.spec)
    const sample = local && samples.find(item => original === JSON.stringify(item))
    const log = {
      spec: sample || (t.spec.replay && !hasSensitiveFields(t.spec) ? withoutAuth(t.spec) : null),
      method: t.spec.method, time: new Date().toLocaleTimeString('zh-CN'),
    }
    t.response = await api('/api/send', payload, { signal: controller.signal })
    log.status = t.response.status
    history.value.unshift(log)
    history.value.length = Math.min(history.value.length, 50)
  } catch (error) {
    if (t.response) notify(error.message, 'error')
    else t.error = controller.signal.aborted ? '请求已取消' : error.message
  } finally {
    t.controller = null
  }
}
function openHistory(item) {
  open({ ...clone(item.spec), id: undefined, local: false, persist: false })
}
async function copy(value) {
  try {
    await navigator.clipboard.writeText(value)
    notify('已复制到剪贴板')
    return true
  } catch {
    notify('无法访问剪贴板，请手动选择文本复制', 'error')
    return false
  }
}
function showCurl() {
  try {
    curlText.value = curl(compile(spec.value, env.value.variables))
    show('导出 cURL')
  } catch (error) { notify(error.message, 'error') }
}
function download() {
  const { body, binary, rawBase64 } = response.value
  const data = binary || typeof rawBase64 === 'string'
    ? Uint8Array.from(atob(rawBase64 ?? body), ch => ch.charCodeAt(0)) : body
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
  link.download = binary ? 'response.bin' : 'response.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
const formatBytes = bytes => bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB'
const statusClass = code => code >= 400 ? 'bad' : code >= 300 ? 'redirect' : 'success'
function resizeByKey(event) {
  const current = event.currentTarget.previousElementSibling.offsetHeight
  const min = 205
  const max = Math.max(min, editor.value.clientHeight - 150)
  const positions = { Home: min, End: max, ArrowUp: current - 24, ArrowDown: current + 24, Enter: null }
  if (!Object.hasOwn(positions, event.key)) return
  event.preventDefault()
  const target = positions[event.key]
  composerHeight.value = target === null ? null : Math.max(min, Math.min(max, target))
}
function drag(event) {
  const handle = event.currentTarget
  const { top, height } = editor.value.getBoundingClientRect()
  handle.setPointerCapture(event.pointerId)
  handle.onpointermove = e => { composerHeight.value = Math.max(205, Math.min(height - 150, e.clientY - top)) }
  handle.onlostpointercapture = () => { handle.onpointermove = null }
}
function beforeUnload(e) {
  if (!runner.value?.running && !editingEnv.value && !tabs.value.some(t => dirty(t) || t.controller)) return
  e.preventDefault()
  e.returnValue = true
}
function keyboard(e) {
  if (e.isComposing || e.defaultPrevented || document.querySelector('dialog[open], .overlay')) return
  if (e.key === 'Escape') maximized.value = false
  if (!e.ctrlKey && !e.metaKey) return
  if (e.key.toLowerCase() === 'f' && !e.shiftKey && response.value?.body) { e.preventDefault(); findResponse() }
  if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); send() }
  if (e.key.toLowerCase() === 's') { e.preventDefault(); beginSave() }
}
onMounted(() => {
  observeSize.observe(composer.value)
  observeSize.observe(editor.value)
  window.addEventListener('keydown', keyboard)
  window.addEventListener('beforeunload', beforeUnload)
  send()
})
onBeforeUnmount(() => {
  observeSize.disconnect()
  window.removeEventListener('keydown', keyboard)
  window.removeEventListener('beforeunload', beforeUnload)
  tabs.value.forEach(t => t.controller?.abort())
})
</script>

<template>
  <Shell v-model:panel="panel" :nav="nav" :actions="actions" :open-tabs="switchTabs" :read-comparison="readComparison">
    <template #tools>
      <button class="btn api-env-btn" title="环境管理" @click="editEnvironment()">
        <Globe2 :size="15" /><span class="truncate">{{ env.name }}</span><ChevronDown :size="13" />
      </button>
      <button class="btn api-import-button" title="导入 cURL" aria-label="导入 cURL" @click="beginImport()">
        <ClipboardPaste :size="15" /><span class="optional">导入 cURL</span>
      </button>
      <button class="btn primary" title="新建请求" @click="open()">
        <Plus :size="16" /><span class="optional">新建请求</span>
      </button>
    </template>

    <template #sidebar>
      <template v-if="panel === 'collection'">
        <div class="side-head">
          接口集合<span class="spacer"></span>
          <button class="btn sm ghost" title="集合运行器" @click="showRunner"><CirclePlay :size="15" />运行集合</button>
          <button class="icon-btn" title="新建请求" @click="open()"><Plus :size="17" /></button>
        </div>
        <label class="side-search">
          <Search :size="14" /><input v-model="query" placeholder="搜索接口、路径或方法" aria-label="搜索接口" />
          <button v-if="query" class="icon-btn" title="清除搜索" @click="query = ''"><X :size="13" /></button>
        </label>
        <div class="api-docs-trigger">
          <button class="btn sm" aria-label="导入接口文档" @click="showDocuments"><FileInput :size="14" />导入接口文档</button>
          <button v-if="saved.some(s => s.temporary && !s.persist)" class="icon-btn" title="清空临时导入" @click="clearTemporary"><Trash2 :size="14" /></button>
        </div>
        <div class="tree api-tree">
          <section v-for="[group, items] of groups" :key="group">
            <button class="tree-row api-group" :aria-expanded="isOpen(group)" @click="fold(group)">
              <component :is="isOpen(group) ? ChevronDown : ChevronRight" :size="14" class="muted" />
              <component :is="isOpen(group) ? FolderOpen : Folder" :size="17" class="api-folder" />
              <span class="truncate">{{ group }}</span>
              <span class="spacer"></span><span class="api-count">{{ items.length }}</span>
            </button>
            <div v-if="isOpen(group)" class="api-branch">
              <div v-for="item in items" :key="item.id" class="api-leaf">
                <button class="tree-row" :class="{ active: spec.id === item.id }" :title="item.name + ' · ' + item.url" @click="open(item)">
                  <span class="api-method" :class="item.method">{{ item.method }}</span>
                  <span class="truncate">{{ item.name }}</span>
                </button>
                <button v-if="item.local" class="icon-btn api-remove" title="删除请求" @click="remove(item)"><Trash2 :size="14" /></button>
              </div>
            </div>
          </section>
          <div v-if="!groups.size" class="api-empty">没有匹配的请求</div>
        </div>
        <div class="api-demo">
          <Server :size="17" />
          <div><strong>本地示例服务</strong><span class="mono">{{ localHost }}</span></div>
          <button class="icon-btn" title="复制示例服务地址" @click="copy(baseUrl)"><Copy :size="14" /></button>
        </div>
      </template>

      <template v-else-if="panel === 'history'">
        <div class="side-head">请求历史
          <button class="icon-btn" title="清空历史" :disabled="!history.length" @click="history = []"><Trash2 :size="16" /></button>
        </div>
        <div class="tree">
          <button v-for="(item, i) in history" :key="i" :disabled="!item.spec" class="tree-row api-history" @click="openHistory(item)">
            <span class="api-method" :class="item.method">{{ item.method }}</span>
            <span class="truncate">{{ item.spec?.name || '仅记录状态' }}<small>{{ item.time }}</small></span>
            <span class="spacer"></span><span class="api-badge" :class="statusClass(item.status)">{{ item.status }}</span>
          </button>
          <div v-if="!history.length" class="api-empty">暂无请求记录</div>
        </div>
        <p class="api-note">本页保留最近 50 条记录。示例可直接打开。自定义请求需在「设置」中开启保留内容才能重放。</p>
      </template>

      <template v-else>
        <div class="side-head">环境变量
          <button class="icon-btn" title="新增环境" @click="editEnvironment(environments.length)"><Plus :size="17" /></button>
        </div>
        <div class="tree">
          <button v-for="(item, i) in environments" :key="item.id" class="tree-row" :class="{active: item.id === activeEnvId}" @click="editEnvironment(i)">
            <Globe2 :size="15" /><span class="truncate">{{ item.name }}</span>
            <span class="spacer"></span><CircleCheck v-if="item.id === activeEnvId" :size="15" />
          </button>
        </div>
        <p class="api-note">点击环境进行编辑或切换。可选择记住环境名称和变量名，刷新后变量值清空。</p>
      </template>
    </template>

    <div ref="tabbar" class="tabbar api-tabbar">
      <div v-for="t in tabs" :key="t.id" class="tab" :class="{active: t.id === active}">
        <button @click="selectTab(t.id)">
          <span class="api-method" :class="t.spec.method">{{ t.spec.method }}</span>
          <span class="truncate">{{ t.spec.name }}</span>
          <span v-if="dirty(t)" class="api-changed" title="有未保存的修改"></span>
        </button>
        <button class="api-close" :title="'关闭' + t.spec.name" @click="closeTab(t)"><X :size="13" /></button>
      </div>
      <button class="icon-btn" title="打开新标签页" @click="open()"><Plus :size="17" /></button>
    </div>

    <div ref="editor" class="api-editor">
      <section v-show="!maximized" class="api-compose" ref="composer" :style="composerHeight ? {height: composerHeight + 'px'} : {}">
        <div class="api-action">
          <Folder :size="16" class="api-folder" />
          <span class="muted truncate">{{ spec.group || '草稿' }}</span><ChevronRight :size="13" class="muted" />
          <strong class="truncate">{{ spec.name }}</strong><span class="spacer"></span>
          <button class="icon-btn" title="集合运行器" aria-label="集合运行器" @click="showRunner"><CirclePlay :size="17" /></button>
          <button class="icon-btn" title="创建请求副本" aria-label="创建请求副本" @click="duplicate"><CopyPlus :size="15" /></button>
          <button class="btn sm ghost" title="导出 cURL" @click="showCurl"><CodeXml :size="16" />cURL</button>
          <button class="btn sm" title="保存请求 (Ctrl / ⌘ + S)" @click="beginSave"><Save :size="14" />保存</button>
        </div>

        <div class="api-request">
          <div class="api-address">
            <label class="api-verb" :class="spec.method">
              <select v-model="spec.method" aria-label="请求方法">
                <option v-for="method in methods" :key="method">{{ method }}</option>
              </select>
              <ChevronDown :size="14" />
            </label>
            <div class="api-url mono">
              <div v-if="!focusUrl && spec.url" class="api-formatted" aria-hidden="true">
                <span v-for="(part, i) in spec.url.split(/({{[\w.-]+}})/g)" :key="i" :class="{ variable: i % 2 }">{{ part }}</span>
              </div>
              <input ref="urlInput" :value="spec.url" aria-label="请求地址" autocomplete="off" spellcheck="false"
                placeholder="输入请求地址或使用环境变量" @input="editUrl($event.target.value)"
                @paste="pasteCurl" @focus="focusUrl = true" @blur="focusUrl = false" @keydown.enter.exact="if (!$event.isComposing && !$event.repeat) { $event.preventDefault(); send() }" />
            </div>
          </div>
          <button class="btn primary api-send" :class="{pending: tab.controller}" title="发送或取消请求 (Ctrl / ⌘ + Enter)" @click="send">
            <component :is="tab.controller ? Square : Send" :size="16" />
            {{ tab.controller ? '取消' : '发送' }}
            <CornerDownLeft class="optional" :size="12" />
          </button>
        </div>

        <div class="api-panes">
          <button v-for="item in panes" :key="item.name" :class="{ active: item.name === tab.pane }" @click="tab.pane = item.name">
            <component :is="item.icon" v-if="item.icon" :size="14" />
            {{ item.name }}<span v-if="item.count" class="api-count">{{ item.count }}</span>
          </button>
        </div>
        <div class="api-fields">
          <Pairs v-if="tab.pane === '查询参数'" :rows="spec.params" title="参数" notes @edit="updateUrl" />
          <Pairs v-else-if="tab.pane === '请求头'" :rows="spec.headers" title="请求头" notes />
          <template v-else-if="tab.pane === '请求体'">
            <div v-if="noBody" class="api-empty">{{ spec.method }} 请求不携带请求体</div>
            <div v-else class="api-body-input">
              <div class="api-form-row">
                <label v-for="option in ['无', 'JSON', '表单', '文本']" :key="option"><input v-model="spec.bodyType" type="radio" :value="option" />{{ option }}</label>
                <span class="spacer"></span>
                <button v-if="spec.bodyType === 'JSON'" class="btn sm ghost" @click="formatBody"><Braces :size="14" />格式化</button>
              </div>
              <template v-if="spec.bodyType === '表单'">
                <Pairs :rows="spec.form" title="字段" notes />
                <span class="api-hint mono">application/x-www-form-urlencoded</span>
              </template>
              <textarea v-else-if="spec.bodyType !== '无'" v-model="spec.body" class="mono" aria-label="请求体内容" spellcheck="false" placeholder="输入请求体" />
            </div>
          </template>
          <div v-else-if="tab.pane === '认证'" class="api-form-row api-auth">
            <select v-model="spec.auth" class="input" aria-label="认证方式">
              <option>无需认证</option><option>Bearer Token</option><option>Basic Auth</option>
            </select>
            <input v-if="spec.auth === 'Bearer Token'" v-model="spec.token" type="password" class="input" autocomplete="off" aria-label="Bearer Token" placeholder="输入 Token 或环境变量" />
            <template v-if="spec.auth === 'Basic Auth'">
              <input v-model="spec.user" class="input" autocomplete="off" aria-label="用户名" placeholder="用户名" />
              <input v-model="spec.password" type="password" class="input" autocomplete="off" aria-label="密码" placeholder="密码" />
            </template>
            <span class="api-hint">认证信息仅用于当前标签页</span>
          </div>
          <div v-else class="api-form-row api-auth">
            <label>超时（秒）<input v-model.number="spec.timeout" class="input" type="number" min="1" max="60" /></label>
            <span class="api-hint">支持 1–60 秒 · 校验 TLS 证书 · 不自动跟随重定向</span>
            <label class="api-history-pref"><input v-model="spec.replay" type="checkbox" />在本页历史中保留此请求的地址、参数、非认证请求头和正文，供再次打开。</label>
          </div>
        </div>
      </section>

      <div v-show="!maximized" class="api-divider" title="拖动或使用上下键调整高度，双击或按回车恢复"
        role="separator" tabindex="0" aria-label="请求与响应区域高度" aria-orientation="horizontal" :aria-valuenow="composerPercent"
        @keydown="resizeByKey" @pointerdown="drag" @dblclick="composerHeight = null"></div>
      <section class="api-response">
        <div class="api-response-head">
          <strong>响应</strong>
          <template v-if="response">
            <span class="api-badge" :class="statusClass(response.status)">
              <span class="api-light"></span>{{ response.status }} {{ response.statusText }}
            </span>
            <span class="api-meta" :title="'收到响应头 ' + response.ttfb + ' ms'"><Clock3 :size="14" />{{ response.ms }} ms</span>
            <span class="api-meta"><Database :size="13" />{{ formatBytes(response.bytes) }}</span>
            <span v-if="stale" class="api-hint optional">上次响应</span>
          </template>
          <span class="spacer"></span>
          <button v-if="response?.body" class="icon-btn" title="查找响应内容" aria-label="查找响应内容" @click="findResponse"><Search :size="15" /></button>
          <button v-if="response" class="icon-btn" title="复制响应体" @click="copy(response.body)"><Copy :size="15" /></button>
          <button v-if="response" class="icon-btn" title="下载响应体" @click="download"><ArrowDownToLine :size="16" /></button>
          <button class="icon-btn" :title="maximized ? '还原' : '展开响应'" @click="maximized = !maximized">
            <component :is="maximized ? Minimize2 : Expand" :size="16" />
          </button>
        </div>
        <template v-if="response">
          <div class="api-panes">
            <button :class="{active: tab.detail === '响应体'}" @click="tab.detail = '响应体'">响应体</button>
            <button :class="{active: tab.detail === '响应头'}" @click="tab.detail = '响应头'">
              响应头<span class="api-count">{{ response.headers.length }}</span>
            </button>
            <button :class="{active: tab.detail === '校验'}" :aria-pressed="tab.detail === '校验'" @click="tab.detail = '校验'">
              校验<span class="api-count">{{ tab.checks.fields.length + 1 }}</span>
            </button>
            <span class="spacer"></span>
            <div v-if="tab.detail === '响应体' && !response.binary" class="api-toggle">
              <button :class="{chosen: tab.pretty}" @click="tab.pretty = true"><Braces :size="13" />格式化</button>
              <button :class="{chosen: !tab.pretty}" @click="tab.pretty = false">原始</button>
            </div>
            <span v-else-if="tab.detail === '响应体' && response.binary" class="api-hint">Base64</span>
          </div>
          <Code ref="code" v-if="tab.detail === '响应体'" :key="tab.id" :response="response" :pretty="tab.pretty" />
          <Checks v-else-if="tab.detail === '校验'" :key="tab.id" v-model="tab.checks" :response="response" :stale="stale" />
          <div v-else class="api-header-list mono">
            <div v-for="([key, value], i) in response.headers" :key="i"><span>{{ key }}</span><span>{{ value }}</span></div>
          </div>
        </template>
        <div v-else-if="tab.controller" class="api-empty"><LoaderCircle class="api-spin" :size="22" />等待响应…</div>
        <div v-else-if="tab.error" class="api-empty api-error"><CircleAlert :size="20" />{{ tab.error }}</div>
        <div v-else-if="spec.documentSource" class="api-empty"><Shield :size="23" />已从 {{ spec.documentSource }} 导入，发送前请核对地址和参数。</div>
        <div v-else class="api-empty"><Send :size="24" />发送请求后，在这里查看响应</div>
      </section>
    </div>

    <template #status>
      <span class="dot"></span><span>{{ env.name }}</span>
      <span class="optional">·</span><span class="optional">{{ tabs.length }} 个标签页</span>
    </template>
    <template #help>
      <p><kbd>Ctrl / ⌘</kbd> + <kbd>Enter</kbd> 发送或取消请求，<kbd>Ctrl / ⌘</kbd> + <kbd>S</kbd> 保存。</p>
      <p><kbd>Ctrl / ⌘</kbd> + <kbd>F</kbd> 查找响应正文。直接把 cURL 命令粘贴到地址栏，可预览并导入草稿。</p>
      <p>在集合侧栏选择「导入接口文档」，可预览本地 Postman v2.1 或 OpenAPI 3 的 JSON 文件，选为草稿或临时集合。</p>
      <p>拖动分隔线调整响应区高度，双击恢复。请求中的 <code v-pre>{{baseUrl}}</code> 指向当前环境的服务地址。内置示例只模拟写入。</p>
    </template>
  </Shell>

  <Documents ref="documents" @import="importDocuments" />
  <Runner ref="runner" :tabs="tabs" :saved="saved" :environments="environments" />
  <dialog ref="modal" class="modal api-modal" :aria-label="mode" @cancel.prevent="closeDialog" @close="resetDialog">
    <div class="api-modal-head"><strong>{{ mode }}</strong><button class="icon-btn" title="关闭" @click="closeDialog"><X :size="17" /></button></div>
    <CurlImport v-if="mode === '导入 cURL'" :value="importSource" @cancel="modal.close()" @import="importRequest" />
    <template v-else-if="mode === '关闭请求' && pendingClose">
      <p class="api-close-note">「{{ pendingClose.spec.name }}」{{ dirty(pendingClose) ? '有未保存的修改。' : '' }}{{ pendingClose.controller ? '关闭将中止当前请求。' : '' }}</p>
      <div class="api-modal-actions">
        <button class="btn" @click="modal.close()">取消</button>
        <button class="btn api-error" @click="discard(pendingClose); modal.close()">{{ dirty(pendingClose) ? '放弃修改' : '中止并关闭' }}</button>
        <button v-if="dirty(pendingClose)" class="btn primary" @click="beginSave">保存并关闭</button>
      </div>
    </template>
    <form v-else-if="mode === '保存请求'" @submit.prevent="save">
      <label>请求名称<input v-model="saveDraft.name" class="input" required maxlength="60" /></label>
      <label>集合<input v-model="saveDraft.group" class="input" required maxlength="40" list="api-groups" /></label>
      <datalist id="api-groups"><option v-for="name in new Set(saved.map(s => s.group))" :key="name">{{ name }}</option></datalist>
      <label class="api-check"><input v-model="saveDraft.persist" type="checkbox" />保留在此浏览器，下次打开时可用</label>
      <p class="api-hint">不保存认证面板凭证、常见密钥头和名称含变量且值为明文的请求头。地址、参数、其余请求头和正文会原样保存，请用环境变量代替敏感值。未勾选时仅保留到刷新。</p>
      <div class="api-modal-actions"><button class="btn" type="button" @click="modal.close()">取消</button><button class="btn primary">保存请求</button></div>
    </form>
    <form v-else-if="mode === '环境管理' && envDraft" class="api-environment" autocomplete="off" @submit.prevent="commitEnv">
      <div class="api-form-row">
        <select class="input" aria-label="切换环境" :value="draftIndex" @change="changeEnvironment">
          <option v-for="(item, i) in environments" :key="item.id" :value="i">{{ item.name }}</option>
          <option v-if="draftIndex >= environments.length" :value="draftIndex">新环境</option>
        </select>
        <button type="button" class="btn" @click="editEnvironment(environments.length)"><Plus :size="15" />新增环境</button>
      </div>
      <template v-if="envDraft.id === 'local'">
        <p class="api-hint">内置环境只读。示例请求由本机服务处理，不写入真实数据。</p>
        <div class="api-form-row mono">baseUrl <ArrowRight :size="14" />{{ baseUrl }}</div>
      </template>
      <template v-else>
        <label v-if="!envDraft.builtin">环境名称<input ref="envName" v-model="envDraft.name" class="input" maxlength="30" required /></label>
        <Pairs :key="envDraft.id" :rows="envDraft.variables" title="变量" masked />
        <label v-if="!envDraft.builtin" class="api-check">
          <input v-model="envDraft.remember" type="checkbox" />在此浏览器记住模板（仅名称和变量名）
        </label>
        <p class="api-hint">通过 <code v-pre>{{变量名}}</code> 引用。变量值仅在本页生效。刷新后从本地示例开始，请重新填写模板中的空值。</p>
      </template>
      <div class="api-env-tools">
        <template v-if="draftIndex < environments.length">
          <button type="button" class="btn sm ghost" title="复制环境" @click="editEnvironment(environments.length, true)">
            <CopyPlus :size="15" />复制环境结构
          </button>
          <span class="api-hint">仅复制变量名</span>
          <span class="spacer"></span>
          <button v-if="!envDraft.builtin" type="button" class="btn sm ghost api-error" @click="removeEnvironment">
            <Trash2 :size="14" />删除环境
          </button>
        </template>
      </div>
      <div class="api-modal-actions"><button class="btn" type="button" @click="closeDialog">取消</button>
        <button class="btn primary">{{ envDraft.id === 'local' ? '使用此环境' : '应用环境' }}</button>
      </div>
    </form>
    <template v-else-if="mode === '导出 cURL'">
      <textarea readonly class="mono" aria-label="cURL 命令" :value="curlText" @focus="$event.target.select()" />
      <p class="api-hint">命令包含展开后的环境变量和认证信息，请勿分享敏感数据。适用于 Bash 或 Zsh。</p>
      <div class="api-modal-actions"><button class="btn primary" @click="copy(curlText).then(ok => ok && modal.close())"><Copy :size="15" />复制 cURL</button></div>
    </template>
    <div v-if="dialogError" class="api-error" role="alert">{{ dialogError }}</div>
  </dialog>
</template>
