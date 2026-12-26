<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowLeftRight, ArrowUpDown, ChevronDown, ChevronRight, Columns2, Fingerprint, Folder, FolderOpen, KeyRound,
  Monitor, Pencil, Plus, Rows2, Search, Server, ShieldCheck, SlidersHorizontal, Square, SquareTerminal, Star, Trash2, X, Zap,
} from '@lucide/vue'
import Shell from './Shell.vue'
import SshProfile from './ssh-profile.vue'
import SshPreferences from './ssh-preferences.vue'
import { useWorkspace } from './ssh-workspace.js'
import { preferences } from './ssh-themes.js'
import SshTerminal from './ssh-terminal.vue'
import { orderExample, closeSidebar, notify } from './client.js'
import { demos } from './ssh-demo.js'
import './ssh.css'

const nav = [
  { id: 'hosts', label: '主机', icon: Server },
  { id: 'snippets', label: '命令', icon: SquareTerminal },
  { id: 'pins', label: '指纹', icon: Fingerprint },
]
const builtin = [
  ['当前目录', 'pwd'], ['列出文件', 'ls -lah'], ['磁盘用量', 'df -h'],
  ['查看内存', 'free -h'], ['运行时间', 'uptime'], ['系统版本', 'uname -a'],
].map(([label, command]) => ({ id: command, label, command, builtin: true }))
const panel = ref('hosts')
const filter = ref('')
const collapsed = ref(new Set())
const {
  tabs, view, selected, current, terminals, stage, splitStyle, splitActive, switchTabs,
  wide, limits, ratio, resize, resizeByKey, direction, choose, activate, open, changeLayout,
  swap, closeTab, closeDisconnected, cycle, moveTab,
} = useWorkspace()
const rename = ref(null)
const renameTab = ref(null)
const label = ref('')
const settings = ref(null)
const prefs = ref(preferences(read('preferences'), window.innerWidth < 660))
function readComparison() {
  const text = terminals.get(selected.value)?.selection()
  if (!text) throw new Error('请先在终端中选中需要对比的文本。')
  return { text, label: '终端选区' }
}
function openFiles() {
  const target = terminals.get(selected.value)
  if (!target) return notify('请先打开会话。', 'info')
  target.toggleFiles(true)
}
const actions = [
  { id: 'ssh-files', label: '打开文件浏览器', alias: 'SFTP', icon: FolderOpen, run: openFiles },
  { id: 'ssh-connect', label: '新建 SSH 连接', icon: Server, run: () => edit() },
  { id: 'ssh-snippet', label: '新建快捷命令', icon: Zap, run: () => editSnippet() },
  { id: 'ssh-preferences', label: '终端偏好', icon: SlidersHorizontal, run: () => settings.value.open() },
  { id: 'ssh-rename', label: '重命名当前标签', icon: Pencil, run: () => renameSession(current.value) },
]
const editor = ref(null)
const retry = ref('')
const commandEditor = ref(null)
const draft = ref({})

const saved = ref(list('hosts').filter(host => host && typeof host.id === 'string' &&
  ['name', 'group', 'host', 'username'].every(key => typeof host[key] === 'string') &&
  ['password', 'key'].includes(host.auth) && Number.isInteger(host.port))
  .map(({ id, name, group, host, username, auth, port }) => ({ id, name, group, host, username, auth, port })))
