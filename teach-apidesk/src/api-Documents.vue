<script setup>
import { computed, nextTick, ref, shallowRef } from 'vue'
import {
  ArrowRight, Braces, CircleAlert, FileInput, FileJson, FileUp, FolderOpen,
  Layers3, RotateCcw, Search, ShieldCheck, X,
} from '@lucide/vue'
import { exampleDocs, importLimits, parseDocument, readDocumentFile } from './api-docs.mjs'

const emit = defineEmits(['import'])
const dialog = ref()
const picker = ref()
const search = ref()
const input = ref()
const source = ref('')
const paste = ref(false)
const dragging = ref(false)
const loading = ref(false)
const error = ref('')
const report = shallowRef(null)
const query = ref('')
const method = ref('')
const selected = ref(new Set())
const preview = ref(0)
const mode = ref('tabs')
let generation = 0

const methods = computed(() => [...new Set(report.value.entries.map(e => e.method))])
const filtered = computed(() => {
  const key = query.value.trim().toLowerCase()
  return report.value.entries.filter(row => (!method.value || row.method === method.value) &&
    [row.name,row.method,row.spec?.group,row.spec?.url.split('?')[0]].join(' ').toLowerCase().includes(key))
})
const available = computed(() => filtered.value.filter(row => !row.blocked))
const visibleCount = computed(() => available.value.filter(row => selected.value.has(row.id)).length)
const active = computed(() => filtered.value.find(row => row.id === preview.value) || filtered.value[0])
const spec = computed(() => active.value?.spec)
const limit = computed(() => importLimits[mode.value])
const tooMany = computed(() => selected.value.size > limit.value)
const warnings = computed(() => [...report.value.notices,...(active.value?.warnings || [])])
const summary = computed(() => spec.value.bodyType === '表单'
  ? spec.value.form.map(row => row.key + ' = ' + row.value).join('\n')
  : spec.value.body)

function clear() {
  generation++
  source.value = query.value = method.value = error.value = ''
  mode.value = 'tabs'
  dragging.value = paste.value = loading.value = false
  selected.value = new Set()
  report.value = null
  if (picker.value) picker.value.value = ''
}
function open() {
  if (dialog.value.open) return
  clear()
  dialog.value.showModal()
  dialog.value.querySelector('.choose')?.focus()
}
function reset() {
  clear()
  nextTick(() => dialog.value.querySelector('.choose')?.focus())
}
function close() {
  dialog.value.close()
  clear()
}
function pasteMode() {
  error.value = ''
  paste.value = !paste.value
  nextTick(() => input.value?.focus())
}
async function parse(file, sample) {
  if (loading.value || report.value) return
  const token = ++generation
  error.value = ''
  loading.value = true
  try {
    const data = file ? await readDocumentFile(file) :
      parseDocument(sample ? JSON.stringify(exampleDocs[sample]) : source.value)
    if (token !== generation) return
    source.value = ''
    report.value = data
    preview.value = data.entries.find(row => row.spec)?.id ?? 0
    nextTick(() => search.value?.focus())
  } catch (err) {
    if (token === generation) error.value = err.message
  } finally {
    if (token === generation) {
      loading.value = false
      picker.value.value = ''
    }
  }
}
function files(list) {
  dragging.value = false
  if (loading.value || report.value) return
  if (list.length !== 1) { error.value = '请一次选择一个 JSON 文件。'; return }
  parse(list[0])
}
function selectVisible(event) {
  for (const row of available.value) {
    if (event.target.checked) selected.value.add(row.id)
    else selected.value.delete(row.id)
  }
}
function finish() {
  if (!selected.value.size || tooMany.value || !report.value) return
  const entries = report.value.entries.filter(row => row.spec && selected.value.has(row.id)).map(row => row.spec)
  if (entries.length !== selected.value.size) return
  emit('import', entries, mode.value)
  close()
}
defineExpose({open})
</script>

