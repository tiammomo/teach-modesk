<script setup>
import { computed, nextTick, onBeforeUnmount, onBeforeUpdate, onMounted, onUpdated, ref, watch } from 'vue'
import {
  ArrowDown, ArrowUp, ArrowUpFromLine, ChevronRight, CircleAlert, Download, Eye, EyeOff,
  File, FileText, Folder, FolderOpen, House, Link2, Logs, LoaderCircle, LockKeyhole, PencilLine,
  RefreshCw, Search, X,
} from '@lucide/vue'
import SshLogs from './ssh-logs.vue'
import { demoFiles } from './ssh-demo-files.js'
import { downloadLimit, formatBytes, joinPath, timeout, validPath } from './ssh-files.js'

const props = defineProps({ demo: Boolean, send: Function, active: Boolean, reserveTail: Function })
const emit = defineEmits(['close'])
const folder = ref({ entries: [], path: '' })
const preview = ref(null)
const reading = ref(false)
const logs = ref(null)
const openLog = ref(null)
let listScroll = 0
function readLog() {
  if (preview.value?.text == null || !props.active) return
  cancel()
  dismiss()
  listScroll = list.value.scrollTop
  reading.value = true
}
async function returnToFile() {
  reading.value = false
  await nextTick()
  if (list.value) list.value.scrollTop = listScroll
  if (props.active) openLog.value?.focus()
}
const filter = ref('')
const hidden = ref(false)
const by = ref('name')
const desc = ref(false)
const panel = ref(null)
const search = ref(null)
const manual = ref(false)
const pathField = ref(null)
const pathText = ref('')
const trail = ref(null)
const list = ref(null)
const reader = ref(null)
const pending = ref(null)
const problem = ref('')
const failed = ref(null)
const columns = { name: '名称', size: '大小', modified: '修改时间' }
const collator = new Intl.Collator('zh-CN', { numeric: true })
const time = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const crumbs = computed(() => {
  const parts = folder.value.path.split('/').filter(Boolean)
  return parts.map((name, i) => ({ name, path: '/' + parts.slice(0, i + 1).join('/') }))
})
const entries = computed(() => {
  const term = filter.value.toLowerCase()
  return folder.value.entries.filter(row =>
    (hidden.value || !row.name.startsWith('.')) && row.name.toLowerCase().includes(term)
  ).sort((a, b) => {
    const dir = Number(b.kind === 'dir') - Number(a.kind === 'dir')
    if (dir) return dir
    const name = collator.compare(a.name, b.name)
    const value = by.value === 'name' ? name : (a[by.value] ?? -1) - (b[by.value] ?? -1)
    return (desc.value ? -value : value) || name
  })
})
function sort(column) {
  desc.value = by.value === column ? !desc.value : column !== 'name'
  by.value = column
  list.value.scrollTop = 0
}
function allowed(entry) {
  return entry.size != null && entry.size <= downloadLimit
}
function dismiss() {
  problem.value = ''
  failed.value = null
}
function editPath() {
  const previous = failed.value?.action === 'list' ? failed.value.path : null
  pathText.value = previous && previous !== '.' ? previous : folder.value.path || '/'
  dismiss()
  manual.value = true
  nextTick(() => pathField.value?.select())
}
function focus() {
  if (reading.value) logs.value?.focus()
  else if (manual.value) pathField.value?.focus()
  else search.value?.focus({ preventScroll: true })
}
// When navigation or cancellation removes the focused control, keep Esc
// and keyboard navigation inside this pane. Never steal focus from a PTY.
let hadFocus = false
onBeforeUpdate(() => { hadFocus = panel.value?.contains(document.activeElement) })
onUpdated(() => {
  if (hadFocus && props.active && document.activeElement === document.body) focus()
})
function closePath() {
  manual.value = false
  dismiss()
  focus()
}
function escape(event) {
  if (event.isComposing) return
  if (pending.value) cancel()
  else if (manual.value) closePath()
  else if (preview.value) { preview.value = null; focus() }
  else emit('close', event)
}
let timer
function cancel() {
  const job = pending.value
  if (!job) return
  clearTimeout(timer)
  pending.value = null
  if (!props.demo) props.send({ type: 'files', id: job.id, action: 'cancel' })
}
function request(action, path, name) {
  if (!props.active) return
  cancel()
  dismiss()
  if (path !== '.' && !validPath(path)) {
    problem.value = '请使用绝对路径，去掉末尾斜线及 . 或 .. 路径段。'
    return
  }
  manual.value = false
  if (action === 'preview') preview.value = null
  const job = { id: crypto.randomUUID(), action, path, name }
  pending.value = job
  if (props.demo) return receive({ id: job.id, ...demoFiles(job) })
  timer = setTimeout(() => {
    cancel()
    problem.value = '等待超时，请检查连接。'
    failed.value = job
  }, timeout + 3000)
  if (!props.send({ type: 'files', id: job.id, action, path })) receive({ id: job.id, error: '本机通道未连接。' })
}
function saveFile(name, data) {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  if (bytes.length > downloadLimit) throw new Error()
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = name.replace(/[<>:"/\\|?*]/g, '_')
    link.click()
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}
function receive(result) {
  if (reading.value) return logs.value?.receive(result)
  const job = pending.value
  if (!job || result.id !== job.id) return
  clearTimeout(timer)
  pending.value = null
  if (result.error) {
    problem.value = result.error
    failed.value = job
  } else if (job.action === 'list') {
    if (folder.value.path !== result.path) filter.value = ''
    folder.value = result
    preview.value = null
    nextTick(() => {
      if (trail.value) trail.value.scrollLeft = trail.value.scrollWidth
      if (list.value) list.value.scrollTop = 0
    })
  } else if (job.action === 'preview') {
    preview.value = { ...result, name: job.name, path: job.path }
    nextTick(() => {
      if (reader.value) reader.value.scrollTop = 0
      if (props.active) reader.value?.scrollIntoView({ block: 'nearest' })
    })
  } else if (props.active) {
    try { saveFile(job.name, result.data) }
    catch { problem.value = '无法下载文件，请重试。'; failed.value = job }
  }
}
function open(row) {
  request(row.kind === 'dir' ? 'list' : 'preview', joinPath(folder.value.path, row.name), row.name)
}
watch(() => props.active, active => {
  if (!active && pending.value?.action === 'download') cancel()
})
onMounted(() => {
  focus()
  request('list', '.')
})
onBeforeUnmount(cancel)
function showExample() {
  if (!props.demo || !props.active) return
  request('list', '/home/demo/logs')
  request('preview', '/home/demo/logs/access.log', 'access.log')
}
defineExpose({ receive, focus, showExample })
</script>

<template>
  <section ref="panel" class="ssh-files" :class="{'sf-reading':reading}" aria-label="只读文件浏览器" @keydown.esc.stop.prevent="escape">
    <SshLogs v-if="reading" ref="logs" :source="preview" :active="active" :demo="demo" :send="send" :reserve-tail="reserveTail" @close="returnToFile" />
    <template v-else>
    <header class="sf-title">
      <FolderOpen :size="17" /><strong>文件</strong>
      <span class="sf-mode"><LockKeyhole :size="11" />{{ demo ? '本地演示' : 'SFTP' }} · 只读</span>
      <span class="spacer"></span>
      <button class="icon-btn" title="刷新目录" @click="request('list', folder.path || '.')"><RefreshCw :size="14" /></button>
      <button class="icon-btn" title="关闭文件浏览器" @click="$emit('close', $event)"><X :size="16" /></button>
    </header>
    <div class="sf-nav">
      <button class="icon-btn" title="返回主目录" @click="request('list', '.')"><House :size="15" /></button>
      <button class="icon-btn" title="上一级目录" :disabled="!crumbs.length" @click="request('list', crumbs.at(-2)?.path || '/')"><ArrowUpFromLine :size="15" /></button>
      <form v-if="manual" @submit.prevent="request('list', pathText)">
        <input ref="pathField" class="mono" v-model="pathText" aria-label="绝对路径" maxlength="4096" spellcheck="false" />
        <button class="icon-btn" title="前往目录"><ChevronRight :size="15" /></button>
      </form>
      <nav v-else ref="trail" class="mono" aria-label="目录路径">
        <button title="根目录" @click="request('list','/')">/</button>
        <template v-for="(part,i) in crumbs" :key="part.path">
          <ChevronRight v-if="i" :size="12" />
          <button :title="part.path" @click="request('list', part.path)">{{ part.name }}</button>
        </template>
      </nav>
      <button class="icon-btn" :title="manual ? '取消编辑路径' : '输入路径'" @click="manual ? closePath() : editPath()">
        <component :is="manual ? X : PencilLine" :size="14" />
      </button>
    </div>
    <div class="sf-search">
      <label><Search :size="14" /><input ref="search" type="search" v-model="filter" placeholder="筛选当前目录" aria-label="筛选当前目录" maxlength="255" /></label>
      <button :aria-pressed="hidden" title="显示隐藏文件" @click="hidden=!hidden">
        <component :is="hidden ? Eye : EyeOff" :size="14" />隐藏项</button>
    </div>
    <div v-if="pending" class="sf-status" role="status">
      <LoaderCircle class="sf-spin" :size="14" />{{ pending.action==='download' ? '正在下载…' : '正在读取…' }}
      <span class="spacer"></span><button @click="cancel">取消</button>
    </div>
    <div v-else-if="problem" class="sf-status sf-error" role="alert">
      <CircleAlert :size="15" />{{ problem }}<span class="spacer"></span>
      <button v-if="failed" @click="request(failed.action, failed.path, failed.name)">重试</button>
      <button title="关闭提示" @click="dismiss"><X :size="14" /></button>
    </div>
    <div class="sf-head sf-row">
      <button v-for="(label,key) in columns" :key="key" :class="'sf-'+key" :title="'按'+label+'排序'" @click="sort(key)">
        {{ label }}<component v-if="by===key" :is="desc ? ArrowDown : ArrowUp" :size="12" />
      </button>
    </div>
    <div ref="list" class="sf-list">
      <div v-for="row in entries" :key="row.name" class="sf-row" :class="{ 'sf-picked': preview?.name===row.name }">
        <button class="sf-open" :class="row.kind" :title="row.name"
          :disabled="!['dir','file'].includes(row.kind)" @click="open(row)">
          <component :is="row.kind==='dir' ? Folder : row.kind==='link' ? Link2 : row.kind==='file' ? FileText : File" :size="16" />
          <bdi class="truncate">{{ row.name }}</bdi>
        </button>
        <span class="sf-size">{{ row.kind==='file' ? formatBytes(row.size) : row.kind==='link' ? '链接' : '—' }}</span>
        <span class="sf-modified" :title="row.modified != null ? new Date(row.modified * 1000).toLocaleString() : ''">{{ row.modified != null ? time.format(row.modified*1000) : '—' }}</span>
        <button v-if="row.kind==='file'" class="icon-btn" :title="allowed(row) ? '下载 '+row.name : '只可下载已知大小且不超过 2 MiB 的文件'"
          :disabled="!allowed(row)" @click="request('download', joinPath(folder.path, row.name), row.name)"><Download :size="14" /></button>
      </div>
      <p v-if="folder.path && !entries.length" class="sf-empty">{{ filter ? '没有匹配的文件' : '当前没有可见的文件' }}</p>
      <p v-if="folder.truncated || folder.skipped" class="sf-note">列表不完整，最多检查 500 项，已跳过 {{ folder.skipped }} 个无效名称。</p>
    </div>
    <section v-if="preview" class="sf-preview" aria-label="文件预览">
      <header>
        <FileText :size="15" /><strong class="truncate" :title="preview.name">{{ preview.name }}</strong>
        <span class="spacer"></span><span>{{ formatBytes(preview.size) }}</span>
        <button v-if="preview.text!==null" ref="openLog" class="sf-reader-button" title="打开日志阅读器" @click="readLog"><Logs :size="15" />日志阅读</button>
        <button v-if="allowed(preview)" class="icon-btn" title="下载原文件" @click="request('download', preview.path, preview.name)"><Download :size="14" /></button>
        <button class="icon-btn" title="关闭预览" @click="preview=null"><X :size="15" /></button>
      </header>
      <p v-if="preview.truncated" class="sf-note">仅预览前 64 KiB</p>
      <pre ref="reader" tabindex="0">{{ preview.text === null ? '二进制或非 UTF-8 文件，无法预览。' : preview.text || '空文件' }}</pre>
    </section>
    <footer><span>{{ entries.length }} 项</span><span class="spacer"></span>预览 64 KiB · 下载 ≤ 2 MiB</footer>
    </template>
  </section>
</template>

<style scoped>
.ssh-files {
  --sf-base:#171f30; --sf-layer:#1e293e; --sf-field:#111827; --sf-edge:#303d56; --sf-txt:#e1e9fa;
  --sf-dim:#acbad4; --sf-accent:#a9baff; --sf-tint:#2e3e69; --sf-gold:#f5c978; --sf-err:#ffa7ae;
  color-scheme:dark; width:clamp(364px,43%,550px); display:flex; flex-direction:column; overflow:auto; min-height:0;
  font-size:12px; color:var(--sf-txt); background:var(--sf-base); border-left:1px solid var(--sf-edge);
  scrollbar-color:var(--sf-edge) transparent; scrollbar-width:thin; container-type:inline-size;
}
.ssh-grove .ssh-files {
  --sf-base:#102c29; --sf-layer:#203e39; --sf-field:#0b2423; --sf-edge:#31504c; --sf-accent:#86dfcf; --sf-tint:#1d4c46;
}
.ssh-daylight .ssh-files {
  color-scheme:light; --sf-base:#fbfcff; --sf-layer:#eef2f8; --sf-field:white; --sf-edge:#dce3f1; --sf-txt:#283552;
  --sf-dim:#596883; --sf-accent:#414fb4; --sf-tint:#e4ebff; --sf-gold:#a16316; --sf-err:#b23856;
}
@container (max-width:760px) { .ssh-content .ssh-files { width:100%; border-left:none; } }
.ssh-files > :not(.sf-list, .sf-preview, .sf-log) { flex:none; }
.ssh-files.sf-reading { width:100%; border:0; }
.sf-reader-button { flex:none; gap:4px; padding:4px 7px; color:var(--sf-accent); background:var(--sf-base); border:1px solid var(--sf-edge); }
@container (max-width:370px) {
  .sf-preview header { gap:3px; padding-inline:8px; }
  .sf-preview header > span:not(.spacer) { display:none; }
}
.ssh-files :is(header,footer,form,nav,label,.sf-nav,.sf-search,.sf-status,.sf-open) { display:flex; align-items:center; min-width:0; gap:7px; }
.ssh-files .icon-btn { flex:none; width:26px; height:26px; color:var(--sf-dim); }
.ssh-files button:hover:enabled, .ssh-files button[aria-pressed=true] { background:var(--sf-tint); color:var(--sf-txt); }
.ssh-files button:focus-visible, .ssh-files pre:focus-visible { outline-color:var(--sf-accent); }
.ssh-files strong { font-weight:560; }
.sf-title { padding:9px 12px 3px 16px; font-size:14px; }
.sf-title > svg, .sf-preview header > svg { color:var(--sf-accent); }
.sf-mode { display:flex; align-items:center; gap:4px; padding:2px 6px; border-radius:5px; background:var(--sf-layer); color:var(--sf-dim); font-size:11px; }
.ssh-files .sf-nav { gap:2px; padding:5px 11px 7px; }
.sf-nav nav, .sf-nav form { flex:1; margin-inline:3px; gap:2px; }
.sf-nav nav { overflow:auto; scrollbar-width:thin; }
.sf-nav nav button { flex:none; max-width:180px; display:block; overflow:hidden; text-overflow:ellipsis; padding:3px 5px; color:var(--sf-dim); }
.sf-nav nav button:last-child { color:var(--sf-accent); font-weight:600; }
.sf-search { padding:0 14px 12px; }
.sf-search label, .sf-nav form {
  flex:1; height:30px; padding-inline:9px; border:1px solid var(--sf-edge); border-radius:6px;
  background:var(--sf-field); color:var(--sf-dim);
}
.sf-search label:focus-within, .sf-nav form:focus-within { border-color:var(--sf-accent); }
.ssh-files input { flex:1; color:var(--sf-txt); outline:0; width:0; }
.ssh-files input::placeholder { color:var(--sf-dim); }
.sf-search button { color:var(--sf-dim); padding:5px 7px; font-size:11px; }
.sf-row { display:grid; grid-template-columns:minmax(0,1fr) 62px 82px 26px; gap:7px; align-items:center; padding:0 11px 0 16px; height:38px; }
.sf-head { background:var(--sf-layer); color:var(--sf-dim); border-block:1px solid var(--sf-edge); font-size:11px; height:30px; }
.sf-head button { justify-content:start; gap:3px; height:24px; }
.sf-head button.sf-size { justify-content:end; }
.sf-head button.sf-modified { justify-content:center; }
.sf-list { flex:1; min-height:96px; overflow:auto; }
.sf-list .sf-row { border-bottom:1px solid color-mix(in srgb,var(--sf-edge) 55%,transparent); }
.sf-list .sf-row:hover { background:var(--sf-layer); }
.sf-list .sf-picked { background:var(--sf-tint); }
.sf-row .sf-open { height:100%; justify-content:start; text-align:left; }
.sf-open bdi, .sf-preview strong, .sf-nav nav button { white-space:pre; unicode-bidi:isolate; }
.sf-open svg { color:var(--sf-accent); }
.sf-open.dir svg { color:var(--sf-gold); fill:color-mix(in srgb,var(--sf-gold) 24%,transparent); }
.sf-list .sf-open:hover:enabled { background:none; color:var(--sf-accent); }
.sf-size,.sf-modified,footer { color:var(--sf-dim); font-variant-numeric:tabular-nums; white-space:nowrap; font-size:11px; text-align:right; }
.sf-modified { text-align:center; }
.sf-preview { flex:1; min-height:145px; display:flex; flex-direction:column; border-top:1px solid var(--sf-edge); background:var(--sf-field); }
.sf-preview header { padding:5px 11px 5px 16px; background:var(--sf-layer); }
.sf-preview header span { color:var(--sf-dim); white-space:nowrap; font-size:11px; }
.sf-preview pre { padding:14px 16px; white-space:pre-wrap; overflow-wrap:anywhere; tab-size:4; line-height:1.9; flex:1; overflow:auto; }
.sf-empty { padding:22px 12px; text-align:center; color:var(--sf-dim); }
.sf-status,.sf-note { color:var(--sf-accent); background:var(--sf-layer); padding:7px 14px; }
.sf-error { color:var(--sf-err); }
.sf-status button { flex:none; padding:2px 6px; }
.sf-spin { animation:sf-spin 1s linear infinite; }
@keyframes sf-spin { to { transform:rotate(360deg); } }
.ssh-files footer { padding:8px 16px; border-top:1px solid var(--sf-edge); }
@container (max-width:395px) {
  .sf-row { grid-template-columns:minmax(0,1fr) 65px 26px; }
  .sf-modified { display:none; }
}
</style>
