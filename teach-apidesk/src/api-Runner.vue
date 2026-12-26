<script setup>
import { computed, nextTick, onBeforeUnmount, ref, shallowRef } from 'vue'
import {
  ArrowDown, ArrowRight, ArrowUp, Check, CircleCheck, CircleX, Download, Globe2,
  CirclePlay, LoaderCircle, Play, RotateCcw, Search, ShieldCheck, SkipForward, Square, X,
} from '@lucide/vue'
import { api } from './client.js'
import { samples } from './api-model.mjs'
import { exportReport, inspect, planRun, requestLimit } from './api-runner.mjs'

const props = defineProps({ tabs: Array, saved: Array, environments: Array })
const sources = ['内置示例', '已保存', '打开的标签']
const states = {
  waiting: '等待', running: '发送中', skipped: '已跳过', cancelled: '已中止',
  error: '请求出错', failed: '校验失败', passed: '通过',
}
const dialog = ref()
const main = ref()
const heading = ref()
const stage = ref('closed')
const selecting = computed(() => stage.value === '选择请求')
const reviewing = computed(() => stage.value === '核对计划')
const running = computed(() => stage.value === '运行中')
const source = ref(0)
const environmentId = ref('local')
const environment = computed(() => props.environments.find(e => e.id === environmentId.value))
const entries = computed(() => {
  if (source.value === 2) return props.tabs.map(t => ({ spec: t.spec, checks: t.checks, busy: !!t.controller }))
  return (source.value ? props.saved : samples).map(spec => ({ spec }))
})
const options = computed(() => entries.value.map(e => inspect(e, environment.value.variables, location.origin)))
const filter = ref('')
const visible = computed(() => {
  const term = filter.value.trim().toLowerCase()
  return options.value.flatMap((row, index) =>
    !term || [row.method, row.name, row.target].some(s => s?.toLowerCase().includes(term))
      ? [{ row, index }] : [])
})
const selected = ref([])
const demo = computed(() => options.value.flatMap((row, i) =>
  !row.blocked && !row.external && row.method === 'GET' ? [i] : []))
const results = shallowRef([])
const plan = shallowRef()
const stopOnFailure = ref(true)
const allowExternal = ref(false)
const allowWrite = ref(false)
const authorized = computed(() => (!plan.value?.external || allowExternal.value) && (!plan.value?.write || allowWrite.value))
const warning = ref('')
const stats = computed(() => {
  const list = results.value
  const passed = list.filter(row => row.state === 'passed').length
  const failed = list.filter(row => ['failed','error'].includes(row.state)).length
  const skipped = list.filter(row => ['skipped','cancelled'].includes(row.state)).length
  const ms = list.reduce((sum, row) => sum + (row.ms || 0), 0)
  return { passed, failed, skipped, done: passed + failed + skipped, ms }
})

