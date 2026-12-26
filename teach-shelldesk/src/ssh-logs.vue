<script setup>
import { computed, nextTick, onBeforeUnmount, onBeforeUpdate, onMounted, onUpdated, ref, shallowRef, watch } from 'vue'
import {
  ArrowDownToLine, ArrowLeft, ArrowUpToLine, ChevronDown, ChevronUp, CircleAlert,
  Copy, FileText, ListFilter, LoaderCircle, Pause, Play, Search, TableProperties, X,
} from '@lucide/vue'
import { demoFiles } from './ssh-demo-files.js'
import { formatBytes, timeout } from './ssh-files.js'
import { logLines, logMatches, tailChange } from './ssh-logs.js'

const props = defineProps({ source: Object, demo: Boolean, send: Function, active: Boolean, reserveTail: Function })
const emit = defineEmits(['close'])
const area = ref(null)
const field = ref(null)
const view = ref(null)
const term = ref('')
const selected = ref('all')
const cursor = ref(0)
const tail = shallowRef(null)
const following = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const status = ref('')
const copied = ref('')
const refreshed = ref('')
const interval = 2000
const labels = { all: '全部', info: 'INFO', warn: 'WARN', error: 'ERROR', debug: 'DEBUG', other: '其他' }
const frame = computed(() => tail.value ?? props.source)
const lines = computed(() => logLines(frame.value.text, !!tail.value))
const matches = computed(() => logMatches(lines.value.rows, term.value, selected.value))
const range = computed(() => {
  const sample = frame.value
  if (!tail.value) return sample.truncated ? '开头 64 KiB' : '完整预览'
  if (!sample.size) return '空文件'
  const positions = sample.end > sample.start ? (sample.start + 1).toLocaleString() + '–' + sample.end.toLocaleString() : '0'
  return '末尾 · 字节 ' + positions + ' / ' + sample.size.toLocaleString()
})
const lineRange = computed(() => {
  const { rows, total } = lines.value
  if (!total) return '0 行'
  const prefix = tail.value?.start ? '片段行号 ' : '行号 '
  return prefix + rows[0].number + '–' + rows.at(-1).number + (total > rows.length ? ' / ' + total : '')
})
let activeId, poll, deadline, copyTimer
let tick = 0
let previous = !props.source.truncated && Number.isSafeInteger(props.source.size)
  ? { ...props.source, start: 0, end: props.source.size } : null
function pause(message = '') {
  clearTimeout(poll)
  clearTimeout(deadline)
  following.value = false
  busy.value = false
  status.value = message
  if (activeId && !props.demo) props.send({ type:'files', action:'cancel', id:activeId })
  activeId = null
}
function leave() {
  pause()
  emit('close')
}
function focus() { field.value?.focus({ preventScroll:true }) }
// Keep keyboard navigation in the reader when its focused action disappears.
let hadFocus = false
onBeforeUpdate(() => { hadFocus = area.value?.contains(document.activeElement) })
onUpdated(() => {
  if (hadFocus && props.active && document.activeElement === document.body) focus()
})
function closeOrPause(event) {
  if (event.isComposing) return
  if (following.value || busy.value) pause('已暂停')
  else if (term.value) { term.value=''; focus() }
  else leave()
}
function suspend() {
  if (following.value || busy.value) pause('已暂停，返回后可手动继续')
}
function visibility() {
  if (document.hidden) suspend()
}
function focusChanged(event) {
  if (area.value && !area.value.closest('.ssh-pane')?.contains(event.target)) suspend()
}
function receive(result) {
  if (!activeId || result.id !== activeId) return
  clearTimeout(deadline)
  activeId = null
  busy.value = false
  if (result.error || typeof result.text !== 'string') {
    pause()
    error.value = result.error || '读取失败，请重试。'
    return
  }
  const change = tailChange(previous, result)
  if (change) notice.value = change
  previous = result
  refreshed.value = new Date().toLocaleTimeString('zh-CN',{ hour12:false })
  // Do not move a user's selected hit or viewport on an unchanged poll.
  const current = tail.value
  if (!current || current.start !== result.start || current.end !== result.end || current.text !== result.text || current.size !== result.size) {
    tail.value = result
    cursor.value = Math.max(0, matches.value.length - 1)
    nextTick(() => { if (view.value) view.value.scrollTop = view.value.scrollHeight })
  }
  if (following.value) poll = setTimeout(load, interval)
}
function load() {
  if (!props.active || document.hidden) return suspend()
  if (activeId) return
  busy.value = true
  const wait = props.reserveTail()
  if (wait > 0) {
    poll = setTimeout(load, wait)
    return
  }
  const id = activeId = crypto.randomUUID()
  const job = { type:'files', action:'tail', id, path:props.source.path }
  if (props.demo) {
    if (following.value) tick++
    receive({ id, ...demoFiles({ ...job, tick }) })
    return
  }
  deadline = setTimeout(() => {
    pause()
    error.value = '等待网关超时，已停止读取。'
  }, timeout + 3000)
  if (!props.send(job)) receive({ id, error:'本机通道未连接。' })
}
function start(follow) {
  if (!props.active || document.hidden) return
  pause()
  error.value = ''
  following.value = follow
  load()
}
function showStart() {
  pause()
  error.value = notice.value = refreshed.value = ''
  tail.value = null
  cursor.value = 0
  if (view.value) view.value.scrollTop = 0
}
function find(step) {
  const n = matches.value.length
  if (!n) return
  cursor.value = (cursor.value + step + n) % n
  view.value?.children[cursor.value]?.scrollIntoView({ block:'nearest' })
}
function matchText() { return matches.value.map(row => row.text).join('\n') }
async function copy() {
  try {
    await navigator.clipboard.writeText(matchText())
    copied.value = '已复制匹配行'
  } catch { copied.value = '无法复制，请选择文本手动复制。' }
  clearTimeout(copyTimer)
  copyTimer = setTimeout(() => { copied.value='' }, 2200)
}
function inspect() {
  if (following.value || busy.value) pause('已暂停')
  window.dispatchEvent(new CustomEvent('desk-inspect', {
    detail:{ text:matchText(), label:'日志匹配行', format:'lines' },
  }))
}
function shortcut(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='f' && !event.isComposing) {
    event.preventDefault()
    event.stopPropagation()
    field.value?.select()
  }
}
watch([term, selected], () => {
  cursor.value = 0
  if (view.value) view.value.scrollTop = 0
})
watch(() => props.active, active => { if (!active) suspend() })
onMounted(() => {
  focus()
  document.addEventListener('visibilitychange', visibility)
  document.addEventListener('focusin', focusChanged)
  window.addEventListener('pagehide', suspend)
})
onBeforeUnmount(() => {
  pause()
  clearTimeout(copyTimer)
  document.removeEventListener('visibilitychange', visibility)
  document.removeEventListener('focusin', focusChanged)
  window.removeEventListener('pagehide', suspend)
})
defineExpose({ receive, focus })
</script>

