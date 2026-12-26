<script setup>
import { computed, onMounted, ref } from 'vue'
import { Filter, Search, X } from '@lucide/vue'
import { columnChoices, matchRows } from './dbResults'

const props = defineProps(['rows', 'labels', 'filters', 'initialColumn'])
const emit = defineEmits(['apply', 'close'])
const dialog = ref()
const column = ref(props.initialColumn)
const search = ref('')
const draft = ref(new Map(props.filters))
const choices = computed(() => columnChoices(props.rows, draft.value, column.value))
const count = computed(() => matchRows(props.rows, draft.value).length)
const selected = computed(() => draft.value.get(column.value))
const visible = computed(() => {
  const term = search.value.toLowerCase()
  return choices.value.filter(item => item.label.toLowerCase().includes(term))
})

onMounted(() => dialog.value.showModal())

function toggle(value) {
  // Replace the set so cancelling the dialog leaves the applied selections untouched.
  const values = new Set(selected.value)
  if (values.has(value)) values.delete(value)
  else values.add(value)
  if (values.size) draft.value.set(column.value, values)
  else draft.value.delete(column.value)
}
function apply() {
  emit('apply', draft.value)
  dialog.value.close()
}
</script>

<template>
  <dialog ref="dialog" class="modal db-dialog db-column-dialog" aria-labelledby="filter-title" @close="emit('close')">
    <div class="db-flex">
      <Filter :size="17" color="var(--accent)"/><strong id="filter-title">按列筛选</strong>
      <span class="spacer"></span>
      <button class="icon-btn" aria-label="关闭筛选" @click="dialog.close()"><X :size="17"/></button>
    </div>
    <p class="muted">同一列可选多个值，不同列的条件需同时满足。</p>
    <select v-model="column" class="input" aria-label="筛选列" autofocus @change="search=''">
      <option v-for="(name,i) in labels" :key="i" :value="i">
        {{ name }}{{ draft.has(i) ? ' · 已选 ' + draft.get(i).size + ' 项' : '' }}
      </option>
    </select>
    <label class="db-filter"><Search :size="15"/><input v-model="search" type="search" aria-label="查找列值" placeholder="查找列值"/></label>
    <div class="db-flex db-choice-head">
      <span>已选 {{ selected?.size || 0 }} / {{ choices.length }} 项</span>
      <button :disabled="!selected" @click="draft.delete(column)">清空本列</button>
      <span class="spacer"></span>匹配行数
    </div>
    <div class="db-values" role="group" :aria-label="labels[column]" :key="column" :style="{'--items':choices.length}">
      <label v-for="({value, count, label},i) in visible" :key="i" :title="label">
        <input type="checkbox" :checked="selected?.has(value) || false" :aria-label="label" @change="toggle(value)"/>
        <span class="truncate">{{ label }}</span>
        <span class="db-value-meter"><i :style="{width:100 * count / (choices[0].count || 1) + '%'}"></i></span>
        <span class="db-value-count">{{ count }}</span>
      </label>
      <p v-if="!visible.length" class="muted">{{ search ? '找不到这个值' : '当前条件下没有可选值' }}</p>
    </div>
    <div class="db-flex db-apply">
      <span role="status">{{ draft.size }} 列 · 匹配 {{ count }} 行</span>
      <span class="spacer"></span>
      <button class="btn" @click="dialog.close()">取消</button>
      <button class="btn primary" @click="apply">应用</button>
    </div>
  </dialog>
</template>

<style scoped>
.db-column-dialog {width:min(434px,100%);padding:18px}
.db-column-dialog p {font-size:12px;margin:7px 0 16px}
.db-column-dialog .db-filter {flex-direction:row;align-items:center;width:100%;height:34px;margin:10px 0}
.db-choice-head {color:var(--muted);font-size:12px;padding:0 9px 6px}
.db-choice-head button {color:var(--accent);padding:4px}
.db-values {height:clamp(116px,calc(var(--items) * 38px + 2px),max(116px,min(36dvh,268px)));overflow:auto;border-block:1px solid var(--line)}
.db-values p {text-align:center;margin-top:32px}
.db-values label {flex-direction:row;align-items:center;gap:10px;padding:0 10px;height:38px;cursor:pointer;font-size:13px}
.db-values label:hover {background:var(--soft)}
.db-values label:has(:checked) {background:var(--tint);color:var(--accent)}
.db-values input {flex:none;width:15px;height:15px}
.db-value-meter {margin-left:auto;width:24%;height:5px;border-radius:5px;flex:none;background:var(--hover)}
.db-value-meter i {display:block;height:100%;border-radius:inherit;background:var(--accent);opacity:.72}
.db-value-count {text-align:right;font-size:12px;font-variant-numeric:tabular-nums;min-width:3ch}
.db-apply {margin-top:16px;font-size:12px;color:var(--muted)}
.db-apply .primary {min-width:70px}
@media (max-width:380px) {
  .db-column-dialog {padding:12px}
  .db-apply .btn {min-width:0;padding:0 10px}
}
</style>
