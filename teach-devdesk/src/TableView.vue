<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Clipboard, Download, Search, ChevronLeft, ChevronRight, Columns3, ArrowDown, ArrowUp } from '@lucide/vue'
import { csvText, jsonText, matchRows } from './table-data.mjs'
import { convert } from './sheet-client.js'
import { saveBlob } from './media.js'
import { notify } from './client.js'

const props = defineProps({table:{type:Object,required:true}})
const filter = ref('')
const format = ref('xlsx')
const page = ref(1)
const sort = ref(null)
const hidden = ref([])
const busy = ref(false)
const error = ref('')
const popup = ref(null)
const step = 30
const columns = computed(()=>props.table.columns.map((key,index)=>({key,index})).filter(c=>!hidden.value.includes(c.index)))
const matching = computed(()=>matchRows(props.table.rows,columns.value.map(c=>c.index),filter.value,sort.value))
const pages = computed(()=>Math.max(1,Math.ceil(matching.value.length/step)))
const view = computed(()=>matching.value.slice((page.value-1)*step,page.value*step))
const canSave = computed(()=>!!matching.value.length && !busy.value)
const grid = ref(null)
let job
watch([matching,columns],()=>{
  page.value = 1
  error.value = ''
  job?.abort()
  if (grid.value) grid.value.scrollTop = 0
})
watch(page,()=>{ grid.value.scrollTop = 0 })
watch(hidden,()=>{ if (hidden.value.includes(sort.value?.index)) sort.value = null })
onBeforeUnmount(()=>job?.abort())

