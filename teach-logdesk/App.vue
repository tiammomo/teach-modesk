<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronLeft, ChevronRight, CircleCheck, CircleHelp,
  ClipboardCheck, Download, FileText, ListFilter, Logs, RotateCcw, Search, ShieldCheck, Upload, X,
} from '@lucide/vue'
import Inspector from './Inspector.vue'
import { sampleLogs } from './demo.mjs'
import { readLogs, MAX_FILE, LEVELS, TRACE, byTime, dateTime, filterRows, histogram, toJSONL } from './model.mjs'

const sample = sampleLogs()
const incident = sample.find(row => row.traceId === TRACE && row.data.status === 503)
const rows = shallowRef(sample)
const source = ref('')
const command = /mac|iphone|ipad/i.test(navigator.platform) ? '⌘' : 'Ctrl'
const demo = computed(() => !source.value)
const services = computed(() => [...new Set(rows.value.map(row => row.service))].sort())
const query = ref(''), service = ref(''), level = ref(''), traceId = ref('')
const scope = shallowRef(null), hovered = shallowRef(null)
const newest = ref(true)
const page = ref(1)
const pageSize = 50
const inspected = shallowRef(incident)
const inspectorKey = ref(0)
const found = ref(false)
const complete = ref(false)
const desk = ref(null)
const compact = ref(window.innerWidth <= 1000)
let observer
const sideOpen = ref(true)
const mobileDetail = ref(null), list = ref(null), input = ref(null)
const importing = ref(null), exporting = ref(null)
const fileInput = ref(null), importText = ref(''), filename = ref(''), fileError = ref('')
const loading = ref(false)
const notice = ref('')
let timer, readId = 0

const available = computed(() => filterRows(rows.value, {
  query:query.value, service:service.value, traceId:traceId.value,
}))
const counts = computed(() => {
  const data = Object.fromEntries(LEVELS.map(level => [level,0]))
  for (const row of available.value) data[row.level]++
  return data
})
const filtered = computed(() => filterRows(available.value, {level:level.value}))
const bins = computed(() => histogram(filtered.value))
const undated = computed(() => filtered.value.length - bins.value.reduce((n, bin) => n+bin.count, 0))
const max = computed(() => Math.max(1, ...bins.value.map(bin => bin.count)))
const selected = computed(() => hovered.value || scope.value)
const axis = computed(() => {
  const values = bins.value
  if (!values.length) return []
  const first = values[0], last = values.at(-1)
  const step = first.end - first.start
  const stamp = time => {
    const text = dateTime(time)
    if (last.start-first.start >= 86400000) return text.slice(0,10)
    return text.slice(11, step >= 60000 ? 16 : step >= 1000 ? 19 : 23)
  }
  const labels = [stamp(first.start)]
  if (values.length > 4) labels.push(stamp(values[Math.floor(values.length/2)].start))
  if (values.length > 1) labels.push(stamp(last.start))
  return labels
})
const matches = computed(() => byTime(filterRows(filtered.value, {range:scope.value}), newest.value))
const pages = computed(() => Math.max(1, Math.ceil(matches.value.length / pageSize)))
const slice = computed(() => matches.value.slice((page.value-1)*pageSize, page.value*pageSize))
const chain = computed(() => {
  if (!inspected.value?.traceId) return []
  return byTime(filterRows(rows.value, {traceId:inspected.value.traceId}), false)
})
const hasFilter = computed(() => !!(query.value || service.value || level.value || traceId.value || scope.value))
const multiDay = computed(() => {
  const first = matches.value.find(r => r.time !== null)?.stamp.slice(0,10)
  return first && matches.value.some(r => r.time !== null && r.stamp.slice(0,10) !== first)
})

watch([query,service,traceId,level,rows], () => {
  scope.value = null
  hovered.value = null
}, {flush:'sync'})
watch(rows, () => { inspectorKey.value++ })
watch(matches, current => {
  page.value = 1
  if (list.value) list.value.scrollTop = 0
  if (!current.includes(inspected.value)) inspected.value = current[0] || null
})
watch(page, () => { if (list.value) list.value.scrollTop = 0 })

