<script setup>
import { computed, ref, nextTick, onMounted, onUnmounted, watch } from 'vue'
import {
  Monitor, Sun, Moon, RotateCcw, Check, ChevronDown, GitBranch, Container, CodeXml, ArrowUpRight, CircleHelp, CircleCheck, CircleAlert, Info, Keyboard, X, Settings2, Search, PanelsTopLeft,
  PanelLeftClose, PanelLeftOpen, BookOpen, Maximize, Minimize
} from '@lucide/vue'

import { version } from '../package.json'
import CommandPalette from './CommandPalette.vue'
import ServiceStatus from './ServiceStatus.vue'
import Practice from './Practice.vue'
import StartPrefs from './StartPrefs.vue'
import { initialView } from './preferences.mjs'
import { views } from './views.js'

const props = defineProps({
  nav: { type: Array, required: true },
  actions: { type: Array, default: () => [] },
  openTabs: { type: Array, default: () => [] }
})
const palette = ref(null)
const practice = ref(null)
const focused = ref(false)
function showPractice() {
  dismiss()
  practice.value.open()
}
function toggleFocus() {
  focused.value = !focused.value
  if (mobile.value) dismiss()
}
const appearance = [
  { value: 'system', label: '跟随系统', icon:Monitor },
  { value: 'light', label: '浅色', icon:Sun },
  { value: 'dark', label: '深色', icon:Moon }
]
const systemTheme = matchMedia('(prefers-color-scheme: dark)')
const systemDark = ref(systemTheme.matches)
const panel = defineModel('panel', { type: String, required: true })
const smallScreen = matchMedia('(max-width: 899px)')
const mobile = ref(smallScreen.matches)
const open = ref(!mobile.value)
const side = ref(null)
const suite = document.querySelector('meta[name="desk-suite"]').content === 'on'
const tools = [
  { name:'GitDesk', port:4315, label:'版本管理', icon:GitBranch, color:'#bb4c24' },
  { name:'DockDesk', port:4316, label:'容器管理', icon:Container, color:'#1666cb' },
  { name:'DevDesk', port:4317, label:'开发者工具箱', icon:CodeXml, color:'#7950c7' }
]
const otherTools = tools.filter(t => t.name !== 'DockDesk')
const dialog = ref(null)
const section = ref('')
const toast = ref(null)
const accents = ['#1666cb', '#2465c6', '#8050c8', '#078263', '#c55523']
const appName = document.querySelector('meta[name="desk-app"]').content
const prefKey = appName + '.ui'
let saved
try { saved = JSON.parse(localStorage.getItem(prefKey)) } catch { /* Use defaults in private browsing. */ }
const home = ref(initialView('',saved?.home,views).id)
const currentView = computed(()=>props.openTabs.find(t=>t.active)?.id)
const ui = computed(()=>({ mode:mode.value, accent:accent.value, tight:tight.value, font:font.value, width:sideWidth.value, home:home.value }))
const savedHere = ref(true)
function applySettings(update) {
  const next = {...ui.value,...update}
  mode.value = next.mode
  accent.value = next.accent
  font.value = next.font
  tight.value = next.tight
  sideWidth.value = next.width
  home.value = next.home
  savePrefs()
}
function startView() {
  // Only the initial load can open a static view or a confirmation dialog.
  const {id} = initialView(location.hash,home.value,views)
  if (id===views[0].id) return
  const target = [...props.openTabs,...props.actions].find(item=>item.id===id)
  if (target && !target.disabled) target.run()
}
const mode = ref(appearance.some(t => t.value === saved?.mode) ? saved.mode : 'system')
const dark = computed(() => mode.value === 'system' ? systemDark.value : mode.value === 'dark')
const sideWidth = ref(Number.isFinite(saved?.width) && saved.width >= 214 && saved.width <= 430 ? saved.width : 254)
function clampSide(value) {
  sideWidth.value = Math.max(214, Math.min(430, Math.round(value)))
}
function keyboardResize(e) {
  if (e.key === 'ArrowLeft') clampSide(sideWidth.value - 12)
  else if (e.key === 'ArrowRight') clampSide(sideWidth.value + 12)
  else if (e.key === 'Home') clampSide(214)
  else if (e.key === 'End') clampSide(430)
  else if (e.key === 'Enter') clampSide(254)
  else return
  e.preventDefault()
}
function resize(evt) {
  if (evt.type === 'pointerdown') evt.currentTarget.setPointerCapture(evt.pointerId)
  if (evt.currentTarget.hasPointerCapture(evt.pointerId)) {
    clampSide(evt.clientX - 54)
  }
}
const accent = ref(accents.includes(saved?.accent) ? saved.accent : accents[0])
const tight = ref(saved?.tight === true)
const font = ref([13, 14, 15].includes(saved?.font) ? saved.font : 13)
const cmd = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
const keymap = [
  ['订单实训', 'Alt + F1'], ['命令面板', cmd + ' + Shift + P'], ['上一个 / 下一个标签', 'Alt + PgUp / PgDn'],
  ['搜索侧栏', cmd + ' + K'], ['展开或收起侧栏', cmd + ' + B'], ['打开快捷键', 'F1'], ['关闭对话框', 'Esc']
]
let timer
let saveTimer
function resetPrefs() {
  home.value = views[0].id
  section.value = 'prefs'
  mode.value = 'system'
  accent.value = accents[0]
  font.value = 13
  tight.value = false
  sideWidth.value = 254
}
function assignTheme() { systemDark.value = systemTheme.matches }
function toggleTheme() { mode.value = dark.value ? 'light' : 'dark' }
function cycleTab(step) {
  const current = props.openTabs.findIndex(t => t.active)
  const length = props.openTabs.length
  if (length > 1) props.openTabs[(current + length + step) % length].run()
}

