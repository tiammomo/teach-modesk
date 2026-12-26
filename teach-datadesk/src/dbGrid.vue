<script setup>
import { ref, computed, watch, onBeforeUnmount, nextTick } from 'vue'
import {
  ChevronLeft, ChevronRight, ChevronsUpDown, ArrowDown, ArrowUp, Clock3, Download, Filter,
  Table2, Columns3, Hash, CalendarClock, CaseSensitive, Play, Loader2, CircleAlert, KeyRound, X,
  ChartNoAxesColumn, ListTree, FileJson, Columns3Cog, RotateCcw, Search,
} from '@lucide/vue'
import { notify } from './client'
import { orders } from './db'
import ColumnFilter from './dbColumnFilter.vue'
import { columnLabels, matchRows, searchRows, sortRows, valueLabel } from './dbResults'
import { visibleIndices, toggleColumn, boundedWidth, fitWidth, exportData, downloadFile } from './dbLayout'
import Summary from './dbSummary.vue'
import Plan from './dbPlan.vue'
import Inspection from './dbInspection.vue'

const props = defineProps(['tab','demo','engine'])
const result = computed(() => props.tab.result)
const table = computed(() => props.tab.table)
const orderSample = computed(() => props.demo && props.tab.lastSQL?.trim()===orders)
const layout = computed(() => props.tab.layout)
const columns = computed(() => result.value?.columns || [])
const visible = computed(() => visibleIndices(columns.value, layout.value.hidden))
const grid = ref()
const inspect = ref()
const statistics = ref()
const settings = ref()
const available = ref(0)
const focused = ref([0, 0])
const labels = computed(() => columnLabels(columns.value))
const openColumn = ref(null)
const filters = computed(() => layout.value.filters)
const searched = computed(() => searchRows(result.value?.rows || [],layout.value.filter))
const filtered = computed(() => sortRows(matchRows(searched.value,filters.value),layout.value.sortBy,layout.value.ascending))
const hasFilters = computed(() => !!layout.value.filter || filters.value.size>0)
const total = computed(() => filtered.value.length)
const pages = computed(() => Math.max(1,Math.ceil(total.value/layout.value.pageSize)))
const offset = computed(() => (layout.value.page-1)*layout.value.pageSize)
const rows = computed(() => filtered.value.slice(offset.value,offset.value+layout.value.pageSize))
const types = computed(() => columns.value.map((col,i) => {
  const sample = result.value.rows.find(row => row[i] != null)?.[i]
  if (/^\d{4}-\d\d-\d\d/.test(sample)) return CalendarClock
  if (typeof sample === 'number' || /^-?\d+(\.\d+)?$/.test(sample)) return Hash
  return CaseSensitive
}))

function rememberScroll() {
  const node=grid.value
  if (!node?.clientWidth) return
  layout.value.scrollTop=node.scrollTop
  layout.value.scrollLeft=node.scrollLeft
}
const observer = new ResizeObserver(([entry]) => {
  const node=entry.target
  const restore=!available.value && entry.contentRect.width
  available.value=entry.contentRect.width
  if (restore) nextTick(() => {
    if (node===grid.value) node.scrollTo(layout.value.scrollLeft,layout.value.scrollTop)
  })
})
watch(grid, node => {
  observer.disconnect()
  available.value=0
  if (node) observer.observe(node)
})
onBeforeUnmount(() => {
  rememberScroll()
  observer.disconnect()
})
watch([filtered, () => layout.value.pageSize], () => { layout.value.page=1; firstRow() })
watch(() => layout.value.page, firstRow)
watch(visible, () => { focused.value=[0,0] })
function firstRow() {
  focused.value=[0,0]
  layout.value.scrollTop=0
  if (grid.value) grid.value.scrollTop=0
}
function sort(i) {
  const state=layout.value
  if (state.sortBy===i && !state.ascending) state.sortBy=-1
  else {
    state.ascending=state.sortBy!==i
    state.sortBy=i
  }
}
function clearFilters() {
  layout.value.filter=''
  filters.value.clear()
}
function summary(values) {
  return values.size>2 ? '已选 '+values.size+' 项' : Array.from(values,valueLabel).join('、')
}
function showSummary() {
  if (!total.value) return notify('没有可统计的记录。','info')
  statistics.value?.open()
}
function filterValue(i,value) {
  filters.value.set(i,new Set([value]))
}
defineExpose({
  showSummary,
  readComparison() {
    return {text:exportData(columns.value,filtered.value,visible.value,'json'),label:'查询结果 · '+total.value+' 行'}
  },
})
function download(format) {
  const data=exportData(columns.value,filtered.value,visible.value,format)
  const type=format==='csv'?'text/csv':'application/json'
  downloadFile('DataDesk-'+Date.now()+'.'+format,data,type)
}

