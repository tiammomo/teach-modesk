<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import '@xterm/xterm/css/xterm.css'
import {
  ArrowDown, ArrowUp, CaseSensitive, Copy, Eraser, FolderOpen, GraduationCap, Maximize, Minimize, Minus, Plus, Power,
  RotateCw, Search, ShieldCheck, WholeWord, X, Zap,
} from '@lucide/vue'
import { notify, socket } from './client.js'
import { demoShell } from './ssh-demo.js'
import { palettes, xtermOptions } from './ssh-themes.js'
import { tailInterval } from './ssh-logs.js'
import DemoLab from './demo-lab.vue'

const props = defineProps({
  profile: { type: Object, required: true },
  active: Boolean,
  index: { type: Number, required: true },
  name: String,
  split: Boolean,
  prefs: { type: Object, required: true },
  snippets: { type: Array, required: true },
  pin: String,
})
const emit = defineEmits(['state', 'size', 'reconnect', 'pin', 'choose', 'cycle', 'rename'])
const area = ref(null)
const challenge = ref(null)
const fingerprint = ref('')
const state = ref('connecting')
const fullscreen = ref(false)
const filePanel = shallowRef(null)
const files = ref(null)
const filesOpen = ref(false)
const fileToggle = ref(null)
// The gateway rate-limits tail reads per SSH transport. Keep the same
// boundary even if a file browser or its reader is closed and reopened.
let nextTailAt = 0
function reserveTail() {
  const now = performance.now()
  if (now < nextTailAt) return Math.ceil(nextTailAt - now)
  nextTailAt = now + tailInterval + 100
  return 0
}
const lab = ref(null)
const labOpen = ref(false)
const searchOpen = ref(false)
const searchInput = ref(null)
const query = ref('')
const noMatches = ref(false)
const caseSensitive = ref(false)
const wholeWord = ref(false)
const reason = ref('')
const fontSize = ref(props.prefs.fontSize)
const visible = computed(() => props.index >= 0)
const address = computed(() => props.profile.username + '@' + (props.profile.demo ? props.profile.name : props.profile.host))
const themeStyle = computed(() => ({ '--ssh-bg': palettes[props.prefs.theme].colors.background }))
const label = computed(() => ({
  connecting: '正在连接', verify: '核对指纹', ready: props.profile.demo ? '本地演示' : 'SSH 已连接', closed: '已断开',
}[state.value]))

const term = new Terminal({
  ...xtermOptions(props.prefs), fontWeightBold: 650, allowProposedApi: false,
  rightClickSelectsWord: true, disableStdin: true,
})
const fit = new FitAddon()
const search = new SearchAddon()
let observer, socketClient, demoInput, deadline, disposed = false, untouched = true
let bytesInFlight = 0