const commands = computed(() => [
  ...(suite ? otherTools.map(tool => ({
    id:'open-' + tool.name, label:'打开 ' + tool.name, alias:tool.label, group:'开发工具', icon:tool.icon,
    run:() => window.open('http://127.0.0.1:' + tool.port, '_blank', 'noopener,noreferrer')
  })) : []),
  ...props.actions.map(item => ({ ...item, group:'常用操作' })),
  { id:'desk-practice', label:'订单实训', group:'工作区', alias:'练习 教学', icon:BookOpen, shortcut:'Alt + F1', run:showPractice },
  { id:'desk-focus', label:focused.value?'退出专注模式':'专注模式', group:'工作区', icon:focused.value?Minimize:Maximize, run:toggleFocus },
  ...props.nav.map(item => ({
    ...item, id:'nav-' + item.id, label: '打开' + item.label + '侧栏', group:'导航',
    run() { focused.value = false; panel.value = item.id; open.value = true }
  })),
  { id:'search', label:'搜索侧栏', group:'导航', icon:Search, shortcut:cmd+' + K', run:search },
  { id:'sidebar', label:open.value ? '收起侧栏' : '展开侧栏', group:'导航', icon:PanelLeftOpen, shortcut:cmd+' + B', run:() => { focused.value = false; open.value = !open.value } },
  { id:'theme', label:dark.value ? '切换到浅色模式' : '切换到深色模式', alias:'外观 主题', group:'工作区', icon:dark.value ? Sun : Moon, run:toggleTheme },
  { id:'start-settings', label:'启动与迁移', alias:'导出设置 导入设置 入口 链接 启动页', group:'工作区', icon:PanelsTopLeft, run:() => show('launch') },
  { id:'settings', label:'界面设置', group:'工作区', icon:Settings2, run:() => show('prefs') },
  { id:'help', label:'快捷键与帮助', shortcut:'F1', group:'工作区', icon:CircleHelp, run:() => show('help') }
])