<template>
  <dialog ref="dialog" class="api-docs" :class="{ ready: report }" aria-label="导入接口文档"
    @cancel.prevent="close" @dragover.prevent @drop.prevent="files($event.dataTransfer.files)">
    <header>
      <span class="emblem"><FileInput :size="19" /></span>
      <h2>导入接口文档</h2>
      <span class="spacer"></span>
      <button v-if="report" class="btn ghost sm" @click="reset"><RotateCcw :size="14" />换一份</button>
      <button class="icon-btn" aria-label="关闭文档导入" @click="close"><X :size="18" /></button>
    </header>
    <input type="file" ref="picker" hidden accept=".json,application/json" aria-label="接口文档文件" @change="files($event.target.files)" />

    <div v-if="!report" class="start">
      <div v-if="!paste" class="drop" :class="{ dragging }" @dragenter="dragging=true" @dragleave.self="dragging=false">
        <FileUp :size="32" />
        <h3>拖入 JSON 文档</h3>
        <span>支持 Postman Collection v2.1、OpenAPI 3 · 最大 1 MiB</span>
        <div class="inline">
          <button class="btn primary choose" :disabled="loading" @click="picker.click()">选择 JSON 文件</button>
          <button class="btn" :disabled="loading" @click="pasteMode">粘贴 JSON</button>
        </div>
      </div>
      <div v-else class="paste">
        <textarea ref="input" class="mono" v-model="source" aria-label="接口文档 JSON" placeholder="在这里粘贴 Postman Collection 或 OpenAPI 文档"
          :disabled="loading" autocomplete="off" spellcheck="false" @keydown.ctrl.enter.prevent="parse()" @keydown.meta.enter.prevent="parse()"></textarea>
        <div class="inline">
          <button class="btn ghost" @click="pasteMode">返回文件选择</button><span class="spacer"></span>
          <button class="btn primary" :disabled="!source.trim() || loading" @click="parse()">预览接口 <ArrowRight :size="14" /></button>
        </div>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="loading" role="status">正在本机解析…</p>
      <div class="subhead">试用本地示例</div>
      <div class="samples">
        <button :disabled="loading" @click="parse(null,'postman')">
          <FileJson :size="23" /><span><b>Postman 示例</b><small>订单服务 · 5 个接口</small></span><ArrowRight :size="15" />
        </button>
        <button :disabled="loading" @click="parse(null,'openapi')">
          <Braces :size="23" /><span><b>OpenAPI 示例</b><small>商品服务 · 6 个接口</small></span><ArrowRight :size="15" />
        </button>
      </div>
      <p class="hint"><ShieldCheck :size="16" />仅在浏览器中解析。不执行脚本、不请求外部引用、不导入认证配置和变量值。</p>
    </div>

    <template v-else>
      <div class="meta">
        <span class="format">{{ report.format }}</span>
        <strong class="truncate">{{ report.name }}</strong>
        <span class="spacer"></span>
        <span>共 {{ report.entries.length }} 个接口</span>
      </div>
      <div class="workspace">
        <section class="requests" aria-label="文档接口">
          <div class="filters">
            <label><Search :size="15" /><input ref="search" v-model="query" type="search" aria-label="搜索文档接口" placeholder="搜索接口、路径或集合" /></label>
            <select class="input" v-model="method" aria-label="筛选方法">
              <option value="">全部方法</option>
              <option v-for="verb in methods" :key="verb">{{ verb }}</option>
            </select>
          </div>
          <div class="selection">
            <label>
              <input type="checkbox" :disabled="!available.length" :checked="!!available.length && visibleCount === available.length"
                :indeterminate="visibleCount > 0 && visibleCount < available.length" @change="selectVisible" />
              全选筛选结果
            </label>
            <span class="spacer"></span>
            <span>{{ filtered.length }} 项</span>
            <button :disabled="!selected.size" @click="selected.clear()">清空选择</button>
          </div>
          <div class="request-list" tabindex="0" role="region" aria-label="可预览的请求">
            <div v-for="row of filtered" :key="row.id" class="entry" :class="{ active: active === row }">
              <input type="checkbox" :aria-label="'选择' + row.name" :disabled="!!row.blocked" v-model="selected" :value="row.id"
                @change="preview = row.id" />
              <button :aria-pressed="active===row" @click="preview = row.id">
                <span class="api-method" :class="row.method">{{ row.method }}</span>
                <span class="title"><b class="truncate">{{ row.name }}</b><code class="truncate">{{ row.spec?.url.split('?')[0] || row.blocked }}</code></span>
                <CircleAlert v-if="row.blocked" class="error" :size="15" />
                <CircleAlert v-else-if="row.warnings.length" class="caution" :size="14" />
              </button>
            </div>
            <p v-if="!filtered.length" class="empty">没有匹配的接口</p>
          </div>
        </section>

        <section v-if="active" :key="active.id" class="details" tabindex="0" aria-label="请求预览">
          <div class="inline"><span class="api-method" :class="active.method">{{ active.method }}</span><h3>{{ active.name }}</h3></div>
          <p v-if="active.blocked" class="error">无法导入 · {{ active.blocked }}</p>
          <template v-else>
            <code class="endpoint">{{ spec.url }}</code>
            <div class="group"><FolderOpen :size="15" />{{ spec.group }}</div>
            <div v-if="warnings.length" class="warnings">
              <p v-for="notice of warnings" :key="notice">{{ notice }}</p>
            </div>
            <template v-for="[key,label] of [['params','查询参数'],['headers','请求头']]" :key="key">
              <div class="subhead">{{ label }} <span>{{ spec[key].length }}</span></div>
              <dl v-if="spec[key].length">
                <template v-for="(row,i) of spec[key]" :key="i">
                  <dt>{{ row.key }}<small v-if="row.note"> · {{ row.note }}</small></dt>
                  <dd>{{ row.enabled ? (row.value || '空字符串') : '未启用' }}</dd>
                </template>
              </dl>
            </template>
            <div class="subhead">请求体 <span>{{ spec.bodyType }}</span></div>
            <pre v-if="summary">{{ summary.slice(0,1200) }}{{ summary.length > 1200 ? '…' : '' }}</pre>
          </template>
        </section>
        <div v-else class="empty">选择左侧接口查看详情</div>
      </div>
      <footer>
        <div class="inline">
          <div class="target" role="group" aria-label="导入位置">
            <button :aria-pressed="mode==='tabs'" @click="mode='tabs'"><Layers3 :size="14" />新建草稿</button>
            <button :aria-pressed="mode==='collection'" @click="mode='collection'"><FolderOpen :size="14" />临时集合</button>
          </div>
          <span class="spacer"></span>
          <button class="btn primary" :disabled="!selected.size || tooMany" @click="finish">导入 {{ selected.size }} 个请求 <ArrowRight :size="14" /></button>
        </div>
        <p v-if="tooMany" class="error" role="alert">当前方式最多导入 {{ limit }} 个请求，请减少选择{{ mode==='tabs' ? '或选择临时集合' : '' }}。</p>
        <p v-else class="hint" role="status">
          <ShieldCheck :size="15" />
          <span>仅当前页面保留，导入不会发送。{{ mode === 'tabs' ? '每次最多打开 12 个草稿。' : '每次最多导入 100 个请求。' }}
            <b v-if="selected.size > visibleCount">筛选外已选 {{ selected.size-visibleCount }} 项。</b>
          </span>
        </p>
      </footer>
    </template>
  </dialog>