function setState(value) {
  state.value = value
  emit('state', value)
}
function send(data) {
  if (socketClient?.readyState !== WebSocket.OPEN) return false
  if (socketClient.bufferedAmount > 1024 * 1024) {
    disconnect('本机服务未能及时接收输入，请检查连接。')
    return false
  }
  socketClient.send(JSON.stringify(data))
  return true
}
function waitFor(ms, message) {
  clearTimeout(deadline)
  deadline = setTimeout(() => disconnect(message), ms)
}
function disconnect(message = '') {
  if (state.value === 'closed') return
  clearTimeout(deadline)
  setState('closed')
  challenge.value?.close()
  demoInput = null
  filesOpen.value = false
  labOpen.value = false
  const ws = socketClient
  socketClient = null
  if (ws) {
    ws.onopen = ws.onclose = ws.onmessage = ws.onerror = null
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'disconnect' }))
    ws.close()
  }
  term.options.disableStdin = true
  reason.value = message || '会话已结束'
}
function trust() {
  if (props.pin && props.pin !== fingerprint.value) return disconnect('主机密钥冲突，已取消连接。')
  if (!send({ type: 'trust', fingerprint: fingerprint.value })) return disconnect('本机服务连接中断。')
  emit('pin', fingerprint.value)
  challenge.value.close()
  setState('connecting')
}
function receive({ data }) {
  if (data instanceof ArrayBuffer) {
    if (bytesInFlight + data.byteLength > 8 * 1024 * 1024) return disconnect('终端输出过快，已停止接收。')
    bytesInFlight += data.byteLength
    term.write(new Uint8Array(data), () => { bytesInFlight -= data.byteLength })
    return
  }
  const msg = JSON.parse(data)
  if (msg.type === 'files') return files.value?.receive(msg)
  if (msg.type === 'verify') {
    setState('verify')
    fingerprint.value = msg.fingerprint
    challenge.value.showModal()
  } else if (msg.type === 'ready') {
    clearTimeout(deadline)
    term.options.disableStdin = false
    setState('ready')
    if (document.activeElement === document.body) focus()
  } else if (msg.type === 'error') {
    notify(msg.message, 'error')
    disconnect(msg.message)
  } else if (msg.type === 'closed') disconnect('远程主机已结束会话。')
}
function launchDemo() {
  demoInput = demoShell(term, props.profile, disconnect, event => lab.value?.observe(event))
}
function start(credentials) {
  nextTailAt = 0
  setState('connecting')
  searchOpen.value = false
  query.value = ''
  noMatches.value = false
  term.reset()
  term.options.disableStdin = !props.profile.demo
  reason.value = ''
  measure()
  if (props.profile.demo) {
    untouched = true
    launchDemo()
    setState('ready')
    focus()
    return
  }
  let ws
  try { ws = socket('/api/ssh') } catch { return disconnect('无法打开本机连接，请在底栏检查本地服务。') }
  waitFor(8_000, '本机服务没有响应，请在底栏检查服务后重连。')
  ws.binaryType = 'arraybuffer'
  socketClient = ws
  ws.onopen = () => {
    if (socketClient !== ws) return
    waitFor(80_000, '等待 SSH 服务响应超时，请检查远端状态后重连。')
    const { username, host, port, auth } = props.profile
    send({ type: 'connect', username, host, port, auth, fingerprint: props.pin, ...credentials,
      rows: term.rows, cols: term.cols })
    credentials = null
    ws.onopen = null
  }
  ws.onmessage = event => { if (socketClient === ws) receive(event) }
  ws.onerror = ws.onclose = () => {
    if (socketClient === ws) disconnect('本机通道已断开，请在底栏检查服务后重连。')
  }
}
function input(data, binary = false) {
  if (state.value !== 'ready' || !props.active || !visible.value) return
  if (demoInput) { untouched = false; return demoInput(data) }
  if (!send({ type: 'input', data, binary })) disconnect('本机连接已关闭，请重新连接。')
}
function paste(event) {
  if (!props.active || !visible.value) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  const text = event.clipboardData?.getData('text/plain') || ''
  if (text.length > 16000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(text)) {
    event.preventDefault()
    event.stopPropagation()
    notify('已阻止过长或包含控制字符的粘贴。', 'error')
  } else if (/[\r\n]/.test(text) && (props.profile.demo ||
      !window.confirm('粘贴内容包含换行，可能立即执行命令。确认要发送到 ' + props.profile.host + ' 吗？'))) {
    event.preventDefault()
    event.stopPropagation()
    if (props.profile.demo) notify('演示会话请逐行输入命令。', 'info')
  }
}
// A held activation key must never dismiss another layer, activate the
// returning toggle or reach the PTY. Normal xterm key repeat is independent.
function guardFileKeys(event) {
  if (!event.repeat || !event.target.closest('.ssh-files, .ssh-file-toggle')) return
  if (event.key === 'Escape' || event.key === 'Enter' || (event.key === ' ' && event.target.closest('button'))) {
    event.preventDefault()
    event.stopPropagation()
  }
}
async function toggleFiles(open, event) {
  if (state.value !== 'ready') return notify('请先连接终端。', 'info')
  filesOpen.value = open
  searchOpen.value = false
  labOpen.value = false
  if (open && !filePanel.value) {
    try {
      const panel = await import('./ssh-files.vue')
      if (disposed || !filesOpen.value) return
      if (!props.active) { filesOpen.value = false; return }
      filePanel.value = panel.default
    } catch {
      filesOpen.value = false
      notify('文件浏览器加载失败，请检查本机服务后重试。', 'error')
    }
  }
  await nextTick()
  if (!open && event?.detail === 0) {
    if (props.active && visible.value) fileToggle.value?.focus({ preventScroll: true })
  } else focus()
}
function insert(command, clickCount = 1) {
  if (!props.active || !visible.value) return
  if (state.value !== 'ready') return notify('请先连接终端。', 'info')
  if (filesOpen.value) return notify('请先关闭文件浏览器，再插入命令。', 'info')
  // Subsequent clicks focus the button again. Restore the terminal without
  // inserting the same snippet twice. Keyboard activations have detail 0.
  if (clickCount > 1) return focus()
  if (/[\x00-\x1f\x7f-\x9f]/u.test(command)) return notify('命令不能包含控制字符。', 'error')
  if (props.profile.demo) {
    if (command.length > 1024) return notify('演示命令最多 1024 个字符。', 'error')
    if (demoInput?.(command, { requireEmpty: true })) untouched = false
    else notify('当前行已有输入。请先执行，或按 Ctrl+C 清空后再填入。', 'info')
  } else {
    // Only the remote shell knows its current line. Insert without a newline.
    term.paste(command)
  }
  searchOpen.value = false
  focus()
}
async function quickInsert(command, clickCount) {
  emit('choose')
  await nextTick()
  insert(command, clickCount)
}
async function copy() {
  if (!term.hasSelection()) return notify('请先在终端中选中文本。', 'info')
  try {
    await navigator.clipboard.writeText(term.getSelection())
    notify('已复制选中内容')
  } catch { notify('无法访问剪贴板，请检查浏览器权限。', 'error') }
}
function find(previous = false, incremental = false) {
  if (!query.value) {
    term.clearSelection()
    noMatches.value = false
  } else {
    const options = { caseSensitive: caseSensitive.value, wholeWord: wholeWord.value, incremental }
    noMatches.value = !(previous ? search.findPrevious(query.value, options) : search.findNext(query.value, options))
  }
}
async function toggleSearch(open) {
  filesOpen.value = false
  searchOpen.value = open
  await nextTick()
  if (open) {
    searchInput.value?.select()
    if (query.value) find()
  }
  else focus()
}
function focus() {
  if (disposed || !props.active || !visible.value || document.querySelector('dialog[open]')) return
  if (filesOpen.value) files.value?.focus()
  else if (searchOpen.value) searchInput.value?.focus()
  else term.focus()
}
function measure() {
  if (disposed || !visible.value || !area.value?.offsetWidth || !term.element) return
  const breakpoint = () => [term.cols >= 60, term.cols >= 56 && term.rows > 20, term.rows < 16].join()
  const before = breakpoint()
  fit.fit()
  if (demoInput && untouched && before !== breakpoint()) {
    term.write('\x1b[2J\x1b[3J\x1b[H')
    launchDemo()
  }
  emit('size', { cols: term.cols, rows: term.rows })
}
function zoom(by) {
  fontSize.value = Math.min(24, Math.max(10, fontSize.value + by))
  term.options.fontSize = fontSize.value
  measure()
  focus()
}
function keyHandler(event) {
  if (event.type !== 'keydown') return true
  if ((event.ctrlKey || event.metaKey) && event.shiftKey) {
    const key = event.key.toLowerCase()
    if (key === 'arrowleft' || key === 'arrowright') {
      event.preventDefault()
      emit('cycle', key === 'arrowleft' ? -1 : 1)
      return false
    }
    if (key === 'f' || key === 'c') {
      event.preventDefault()
      key === 'f' ? toggleSearch(true) : copy()
      return false
    }
  }
  if (fullscreen.value && event.key === 'Escape') {
    fullscreen.value = false
    return false
  }
  return true
}
watch(() => props.active, active => {
  if (!active) {
    fullscreen.value = false
    term.blur()
  }
})
watch(visible, async shown => {
  if (shown) { await nextTick(); measure() }
})
watch(() => props.prefs, async value => {
  fontSize.value = value.fontSize
  term.options = xtermOptions(value)
  await nextTick()
  measure()
})
onMounted(async () => {
  // Measure only after the bundled monospace face is available to xterm.
  if (props.profile.demo) {
    await document.fonts.load('14px "JetBrains Mono Variable"', 'W').catch(() => {})
    if (disposed) return
  }
  term.options.fontFamily = getComputedStyle(area.value).getPropertyValue('--mono').trim() || 'monospace'
  term.loadAddon(fit)
  term.loadAddon(search)
  term.open(area.value)
  term.attachCustomKeyEventHandler(keyHandler)
  term.onData(data => input(data))
  term.onBinary(data => input(data, true))
  term.onResize(({ cols, rows }) => send({ type: 'resize', cols, rows }))
  observer = new ResizeObserver(measure)
  observer.observe(area.value)
  document.fonts.ready.then(() => {
    if (disposed) return
    term.clearTextureAtlas()
    measure()
  })
  if (props.profile.demo) {
    start()
    if (props.profile.exampleLog && props.active) {
      await toggleFiles(true)
      files.value?.showExample()
    }
  }
})
onBeforeUnmount(() => {
  observer?.disconnect()
  disconnect()
  disposed = true
  term.dispose()
})
defineExpose({ start, insert, focus, toggleFiles, selection: () => term.getSelection() })
</script>

