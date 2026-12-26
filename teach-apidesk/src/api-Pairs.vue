<script setup>
import { ref } from 'vue'
import { Trash2, Eye, EyeOff } from '@lucide/vue'
import { field, sensitiveName } from './api-model.mjs'
const props = defineProps({ rows: Array, title: String, notes: Boolean, masked: Boolean })
const revealed = ref(-1)
const emit = defineEmits(['edit'])

function edit(index, key, value) {
  if (!props.rows[index]) props.rows.push(field())
  if (key === 'key') revealed.value = -1
  props.rows[index][key] = value
  emit('edit')
}
function remove(index) {
  revealed.value = -1
  props.rows.splice(index, 1)
  emit('edit')
}
</script>

<template>
  <div class="api-pairs" :class="{ notes, masked }">
    <div class="pair-head">
      <span></span><span>{{ title }}名</span><span>{{ title }}值</span>
      <span v-if="notes">说明</span><span v-if="masked"></span><span></span>
    </div>
    <div v-for="(item, i) in [...rows, field()]" :key="i" class="pair-row"
      :class="{ disabled: !item.enabled, draft: i === rows.length }">
      <label>
        <input v-if="i < rows.length" type="checkbox" :checked="item.enabled"
          :aria-label="'启用' + title + (i + 1)" @change="edit(i, 'enabled', $event.target.checked)" />
        <span v-else>+</span>
      </label>
      <input :aria-label="title + '名' + (i + 1)" :placeholder="i === rows.length ? '添加' + title : '名称'"
        :value="item.key" spellcheck="false" @input="edit(i, 'key', $event.target.value)" />
      <input :type="(masked ? revealed !== i : sensitiveName(item.key)) ? 'password' : 'text'" autocomplete="off"
        :aria-label="title + '值' + (i + 1)" placeholder="值" :value="item.value" spellcheck="false"
        @input="edit(i, 'value', $event.target.value)" />
      <input v-if="notes" :aria-label="'说明' + (i + 1)" placeholder="可选" :value="item.note"
        @input="edit(i, 'note', $event.target.value)" />
      <button v-if="masked && i < rows.length" class="icon-btn api-reveal" type="button"
        :aria-label="(revealed === i ? '隐藏' : '显示') + '第' + (i+1) + '个' + title + '值'"
        :title="revealed === i ? '隐藏变量值' : '显示变量值'" :aria-pressed="revealed === i"
        @click="revealed = revealed === i ? -1 : i">
        <component :is="revealed === i ? EyeOff : Eye" :size="14" />
      </button>
      <button v-if="i < rows.length" class="icon-btn" :title="'删除' + title" type="button" @click="remove(i)">
        <Trash2 :size="14" />
      </button>
    </div>
  </div>
</template>