watch([dark, accent, tight, font], () => {
  document.documentElement.dataset.theme = dark.value ? 'dark' : 'light'
  const style = document.documentElement.style
  style.setProperty('--brand', accent.value)
  style.setProperty('--tree-height', tight.value ? '28px' : '33px')
  style.fontSize = font.value + 'px'
}, { immediate: true })
function savePrefs() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  try {
    localStorage.setItem(prefKey, JSON.stringify(ui.value))
    savedHere.value = true
  } catch { savedHere.value = false }
}
watch([mode, accent, tight, font, home], savePrefs)
watch(sideWidth, () => { clearTimeout(saveTimer); saveTimer = setTimeout(savePrefs, 150) })

function mediaChange() {
  mobile.value = smallScreen.matches
  open.value = !mobile.value
}
function dismiss() {
  if (mobile.value) open.value = false
}
function pick(id) {
  if (panel.value === id && open.value) open.value = false
  else { panel.value = id; open.value = true }
}
async function search() {
  focused.value = false
  open.value = true
  await nextTick()
  let input = side.value.querySelector('input:not([type=checkbox]):not([type=radio])')
  if (!input) {
    panel.value = props.nav[0].id
    await nextTick()
    input = side.value.querySelector('input')
  }
  input?.focus()
  input?.select()
}
function show(name) {
  section.value = name
  dialog.value.showModal()
}
function onKey(evt) {
  if (evt.defaultPrevented || evt.isComposing || document.querySelector('dialog[open], .overlay')) return
  const mod = (evt.ctrlKey || evt.metaKey) && !evt.shiftKey && !evt.altKey
  if (evt.key === 'Escape' && focused.value) { evt.preventDefault(); return toggleFocus() }
  if (evt.key === 'Escape' && mobile.value && open.value) return dismiss()
  if (evt.target.closest?.('.xterm')) return
  if ((evt.ctrlKey || evt.metaKey) && evt.shiftKey && !evt.altKey && evt.key.toLowerCase() === 'p') palette.value.open()
  else if (evt.altKey && !evt.ctrlKey && !evt.metaKey && ['PageUp','PageDown'].includes(evt.key)) cycleTab(evt.key === 'PageUp' ? -1 : 1)
  else if (mod && evt.key.toLowerCase() === 'k') search()
  else if (mod && evt.key.toLowerCase() === 'b') { focused.value = false; open.value = !open.value }
  else if (evt.altKey && evt.key === 'F1') showPractice()
  else if (evt.key === 'F1') show('help')
  else return
  evt.preventDefault()
}
function onSideClick(evt) {
  if (evt.target.closest('.tree-row:not([aria-expanded])')) dismiss()
}
function onNotice(event) {
  toast.value = event.detail
  clearTimeout(timer)
  timer = setTimeout(() => { toast.value = null }, 4000)
}
// A tab that only viewed a demo must not overwrite a newer preference from another tab.
function savePending() { if (saveTimer!==undefined) savePrefs() }
const events = { pagehide:savePending, keydown: onKey, 'desk-notice': onNotice, 'desk-dismiss-sidebar': dismiss }
onMounted(() => {
  nextTick(startView)
  systemTheme.addEventListener('change', assignTheme)
  smallScreen.addEventListener('change', mediaChange)
  for (const [key, fn] of Object.entries(events)) window.addEventListener(key, fn)
})
onUnmounted(() => {
  savePending()
  clearTimeout(timer)
  systemTheme.removeEventListener('change', assignTheme)
  smallScreen.removeEventListener('change', mediaChange)
  for (const [key, fn] of Object.entries(events)) window.removeEventListener(key, fn)
})
</script>

