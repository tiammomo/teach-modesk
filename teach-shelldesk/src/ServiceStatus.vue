<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Activity, CheckCircle2, CircleAlert, Copy, LoaderCircle, RefreshCw, X } from '@lucide/vue'
import { version } from '../package.json'
import { checkService, checkedAt, serviceState } from './client.js'

const host = location.host
const dialog = ref(null)
const busy = ref(false)
const restored = ref(false)
const label = computed(() => ({
  online:'本地服务', checking:'检查中', offline:'服务离线', expired:'重新验证'
}[serviceState.value]))
const ready = computed(() => serviceState.value === 'online')
const copied = ref('')
const details = ref(null)
const viewport = ref('')
const theme = ref('')
const summary = computed(() => [
  document.querySelector('meta[name="desk-app"]').content + ' v' + version,
  host + ' · ' + serviceState.value,
  viewport.value + ' · ' + theme.value,
].join('\n'))
function open() {
  restored.value = false
  copied.value = ''
  details.value.open = false
  viewport.value = window.innerWidth + ' × ' + window.innerHeight
  theme.value = document.documentElement.dataset.theme
  dialog.value.showModal()
}
async function copySummary() {
  try {
    await navigator.clipboard.writeText(summary.value)
    copied.value = '已复制'
  } catch {
    copied.value = '请手动选择并复制'
  }
}
defineExpose({ open })
let interval

async function refresh(renew = false) {
  if (busy.value) return
  copied.value = ''
  busy.value = true
  const result = await checkService(renew)
  restored.value = renew && result === 'online'
  busy.value = false
}
function whenVisible() {
  if (!document.hidden && !dialog.value?.open) refresh()
}
onMounted(() => {
  whenVisible()
  interval = setInterval(whenVisible, 45000)
  document.addEventListener('visibilitychange', whenVisible)
})
onUnmounted(() => {
  clearInterval(interval)
  document.removeEventListener('visibilitychange', whenVisible)
})
</script>

<template>
  <button class="service-button" :class="serviceState" :title="label + ' · ' + host"
    aria-label="本地服务状态" @click="open">
    <Activity v-if="ready || serviceState === 'checking'" :size="14" />
    <CircleAlert v-else :size="14" />
    <span aria-live="polite">{{ label }}</span>
  </button>
  <Teleport to="body">
    <dialog ref="dialog" class="modal service-details" aria-labelledby="service-title" @click.self="dialog.close()">
      <div class="title">
        <strong id="service-title">本地服务状态</strong>
        <button class="icon-btn" aria-label="关闭" @click="dialog.close()"><X :size="16" /></button>
      </div>
      <div class="service-card" :class="serviceState">
        <component :is="ready ? CheckCircle2 : CircleAlert" :size="23" />
        <div><b>{{ ready ? '本机连接正常' : serviceState === 'expired' ? '本地会话已过期' : label }}</b>
          <div class="mono muted">{{host}}</div>
        </div>
        <div class="spacer" />
        <small v-if="checkedAt" class="muted">最近检查 {{ checkedAt }}</small>
      </div>
      <p v-if="restored" role="status">已重新验证，编辑内容仍在。请手动重连已断开的 SSH 会话。没有自动重发操作。</p>
      <p v-else-if="serviceState === 'checking'">正在检查浏览器与本地工作台的连接。</p>
      <p v-else-if="ready">检查范围仅限浏览器与本机工作台之间的连接，不会探测远程服务。</p>
      <p v-else-if="serviceState === 'expired'">确认当前端口运行的是自己的 ShellDesk 后重新验证。编辑内容会保留，之前的操作不会重发。</p>
      <p v-else>请在项目目录启动服务并确认地址与上方一致。恢复连接后再检查当前操作的结果，避免重复提交。</p>
      <details ref="details">
        <summary>查看诊断信息</summary>
        <pre>{{ summary }}</pre>
        <div class="diagnostics">
          <button class="btn sm" @click="copySummary"><Copy :size="13"/>复制诊断信息</button>
          <span role="status">{{ copied }}</span>
        </div>
      </details>
      <div class="actions">
        <button v-if="serviceState === 'expired'" class="btn" @click="dialog.close()">稍后处理</button>
        <button class="btn primary" :disabled="busy" @click="refresh(serviceState === 'expired')">
          <component :is="busy ? LoaderCircle : RefreshCw" :size="14" />
          {{ busy ? '检查中' : serviceState === 'expired' ? '重新验证' : '重新检查' }}
        </button>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.service-button { flex: none; padding: 1px 6px; font-size:11px; }
.service-button.online svg, .service-card.online svg { color:var(--green); }
.expired, .offline { color: var(--orange); }
.service-button.offline { color:var(--red); }
.service-details { width:min(399px,96vw); border:0; color:var(--text); }
.service-details::backdrop { background:#0d152a60; }
.title,.actions,.service-card { display:flex; align-items:center; gap:10px; }
.title { font-size:16px; justify-content:space-between; }
.service-card { margin:16px 0 12px; padding:14px; background:var(--soft); border-radius:9px; flex-wrap:wrap; }
.service-card b { font-weight:600; }
.service-card .mono { font-size:12px; margin-top:3px; }
p { color:var(--muted); line-height:1.8; font-size:13px; }
.actions { margin-top:20px; justify-content:flex-end; flex-wrap:wrap; }
details { margin-top:12px; font-size:12px; color:var(--muted); }
summary { color:var(--accent); padding:4px 0; }
pre { user-select:text; background:var(--panel); border:1px solid var(--line); border-radius:8px; margin:6px 0 10px; padding:10px; white-space:pre-wrap; overflow-wrap:anywhere; }
.diagnostics { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
</style>
