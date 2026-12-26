<script setup>
import { computed, ref, watch, onMounted } from 'vue'
import { Search, RefreshCw, Copy, WrapText, Download, Play, Pause } from '@lucide/vue'
import { api, notify } from './client'
import { parseLogs } from './docker.mjs'
import { usePoll } from './poll'

const props = defineProps({ container:Object, local:Boolean, revision:Number })
const emit = defineEmits(['tick'])
const query = ref('')
const output = ref(null)
function scrollToLatest() {
  if (output.value) output.value.scrollTop = output.value.scrollHeight
}
const tail = ref(200)
const level = ref('all')
const wrap = ref(true)
const raw = ref('')
const source = computed(() => props.local ? raw.value : props.container.lines.slice(-tail.value).join('\n'))
watch(source, scrollToLatest, {flush:'post'})
const rows = computed(() => parseLogs(source.value))
const visible = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return rows.value.filter(row => (level.value==='all'||row.severity===level.value) && row.line.toLowerCase().includes(needle))
})
const { pending, failure, following, refresh } = usePoll(
  signal => props.local ? api('/api/docker/logs', { id:props.container.id, tail:tail.value }, {signal}) : null,
  result => {
    if (props.local) raw.value = result.text
    else if (following.value) emit('tick')
  },
  {delay:3000,initial:props.local}
)
watch([() => props.revision, tail], () => {
  if (props.local) {
    raw.value = ''
    refresh()
  }
})
watch(() => props.container.state, state => {
  if (state !== 'running') following.value = false
})
onMounted(scrollToLatest)
const lines = () => visible.value.map(row=>row.line).join('\n')
async function copy() {
  try {
    await navigator.clipboard.writeText(lines())
    notify('已复制当前筛选的日志')
  } catch { notify('无法写入剪贴板，请手动选择日志。', 'error') }
}
function download() {
  const url = URL.createObjectURL(new Blob([lines()+'\n'], {type:'text/plain;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = 'dockdesk-'+props.container.id.slice(0,12)+'-'+level.value+'.log'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
</script>

<template>
  <div class="log-tools">
    <label class="log-search"><Search :size="14" /><input v-model="query" type="search" placeholder="搜索日志…" aria-label="搜索日志" /></label>
    <select v-model="level" class="input" aria-label="日志级别">
      <option value="all">全部级别</option>
      <option value="error">ERROR</option>
      <option value="warn">WARN</option>
      <option value="info">INFO</option>
      <option value="debug">DEBUG</option>
      <option value="other">无级别</option>
    </select>
    <span class="optional muted">{{visible.length}} / {{rows.length}} 行</span>
    <div class="spacer"></div>
    <select v-model="tail" class="input" aria-label="日志尾部行数">
      <option v-for="n in [50,200,500]" :key="n" :value="n">最近 {{n}} 行</option>
    </select>
    <button class="btn sm follow" :aria-pressed="following" :disabled="container.state!=='running'"
      :title="container.state==='running'?'每次读取后等待 3 秒':'仅运行中的容器可跟随'" @click="following=!following">
      <component :is="following?Pause:Play" :size="13"/>{{following?'暂停跟随':'跟随'}}
    </button>
    <button class="icon-btn" title="自动换行" aria-label="自动换行" :aria-pressed="wrap" @click="wrap=!wrap"><WrapText :size="16" /></button>
    <button v-if="local" class="icon-btn" title="重新读取日志" aria-label="重新读取日志" :disabled="pending" @click="refresh"><RefreshCw :size="15" /></button>
    <button class="icon-btn" title="复制筛选日志" aria-label="复制筛选日志" :disabled="!visible.length" @click="copy"><Copy :size="15"/></button>
    <button class="icon-btn" title="保存筛选日志" aria-label="保存筛选日志" :disabled="!visible.length" @click="download"><Download :size="15"/></button>
  </div>
  <p v-if="failure" role="alert" class="alert">{{failure}} {{raw?'保留上次快照。':''}}</p>
  <section ref="output" class="log-view mono" :class="{wrap}" aria-label="日志输出" tabindex="0">
    <p v-if="!failure && !visible.length" role="status">{{pending ? '正在读取…' : rows.length ? '没有匹配的日志' : '容器尚未输出日志'}}</p>
    <div v-for="(line,i) in visible" :key="i" class="log-line" :class="line.severity">
      <time v-if="line.time" :title="line.iso" :datetime="line.iso">{{line.time}}Z</time>
      <span>{{line.content}}</span>
    </div>
  </section>
</template>
