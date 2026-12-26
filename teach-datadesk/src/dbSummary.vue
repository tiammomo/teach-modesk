<script setup>
import { computed, ref } from 'vue'
import { ChartNoAxesColumn, X, Filter } from '@lucide/vue'
import { columnSummary } from './dbResults'

const props=defineProps(['visible','labels','rows','tab'])
const emit=defineEmits(['filter'])
const dialog=ref()
const column=ref()
const stats=computed(() => columnSummary(props.rows,column.value))
function open() {
  if (!props.visible.includes(column.value)) {
    // Start with a useful categorical field when one is available.
    column.value=props.visible[0]
    let fewest=Math.min(13,props.rows.length)
    for (const i of props.visible) {
      const size=new Set(props.rows.map(row => row[i])).size
      if (size>1 && size<fewest) {
        column.value=i
        fewest=size
      }
    }
  }
  dialog.value.showModal()
}
function filter(value) {
  dialog.value.close()
  emit('filter',column.value,value)
}
defineExpose({open})
</script>

<template>
  <dialog ref="dialog" class="modal db-dialog db-summary" aria-label="列统计" @close="column=undefined">
    <div class="db-flex">
      <ChartNoAxesColumn color="var(--accent)" :size="19"/><strong>列统计</strong>
      <span class="spacer"></span><button class="icon-btn" title="关闭" @click="dialog.close()"><X :size="16"/></button>
    </div>
    <template v-if="column!==undefined">
      <p>基于当前筛选后的 {{stats.total}} 行，包含所有已加载页。</p>
      <p v-if="tab.result.truncated || tab.sql!==tab.editorAtRun || tab.lastSQL!==tab.editorAtRun" class="warning">
        <span v-if="tab.sql!==tab.editorAtRun">SQL 已修改，统计来自上次结果。</span>
        <span v-if="tab.lastSQL!==tab.editorAtRun">仅统计上次执行的 SQL 选区。</span>
        <span v-if="tab.result.truncated">结果已截断。</span>
      </p>
      <select class="input mono" aria-label="统计列" v-model="column">
        <option v-for="i in visible" :key="i" :value="i">{{labels[i]}}</option>
      </select>
      <dl>
        <div><dt>非 NULL 唯一值</dt><dd>{{stats.distinct}}</dd></div>
        <div><dt>NULL</dt><dd>{{stats.nulls}}</dd></div>
        <div><dt>空字符串</dt><dd>{{stats.empty}}</dd></div>
      </dl>
      <div v-if="stats.min!==null" class="range">
        <span v-if="stats.decimalText">按十进制文本比较 · </span>最小值 <b>{{stats.min}}</b> 最大值 <b>{{stats.max}}</b>
      </div>
      <div class="db-flex"><b>值分布</b><span class="spacer"></span><small>行数 / 占比</small></div>
      <div class="chart" :key="column">
        <div v-for="(item,i) in stats.choices.slice(0,12)" :key="i" class="bar">
          <span class="truncate" :title="item.label">{{item.label}}</span>
          <div class="track"><div :style="{width:item.count/stats.total*100+'%'}"></div></div>
          <b>{{item.count}}</b><small>{{(item.count/stats.total*100).toFixed(1)}}%</small>
          <button class="icon-btn" :title="'只看此值 · '+item.label" @click="filter(item.value)"><Filter :size="14"/></button>
        </div>
      </div>
      <p v-if="stats.choices.length>12">仅列出频率最高的 12 项。</p>
      <p>点筛选图标只看此值，其他列条件保持不变。</p>
    </template>
  </dialog>
</template>

<style scoped>
.db-summary {width:min(540px,100%)}
p,.range,small,dt {font-size:12px;color:var(--muted)}
p {margin:8px 0}
p.warning {color:var(--orange)}
dl {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:15px 0;gap:8px}
dl div {background:var(--panel);border:1px solid var(--line);border-radius:9px;padding:10px 12px}
dd {font-size:19px;font-weight:600;margin:2px 0 0}
.range {margin-bottom:13px;overflow-wrap:anywhere}
.range b {margin:0 12px 0 5px;color:var(--text)}
.chart {margin:9px 0;max-height:32dvh;overflow:auto}
.bar {display:grid;grid-template-columns:minmax(0,30%) 1fr 29px 48px 28px;align-items:center;gap:8px;padding:2px 0;font-size:12px;font-variant-numeric:tabular-nums}
.bar:hover {background:var(--panel)}
.bar small,.bar b {text-align:right}
.track {background:var(--soft);border-radius:4px}
.track div {height:10px;border-radius:4px;background:var(--accent)}
@media(max-width:420px) {
  dl div {padding:7px 5px}
  dl,.bar {gap:4px}
}
</style>