const favorites = ref(new Set(list('favorites')))
const custom = ref(list('snippets').filter(item => item && typeof item.label === 'string' && typeof item.command === 'string'))
const pins = ref(readPins())
const snippets = computed(() => [...custom.value, ...builtin])
const groupNames = computed(() => [...new Set(saved.value.map(host => host.group))])
const groups = computed(() => {
  const groups = [{ id: 'demo', name: '演示环境', hosts: demos }]
  for (const name of groupNames.value) {
    groups.push({ id: 'group-' + name, name, hosts: saved.value.filter(host => host.group === name) })
  }
  const pinned = [...saved.value, ...demos].filter(profile => favorites.value.has(profile.id))
  for (const group of groups) group.hosts = group.hosts.filter(profile => !favorites.value.has(profile.id))
  if (pinned.length) groups.unshift({ id: 'favorites', name: '已收藏', hosts: pinned })
  return groups.map(group => ({
    ...group,
    hosts: group.hosts.filter(host => matches([host.name, host.host, host.username, host.group])),
  })).filter(group => group.hosts.length)
})
const filteredCommands = computed(() => snippets.value.filter(item => matches([item.label, item.command])))
const filteredKeys = computed(() => Object.entries(pins.value).filter(matches))
const title = computed(() => ({ hosts: '主机管理', snippets: '快捷命令', pins: '可信主机' }[panel.value]))
const matches = words => words.some(word => word.toLowerCase().includes(filter.value.trim().toLowerCase()))
const endpoint = profile => '[' + profile.host + ']:' + profile.port
const sameHost = (a, b) => a?.id === b.id && endpoint(a) === endpoint(b) && a.username === b.username
const isLive = tab => tab && tab.state !== 'closed' && !tab.profile.demo
const isSaved = profile => saved.value.some(item => item.id === profile.id)
const hidden = id => collapsed.value.has(id)
function list(name) {
  const value = read(name)
  return Array.isArray(value) ? value : []
}
function toggleFavorite(id) {
  if (favorites.value.has(id)) favorites.value.delete(id)
  else { favorites.value.add(id); collapsed.value.delete('favorites') }
  write('favorites', [...favorites.value])
}
function applyPrefs(value) {
  prefs.value = value
  write('preferences', value)
}
function renameSession(tab) {
  if (!tab) return notify('请先打开会话。', 'info')
  renameTab.value = tab
  label.value = tab.label
  rename.value.showModal()
}
function finishRename() {
  if (!label.value.trim()) return
  renameTab.value.label = label.value.trim()
  rename.value.close()
}

function read(name, fallback) {
  try { return JSON.parse(localStorage.getItem('ssh.' + name)) || fallback }
  catch { return fallback }
}
function write(name, value) {
  try { localStorage.setItem('ssh.' + name, JSON.stringify(value)) }
  catch { notify('浏览器未允许保存，此次更改仅在本页面生效。', 'error') }
}
function saveProfile(profile) {
  saved.value = [profile, ...saved.value.filter(item => item.id !== profile.id)]
  write('hosts', saved.value)
  collapsed.value.delete('group-' + profile.group)
  filter.value = ''
  panel.value = 'hosts'
  notify('已更新主机列表')
}
function removeProfile(id) {
  saved.value = saved.value.filter(item => item.id !== id)
  if (favorites.value.has(id)) toggleFavorite(id)
  write('hosts', saved.value)
}
function savePin(profile, key) {
  pins.value[endpoint(profile)] = key
  write('keys', pins.value)
}
function forgetPin(host) {
  if (!window.confirm('确定移除 ' + host + ' 的指纹？下次连接时请向管理员重新核对。')) return
  delete pins.value[host]
  write('keys', pins.value)
}
function editSnippet(item) {
  draft.value = item ? { ...item } : { id: crypto.randomUUID(), label: '', command: '' }
  commandEditor.value.showModal()
}
function saveSnippet() {
  const { id, label, command } = draft.value
  if (!label || !command || /[\x00-\x1f\x7f-\x9f]/u.test(command)) return notify('请输入名称和单行命令。', 'error')
  custom.value = [{ id, label, command }, ...custom.value.filter(item => item.id !== id)]
  write('snippets', custom.value)
  commandEditor.value.close()
  filter.value = ''
}
function removeSnippet(item) {
  if (!window.confirm('删除命令“' + item.label + '”？')) return
  custom.value = custom.value.filter(other => other.id !== item.id)
  write('snippets', custom.value)
}
async function insert(item, clickCount) {
  if (!current.value) return notify('请先打开终端。', 'info')
  const target = selected.value
  closeSidebar()
  // Mobile keeps the workspace inert until the drawer has closed.
  await nextTick()
  if (selected.value === target) terminals.get(target)?.insert(item.command, clickCount)
}
function openTerminal(profile, credentials) {
  const oldId = retry.value
  retry.value = ''
  return open(profile, credentials, oldId)
}
function edit(profile = null, replace = '') {
  if (import.meta.env.MODE === 'classroom') return notify('课堂版使用合成数据。可从侧栏选择 web-01、api-01 或 db-01。', 'info')
  retry.value = replace
  editor.value.open(profile, !profile || isSaved(profile))
}
function openHost(profile) {
  const found = tabs.value.find(tab => sameHost(tab.profile, profile) && tab.state !== 'closed')
  if (found) return activate(found.id)
  if (!profile.demo) return edit(profile)
  retry.value = ''
  openTerminal(profile)
}
function readPins() {
  const records = read('keys', {})
  return Object.fromEntries(Object.entries(records).filter(([endpoint, value]) =>
    /^\[.+\]:\d+$/.test(endpoint) && typeof value === 'string' && /^SHA256:[A-Za-z0-9+/]{43}$/.test(value)
  ))
}
function syncPins(event) {
  if (event.key === null || event.key === 'ssh.keys') pins.value = readPins()
}
function warnUnload(event) {
  if (tabs.value.some(isLive)) { event.preventDefault(); event.returnValue = true }
}
watch(panel, () => { filter.value = '' })
watch(filter, text => { if (text.trim()) collapsed.value.clear() })
onMounted(() => {
  window.addEventListener('beforeunload', warnUnload)
  window.addEventListener('storage', syncPins)
  openHost(orderExample ? { ...demos[1], exampleLog:true } : demos[0])
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', warnUnload)
  window.removeEventListener('storage', syncPins)
})
</script>