<template>
  <div class="desk" :class="{ expanded: open, focused }" :style="{ '--side-width': sideWidth + 'px' }">
    <header class="desk-head">
      <div class="wordmark"><img width="31" height="31" src="/mark.svg" alt=""><strong>DockDesk</strong></div>
      <template v-if="suite">
        <button popovertarget="workspace-apps" class="switcher" aria-label="切换工具">
          <PanelsTopLeft :size="16" /><span>本地工作区</span><ChevronDown :size="12" />
        </button>
        <div id="workspace-apps" popover>
          <strong>墨圆开发工具</strong>
          <a v-for="tool in otherTools" :key="tool.name" :href="'http://127.0.0.1:' + tool.port"
             target="_blank" rel="noopener noreferrer" @click="$event.currentTarget.parentElement.hidePopover()">
            <span class="app-icon" :style="{background:tool.color}"><component :is="tool.icon" :size="16" /></span>
            <span>{{tool.name}} <small>{{tool.label}}</small></span>
            <ArrowUpRight :size="14" class="muted" />
          </a>
        </div>
      </template>
      <div v-else class="location"><PanelsTopLeft :size="15" /> 本地工作区</div>
      <button class="icon-btn collapse" title="切换侧栏" aria-label="切换侧栏" :aria-expanded="open" @click="open = !open">
        <component :is="open ? PanelLeftClose : PanelLeftOpen" :size="17" />
      </button>
      <div class="spacer" />
      <button class="command-trigger" aria-label="命令面板" :title="'命令面板 ('+cmd+' + Shift + P)'" @click="palette.open()">
        <Search :size="15"/><span>搜索操作和标签</span><kbd>{{cmd}} ⇧ P</kbd>
      </button>
      <div class="spacer second-space" />
      <div class="desk-tools"><slot name="tools" /></div>
      <div class="utilities">
        <button class="icon-btn" :title="dark ? '切换到浅色模式' : '切换到深色模式'" :aria-label="dark ? '切换到浅色模式' : '切换到深色模式'" @click="toggleTheme">
          <component :is="dark ? Sun : Moon" :size="17" />
        </button>
        <button class="icon-btn" title="快捷键与帮助" aria-label="快捷键与帮助" @click="show('help')"><CircleHelp :size="18" /></button>
        <button class="icon-btn" title="界面设置" aria-label="界面设置" @click="show('prefs')"><Settings2 :size="18" /></button>
      </div>
    </header>
    <button v-if="mobile && open" class="veil" aria-label="收起菜单" @click="dismiss" />
    <nav aria-label="工作区导航" class="rail">
      <button v-for="item in nav" :key="item.id" :aria-pressed="open && item.id === panel"
        :title="item.label" @click="pick(item.id)">
        <component :is="item.icon" :size="19" :stroke-width="1.8" />{{ item.label }}
      </button>
      <div class="rule" />
      <button title="搜索侧栏" @click="search"><Search :size="18" />搜索</button>
      <div class="spacer" />
      <button class="rail-settings" @click="dismiss(); palette.open()"><Keyboard :size="18" />操作</button>
      <button class="rail-settings" @click="show('prefs')"><Settings2 :size="18" />界面</button>
      <button v-if="suite" class="rail-switch" popovertarget="workspace-apps" title="切换工具"><PanelsTopLeft :size="18" />切换</button>
      <span class="seal" title="墨圆开发工具">墨</span>
    </nav>
    <aside ref="side" v-show="open" class="desk-sidebar" @click="onSideClick"><slot name="sidebar" /></aside>
    <div v-if="open && !mobile" class="desk-grip" title="拖动调整侧栏宽度，双击恢复"
      tabindex="0" role="separator" aria-label="侧栏宽度" aria-orientation="vertical" aria-valuemin="214" aria-valuemax="430" :aria-valuenow="sideWidth"
      @keydown="keyboardResize" @pointerdown="resize" @pointermove="resize" @dblclick="sideWidth = 254" />
    <main class="desk-main" :inert="mobile && open"><slot /></main>
    <footer class="desk-status">
      <div class="metrics"><slot name="status" /></div>
      <div class="spacer" />
      <button title="订单实训 (Alt + F1)" aria-label="订单实训" @click="showPractice"><BookOpen :size="14"/><span class="optional">实训</span></button>
      <button :title="focused?'退出专注模式 (Esc)':'专注模式'" :aria-label="focused?'退出专注模式':'专注模式'" @click="toggleFocus">
        <component :is="focused?Minimize:Maximize" :size="14"/><span v-if="focused" class="optional">退出专注</span>
      </button>
      <ServiceStatus />
      <button title="快捷键与帮助" @click="show('help')"><Keyboard :size="14" /> 快捷键</button>
    </footer>
  </div>

  <Practice ref="practice" />
  <CommandPalette ref="palette" :commands="commands" :tabs="openTabs" />
  <dialog ref="dialog" aria-labelledby="workspace-dialog-title" class="desk-dialog" @click.self="dialog.close()">
    <div class="dialog-inner">
      <div class="dialog-title"><span id="workspace-dialog-title">{{ section === 'help' ? '快捷键与帮助' : '界面设置' }}</span>
        <button class="icon-btn" aria-label="关闭" @click="dialog.close()"><X :size="17" /></button>
      </div>
      <div class="pref-pages" v-if="section!=='help'" role="group" aria-label="设置类别">
        <button :aria-pressed="section==='prefs'" @click="section='prefs'">外观</button>
        <button :aria-pressed="section==='launch'" @click="section='launch'">启动与迁移</button>
      </div>
      <p v-if="!savedHere" role="alert" class="storage-error">无法保存本机偏好，本次修改仅在此页生效。</p>
      <StartPrefs v-if="section==='launch'" :app="appName" :accents="accents" :ui="ui" :current="currentView" @apply="applySettings"/>
      <template v-else-if="section === 'prefs'">
        <div class="appearance" role="group" aria-label="外观模式">
          <button v-for="option in appearance" :key="option.value" :aria-pressed="mode === option.value" @click="mode = option.value">
            <component :is="option.icon" :size="17" />{{ option.label }}
          </button>
        </div>
        <div class="pref">强调色<div class="options">
          <button v-for="(color, i) in accents" :key="color" class="swatch" :style="{background:color}" :aria-pressed="accent === color" :aria-label="['默认', '蓝色', '紫色', '绿色', '橙色'][i]" @click="accent = color">
            <Check v-if="accent === color" :size="15" />
          </button>
        </div></div>
        <div class="pref">基础字号<div class="options">
          <button v-for="size in [13, 14, 15]" :key="size" class="btn sm" :class="{ chosen: font === size }" :aria-pressed="font === size" @click="font = size">{{size}} px</button>
        </div></div>
        <div class="pref">侧栏间距<div class="options">
          <button class="btn sm" :class="{chosen: !tight}" :aria-pressed="!tight" @click="tight = false">标准</button>
          <button class="btn sm" :class="{chosen: tight}" :aria-pressed="tight" @click="tight = true">紧凑</button>
        </div></div>
      </template>
      <template v-else>
        <div v-for="[name, key] in keymap" :key="key" class="shortcut">{{ name }}<kbd>{{ key }}</kbd></div>
        <div class="tips"><slot name="help" /></div>
      </template>
      <div class="dialog-credit">墨圆 · DockDesk v{{ version }}
        <button class="btn sm ghost" v-if="section !== 'help'" @click="resetPrefs"><RotateCcw :size="13"/>恢复默认</button>
      </div>
    </div>
  </dialog>

  <div v-if="toast" class="desk-toast" :class="toast.type" role="status">
    <component :is="toast.type === 'error' ? CircleAlert : toast.type === 'info' ? Info : CircleCheck" :size="17" />
    <span>{{toast.message}}</span><button aria-label="关闭提示" @click="toast = null"><X :size="15" /></button>
  </div>