<template>
  <section v-show="visible" class="ssh-pane" :aria-label="name + ' · ' + address" :style="themeStyle"
    :class="['ssh-' + prefs.theme, { 'ssh-max': fullscreen, 'ssh-focused': active, 'ssh-second': index === 1 }]"
    @keydown.capture="guardFileKeys" @pointerdown.capture="$emit('choose')" @focusin.capture="$emit('choose')">
    <div class="ssh-toolbar" @click.self="focus">
      <button v-if="split" class="ssh-position" :title="name + ' · 点击切换输入目标'" @click="focus">{{ index + 1 }}</button>
      <span class="ssh-indicator" :class="state"></span>
      <button class="ssh-user mono truncate" :title="address + ' · 双击重命名标签'" @click="focus" @dblclick="$emit('rename')">{{ address }}</button>
      <span class="ssh-label" :class="state">{{ label }}</span>
      <button v-if="profile.demo && state === 'ready'" class="ssh-practice" :aria-expanded="labOpen"
        @click="labOpen = !labOpen; searchOpen = false; filesOpen = false; nextTick(focus)"><GraduationCap :size="15" />日志练习</button>
      <span class="spacer"></span>
      <button v-if="state==='ready'" ref="fileToggle" class="ssh-file-toggle" title="文件浏览器" aria-label="文件浏览器"
        :aria-expanded="filesOpen" @click="toggleFiles(!filesOpen, $event)"><FolderOpen :size="16" /><span>文件</span></button>
      <button class="icon-btn" title="搜索终端 (Ctrl + Shift + F)" @click="toggleSearch(!searchOpen)"><Search :size="16" /></button>
      <button class="icon-btn ssh-wider" title="复制选中内容" @click="copy"><Copy :size="15" /></button>
      <button class="icon-btn ssh-wider" title="清除滚动记录" @click="term.clear(); focus()"><Eraser :size="16" /></button>
      <span class="ssh-divider ssh-wider"></span>
      <button class="icon-btn ssh-wider" title="缩小字号" :disabled="fontSize === 10" @click="zoom(-1)"><Minus :size="14" /></button>
      <span class="mono ssh-wider">{{ fontSize }}</span>
      <button class="icon-btn ssh-wider" title="放大字号" :disabled="fontSize === 24" @click="zoom(1)"><Plus :size="14" /></button>
      <span class="ssh-divider ssh-wider"></span>
      <button class="icon-btn" :title="fullscreen ? '退出全屏' : '全屏终端'" @click="fullscreen = !fullscreen; focus()">
        <component :is="fullscreen ? Minimize : Maximize" :size="15" />
      </button>
      <button v-if="state !== 'closed'" class="icon-btn ssh-power" title="断开连接" @click="disconnect()"><Power :size="16" /></button>
      <button v-else class="icon-btn" title="重新连接" @click="profile.demo ? start() : $emit('reconnect')"><RotateCw :size="15" /></button>
    </div>
    <div v-if="searchOpen" class="ssh-find" role="search" @keydown.esc="toggleSearch(false)">
      <input ref="searchInput" v-model="query" placeholder="查找终端文本" aria-label="查找终端文本" maxlength="512" :class="{ 'no-match': noMatches }"
        @input="find(false, true)" @keydown.enter="find($event.shiftKey)" />
      <span role="status" :class="{ missing: noMatches }">{{ query ? (noMatches ? '未找到' : '已定位') : '' }}</span>
      <button class="icon-btn" title="区分大小写" :aria-pressed="caseSensitive"
        @click="caseSensitive = !caseSensitive; find(false, true); searchInput?.focus()"><CaseSensitive :size="17" /></button>
      <button class="icon-btn" title="全字匹配" :aria-pressed="wholeWord"
        @click="wholeWord = !wholeWord; find(false, true); searchInput?.focus()"><WholeWord :size="16" /></button>
      <button class="icon-btn" title="上一处" :disabled="!query" @click="find(true)"><ArrowUp :size="15" /></button>
      <button class="icon-btn" title="下一处" :disabled="!query" @click="find()"><ArrowDown :size="15" /></button>
      <button class="icon-btn" title="关闭搜索" @click="toggleSearch(false)"><X :size="15" /></button>
    </div>
    <div class="ssh-content">
      <div ref="area" class="ssh-xterm" @paste.capture="paste"></div>
      <component :is="filePanel" v-if="filesOpen && filePanel" ref="files" :send="send" :demo="profile.demo" :active="active" :reserve-tail="reserveTail" @close="toggleFiles(false, $event)" />
    </div>
    <div v-if="!profile.demo && state === 'connecting'" class="ssh-connecting" role="status">
      <span class="truncate">正在建立 SSH 会话 · {{ address }}</span>
      <button class="btn sm" @click="disconnect('已取消连接。')">取消连接</button>
    </div>
    <DemoLab v-if="profile.demo && state === 'ready'" v-show="labOpen" ref="lab"
      @insert="quickInsert" @close="labOpen = false; focus()" />
    <div v-if="state === 'closed'" class="ssh-disconnected">
      <span role="status">{{ reason }}</span>
      <button class="btn primary" @click="profile.demo ? start() : $emit('reconnect')"><RotateCw :size="14" />重新连接</button>
    </div>
    <div v-if="prefs.shortcuts && !filesOpen" class="ssh-commands">
      <span class="ssh-quick"><Zap :size="15" />快捷命令</span>
      <button v-for="item of snippets" :key="item.id" class="mono" :title="item.label + ' · 插入命令，回车执行'"
        :disabled="state !== 'ready'" @click="quickInsert(item.command, $event.detail)">{{ item.command }}</button>
    </div>
  </section>
  <Teleport to="body">
    <dialog ref="challenge" class="modal ssh-dialog" aria-label="核对主机指纹" @cancel.prevent="disconnect('已取消连接。')">
      <h2><ShieldCheck :size="20" />核对主机指纹</h2>
      <p>首次连接 {{ profile.host }}:{{ profile.port }}。请通过可信渠道向管理员核对 SHA256 指纹，确认一致后再继续认证。</p>
      <code>{{ fingerprint }}</code>
      <div class="ssh-actions">
        <button autofocus class="btn" @click="disconnect('已取消连接。')">取消</button>
        <button class="btn primary" @click="trust">信任并连接</button>
      </div>
    </dialog>
  </Teleport>
</template>