function navigate(to) {
  stage.value = to
  nextTick(() => {
    if (main.value) main.value.scrollTop = 0
    heading.value?.focus()
  })
}
function choose(index) {
  source.value = index
  filter.value = ''
  selected.value = []
  warning.value = ''
  if (main.value) main.value.scrollTop = 0
}
function reset() {
  plan.value = null
  results.value = []
  allowExternal.value = allowWrite.value = false
  warning.value = ''
}
function open() {
  if (dialog.value.open) return
  reset()
  environmentId.value = 'local'
  choose(0)
  selected.value = [...demo.value]
  stopOnFailure.value = true
  navigate('选择请求')
  dialog.value.showModal()
}
function review() {
  if (!selecting.value || !selected.value.length) return
  try {
    const queue = selected.value.map(index => entries.value[index])
    plan.value = planRun(queue, environment.value.variables, location.origin)
    results.value = plan.value.read()
    navigate('核对计划')
  } catch {
    warning.value = '请求或环境已变化，请重新选择。'
    selected.value = []
  }
}
function back() {
  reset()
  navigate('选择请求')
}
function retryFailed() {
  if (stage.value !== '运行报告') return
  // Report rows and selected indices move together when the plan is sorted.
  // Never include already successful, explicitly skipped or cancelled rows.
  selected.value = selected.value.filter((_, i) => ['error','failed'].includes(results.value[i].state))
  filter.value = ''
  back()
  review()
  if (reviewing.value) warning.value = plan.value.write
    ? '已仅选中失败项。先前的写入可能已经生效，请核实后再发送。'
    : '已仅选中失败项，请重新核对计划。'
}
function focusApproval() {
  main.value?.querySelector('.approvals .warn input:not(:checked)')?.focus()
}
function move(i, direction) {
  const j = i + direction
  const order = [...selected.value]
  order.splice(j, 0, ...order.splice(i, 1))
  selected.value = order
  plan.value.move(i, j)
  results.value = plan.value.read()
  allowExternal.value = allowWrite.value = false
}
function skip(i) {
  plan.value.skip(i)
  results.value = plan.value.read()
}
function stop() {
  if (!running.value) return
  warning.value = '已停止运行。已发出的请求可能仍在服务端执行。'
  plan.value.stop()
}
function close() {
  if (running.value) return stop()
  dialog.value.close()
  reset()
  stage.value = 'closed'
}
async function start(event) {
  if (!reviewing.value || !authorized.value || event.detail > 1) return
  warning.value = ''
  navigate('运行中')
  try {
    results.value = await plan.value.run((payload, signal) => api('/api/send', payload, { signal }), {
      allowExternal: allowExternal.value, allowWrite: allowWrite.value, stopOnFailure: stopOnFailure.value,
      update(rows) { results.value = rows },
    })
    if (!warning.value && stats.value.failed && stopOnFailure.value) warning.value = '遇到失败，已按计划停止。'
  } catch { warning.value = '运行中断，请重新选择请求。' }
  plan.value = null
  navigate('运行报告')
}
function download() {
  const blob = new Blob([exportReport(results.value)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'apidesk-report.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

window.addEventListener('pagehide', stop)
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', stop)
  stop()
})
defineExpose({ open, running })
</script>

<template>
  <dialog ref="dialog" class="api-runner" aria-label="集合运行器" @cancel.prevent="close">
    <template v-if="stage !== 'closed'">
      <header>
        <span class="logo"><CirclePlay :size="21" /></span>
        <h2 ref="heading" tabindex="-1">集合运行器</h2>
        <span class="phase">{{ stage }}</span>
        <span class="spacer" />
        <button class="icon-btn" :aria-label="running ? '停止运行' : '关闭集合运行器'" @click="close"><X :size="18" /></button>
      </header>

      <div ref="main" class="body" tabindex="0" role="region" :aria-label="stage">
        <div class="toolbar">
          <div v-if="selecting" class="sources">
            <button v-for="(s, i) in sources" :key="s" :aria-pressed="i === source" @click="i !== source && choose(i)">{{ s }}</button>
          </div>
          <strong v-else>{{ sources[source] }} · {{ results.length }} 个请求</strong>
          <label class="env"><Globe2 :size="15" />
            <select v-if="selecting" v-model="environmentId" aria-label="运行环境" @change="choose(source)">
              <option v-for="env in environments" :key="env.id" :value="env.id">{{ env.name }}</option>
            </select>
            <span v-else class="truncate">{{ environment.name }}</span>
          </label>
        </div>

        <template v-if="selecting">
          <div class="caption">
            <span>{{ source === 2 ? '包含未保存修改，沿用各标签的校验规则。' : '使用集合原始配置及默认校验。' }}</span>
            <button v-if="source === 0" :disabled="!demo.length" @click="selected = [...demo]">仅选本地 GET</button>
            <button :disabled="!selected.length" @click="selected = []">清空</button>
          </div>
          <label v-if="source && options.length" class="filter">
            <Search :size="15" /><input type="search" aria-label="筛选请求" v-model="filter" maxlength="120" placeholder="按名称、方法或显示的地址筛选" />
            <span>{{ visible.length }} / {{ options.length }}</span>
          </label>
          <div v-if="!options.length" class="empty">暂无已保存请求。可切换到「打开的标签」选择草稿。</div>
          <div v-else-if="!visible.length" class="empty">没有匹配的请求。<button @click="filter=''">清除筛选</button></div>
          <div v-else class="list">
            <label v-for="{row,index:i} in visible" :key="i" class="item" :class="{ chosen: selected.includes(i), blocked: row.blocked }">
              <input v-model="selected" type="checkbox" :value="i" :disabled="!!row.blocked || (!selected.includes(i) && selected.length >= requestLimit)" :aria-label="'选择' + row.name" />
              <span class="api-method" :class="row.method">{{ row.method }}</span>
              <span class="name truncate" :title="row.name">{{ row.name }}</span>
              <span v-if="row.blocked" class="warn target">{{ row.blocked }}</span>
              <code v-else class="target" :class="{ warn: row.external }">{{ row.target }}</code>
              <span v-if="!row.blocked" class="count">{{ row.total }} 项校验</span>
            </label>
          </div>
          <p class="hint"><ShieldCheck :size="16" />仅允许地址前缀变量 baseUrl。请单独发送含凭证、自定义请求头或自由文本的请求。</p>
        </template>

        <template v-else>
          <template v-if="reviewing">
            <p class="caption">按下列顺序逐个发送一次。已锁定请求、环境和校验规则，地址省略查询参数。</p>
          </template>
          <template v-else>
            <div class="metrics" role="status">
              <div>进度<strong>{{ stats.done }} / {{ results.length }}</strong></div>
              <div>通过<strong class="passed">{{ stats.passed }}</strong></div>
              <div>失败<strong class="failed">{{ stats.failed }}</strong></div>
              <div>跳过/中止<strong>{{ stats.skipped }}</strong></div>
              <div>总耗时<strong>{{ stats.ms }} <small>ms</small></strong></div>
            </div>
            <div class="progress" aria-hidden="true">
              <span v-for="(row, i) in results" :key="i" :class="row.state" />
            </div>
          </template>

          <div class="list">
            <div v-for="(row, i) in results" :key="i" class="item result" :class="row.state">
              <span class="num">{{ i + 1 }}</span>
              <span class="api-method" :class="row.method">{{ row.method }}</span>
              <div class="description">
                <strong>{{ row.name }}</strong>
                <code class="target" :class="{ warn: row.external }">{{ row.target }}</code>
                <div v-if="row.reason" class="failed">{{ row.reason }}</div>
                <div v-if="row.failed.length" class="failed">未通过 · {{ row.failed.map(n => n ? '字段 ' + n : '状态码').join('、') }}</div>
              </div>
              <template v-if="reviewing">
                <span class="count">预期 {{ row.expected }} · {{ row.total }} 项校验</span>
                <div class="sort">
                  <button class="icon-btn" :disabled="!i" :aria-label="'上移' + row.name" @click="move(i, -1)"><ArrowUp :size="15" /></button>
                  <button class="icon-btn" :disabled="i === results.length - 1" :aria-label="'下移' + row.name" @click="move(i, 1)"><ArrowDown :size="15" /></button>
                </div>
              </template>
              <template v-else>
                <span class="time mono">{{ row.ms === undefined ? '—' : row.ms + ' ms' }}</span>
                <div class="outcome" :class="row.state">
                  <span><CircleCheck v-if="row.state === 'passed'" :size="14" />
                    <CircleX v-else-if="['error','failed'].includes(row.state)" :size="14" />
                    <LoaderCircle v-else-if="row.state === 'running'" :size="14" class="api-spin" />
                    {{ row.status }} {{ states[row.state] }}</span>
                  <small v-if="row.status">{{ row.total - row.failed.length }} / {{ row.total }} 项校验</small>
                  <button v-if="running && ['running','waiting'].includes(row.state)" class="skip" :aria-label="'跳过' + row.name" @click="skip(i)"><SkipForward :size="12" />跳过</button>
                </div>
              </template>
            </div>
          </div>
          <div v-if="reviewing" class="approvals">
            <label><input v-model="stopOnFailure" type="checkbox" />遇到失败立即停止</label>
            <label v-if="plan.external" class="warn"><input v-model="allowExternal" type="checkbox" />已核对标记的目标，同意向本地示例以外的地址发送请求</label>
            <label v-if="plan.write" class="warn"><input v-model="allowWrite" type="checkbox" />同意发送非 GET 请求，可能会修改或删除数据</label>
          </div>
          <p v-else class="hint"><ShieldCheck :size="16" />{{ running ? '停止或跳过无法撤回已发出的请求。' : '报告仅保留在此窗口。导出文件不含地址、名称、请求内容和响应正文。' }}</p>
        </template>
        <p v-if="warning" class="warn" role="alert">{{ warning }}</p>
      </div>

      <footer>
        <template v-if="selecting">
          <strong>已选 {{ selected.length }} 个请求<span v-if="selected.length >= requestLimit" class="warn">（已达上限）</span></strong><span class="spacer" />
          <button class="btn primary" :disabled="!selected.length" @click="review">核对计划 <ArrowRight :size="15" /></button>
        </template>
        <template v-else-if="reviewing">
          <button class="btn" @click="back">返回选择</button><span class="spacer" />
          <button v-if="!authorized" class="approval-link" @click="focusApproval">核对授权 <ArrowDown :size="13" /></button>
          <button class="btn primary" :disabled="!authorized" @click="start"><Play :size="14" />开始运行</button>
        </template>
        <template v-else-if="running">
          <span role="status">正在顺序执行</span><span class="spacer" />
          <button class="btn failed" @click="stop"><Square :size="14" />全部停止</button>
        </template>
        <template v-else>
          <button class="btn" @click="back">重新选择</button>
          <button v-if="stats.failed" class="btn" @click="retryFailed"><RotateCcw :size="14" />核对失败项</button>
          <span class="spacer" />
          <button class="btn" @click="download"><Download :size="14" />导出报告</button>
          <button class="btn primary" @click="close"><Check :size="14" />完成</button>
        </template>
      </footer>
    </template>
  </dialog>
</template>

<style scoped>
.api-runner {
  --gutter: 22px; width: min(880px, 96vw); max-width: none; max-height: 91dvh; padding: 0;
  color: var(--text); background: var(--surface); border: 1px solid var(--line); border-radius: 16px;
  box-shadow: 0 24px 80px #080f3040; overflow: hidden;
}
.api-runner[open] { display: flex; flex-direction: column; }
.api-runner::backdrop { background: #0a142959; }
header, footer, .toolbar, .env, .caption, .hint, .approvals label, .metrics, .outcome > span {
  display: flex; align-items: center; gap: 10px;
}
header, footer { padding: 14px var(--gutter); flex: none; }
header { border-bottom: 1px solid var(--line); }
footer { border-top: 1px solid var(--line); background: var(--panel); flex-wrap: wrap; }
.filter { display:flex; align-items:center; gap:8px; margin:0 0 12px; padding:0 10px; height:34px; border:1px solid var(--input-border); color:var(--muted); border-radius:7px; font-size:12px; }
.filter input { flex:1; outline:none; color:var(--text); }
.filter:focus-within { border-color:var(--accent); }
.approval-link,.empty button { color:var(--accent); font-size:12px; padding:3px; }
.approvals input { scroll-margin-block:40px; }
.approvals input:focus { outline:2px solid var(--accent); outline-offset:2px; }
.logo { display: grid; place-items: center; width: 34px; height: 34px; background: var(--tint); color: var(--accent); border-radius: 10px; }
h2 { outline: none; font-size: 16px; font-weight: 650; }
.phase { color: var(--muted); font-size: 12px; border-left: 1px solid var(--line); padding-left: 11px; }
.body { overflow: auto; padding: 18px var(--gutter) 16px; }
.body:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.toolbar { justify-content: space-between; flex-wrap: wrap; }
.sources { display: flex; padding: 3px; border-radius: 9px; background: var(--soft); gap: 3px; }
.sources button { color: var(--muted); height: 28px; padding: 0 13px; font-weight: 550; }
.sources [aria-pressed=true] { color: var(--accent); background: var(--surface); box-shadow: 0 1px 5px #13294d19; }
.env { gap: 6px; color: var(--subtle); max-width: 100%; }
.env select { height: 32px; padding: 0 8px; border-radius: 7px; border: 1px solid var(--input-border); max-width: 215px; }
.env svg { color: var(--muted); }
.caption, .hint { color: var(--muted); font-size: 12px; }
.caption { margin: 14px 0 10px; }
.caption span { flex: 1; }
.caption button, .skip { color: var(--accent); padding: 2px 4px; }
.hint { margin-top: 14px; gap: 7px; }
.hint svg { color: var(--green); }
.empty { padding: 60px 12px; border: 1px dashed var(--line); border-radius: 10px; text-align: center; color: var(--muted); }
.list { border-radius: 10px; border: 1px solid var(--line); overflow: hidden; }
.item {
  display: grid; align-items: center; padding: 11px 14px; gap: 10px; min-height: 45px;
  grid-template-columns: 20px 50px minmax(100px, .38fr) minmax(0, 1fr) auto; font-size: 13px;
}
.item + .item { border-top: 1px solid var(--line); }
label.item { cursor: pointer; }
.item.chosen { background: color-mix(in srgb, var(--accent) 4%, var(--surface)); }
label.item:not(.blocked):hover { background: var(--hover); }
.item.blocked { color: var(--muted); cursor: not-allowed; }
.blocked .target { grid-column: 4 / -1; }
.api-method { font-size: 11px; }
input[type=checkbox] { width: 15px; height: 15px; flex: none; }
.target { color: var(--muted); display: block; font-size: 11.5px; overflow-wrap: anywhere; }
.name, strong { font-weight: 560; }
.count, .num, .time, .outcome { color: var(--muted); font-size: 12px; }
.result { grid-template-columns: 20px 50px minmax(0, 1fr) auto 100px; min-height: 60px; }
.description { overflow-wrap: anywhere; }
.sort, .time { justify-self: end; }
.approvals { display: grid; margin-top: 14px; gap: 10px; }
.approvals label { cursor: pointer; }
.warn { color: var(--orange); }
p.warn { margin-top: 10px; }
.metrics { border: 1px solid var(--line); border-radius: 10px; padding: 16px 0; margin-top: 14px; gap: 0; background: var(--panel); }
.metrics div { flex: 1; padding: 0 18px; font-size: 12px; color: var(--muted); }
.metrics div + div { border-left: 1px solid var(--line); }
.metrics strong { font-size: 21px; font-weight: 620; color: var(--text); display: block; font-variant-numeric: tabular-nums; }
.metrics strong small { font-size: 12px; font-weight: 460; }
.passed:not(.item) { color: var(--green); }
:is(.error,.failed):not(.item) { color: var(--red); }
.progress { display: flex; gap: 3px; margin: 12px 0 15px; overflow: hidden; }
.progress span { flex: 1; border-radius: 3px; background: currentColor; height: 5px; }
.progress :is(.waiting,.cancelled,.skipped) { color: var(--line); }
.progress .running { color: var(--accent); }
.outcome { text-align: right; font-weight: 600; }
.outcome > span { justify-content: end; gap: 5px; }
.outcome small { color: var(--muted); font-size: 11px; font-weight: 460; }
.running.item { background: var(--tint); }
@media (max-width: 690px) {
  .api-runner { --gutter: 13px; max-height: 96dvh; }
  header, footer { padding-block: 11px; gap: 6px; }
  .body { padding-block: 13px; }
  .item, .result { padding: 10px; gap: 3px 7px; grid-template-columns: 18px 48px minmax(0, 1fr) auto; }
  .item > .target { grid-column: 2 / -1; grid-row: 2; }
  .description { display:contents; }
  .description strong { grid-column:3; grid-row:1; }
  .description .target { grid-column:2 / -1; grid-row:2; }
  .description .failed { grid-column:2 / -1; }
  .time, .result .count { grid-column: 2 / -1; grid-row: 3; justify-self: start; }
  .sort, .outcome { grid-column: 4; grid-row: 1; }
  .metrics div { font-size: 11px; text-align: center; padding: 0 3px; }
  .metrics strong { font-size: 16px; }
  .hint { align-items: flex-start; }
  .sources { width: 100%; }
  .sources button { padding: 0 6px; flex: 1; font-size: 12px; }
  .env { margin-left: auto; }
  .caption { gap: 4px; flex-wrap: wrap; }
  .caption span { flex-basis: 100%; }
  .caption button { margin-right: 8px; }
  .skip { min-height: 30px; }
}
@media (max-width: 400px) {
  .btn { padding-inline: 9px; }
  .btn svg { display: none; }
  .count, .num { font-size: 11px; }
  .result { grid-template-columns: 16px 45px minmax(0, 1fr) auto; }
  .result .target { font-size: 11px; }
  .metrics div { padding:0 1px; }
  .metrics strong { font-size:15px; }
  footer:has(.btn:nth-of-type(4)) { display:grid; grid-template-columns:1fr 1fr; }
  footer:has(.btn:nth-of-type(4)) .spacer { display:none; }
  .approval-link { gap:1px; padding:2px; font-size:11px; }
}
</style>