const naturalWidths = computed(() => columns.value.map((name,i) =>
  Math.min(272,fitWidth(name,result.value.rows,i))))
const widths = computed(() => {
  const chosen=layout.value.widths
  const auto=visible.value.filter(i => !chosen[i])
  const base=visible.value.reduce((sum,i) => sum+(chosen[i] || naturalWidths.value[i]),48)
  let extra=Math.max(0,Math.floor(available.value-base))
  let left=auto.length
  return visible.value.map(i => {
    if (chosen[i]) return chosen[i]
    const share=Math.floor(extra/left--)
    extra-=share
    return naturalWidths.value[i]+share
  })
})
const tableWidth=computed(() => widths.value.reduce((n,v) => n+v,48))
let drag
function resize(event, i, index) {
  if (event.type==='pointerdown') {
    drag={x:event.clientX, start:widths.value[index]}
    event.currentTarget.setPointerCapture(event.pointerId)
    return
  }
  if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
  layout.value.widths[i]=boundedWidth(drag.start+event.clientX-drag.x)
}
function fit(i) {
  layout.value.widths[i]=fitWidth(columns.value[i],result.value.rows,i)
}
function keyResize(event,i,idx) {
  if (event.key==='Enter') return fit(i)
  if (!['ArrowLeft','ArrowRight'].includes(event.key)) return
  event.preventDefault()
  layout.value.widths[i]=boundedWidth(widths.value[idx]+(event.key==='ArrowRight'?12:-12))
}
async function keyCell(event, rowIndex, colIndex) {
  const i=visible.value[colIndex]
  if (event.key==='Enter') return inspect.value.inspect(offset.value+rowIndex,i)
  if ((event.metaKey||event.ctrlKey) && event.key.toLowerCase()==='c') {
    if (!window.getSelection().isCollapsed) return
    event.preventDefault()
    try {
      await navigator.clipboard.writeText(String(rows.value[rowIndex][i] ?? 'NULL'))
      notify('已复制单元格')
    } catch { notify('无法访问剪贴板，可双击查看完整内容。','error') }
    return
  }
  if (!['ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(event.key)) return
  event.preventDefault()
  const n=rowIndex+Number(event.key==='ArrowDown')-Number(event.key==='ArrowUp')
  const m=colIndex+Number(event.key==='ArrowRight')-Number(event.key==='ArrowLeft')
  if (m<0 || m>=visible.value.length || n<0 || n>=rows.value.length) return
  await nextTick()
  grid.value?.querySelectorAll('tbody tr')[n]?.cells[m+1]?.focus()
}
const statusColor = { '已完成':'green','运输中':'blue','待发货':'orange','已退款':'red' }
</script>

<template>
  <div class="db-results-head">
    <button :class="{on:tab.pane==='result'}" @click="tab.pane='result'">
      <Table2 :size="15"/>查询结果 <span v-if="result" class="db-count">{{ result.rows.length }}{{ result.truncated?'+':'' }}</span>
    </button>
    <button v-if="table" :class="{on:tab.pane==='fields'}" @click="tab.pane='fields'" :title="table.name">
      <Columns3 :size="15"/>表结构
    </button>
    <button v-if="tab.plan" :class="{on:tab.pane==='plan'}" @click="tab.pane='plan'">
      <ListTree :size="15"/>计划
    </button>
    <span class="spacer"></span>
    <template v-if="result && tab.pane==='result'">
      <span class="db-elapsed"><Clock3 :size="13"/>{{ result.ms }} ms</span>
      <label class="db-filter"><Search :size="14"/><input v-model="layout.filter" type="search" aria-label="筛选结果" placeholder="搜索全部列"/></label>
      <div class="db-grid-actions">
        <button class="btn sm db-filter-toggle" :class="{active:filters.size}" title="按列筛选" aria-label="按列筛选"
          aria-haspopup="dialog" :disabled="!result.rows.length" @click="openColumn=0">
          <Filter :size="14"/><span>按列筛选</span>
        </button>
        <button class="icon-btn" title="显示列" :class="{'db-on':layout.hidden.length}" @click="settings.showModal()">
          <Columns3Cog :size="16"/>
        </button>
        <button class="icon-btn" aria-label="列统计" title="列统计" :disabled="!total" @click="showSummary"><ChartNoAxesColumn :size="16"/></button>
        <button class="btn ghost sm" aria-label="导出 CSV" title="导出筛选后的全部结果" @click="download('csv')"><Download :size="14"/><span>CSV</span></button>
        <button class="btn ghost sm" aria-label="导出 JSON" title="导出 JSON" @click="download('json')"><FileJson :size="15"/><span>JSON</span></button>
      </div>
    </template>
    <strong v-else-if="table && tab.pane==='fields'" class="mono truncate">{{table.name}}</strong>
  </div>
  <Plan v-if="tab.pane==='plan' && tab.plan" :plan="tab.plan" :engine="engine" :sql="tab.sql" :resultSQL="result && tab.lastSQL"/>
  <div v-else-if="table && tab.pane==='fields'" class="db-grid">
    <table>
      <thead><tr><th>#</th><th>字段</th><th>数据类型</th><th>主键</th></tr></thead>
      <tbody><tr v-for="(column,i) in table.columns" :key="i">
        <td>{{ i+1 }}</td><td>{{ column.name }}</td><td>{{ column.type || '—' }}</td>
        <td><KeyRound v-if="column.pk" :size="14" color="var(--orange)" aria-label="主键"/><span v-else>—</span></td>
      </tr></tbody>
    </table>
  </div>
  <div v-else-if="tab.busy && !tab.planning" class="db-placeholder"><Loader2 class="db-spin" :size="22"/>正在执行查询…</div>
  <div v-else-if="tab.error" class="db-placeholder db-failure" role="alert"><CircleAlert :size="21"/>{{ tab.error }}</div>
  <div v-else-if="!result" class="db-placeholder"><Play :size="22"/>运行 SQL 后在这里查看数据</div>
  <template v-else>
    <div v-if="tab.editorAtRun!==tab.sql" class="db-truncated">SQL 已修改，下方保留上次运行的结果。</div>
    <div v-else-if="tab.lastSQL!==tab.editorAtRun" class="db-truncated">下方结果仅来自上次执行的 SQL 选区。</div>
    <div v-if="result.truncated" class="db-truncated">已达到 500 行或 2 MiB 上限，当前显示和导出仅含已读取的部分。</div>
    <ColumnFilter v-if="openColumn!==null" :initial-column="openColumn" :rows="searched" :labels="labels"
      :filters="filters" @apply="layout.filters=$event" @close="openColumn=null"/>
    <div v-if="filters.size" class="db-flex db-conditions">
      <div class="db-flex db-chips">
        <div v-for="[i,values] in filters" :key="i" class="db-chip">
          <button :title="'编辑筛选 · '+labels[i]" @click="openColumn=i">
            <span class="truncate">{{ labels[i] }}</span><b class="truncate">{{ summary(values) }}</b>
          </button>
          <button :aria-label="'移除筛选 · '+labels[i]" @click="filters.delete(i)"><X :size="13"/></button>
        </div>
      </div>
      <button class="btn ghost sm" @click="clearFilters">清空全部</button>
    </div>
    <div ref="grid" class="db-grid db-data-grid" @scroll.passive="rememberScroll">
      <table :style="{width:tableWidth+'px'}">
        <colgroup><col style="width:48px"><col v-for="(w,j) in widths" :key="visible[j]" :style="{width:w+'px'}"></colgroup>
        <thead><tr>
          <th title="单击行号查看详情">#</th>
          <th v-for="(i,j) in visible" :key="i" :aria-sort="layout.sortBy!==i?'none':(layout.ascending?'ascending':'descending')">
            <button @click="sort(i)" :title="columns[i]+' · 点击切换排序'">
              <component :is="types[i]" :size="15"/><span class="truncate">{{columns[i]}}</span>
              <component :is="layout.sortBy!==i?ChevronsUpDown:layout.ascending?ArrowUp:ArrowDown" :size="12"/>
            </button>
            <span role="separator" tabindex="0" aria-orientation="vertical" :aria-label="'调整列宽 '+columns[i]"
              :aria-valuenow="widths[j]" aria-valuemin="88" :aria-valuemax="Math.max(720,widths[j])"
              title="拖动调整列宽，双击适应内容" @dblclick="fit(i)" @keydown="keyResize($event,i,j)"
              @pointerdown.prevent="resize($event,i,j)" @pointermove="resize($event,i,j)"></span>
          </th>
        </tr></thead>
        <tbody>
          <tr v-for="(row,n) in rows" :key="n">
            <td><button :title="'查看第 '+(offset+n+1)+' 行详情'" @click="inspect.inspect(offset+n)">{{ offset+n+1 }}</button></td>
            <td v-for="(i,j) in visible" :key="i" @dblclick="inspect.inspect(offset+n,i)" title="双击查看和复制值"
                :tabindex="focused[0]===n && focused[1]===j?0:-1" @focus="focused=[n,j]" @keydown="keyCell($event,n,j)">
              <em v-if="row[i]===null">NULL</em>
              <em v-else-if="row[i]===''">空字符串</em>
              <span v-else-if="orderSample && columns[i]==='status' && Object.hasOwn(statusColor, row[i])"
                class="db-badge" :style="{color:'var(--'+statusColor[row[i]]+')'}">{{ row[i] }}</span>
              <span v-else-if="orderSample && columns[i]==='amount' && typeof row[i]==='number'" class="db-money">{{ row[i].toFixed(2) }}</span>
              <template v-else>{{ String(row[i]).slice(0,500) }}</template>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="!total" class="db-empty muted">
        {{ hasFilters ? '没有匹配的记录' : '查询未返回记录' }}
        <button v-if="hasFilters" class="btn sm" @click="clearFilters">重置筛选</button>
      </div>
    </div>
    <div class="db-pages">
      <span role="status">{{ hasFilters ? '匹配 '+total+' / '+result.rows.length : '共 '+total }} 行</span>
      <button v-if="layout.hidden.length" class="db-active-filter" @click="settings.showModal()">隐藏 {{layout.hidden.length}} 列</button>
      <span class="spacer"></span>
      <select v-model="layout.pageSize" aria-label="每页行数" class="input">
        <option v-for="n in [10,25,50,100]" :key="n" :value="n">{{ n }} 行 / 页</option>
      </select>
      <button class="icon-btn" :disabled="layout.page===1" title="上一页" @click="layout.page--"><ChevronLeft :size="16"/></button>
      <span>{{ layout.page }} / {{ pages }}</span>
      <button class="icon-btn" title="下一页" :disabled="layout.page>=pages" @click="layout.page++"><ChevronRight :size="16"/></button>
    </div>
    <Summary ref="statistics" :labels="labels" :visible="visible" :rows="filtered" :tab="tab" @filter="filterValue"/>
    <Inspection ref="inspect" :columns="columns" :visible="visible" :rows="filtered"/>
  </template>
  <dialog ref="settings" class="modal db-dialog db-columns" aria-label="显示列">
    <div class="db-flex"><strong>显示列</strong><span class="spacer"></span>
      <button class="icon-btn" title="关闭" @click="settings.close()"><X :size="16"/></button>
    </div>
    <div class="db-flex"><b>显示列 · {{visible.length}} / {{columns.length}}</b><span class="spacer"></span>
      <button class="btn ghost sm" @click="layout.widths={}"><RotateCcw :size="13"/>重置列宽</button>
      <button class="btn sm" @click="layout.hidden=[]">显示全部</button>
    </div>
    <div class="db-column-list">
      <label v-for="(name,i) in columns" :key="i">
        <input type="checkbox" :checked="visible.includes(i)" :disabled="visible.length===1 && visible[0]===i"
          @change="toggleColumn(layout,i,columns.length)">
        <small>{{i+1}}</small><span class="truncate">{{name}}</span>
      </label>
    </div>
    <div class="db-flex"><span class="muted">仅导出可见列，筛选仍作用于全部列。</span><span class="spacer"></span>

      <button class="btn primary" @click="settings.close()">完成</button>
    </div>
  </dialog>
</template>