</template>

<style scoped>
.api-docs {
  --pad:22px; padding:0; border:1px solid var(--line); color:var(--text); border-radius:16px;
  background:var(--surface); box-shadow:0 24px 90px #0b153d40;
  width:min(620px,95vw); max-width:none; max-height:92dvh;
}
.api-docs.ready { width:min(965px,95vw); height:min(708px,92dvh); }
.api-docs.ready[open] { display:flex; flex-direction:column; }
.api-docs::backdrop { background:#10182d60; backdrop-filter:blur(2px); }
header,.inline,.hint,.meta,.filters,.selection,.entry,.target,label,.group { display:flex; align-items:center; gap:9px; }
header,footer { flex:none; padding:14px var(--pad); }
header { border-bottom:1px solid var(--line); }
.emblem { color:var(--accent); background:var(--tint); width:34px; height:34px; border-radius:10px; display:grid; place-items:center; }
h2 { font-size:16px; font-weight:650; }
h3 { font-size:15px; font-weight:600; }
.start { padding:var(--pad); }
.drop { border:1px dashed color-mix(in srgb,var(--accent) 45%,var(--surface)); border-radius:12px; padding:30px 16px; text-align:center;
  color:var(--muted); background:var(--panel); font-size:12px; }
.drop.dragging { background:var(--tint); }
.drop svg { color:var(--accent); }
.drop h3 { color:var(--text); margin:10px 0 5px; }
.drop .inline { margin-top:18px; justify-content:center; }
.paste textarea,.filters label { border:1px solid var(--input-border); border-radius:8px; }
.paste textarea { display:block; width:100%; min-height:175px; resize:vertical; padding:12px; font-size:12px; line-height:1.75; margin-bottom:10px; }
.subhead { margin:19px 0 9px; font-weight:590; }
.subhead span { color:var(--muted); padding-left:6px; font-size:12px; font-weight:450; }
.samples { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
.samples button { border:1px solid var(--line); border-radius:10px; gap:12px; padding:14px; text-align:left; }
.samples span { flex:1; }
.samples b, .title b { font-weight:560; }
.samples small { display:block; margin-top:3px; font-size:11px; color:var(--muted); }
.samples svg:first-child { color:var(--orange); }
.samples button+button svg:first-child { color:var(--green); }
.samples svg:last-child { color:var(--muted); }
.hint { font-size:12px; color:var(--muted); margin-top:14px; align-items:flex-start; }
.hint svg { color:var(--green); margin-top:1px; }
.start p.error { margin-top:10px; }
.error { color:var(--red); }
.caution,.hint b { color:var(--orange); }
.meta { font-size:12px; padding:13px var(--pad); color:var(--muted); flex:none; border-bottom:1px solid var(--line); }
.meta strong { font-size:14px; font-weight:600; color:var(--text); }
.meta span { white-space:nowrap; }
.format { background:var(--tint); color:var(--accent); border-radius:6px; padding:3px 7px; font-weight:570; }
.workspace { display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,1fr); grid-template-rows:minmax(0,1fr); flex:1; min-height:0; }
.requests { min-height:0; display:flex; flex-direction:column; border-right:1px solid var(--line); }
.filters { padding:18px 16px 12px; }
.filters label { flex:1; min-width:0; height:32px; padding:0 9px; color:var(--muted); }
.filters input { flex:1; outline:none; color:var(--text); }
.filters label:focus-within { box-shadow:0 0 0 3px var(--tint); border-color:var(--accent); }
.selection { color:var(--muted); font-size:12px; padding:0 18px 12px; border-bottom:1px solid var(--line); }
.selection label { cursor:pointer; }
.selection button { color:var(--accent); padding:2px; }
input[type=checkbox] { width:15px; height:15px; flex:none; }
.request-list,.details { min-height:0; overflow:auto; }
.request-list:focus-visible,.details:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
.entry { padding:0 16px 0 18px; border-bottom:1px solid var(--line); }
.entry button { flex:1; min-width:0; padding:11px 0; text-align:left; gap:9px; background:transparent; }
.entry:hover { background:var(--panel); }
.entry.active { background:var(--tint); box-shadow:inset 3px 0 var(--accent); }
.entry.active .title b { color:var(--accent); }
.title { display:grid; flex:1; min-width:0; gap:3px; }
.title code { font-size:11px; color:var(--muted); }
.empty { color:var(--muted); padding:48px 15px; text-align:center; }
.details { background:var(--panel); padding:var(--pad); overflow-wrap:anywhere; }
.details h3 { font-size:16px; }
.details .api-method { width:auto; font-size:12px; }
.details p.error { margin-top:12px; }
.endpoint,dl,pre { font-size:12px; border:1px solid var(--line); border-radius:9px; background:var(--surface); padding:12px; }
.endpoint { display:block; margin:13px 0; }
.group { font-size:12px; color:var(--muted); }
.warnings { padding:10px 12px; font-size:12px; color:var(--orange); background:color-mix(in srgb,var(--orange) 7%,var(--surface)); border-radius:8px; margin:15px 0; }
.warnings p+p { margin-top:6px; }
dl { display:grid; margin:0; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:8px; }
dt { font-weight:580; }
dd { margin:0; color:var(--muted); }
pre { white-space:pre-wrap; line-height:1.7; }
footer { border-top:1px solid var(--line); }
footer p { margin-top:10px; font-size:12px; }
.target { padding:3px; gap:2px; background:var(--soft); border-radius:9px; }
.target button { font-size:12px; font-weight:540; color:var(--muted); padding:6px 11px; }
.target [aria-pressed=true] { color:var(--accent); background:var(--surface); box-shadow:0 1px 5px #10192a15; }
@media(max-width:740px) {
  .api-docs { --pad:14px; }
  .api-docs.ready { height:96dvh; }
  .workspace { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(215px,1.12fr) minmax(135px,1fr); min-height:350px; }
  .requests { border-right:none; border-bottom:1px solid var(--line); }
  header,footer { padding-block:10px; }
  .filters { padding:10px 12px 7px; }
  .selection { padding:0 14px 7px; }
  .entry { padding:0 12px 0 14px; }
  .entry button { padding:8px 0; }
  .target button { padding:6px 8px; }
  .target svg { display:none; }
  .meta { padding-block:9px; }
  .meta strong { font-size:12px; }
  .hint { margin-top:10px; font-size:11px; gap:5px; }
}
@media(max-width:520px) {
  .samples { grid-template-columns:1fr; gap:8px; }
  .samples button { padding:11px; }
  .drop { padding:21px 9px; }
  footer .btn,header .btn { padding-inline:7px; font-size:12px; }
  footer .btn svg { display:none; }
  footer .inline { gap:4px; }
}
</style>