</template>

<style scoped>
.desk {
  display: grid; width: 100vw; height: 100dvh; grid-template-columns: 54px 0 minmax(0, 1fr);
  grid-template-rows: 58px minmax(0, 1fr) 27px; grid-template-areas: "head head head" "nav side main" "status status status";
}
.desk.expanded { grid-template-columns: 54px var(--side-width) minmax(0, 1fr); }
.desk-head { grid-area: head; display: flex; align-items: center; padding: 0 15px 0 13px; gap: 12px; border-bottom: 1px solid var(--line); }
.wordmark,.location,.utilities,.desk-tools { display: flex; align-items: center; flex: none; }
.wordmark { gap: 10px; }
.command-trigger { padding:0 8px 0 10px; height:32px; width:clamp(210px,21vw,336px); border:1px solid var(--line); background:var(--panel); gap:8px; color:var(--muted); font-size:12px; }
.command-trigger span { flex:1; text-align:left; }
.command-trigger kbd { background:var(--surface); font-size:10.5px; padding:1px 5px; }
.command-trigger:hover:enabled { border-color:var(--accent); }
.pref-pages { display:flex; gap:18px; border-bottom:1px solid var(--line); margin:0 0 14px; }
.pref-pages button { color:var(--subtle); padding:7px 1px 9px; border-radius:0; border-bottom:2px solid transparent; }
.pref-pages button[aria-pressed=true] { font-weight:600; border-bottom-color:var(--accent); color:var(--accent); }
.storage-error { color:var(--red); margin-bottom:10px; }
.appearance { display:flex; align-items:stretch; padding:4px; gap:6px; margin:12px 0; background:var(--soft); border-radius:10px; }
.appearance button { flex:1; min-height:36px; color:var(--muted); font-size:12px; }
.appearance button[aria-pressed=true] { background:var(--surface); color:var(--accent); font-weight:550; box-shadow:0 1px 4px #0001; }
@media (max-width:1160px) {
  .command-trigger { width:30px; height:30px; border:0; background:transparent; padding:0; }
  .command-trigger span,.command-trigger kbd,.second-space { display:none; }
}
@media (min-width:900px) and (max-width:1024px) { .location { display:none; } }
.wordmark strong { color: var(--text); font-size: 18px; font-weight: 730; letter-spacing: -.7px; }
.location { margin-left: 6px; padding-left: 19px; border-left: 1px solid var(--line); color: var(--muted); gap: 7px; font-size: 12px; }
.desk-tools { gap: 10px; }
.switcher { font-size:12px; padding:6px 8px; color:var(--muted); }
#workspace-apps { position:fixed; inset:49px auto auto 158px; margin:0; padding:8px; min-width:228px; max-height:calc(100dvh - 60px); overflow:auto;
  background:var(--surface); color:var(--text); border-radius:12px; border:1px solid var(--line); box-shadow:0 10px 32px #22304b22; }
#workspace-apps strong { display:block; padding:6px 8px 8px; font-size:12px; color:var(--muted); font-weight:500; }
#workspace-apps a { display:flex; align-items:center; gap:10px; text-decoration:none; padding:8px; border-radius:7px; color:inherit; font-weight:600; }
#workspace-apps a:hover { background:var(--soft); }
#workspace-apps a span:nth-child(2) { flex:1; }
#workspace-apps a small { display:block; font-weight:400; color:var(--muted); }
.app-icon { width:30px; height:30px; border-radius:8px; display:grid; place-items:center; color:white; }
.desk-grip { grid-area:side; z-index:10; cursor:col-resize; width:6px; margin-right:-3px; justify-self:end; touch-action:none; }
.desk-grip:focus-visible,.desk-grip:hover,.desk-grip:active { box-shadow: inset -2px 0 var(--accent); }
.utilities { margin-left: 4px; padding-left: 12px; gap: 6px; border-left: 1px solid var(--line); height: 20px; }
.rail { grid-area: nav; display:flex; flex-direction:column; align-items:center; padding: 11px 5px 14px; gap:6px; background:#192136; color:#afb9cd; overflow-y: auto; scrollbar-width: none; }
.rail button { width: 44px; flex:none; min-height: 51px; font-size: 10.5px; letter-spacing: .15px; flex-direction: column; gap: 4px; border-radius: 9px; }
.rail button:hover:enabled { background-color: #ffffff13; color: white; }
.rail button[aria-pressed=true], .rail button[aria-pressed=true]:hover { background: var(--brand); color: white; box-shadow: 0 3px 8px #06061530, inset 0 1px #ffffff26; }
.rule { width: 24px; border-top: 1px solid #ffffff20; margin: 3px 0; }
.rail-settings,.rail-switch { display:none; }
.seal { flex:none; display:grid; place-items: center; width: 27px; height: 27px; border-radius: 50%; background: #d6dffa; color: #303959; font-size: 13px; font-weight: 630; }
.desk-sidebar, .desk-main { display: flex; flex-direction: column; min-height:0; min-width:0; overflow: hidden; }
.desk-sidebar { grid-area: side; background: var(--panel); border-right: 1px solid var(--line); }
.desk-main { grid-area: main; }
.desk-status { grid-area: status; background: var(--panel); border-top: 1px solid var(--line); color: var(--muted); font-size: 11px;
  display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 14px; white-space: nowrap; }
.metrics { display:flex; gap: 10px; align-items:center; overflow-x:auto; scrollbar-width:none; }
.metrics :deep(> *) { flex:none; }
.desk-status button { padding: 2px 5px; flex: none; }
.desk-dialog { background:var(--surface); width: min(414px, 94vw); border: 0; color: var(--text); border-radius: 16px; box-shadow: 0 18px 60px #121b3933; padding: 0; }
.desk-dialog::backdrop { background: #12214155; }
.dialog-inner { padding: 22px 24px 16px; }
.dialog-title,.dialog-credit,.pref,.shortcut,.options { display:flex; align-items:center; justify-content: space-between; gap: 8px; }
.dialog-title { font-size: 16px; font-weight: 650; margin-bottom: 14px; }
.dialog-credit { font-size: 11px; color: var(--muted); border-top: 1px solid var(--line); padding-top: 12px; margin-top: 18px; }
.pref { height: 50px; }
.swatch { width: 24px; height: 24px; border-radius: 50%; color:white; }
.chosen { color: var(--accent); border-color: var(--accent); background: var(--tint); }
.shortcut { min-height: 34px; }
.tips { margin: 12px 0; font-size: 12px; line-height: 2; color: var(--muted); }
.desk-toast { position: fixed; z-index: 500; left: 50%; bottom: 46px; transform: translateX(-50%); display: flex; align-items:center; gap: 10px;
  width: max-content; max-width: min(92vw, 620px); padding: 12px 15px; color: white; border-radius: 10px; background: #21283a; box-shadow: 0 6px 28px #13182a33; overflow-wrap: anywhere; }
.desk-toast>svg { color: #5ee3b3; }
.desk-toast.error>svg { color:#ff839c; }
.desk-toast.info>svg { color:#89bfff; }
.desk-toast button:hover { background: #ffffff22; }
@media (max-width: 899px) {
  .desk,.desk.expanded { grid-template-columns: 0 0 minmax(0, 1fr); }
  .desk:not(.expanded) .rail, .location { display: none; }
  .rail,.desk-sidebar,.veil { position:fixed; top: 58px; bottom: 27px; z-index: 51; }
  .rail { width: 54px; left: 0; }
  .desk-sidebar { left: 54px; width: min(254px, calc(100vw - 82px)); }
  .veil,.veil:hover:enabled { left: 0; right: 0; z-index: 50; background: #1d273e55; border-radius: 0; }
  .collapse { order: -1; }
}
@media (max-width: 390px) { .switcher { display:none; } .rail-switch { display:flex; } }
@media (max-width: 660px) {
  .desk-head { padding: 0 10px; gap: 6px; }
  .command-trigger,.utilities,.wordmark img,.switcher span,.switcher svg:last-child { display:none; }
  .switcher { padding:4px; }
  #workspace-apps { left: min(25vw, 100vw - 240px); }
  .wordmark strong { font-size: 16px; }
  .rail-settings { display:flex; }
  .appearance button { flex-direction:column; min-height:52px; gap:2px; }
  .desk-status { gap:5px; }
  .desk-status :deep(.service-button.online span) { display:none; }
  .pref .options { gap:5px; }
  .pref .btn { padding:0 6px; }
  .desk-tools { gap: 6px; }
  .desk-status { padding: 0 8px; }
}
.desk.focused {
  grid-template-areas: "main" "status";
  grid-template-columns: minmax(0,1fr);
  grid-template-rows: minmax(0,1fr) 27px;
}
.desk.focused :is(.rail,.desk-sidebar,.desk-head,.desk-grip,.veil) {display:none;}
</style>