<template>
  <section ref="area" class="sf-log" aria-label="日志阅读器" @keydown="shortcut" @keydown.esc.stop.prevent="closeOrPause">
    <header>
      <button class="tool" title="返回文件预览" @click="leave"><ArrowLeft :size="17" /></button>
      <FileText class="file-icon" :size="17" />
      <strong class="truncate mono" :title="source.name">{{ source.name }}</strong>
      <span class="origin">{{ demo ? '本地演示' : 'SFTP' }} · 只读</span>
      <span class="spacer" />
      <button v-if="tail" class="tool head" title="回到打开时的文件预览" @click="showStart"><ArrowUpToLine :size="15" /><span>开头</span></button>
      <button class="tool read" :disabled="busy || following" title="查看末尾" @click="start(false)">
        <ArrowDownToLine :size="15" /><span>查看末尾</span>
      </button>
      <button v-if="busy && !following" class="action" @click="pause('已取消读取')"><X :size="14" />取消读取</button>
      <button v-else class="action" :class="{live:following}" :title="following ? '暂停跟随' : '每 2 秒检查一次日志末尾'"
        @click="following ? pause('已暂停') : start(true)">
        <component :is="following ? Pause : Play" :size="13" fill="currentColor"/>{{ following ? '暂停跟随' : '开始跟随' }}
      </button>
    </header>
    <div class="tools">
      <label class="query">
        <Search :size="15" />
        <input type="search" ref="field" v-model="term" spellcheck="false" autocomplete="off"
          maxlength="200" placeholder="搜索当前片段" aria-label="搜索日志" @keydown.enter.prevent="find($event.shiftKey?-1:1)" />
        <span v-if="term">{{ matches.length ? cursor + 1 : 0 }}/{{ matches.length }}</span>
      </label>
      <button class="tool" title="上一匹配行 (Shift + Enter)" :disabled="!term || !matches.length" @click="find(-1)"><ChevronUp :size="16" /></button>
      <button class="tool" title="下一匹配行 (Enter)" :disabled="!term || !matches.length" @click="find(1)"><ChevronDown :size="16" /></button>
      <span class="spacer" />
      <button class="tool" title="复制匹配行" :disabled="!matches.length" @click="copy"><Copy :size="15" /><span>复制匹配行</span></button>
      <button class="tool" title="在数据查看器中打开匹配行" :disabled="!matches.length" @click="inspect">
        <TableProperties :size="16" /><span>数据查看器</span>
      </button>
    </div>
    <div class="levels" role="group" aria-label="日志级别">
      <ListFilter :size="15" />
      <template v-for="(label,key) in labels" :key="key">
        <button v-if="key !== 'other' || lines.counts.other || selected==='other'" :aria-pressed="selected===key"
          :aria-label="'筛选 '+label" :class="key" @click="selected=key">
          <i v-if="key!=='all'" />{{ label }}<b>{{ lines.counts[key] }}</b>
        </button>
      </template>
    </div>
    <div class="strip" :class="{ live: following }" role="status">
      <LoaderCircle v-if="busy" class="spin" :size="13" /><i v-else />
      <span>{{ copied || status || (busy ? '读取中…' : following ? '跟随中 · 每 2 秒' : '静态快照') }}</span>
      <span class="spacer" />
      <span v-if="refreshed" class="stamp mono">{{ refreshed }}</span>
      <span>{{ matches.length }} / {{ lines.counts.all }} 行</span>
    </div>
    <div v-if="error || notice" class="alert" role="alert">
      <CircleAlert :size="15"/>{{ error || notice }}<span class="spacer" />
      <button v-if="error" class="tool" @click="start(false)">重试</button>
      <button class="tool" title="关闭日志提示" @click="error=notice=''"><X :size="14"/></button>
    </div>
    <div class="log-body mono" tabindex="0" ref="view" role="region" aria-label="日志文本">
      <div v-for="(row,i) in matches" :key="row.number" class="line" :class="[row.level,{ current:term && i===cursor }]">
        <span class="ln" aria-hidden="true">{{ row.number }}</span>
        <span class="content"><template v-for="(part,j) in row.parts" :key="j"><mark v-if="part.mark">{{ part.text }}</mark><b v-else-if="part.tone">{{ part.text }}</b><template v-else>{{ part.text }}</template></template></span>
      </div>
      <div v-if="!matches.length" class="empty">
        {{ lines.total ? '没有匹配的日志行' : '文件为空' }}
        <button v-if="term || selected!=='all'" class="tool" @click="term='';selected='all'">重置筛选</button>
      </div>
    </div>
    <footer>
      <span>{{ range }}</span>
      <span v-if="tail?.start">首行可能不完整</span>
      <span v-if="tail && tail.end < tail.size">末尾字符待写完</span>
      <span class="spacer" />
      <span>{{ lineRange }}</span>
      <span v-if="!tail">{{ formatBytes(frame.size) }}</span>
    </footer>
  </section>