function order(index) {
  if (sort.value?.index !== index) sort.value = {index, direction:1}
  else if (sort.value.direction === 1) sort.value = {index, direction:-1}
  else sort.value = null
}
async function save(copy=false) {
  if (!canSave.value) return
  const keys = columns.value.map(c=>c.key)
  const rows = matching.value.map(row=>columns.value.map(c=>row[c.index]))
  const ext = copy ? 'json' : format.value
  const name = 'devdesk-data.' + ext
  const formats = {xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',json:'application/json',csv:'text/csv;charset=utf-8'}
  busy.value = true
  error.value = ''
  const controller = job = new AbortController()
  try {
    let output
    if (ext === 'xlsx') {
      const result = await convert({export:{columns:keys,rows}}, controller.signal)
      if (controller.signal.aborted) return
      output = result.bytes
    } else output = ext==='csv' ? '\ufeff'+csvText(keys,rows) : jsonText(keys,rows)
    if (copy) {
      await navigator.clipboard.writeText(output)
      notify('已复制 '+rows.length+' 条 JSON 记录')
    } else saveBlob(new Blob([output],{type:formats[ext]}), name)
  } catch (err) {
    if (!controller.signal.aborted) error.value = err.name==='NotAllowedError' ? '无法访问剪贴板，请直接下载 JSON。' : err.message
  } finally { busy.value = false }
}
</script>
<template>
  <div class="table-view">
    <div class="grid-controls">
      <label class="input query"><Search :size="14"/><input v-model="filter" type="search" aria-label="筛选可见列" placeholder="筛选可见列…"></label>
      <button class="btn" @click="popup.showModal()"><Columns3 :size="14"/>列 {{columns.length}}/{{table.columns.length}}</button>
      <div class="spacer"/>
      <button class="btn" @click="save(true)" :disabled="!canSave"><Clipboard :size="14"/>复制 JSON</button>
      <select class="input" aria-label="表格导出格式" v-model="format" :disabled="busy">
        <option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option><option value="json">JSON</option>
      </select>
      <button class="btn primary" :disabled="!canSave" @click="save()"><Download :size="15"/>{{busy ? '处理中…' : '导出 '+matching.length+' 行'}}</button>
    </div>
    <div v-if="error" class="dev-error" role="alert">{{error}}</div>
    <div ref="grid" class="sheet-grid" role="region" aria-label="表格数据" tabindex="0">
      <table>
        <thead><tr><th scope="col">#</th>
          <th v-for="{index,key} in columns" :key="index" scope="col" :aria-sort="sort?.index===index ? (sort.direction===1?'ascending':'descending') : 'none'">
            <button :title="key" @click="order(index)"><span class="truncate">{{key}}</span>
              <component :is="sort.direction===1?ArrowUp:ArrowDown" :size="13" v-if="sort?.index===index"/>
            </button>
          </th>
        </tr></thead>
        <tbody><tr v-for="(row,i) in view" :key="i">
          <th scope="row">{{(page-1)*step+i+1}}</th>
          <td v-for="{index} in columns" :key="index" :title="String(row[index] ?? '')" :class="typeof row[index]">
            <i v-if="row[index]===null" class="muted">null</i>
            <template v-else>{{row[index]}}</template>
          </td>
        </tr></tbody>
      </table>
      <p v-if="!view.length" class="dev-empty">没有匹配的行。</p>
    </div>
    <div class="grid-footer">
      <span aria-live="polite">{{matching.length}} / {{table.rows.length}} 行</span>
      <span class="optional">导出全部匹配行，保留可见列和排序</span>
      <div class="spacer"/>
      <button aria-label="上一页" class="icon-btn" @click="page--" :disabled="page<=1"><ChevronLeft :size="16"/></button>
      <span>{{page}} / {{pages}}</span>
      <button aria-label="下一页" class="icon-btn" @click="page++" :disabled="page>=pages"><ChevronRight :size="16"/></button>
    </div>
    <dialog class="desk-dialog" ref="popup" aria-label="选择可见列" @click.self="popup.close()">
      <div class="columns-body">
        <div class="grid-footer"><strong>选择可见列</strong><div class="spacer"/><button class="btn sm" @click="hidden=[]">显示全部</button></div>
        <div class="column-list">
          <label v-for="(name,i) in table.columns" :key="i">
            <input type="checkbox" :checked="!hidden.includes(i)" :disabled="columns.length===1 && !hidden.includes(i)"
             @change="hidden = $event.target.checked ? hidden.filter(n=>n!==i) : [...hidden,i]">
            {{name}}
          </label>
        </div>
        <button class="btn primary" @click="popup.close()">完成</button>
      </div>
    </dialog>
  </div>
</template>
<style scoped>
.table-view { display:flex; flex-direction:column; flex:1; min-height:288px; }
.grid-controls,.grid-footer,.query,.column-list label { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.grid-controls { padding:12px 16px; border-bottom:1px solid var(--line); }
.query { background:var(--panel); flex:1; min-width:145px; max-width:330px; color:var(--muted); }
.query input { flex:1; color:var(--text); outline:none; }
.query:focus-within { border-color:var(--accent); }
.sheet-grid { overflow:auto; flex:1; min-height:120px; }
.sheet-grid:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
table { width:100%; border-spacing:0; white-space:nowrap; font-size:12.5px; }
td,th { padding:0 15px; height:36px; text-align:left; border-bottom:1px solid var(--line); border-right:1px solid var(--line); }
td { max-width:330px; white-space:pre; text-overflow:ellipsis; overflow:hidden; }
th { color:var(--muted); font-weight:450; background:var(--panel); }
th:first-child { width:48px; text-align:center; font-variant-numeric:tabular-nums; }
thead th { position:sticky; top:0; z-index:1; font-weight:600; color:var(--text); }
th button { width:100%; min-width:92px; justify-content:flex-start; max-width:270px; height:34px; border-radius:0; }
th[aria-sort]:not([aria-sort=none]) { background:var(--tint); color:var(--accent); }
td.number { text-align:right; font-variant-numeric:tabular-nums; color:var(--blue); }
td.boolean { color:var(--green); }
tbody tr:hover { background:var(--soft); }
.grid-footer { border-top:1px solid var(--line); padding:6px 14px; font-size:12px; color:var(--muted); }
.columns-body { padding:15px; display:grid; gap:12px; }
.columns-body .grid-footer { padding:0; border:none; color:var(--text); }
.column-list { max-height:50vh; overflow:auto; }
.column-list label { padding:8px; overflow-wrap:anywhere; flex-wrap:nowrap; }
.column-list label:hover { background:var(--soft); }
@container(max-width:720px) {
  .grid-controls { padding:10px; gap:7px; }
  .grid-controls .btn { padding:0 8px; }
  .grid-controls>.spacer { display:none; }
  .grid-controls select { flex:1; }
}
</style>
