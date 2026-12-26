<script setup>
import { ref, shallowRef, onBeforeUnmount } from 'vue'
import { FolderOpen, RotateCcw, X } from '@lucide/vue'
import { fileLimit, sampleTable } from './table-data.mjs'
import TableView from './TableView.vue'
import { convert } from './sheet-client.js'

const input = ref(null)
const sheets = shallowRef([])
const active = ref(0)
const name = ref('')
const busy = ref(false)
const error = ref('')
const version = ref(0)
let job
function show(tables,title) {
  job?.abort()
  version.value++
  active.value = 0
  sheets.value = tables
  name.value = title
  error.value = ''
  busy.value = false
}
function example() { show([sampleTable('orders',52,108),sampleTable('products',20,108)], '订单与商品示例') }
example()
async function load(file) {
  if (!file) return
  show([],file.name)
  const controller = job = new AbortController()
  const ext = file.name.split('.').pop().toLowerCase()
  busy.value = true
  try {
    if (!['xlsx','json','csv'].includes(ext)) throw new Error('请选择 XLSX、CSV 或 JSON 文件。')
    if (file.size > fileLimit || !file.size) throw new Error('请使用 4 MiB 以内的非空文件。')
    const {tables} = await convert({ext,buffer:await file.arrayBuffer()},controller.signal)
    if (!controller.signal.aborted) show(tables,file.name)
  } catch (err) {
    if (!controller.signal.aborted) { error.value = err.message; busy.value = false }
  }
}
onBeforeUnmount(()=>job?.abort())
</script>
<template>
  <section class="dev-tool" aria-label="表格转换" @dragover.prevent @drop.prevent="load($event.dataTransfer.files[0])">
    <div class="dev-bar">
      <input ref="input" type="file" hidden aria-label="本机表格" accept=".xlsx,.json,.csv" @change="load($event.target.files[0]); $event.target.value=''">
      <button class="btn primary" @click="input.click()"><FolderOpen :size="15"/>打开表格</button>
      <button class="btn ghost" @click="example"><RotateCcw :size="14"/>示例</button>
      <span :title="name" class="truncate">{{name}}</span>
      <button class="icon-btn" v-if="name" aria-label="移除表格" @click="show([],'')"><X :size="15"/></button>
      <div class="spacer"/>
      <select v-if="sheets.length>1" class="input" v-model="active" aria-label="工作表">
        <option v-for="(sheet,i) in sheets" :key="i" :value="i">{{sheet.name}}</option>
      </select>
    </div>
    <p class="note">可拖入 XLSX、UTF-8 CSV 或 JSON 对象数组。首行作列名，按值转换，不保留公式与样式。仅导出当前表。</p>
    <p class="dev-error" role="alert" v-if="error">{{error}}</p>
    <p class="dev-empty" v-else-if="busy" role="status">正在本地读取表格…</p>
    <template v-else-if="sheets.length">
      <p v-if="sheets[active].hasHiddenCells" class="note warning" role="status">原表中隐藏的行或列已展开并参与导出，请先核对筛选结果和所选列。</p>
      <TableView :table="sheets[active]" :key="version+'-'+active"/>
    </template>
    <p v-else class="dev-empty">请选择或拖入文件，最大 4 MiB。</p>
  </section>
</template>
<style scoped>
.note { font-size:12px; color:var(--muted); padding:9px 16px; background:var(--panel); border-bottom:1px solid var(--line); }
.warning { color:var(--text); border-left:3px solid var(--accent); background:var(--tint); }
.truncate {max-width:35%;color:var(--subtle)}
</style>
