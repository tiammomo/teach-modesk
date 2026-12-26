<script setup>
import { computed, ref } from 'vue'
import { Copy, ChevronLeft, ChevronRight, X } from '@lucide/vue'
import { exportData } from './dbLayout'
import { notify } from './client'

const props = defineProps(['columns','rows','visible'])
const dialog = ref()
const index = ref(-1)
const column = ref(-1)
const row = computed(() => props.rows[index.value])
const cell = computed(() => row.value?.[column.value])
const failed = ref(false)

function inspect(i, col=-1) {
  index.value = i
  column.value = col
  failed.value = false
  dialog.value.showModal()
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    if (dialog.value?.open) dialog.value.close()
    notify('已复制到剪贴板')
  } catch {
    failed.value = true
  }
}
function copyJSON() {
  copy(column.value < 0 ? exportData(props.columns, [row.value], props.visible, 'json') : JSON.stringify(cell.value))
}
function move(step) {
  index.value += step
  dialog.value.querySelector('.db-record')?.scrollTo(0,0)
}
defineExpose({inspect})
</script>

<template>
  <dialog ref="dialog" class="modal db-dialog db-inspect" aria-label="查看数据" @close="index=-1">
    <template v-if="row">
      <div class="db-flex">
        <strong class="truncate">{{ column < 0 ? '行详情' : columns[column] }}</strong>
        <span class="spacer"></span>
        <button class="icon-btn" title="上一行" :disabled="index===0" @click="move(-1)"><ChevronLeft :size="16"/></button>
        <span class="muted">{{index+1}} / {{rows.length}}</span>
        <button class="icon-btn" title="下一行" :disabled="index>=rows.length-1" @click="move(1)"><ChevronRight :size="16"/></button>
        <button class="icon-btn" title="关闭" @click="dialog.close()"><X :size="16"/></button>
      </div>
      <div v-if="column<0" class="db-record">
        <div v-for="i in visible" :key="i">
          <div class="db-flex"><small>{{i+1}}</small><span class="mono">{{columns[i]}}</span></div>
          <em v-if="row[i]===null">NULL</em>
          <em v-else-if="row[i]===''">空字符串</em>
          <span v-else>{{row[i]}}</span>
          <button class="icon-btn" :title="'复制第 '+(i+1)+' 列的值'" @click="copy(String(row[i] ?? 'NULL'))"><Copy :size="14"/></button>
        </div>
      </div>
      <pre v-else><em v-if="cell===null">NULL</em><em v-else-if="cell===''">空字符串</em><template v-else>{{cell}}</template></pre>
      <p v-if="failed" role="alert" class="db-error-text">无法访问剪贴板，请选中文字手动复制。</p>
      <div class="db-flex">
        <button v-if="column>=0" class="btn ghost" @click="column=-1">查看整行</button>
        <span class="spacer"></span>
        <button v-if="column>=0" class="btn" @click="copy(String(cell ?? 'NULL'))">复制值</button>
        <button class="btn primary" @click="copyJSON"><Copy :size="14"/>复制 JSON</button>
      </div>
    </template>
  </dialog>
</template>
