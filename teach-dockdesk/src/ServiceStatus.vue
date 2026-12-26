<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Activity, CheckCircle2, CircleAlert, LoaderCircle, RefreshCw, X } from '@lucide/vue'
import { checkService, checkedAt, serviceState } from './client.js'

const host = location.host
const dialog = ref(null)
const busy = ref(false)
const restored = ref(false)
const label = computed(() => ({
  online:'本地服务', checking:'检查中', offline:'服务离线', expired:'重新验证'
}[serviceState.value]))
const ready = computed(() => serviceState.value === 'online')
let interval

async function refresh(renew = false) {
  if (busy.value) return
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
    aria-label="本地服务状态" @click="restored = false; dialog.showModal()">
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
      <p v-if="restored" role="status">已重新验证，编辑内容仍在。没有自动重发操作。</p>
      <p v-else-if="ready">检查范围仅限浏览器与本机工作台之间的连接，不会探测远程服务。</p>
      <p v-else-if="serviceState === 'expired'">确认当前端口运行的是自己的 DockDesk 后重新验证。编辑内容会保留，之前的操作不会重发。</p>
      <p v-else>请在项目目录启动服务并确认地址与上方一致。恢复连接后再检查当前操作的结果，避免重复提交。</p>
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
.actions { margin-top:20px; justify-content:flex-end; }
</style>