</template>

<style scoped>
.sf-log {
  --log-green:#66ddbd; --log-red:#ff8e9a; --log-blue:#84c3ff; --log-purple:#bfa2ff;
  --log-mark:#ffdd80; --log-mark-text:#352810;
  display:flex; flex:1; min-height:0; flex-direction:column; background:var(--sf-base);
  color:var(--sf-txt); overflow:auto; font-size:12px;
}
.ssh-daylight .sf-log {
  --log-green:#046146; --log-red:#99213e; --log-blue:#154f9d; --log-purple:#693998;
  --sf-gold:#814907; --sf-dim:#485974;
}
.sf-log > :not(.log-body) { flex:none; }
header,.tools,.levels,.query,.strip,.alert,footer { display:flex; align-items:center; min-width:0; gap:8px; padding:0 20px; }
header { min-height:54px; padding-block:9px; border-bottom:1px solid var(--sf-edge); }
header strong { font-size:14px; font-weight:560; white-space:pre; unicode-bidi:isolate; }
.file-icon { color:var(--sf-accent); margin-left:5px; }
.origin { flex:none; padding:3px 7px; border-radius:5px; color:var(--sf-dim); background:var(--sf-layer); font-size:11px; }
.sf-log button { flex:none; min-height:30px; padding:4px 8px; color:var(--sf-dim); gap:5px; }
.sf-log button:hover:enabled { color:var(--sf-txt); background:var(--sf-tint); }
.sf-log :is(button,.log-body):focus-visible { outline:2px solid var(--sf-accent); outline-offset:-2px; }
header button:first-child { margin-left:-7px; }
header .read { border:1px solid var(--sf-edge); color:var(--sf-txt); padding-inline:11px; }
header .action { background:#5365d8; color:white; padding-inline:13px; font-weight:550; }
header .action:hover:enabled { background:#4556bd; color:white; }
header .action.live { color:var(--log-green); background:color-mix(in srgb, var(--log-green) 10%, transparent); border:1px solid color-mix(in srgb, var(--log-green) 38%, transparent); }
.tools { gap:4px; padding-block:13px 8px; }
.tools .tool { height:32px; }
.query { height:33px; flex:1 1 340px; max-width:420px; padding:0 10px; background:var(--sf-field); border:1px solid var(--sf-edge); border-radius:7px; color:var(--sf-dim); }
.query:focus-within { border-color:var(--sf-accent); }
.query input { color:var(--sf-txt); flex:1; width:0; outline:none; }
.query input::placeholder { color:var(--sf-dim); }
.query span { font-size:11px; font-variant-numeric:tabular-nums; }
.tools .spacer { flex:1 1 0; }
.levels { gap:5px; padding-bottom:10px; flex-wrap:wrap; }
.levels svg { color:var(--sf-dim); margin-right:5px; }
.info { --tone:var(--log-blue); }
.warn { --tone:var(--sf-gold); }
.error { --tone:var(--log-red); }
.debug { --tone:var(--log-purple); }
.other { --tone:var(--sf-dim); }
.levels button { min-height:27px; padding:3px 9px; font-size:11px; gap:6px; font-weight:550; }
.levels button[aria-pressed=true] { color:var(--sf-txt); background:var(--sf-tint); }
.levels b { color:var(--sf-dim); font-weight:450; font-variant-numeric:tabular-nums; }
.levels i,.strip i { height:6px; width:6px; flex:none; border-radius:50%; background:var(--tone,var(--sf-dim)); }
.strip { min-height:32px; padding-block:5px; color:var(--sf-dim); font-size:11px; background:var(--sf-layer); border-block:1px solid var(--sf-edge); }
.strip.live { --tone:var(--log-green); }
.strip.live span:first-of-type { color:var(--log-green); }
.strip .stamp { margin-right:12px; }
.spin { animation:spin 1s linear infinite; }
@keyframes spin { to { transform:rotate(360deg); } }
.alert { color:var(--sf-gold); min-height:34px; padding-block:2px; }
.alert button { color:inherit; }
.log-body { flex:1; min-height:105px; overflow:auto; background:var(--sf-field); padding:8px 0; font-size:13px; line-height:1.68; }
.line { display:grid; grid-template-columns:62px minmax(0,1fr); }
.line:hover { background:var(--sf-layer); }
.ln { padding:3px 13px 3px 0; text-align:right; user-select:none; font-size:12px; color:var(--sf-dim); border-right:1px solid var(--sf-edge); }
.content { padding:2px 18px; white-space:pre-wrap; tab-size:4; overflow-wrap:anywhere; }
.line b { color:var(--tone); font-weight:600; }
.line.error .content,.line.warn .content { background:color-mix(in srgb,var(--tone) 6%,transparent); box-shadow:inset 2px 0 color-mix(in srgb,var(--tone) 65%,transparent); }
.line.current { background:var(--sf-tint); }
.line.current .ln { color:var(--sf-txt); font-weight:650; }
mark { background:var(--log-mark); color:var(--log-mark-text); border-radius:2px; }
.empty { color:var(--sf-dim); padding:20px; text-align:center; font:12px var(--sans); }
.empty button { color:var(--sf-accent); }
footer { min-height:34px; padding-block:6px; color:var(--sf-dim); border-top:1px solid var(--sf-edge); flex-wrap:wrap; font-size:11px; gap:2px 12px; }
@container (max-width:670px) {
  header,.tools,.levels,.strip,.alert,footer { padding-inline:11px; }
  header { gap:4px; min-height:46px; padding-block:6px; }
  header strong { font-size:13px; }
  .tools { padding-block:8px; gap:2px; }
  .tools .tool span,.tools .spacer,.origin { display:none; }
  .tools .tool { padding:4px 6px; }
  .query { max-width:none; padding-inline:8px; }
  .levels { gap:3px; padding-bottom:7px; }
  .levels button { padding:2px 6px; }
  .log-body { font-size:12px; }
  .line { grid-template-columns:44px minmax(0,1fr); }
  .ln { padding-right:9px; font-size:11px; }
  .content { padding-inline:10px; }
}
@container (max-width:455px) {
  .levels svg,.file-icon,.stamp,header .read span { display:none; }
  header .tool,header .read { padding-inline:6px; }
  header .action { padding-inline:8px; }
  .levels { gap:2px; }
  .levels button { padding-inline:4px; gap:4px; }
  .levels i { height:5px; width:5px; }
  .query { gap:4px; }
  .query span { font-size:10px; }
  .query input { min-width:42px; }
  .strip { gap:5px; }
  .line { grid-template-columns:39px minmax(0,1fr); }
  .ln { padding-inline:2px 6px; font-size:10px; }
  .content { padding-inline:8px; }
  .sf-log footer { gap:2px 7px; }
}
@container (max-width:390px) {
  header .head span,.levels i { display:none; }
  .levels button { gap:3px; padding-inline:3px; }
  .levels { gap:3px; }
}
</style>