<template>
  <Shell v-model:panel="panel" :nav="nav" :actions="actions" :open-tabs="switchTabs" :read-comparison="readComparison">
    <template #tools>
      <button class="btn primary" @click="edit()"><Plus :size="16" />新建连接</button>
    </template>

    <template #sidebar>
      <div class="side-head">
        {{ title }}
        <button v-if="panel !== 'pins'" class="icon-btn" :title="panel === 'hosts' ? '添加主机' : '添加命令'"
          @click="panel === 'hosts' ? edit() : editSnippet()"><Plus :size="17" /></button>
        <ShieldCheck v-else class="muted" :size="17" />
      </div>
      <label class="side-search">
        <Search :size="15" />
        <input v-model="filter" type="search" :placeholder="panel === 'hosts' ? '搜索主机、分组或 IP' : '搜索' + title" />
      </label>
      <div v-if="panel === 'hosts'" class="tree">
        <div v-for="group of groups" :key="group.id" class="ssh-group">
          <button class="tree-row ssh-folder" :aria-expanded="!hidden(group.id)"
            @click="collapsed.has(group.id) ? collapsed.delete(group.id) : collapsed.add(group.id)">
            <component :is="hidden(group.id) ? ChevronRight : ChevronDown" :size="14" />
            <Star v-if="group.id === 'favorites'" class="ssh-favorite" fill="currentColor" :size="15" />
            <component v-else :is="hidden(group.id) ? Folder : FolderOpen" :size="16" />
            <span class="truncate">{{ group.name }}</span><span class="spacer"></span>
            <span class="ssh-count">{{ group.hosts.length }}</span>
          </button>
          <template v-if="!hidden(group.id)">
            <div v-for="profile of group.hosts" :key="profile.id" class="tree-row ssh-host"
              :class="{ active: sameHost(current?.profile, profile) }">
              <button class="ssh-item" @click="openHost(profile)">
                <span class="ssh-host-icon">
                  <Server :size="16" />
                  <span v-if="tabs.some(t => sameHost(t.profile, profile) && t.state === 'ready')" class="ssh-online"></span>
                </span>
                <span class="truncate">
                  <span class="ssh-name truncate">{{ profile.name }}</span>
                  <span class="ssh-address mono truncate">{{ profile.username }}@{{ profile.host }}</span>
                </span>
              </button>
              <button class="icon-btn ssh-star" :aria-pressed="favorites.has(profile.id)" :title="favorites.has(profile.id) ? '取消收藏' : '收藏主机'"
                @click.stop="toggleFavorite(profile.id)"><Star :size="14" :fill="favorites.has(profile.id) ? 'currentColor' : 'none'" /></button>
              <button v-if="!profile.demo" class="icon-btn" title="编辑主机或打开新会话" @click="edit(profile)"><Pencil :size="13" /></button>
            </div>
          </template>
        </div>
        <p v-if="!groups.length" class="ssh-hint">未找到匹配的主机</p>
        <button class="ssh-add" @click="edit()"><Plus :size="15" />添加 SSH 主机</button>
      </div>

      <div v-else-if="panel === 'snippets'" class="tree">
        <p v-if="current" class="ssh-hint">插入到 <strong>{{ current.label }}</strong>，回车执行。</p>
        <div v-for="item of filteredCommands" :key="item.id" class="tree-row ssh-host ssh-snippet">
          <button class="ssh-item" @click="insert(item, $event.detail)">
            <Zap :size="15" />
            <span class="truncate">
              <span class="ssh-name truncate">{{ item.label }}</span>
              <span class="mono ssh-address truncate">{{ item.command }}</span>
            </span>
          </button>
          <template v-if="!item.builtin">
            <button class="icon-btn" title="编辑" @click="editSnippet(item)"><Pencil :size="13" /></button>
            <button class="icon-btn" title="删除" @click="removeSnippet(item)"><Trash2 :size="13" /></button>
          </template>
        </div>
        <p v-if="!filteredCommands.length" class="ssh-hint">未找到匹配的命令</p>
      </div>
      <div v-else class="tree">
        <p class="ssh-hint">首次连接时确认的主机指纹会保存在当前浏览器。指纹不一致时将阻止认证。</p>
        <div v-for="[host, key] of filteredKeys" :key="host" class="ssh-pin">
          <div><KeyRound :size="15" /><span class="truncate">{{ host }}</span><span class="spacer"></span>
            <button class="icon-btn" title="移除信任" @click="forgetPin(host)"><Trash2 :size="14" /></button>
          </div>
          <code>{{ key }}</code>
        </div>
        <p v-if="!filteredKeys.length" class="ssh-hint">没有匹配的可信主机。</p>
      </div>
      <div v-if="panel === 'hosts' && current" class="ssh-info">
        <h3><Monitor :size="15" />会话信息</h3>
        <dl>
          <dt>主机地址</dt><dd class="mono truncate">{{ current.profile.host }}</dd>
          <dt>用户名</dt><dd class="mono truncate">{{ current.profile.username }}</dd>
          <dt>会话尺寸</dt><dd class="mono">{{ current.size.cols }} × {{ current.size.rows }}</dd>
          <dt>连接方式</dt><dd>{{ current.profile.demo ? '本地演示' : 'SSH · ' + current.profile.port }}</dd>
        </dl>
      </div>
    </template>

    <div class="ssh-strip">
      <div class="tabbar ssh-tabs">
        <div v-for="tab of tabs" :key="tab.id" class="tab"
          :class="{ active: tab.id === selected, 'ssh-paired': view.slots.includes(tab.id) }"
          draggable="true" @dragstart="$event.dataTransfer.setData('application/x-shelldesk-tab', tab.id)"
          @dragover.prevent @drop.prevent="moveTab($event, tab)" @click="activate(tab.id)" @dblclick="renameSession(tab)">
          <button class="ssh-tab-btn" :title="tab.profile.username + '@' + tab.profile.host + ' · 双击重命名'"
            @keydown.left.prevent="cycle(-1, tab.id)" @keydown.right.prevent="cycle(1, tab.id)" @keydown.f2.prevent="renameSession(tab)"
            @click.stop="activate(tab.id)">
            <SquareTerminal :size="16" :class="{ 'ssh-live': tab.state === 'ready' }" />
            <span class="truncate">{{ tab.label }}</span>
          </button>
          <button class="icon-btn" title="关闭会话" @click.stop="closeTab(tab)"><X :size="14" /></button>
        </div>
        <button class="icon-btn ssh-new" title="新建连接" @click="edit()"><Plus :size="17" /></button>
      </div>
      <div class="ssh-layout">
        <button v-if="tabs.some(tab => tab.state === 'closed')" class="icon-btn" title="关闭已断开标签" @click="closeDisconnected"><Trash2 :size="15" /></button>
        <button v-if="view.slots[1]" class="icon-btn" title="交换窗格位置" @click="swap">
          <component :is="direction === 'columns' ? ArrowLeftRight : ArrowUpDown" :size="15" />
        </button>
        <button v-if="splitActive" class="icon-btn" title="退出分屏" @click="changeLayout('single')"><Square :size="15" /></button>
        <button v-if="wide" class="icon-btn" :aria-pressed="direction === 'columns'" title="左右分屏"
          :disabled="!current" @click="changeLayout('columns')"><Columns2 :size="16" /></button>
        <button class="icon-btn" :aria-pressed="direction === 'rows'" title="上下分屏"
          :disabled="!current" @click="changeLayout('rows')"><Rows2 :size="16" /></button>
        <button class="icon-btn" title="终端偏好" @click="settings.open()"><SlidersHorizontal :size="16" /></button>
      </div>
    </div>
    <div ref="stage" class="ssh-stage" :class="'ssh-' + direction" :style="splitStyle">
      <SshTerminal v-for="tab of tabs" :key="tab.id"
        :ref="el => el ? terminals.set(tab.id, el) : terminals.delete(tab.id)"
        :profile="tab.profile" :pin="pins[endpoint(tab.profile)]" :active="tab.id === selected" :snippets="snippets"
        :index="view.slots.indexOf(tab.id)" :split="splitActive" :prefs="prefs" :name="tab.label"
        @state="tab.state = $event" @size="tab.size = $event" @pin="savePin(tab.profile, $event)"
        @choose="choose(tab.id)" @cycle="cycle" @rename="renameSession(tab)" @reconnect="edit(tab.profile, tab.id)" />
      <div v-if="splitActive" class="ssh-separator" role="separator" tabindex="0"
        title="拖动调整比例，双击等分" aria-label="调整窗格大小"
        :aria-orientation="direction === 'columns' ? 'vertical' : 'horizontal'"
        :aria-valuemin="limits.min" :aria-valuemax="limits.max" :aria-valuenow="ratio"
        @pointerdown.prevent="resize" @pointermove="resize" @dblclick="ratio = 50" @keydown="resizeByKey"></div>
      <div v-if="!tabs.length || view.slots[1] === ''" class="ssh-empty" :class="{ 'ssh-second': tabs.length }">
        <SquareTerminal :size="36" />
        <h2>{{ tabs.length ? '打开第二个终端' : '打开一个终端' }}</h2>
        <button class="btn primary" @click="edit()"><Plus :size="16" />新建 SSH 连接</button>
        <button class="btn ghost" @click="openHost(demos[0])">打开本地演示</button>
      </div>
    </div>

    <template #status>
      <template v-if="current">
        <span class="ssh-stat"><span :class="['ssh-indicator', current.state]"></span>
          {{ current.state === 'ready' ? (current.profile.demo ? '本地演示' : 'SSH') : current.state === 'closed' ? '已断开' : '连接中' }}
        </span>
        <span v-if="current.size.cols" class="mono">{{ current.size.cols }} × {{ current.size.rows }}</span>
        <span>UTF-8</span>
        <span class="optional mono">xterm-256color</span>
      </template>
      <span v-else>暂无会话</span>
    </template>
    <template #help>
      <p>本地演示不会连接服务器。在终端输入 <kbd>help</kbd> 查看模拟命令。</p>
      <p>选中终端文本后按 <kbd>Ctrl ⇧ C</kbd> 复制，<kbd>Ctrl ⇧ F</kbd> 查找输出。快捷命令仅插入文本。</p>
      <p>分屏时只向高亮窗格输入。用 <kbd>Ctrl ⇧ ←</kbd> 和 <kbd>Ctrl ⇧ →</kbd> 切换标签，双击标签改名，拖动标签排序。</p>
      <p>点击「文件」浏览当前会话的只读目录。支持预览 UTF-8 文本前 64 KiB、下载不超过 2 MiB 的普通文件。演示环境使用本地模拟数据。</p>
      <p>预览文本后点击「日志阅读」，可搜索并按级别筛选，点击「开始跟随」才会定时读取末尾。切换窗格或离开页面后自动暂停。</p>
      <p>连接真实主机时请通过可信渠道核对指纹。密码与私钥仅用于本次连接。断开连接后可重新输入凭据。</p>
    </template>
  </Shell>
  <SshPreferences ref="settings" :value="prefs" @apply="applyPrefs" />
  <dialog ref="rename" class="modal ssh-dialog" aria-label="重命名标签">
    <form @submit.prevent="finishRename">
      <h2>重命名标签</h2>
      <label>会话名称<input autofocus class="input" required maxlength="64" v-model="label" @focus="$event.target.select()" /></label>
      <div class="ssh-actions">
        <button class="btn" type="button" @click="rename.close()">取消</button>
        <button class="btn primary" :disabled="!label.trim()">确认改名</button>
      </div>
    </form>
  </dialog>
  <SshProfile ref="editor" :groups="groupNames" @connect="openTerminal" @save="saveProfile" @remove="removeProfile" />
  <dialog ref="commandEditor" class="modal ssh-dialog" aria-label="快捷命令">
    <form @submit.prevent="saveSnippet">
      <h2>快捷命令</h2>
      <label>名称<input autofocus class="input" required v-model.trim="draft.label" maxlength="48" placeholder="查看磁盘空间" /></label>
      <label>命令<input class="input mono" required v-model.trim="draft.command" maxlength="2048" placeholder="df -h" /></label>
      <p>命令保存在当前浏览器，请勿填写密钥、密码或其他敏感信息。</p>
      <div class="ssh-actions">
        <button type="button" class="btn" @click="commandEditor.close()">取消</button>
        <button type="submit" class="btn primary">保存命令</button>
      </div>
    </form>
  </dialog>
</template>