function interval(bin) {
  const start = dateTime(bin.start), end = dateTime(bin.end)
  if (bin.end-bin.start===1) return start
  const last = start.slice(0,10) === end.slice(0,10) ? end.slice(11) : end
  return start.replace(/\.000$/,'') + ' – ' + last.replace(/\.000$/,'')
}
function moveFocus(e, step) {
  const buttons = [...e.currentTarget.parentElement.querySelectorAll('button:not(:disabled)')]
  buttons[buttons.indexOf(e.currentTarget)+step]?.focus()
}
function resetFilters() {
  service.value = level.value = traceId.value = query.value = ''
  scope.value = hovered.value = null
}
function focusTrace(id) {
  resetFilters()
  traceId.value = id
  newest.value = false
  mobileDetail.value?.close()
}
function loadSample() {
  source.value = ''
  rows.value = sample
  resetFilters()
  newest.value = true
  page.value = 1
  sideOpen.value = true
  inspected.value = incident
}
function inspect(row, explicit = true) {
  inspected.value = row
  sideOpen.value = true
  if (compact.value && !mobileDetail.value.open) mobileDetail.value.showModal()
  if (!explicit || !demo.value || row.traceId !== TRACE) return
  if (row.data.status === 503) found.value = true
  if (found.value && row.data.status === 200 && !complete.value) {
    complete.value = true
    window.dispatchEvent(new CustomEvent('desk-complete', { detail:'log' }))
  }
}
function commute(delta) {
  page.value += delta
  if (slice.value.length && sideOpen.value) inspected.value = slice.value[0]
}
function exercise() {
  resetFilters()
  query.value = 'MO20261208108'
  newest.value = true
  inspectorKey.value++
  inspect(incident, false)
}
function syncLayout() {
  compact.value = desk.value.clientWidth <= 1000
  if (!compact.value) mobileDetail.value?.close()
}
function alertUser(text) {
  clearTimeout(timer)
  notice.value = text
  timer = setTimeout(() => {notice.value = ''}, 4200)
}
function openImport() {
  fileError.value = filename.value = importText.value = ''
  importing.value.showModal()
}
function cancelRead() {
  readId++
  loading.value = false
  fileInput.value.value = ''
  importText.value = filename.value = ''
}
async function selectFile(file) {
  if (!file) return
  cancelRead()
  const active = readId
  loading.value = true
  fileError.value = ''
  try {
    if (file.size > MAX_FILE) throw new Error('每次最多导入 2 MiB，请拆分文件。')
    const buffer = await file.arrayBuffer()
    if (active !== readId) return
    importText.value = new TextDecoder('utf-8', {fatal:true}).decode(buffer)
    filename.value = file.name
  } catch (error) {
    if (active === readId) fileError.value = error instanceof TypeError ? '无法读取，请检查 UTF-8 编码。' : error.message
  } finally {
    if (active === readId) loading.value = false
  }
}
function importNow() {
  let parsed
  try { parsed = readLogs(importText.value) }
  catch (error) { fileError.value = error.message; return }
  resetFilters()
  newest.value = true
  source.value = filename.value || '粘贴的日志'
  rows.value = parsed.rows
  sideOpen.value = true
  importing.value.close()
  alertUser('已导入 ' + rows.value.length + ' 条' + (parsed.malformed ? '，其中 ' + parsed.malformed + ' 行无效 JSON 按文本保留' : ''))
}
function download() {
  const href = URL.createObjectURL(new Blob([toJSONL(matches.value)], {type:'application/x-ndjson;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = href
  link.download = 'logdesk-results.jsonl'
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
  exporting.value.close()
}
function shortcuts(e) {
  if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
  if (e.key.toLowerCase()==='k' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    input.value.focus()
    input.value.select()
  }
}

onMounted(() => {
  // The lesson panel can resize the workspace without changing the viewport.
  syncLayout()
  observer = new ResizeObserver(syncLayout)
  observer.observe(desk.value)
  window.addEventListener('keydown',shortcuts)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  readId++
  observer?.disconnect()
  window.removeEventListener('keydown',shortcuts)
})
</script>

<template>
  <section ref="desk" class="logdesk" aria-label="日志检索工作区">
    <div class="toolbar">
      <div class="source">
        <Logs v-if="demo" :size="18"/><FileText v-else :size="18"/>
        <strong class="cut" :title="source">{{ source || '订单服务' }}</strong>
        <span v-if="demo" class="tag">示例</span>
        <button v-else type="button" class="icon" title="恢复示例" aria-label="恢复示例" @click="loadSample"><RotateCcw :size="15"/></button>
      </div>
      <label class="search">
        <Search :size="17"/>
        <input ref="input" v-model="query" aria-label="搜索日志" placeholder="搜索消息、服务、Trace ID 或字段" maxlength="180" spellcheck="false" autocomplete="off" @keydown.esc="query=''">
        <button v-if="query" type="button" class="icon" aria-label="清空搜索" @click="query='';input.focus()"><X :size="15"/></button>
        <kbd v-else>{{ command }} K</kbd>
      </label>
      <div class="actions">
        <button class="btn" aria-label="导出结果" :disabled="!matches.length" @click="exporting.showModal()"><Download :size="16"/><span>导出结果</span></button>
        <button class="btn primary" @click="openImport"><Upload :size="16"/>导入日志</button>
      </div>
    </div>
    <div class="layout">
      <section class="stream" aria-label="日志列表">
        <section class="chart" aria-label="日志分布">
          <div class="bar-head">
            <h2>日志分布</h2>
            <small>UTC+8</small>
            <small v-if="undated">无时间 {{ undated }}</small>
            <span class="spacer"/>
            <button v-if="demo" class="link" @click="exercise">
              <component :is="complete ? CircleCheck : CircleHelp" :size="15"/>订单排障
            </button>
          </div>
          <div class="legend" role="group" aria-label="级别筛选">
            <button :aria-pressed="!level" @click="level=''">全部 <b>{{ available.length }}</b></button>
            <template v-for="kind in LEVELS" :key="kind">
              <button v-if="counts[kind] || level===kind" :aria-pressed="level===kind" @click="level=level===kind?'':kind">
                <span class="dot" :class="kind"/>{{ kind }}<b>{{ counts[kind] }}</b>
              </button>
            </template>
          </div>
          <div v-if="bins.length" class="histogram">
            <div class="bars" @mouseleave="hovered=null">
              <button v-for="(bin,i) in bins" :key="bin.start" type="button"
                :aria-label="interval(bin)+'，'+bin.count+' 条日志'" :aria-pressed="scope===bin"
                :tabindex="i===0 ? 0 : -1" :disabled="!bin.count" :class="{dim:scope&&scope!==bin}"
                @mouseenter="hovered=bin" @focus="hovered=bin" @blur="hovered=null"
                @keydown.left.prevent="moveFocus($event,-1)" @keydown.right.prevent="moveFocus($event,1)"
                @click="scope=scope===bin?null:bin">
                <span v-for="kind in LEVELS" :key="kind" :class="[kind,{top:kind===LEVELS.findLast(k=>bin[k])}]" :style="{height:(100*bin[kind]/max)+'%'}"/>
              </button>
            </div>
            <div v-if="selected" class="chart-label">{{ interval(selected) }} · {{ selected.count }} 条</div>
            <div v-else class="axis"><span v-for="(label,i) in axis" :key="i">{{ label }}</span></div>
          </div>
          <p v-else class="uncharted">{{ filtered.length ? '日志中没有可识别的时间，以下按原始行号排列。' : '暂无匹配记录' }}</p>
        </section>
        <div class="controls">
          <h2>日志流 <span>{{ matches.length }}</span></h2>
          <span class="spacer"/>
          <button v-if="hasFilter" class="link" @click="resetFilters">重置</button>
          <label class="select">
            <ListFilter :size="15"/>
            <select v-model="service" aria-label="筛选服务">
              <option value="">全部服务</option>
              <option v-for="name in services" :key="name" :value="name">{{ name }}</option>
            </select>
          </label>
          <button class="btn sort" :disabled="!bins.length" @click="newest=!newest">
            <component :is="newest ? ArrowDownWideNarrow : ArrowUpNarrowWide" :size="15"/>
            {{ !bins.length ? '原始顺序' : newest ? '最新优先' : '最早优先' }}
          </button>
        </div>
        <div v-if="scope || traceId" class="chips">
          <button v-if="traceId" class="tag" @click="traceId=''"><span class="cut">{{ traceId }}</span><X :size="14"/></button>
          <button v-if="scope" class="tag" @click="scope=null">{{ interval(scope) }}<X :size="14"/></button>
        </div>
        <div class="record heading"><span>{{ bins.length ? '时间' : '行号' }}</span><span>级别</span><span>服务</span><span>消息</span></div>
        <div v-if="slice.length" ref="list" class="records">
          <button v-for="(row,i) in slice" :key="row.id" class="record" :class="{chosen:inspected===row && (compact || sideOpen)}"
            :tabindex="inspected===row || (!slice.includes(inspected)&&!i) ? 0 : -1"
            @keydown.up.prevent="moveFocus($event,-1)" @keydown.down.prevent="moveFocus($event,1)" @click="inspect(row)">
            <span class="stamp" :title="row.stamp"><span v-if="multiDay && row.time!==null">{{row.stamp.slice(0,10)}}</span>{{ row.time===null ? '#'+row.id : row.stamp.slice(11) }}</span>
            <span class="level" :class="row.level">{{ row.level }}</span>
            <span class="service cut" :title="row.service">{{ row.service }}</span>
            <span class="message cut" :title="row.message">{{ row.message }}</span>
          </button>
        </div>
        <div v-else class="empty">
          <Search :size="22"/>
          <p>没有找到匹配的日志</p>
          <button class="link" @click="resetFilters">清除筛选条件</button>
        </div>
        <footer class="pager">
          <span>共 {{ matches.length }} 条</span>
          <span class="spacer"/>
          <button class="icon" aria-label="上一页" :disabled="page===1" @click="commute(-1)"><ChevronLeft :size="16"/></button>
          <span>{{ page }} / {{ pages }}</span>
          <button class="icon" aria-label="下一页" :disabled="page===pages" @click="commute(1)"><ChevronRight :size="16"/></button>
        </footer>
      </section>
      <dialog v-if="compact" ref="mobileDetail" class="mobile-detail" aria-label="日志详情">
        <Inspector v-if="inspected" :key="inspectorKey" :row="inspected" :chain="chain" :demo="demo" :found="found" :complete="complete"
          @close="mobileDetail.close()" @trace="focusTrace" @select="inspect"/>
      </dialog>
      <Inspector v-else-if="inspected && sideOpen" :key="inspectorKey" :row="inspected" :chain="chain" :demo="demo" :found="found" :complete="complete"
        @close="sideOpen=false" @trace="focusTrace" @select="inspect"/>
    </div>

    <dialog ref="importing" class="modal" aria-labelledby="import-title" @close="cancelRead">
      <div class="modal-head"><h2 id="import-title">导入日志</h2><button class="icon" aria-label="关闭导入" @click="importing.close()"><X :size="17"/></button></div>
      <p>支持 UTF-8 的 JSONL 和普通文本，每行一条。最多 2 MiB、10,000 条。导入会替换当前日志。</p>
      <input ref="fileInput" aria-label="日志文件" type="file" hidden accept=".jsonl,.log,.txt,.ndjson,.json,text/plain" @change="selectFile($event.target.files[0])">
      <button class="dropzone" @click="fileInput.click()" @dragover.prevent @drop.prevent="selectFile($event.dataTransfer.files[0])">
        <Upload :size="20"/><strong>{{ loading ? '正在读取' : filename || '选择文件或拖放至此' }}</strong>
      </button>
      <textarea v-model="importText" :disabled="loading" @input="filename='';fileError=''" aria-label="粘贴日志" placeholder="也可以直接粘贴日志文本" autocomplete="off" spellcheck="false"/>
      <p v-if="fileError" class="error" role="alert">{{ fileError }}</p>
      <p class="notice"><ShieldCheck :size="16"/>仅在当前页面解析。请先移除敏感数据。</p>
      <div class="actions"><button class="btn" @click="importing.close()">取消</button><button class="btn primary" :disabled="loading" @click="importNow">开始导入</button></div>
    </dialog>
    <dialog ref="exporting" class="modal" aria-labelledby="export-title">
      <div class="modal-head"><h2 id="export-title">导出 {{ matches.length }} 条日志</h2><button class="icon" aria-label="关闭导出" @click="exporting.close()"><X :size="17"/></button></div>
      <p>JSONL 包含所有匹配页的时间、级别、服务名、链路 ID 和消息，按当前排序下载。</p>
      <p class="notice"><ShieldCheck :size="16"/>已遮蔽常见凭据字段，消息与标识仍可能含有敏感信息，请先核对再分享。</p>
      <div class="actions"><button class="btn" @click="exporting.close()">取消</button><button class="btn primary" @click="download"><Download :size="16"/>下载 JSONL</button></div>
    </dialog>
    <div v-if="notice" class="toast" role="status"><ClipboardCheck :size="15"/>{{ notice }}</div>
  </section>
</template>

<style scoped src="./workspace.css"></style>
