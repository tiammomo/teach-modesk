<script setup>
import { computed, nextTick, ref } from 'vue'
import { CircleCheck, CircleAlert, Plus, Trash2 } from '@lucide/vue'
import { evaluateChecks, parsePayload } from './response-checks.mjs'

const rules = defineModel({ type: Object, required: true })
const props = defineProps({ response: { type: Object, required: true }, stale: Boolean })
const panel = ref()
const addButton = ref()
const payload = computed(() => parsePayload(props.response))
const report = computed(() => {
  if (props.stale) return null
  return evaluateChecks(rules.value, props.response.status, rules.value.fields.length ? payload.value : null)
})
function focusRule(index) {
  nextTick(() => (panel.value.querySelectorAll('.field-path')[index] || addButton.value).focus())
}
function addField() {
  rules.value.fields.push({ path: '', operator: 'exists', expected: '' })
  focusRule(rules.value.fields.length - 1)
}
function removeField(index) {
  rules.value.fields.splice(index, 1)
  focusRule(index)
}
</script>

<template>
  <section ref="panel" class="checks" aria-label="响应校验">
    <div class="checks-head">
      <span role="status" :class="{ failed: !report || report.passed !== report.rows.length }">
        <template v-if="stale">请求或环境已变更，请重新发送</template>
        <template v-else>{{ report.passed }} / {{ report.rows.length }} 项通过</template>
      </span>
      <button ref="addButton" class="btn sm" :disabled="rules.fields.length >= 20" @click="addField">
        <Plus :size="14" />添加字段
      </button>
    </div>
    <div class="checks-grid">
      <div class="check-row">
        <strong>HTTP 状态码</strong>
        <span class="muted">匹配</span>
        <input v-model="rules.status" class="input mono" maxlength="3" placeholder="200 或 2xx" aria-label="预期状态码" spellcheck="false" />
        <span v-if="report" class="outcome" :class="{ failed: !report.rows[0].pass }">
          <component :is="report.rows[0].pass ? CircleCheck : CircleAlert" :size="15" />
          {{ report.rows[0].message }}
        </span>
      </div>
      <div v-for="(field, i) in rules.fields" :key="i" class="check-row">
        <input v-model="field.path" class="input mono field-path" :aria-label="'字段路径' + (i + 1)" placeholder="/data/0/status" maxlength="512" autocomplete="off" spellcheck="false" />
        <select v-model="field.operator" class="input" :aria-label="'校验方式' + (i + 1)">
          <option value="exists">存在</option>
          <option value="equals">等于</option>
        </select>
        <input v-if="field.operator === 'equals'" v-model="field.expected" class="input mono" :aria-label="'预期值' + (i + 1)"
          maxlength="1024" autocomplete="off" spellcheck="false" placeholder='如 "completed"' />
        <span v-else class="muted unused">无需预期值</span>
        <span v-if="report" class="outcome" :class="{ failed: !report.rows[i + 1].pass }">
          <component :is="report.rows[i + 1].pass ? CircleCheck : CircleAlert" :size="15" />
          {{ report.rows[i + 1].message }}
        </span>
        <button class="icon-btn remove" :aria-label="'移除校验' + (i + 1)" @click="removeField(i)"><Trash2 :size="15" /></button>
      </div>
    </div>
    <p class="api-hint">路径示例 <code>/data/0/status</code> 指向第一条记录的状态。文本加双引号，如 <code>"shipping"</code>。规则仅保留在当前标签页。</p>
  </section>
</template>

<style scoped>
.checks { overflow: auto; padding: 12px var(--gutter) 18px; container-type: inline-size; }
.checks-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 10px; }
.checks-head span { color: var(--green); font-weight: 600; }
.checks-grid { border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
.check-row {
  display: grid; align-items: center; gap: 12px;
  grid-template-columns: minmax(0, 1.25fr) 84px minmax(0, 1fr) minmax(0, 1.2fr) 28px;
  padding: 8px 12px;
}
.check-row + .check-row { border-top: 1px solid var(--line); }
.check-row:first-child { background: var(--panel); }
.check-row strong { font-weight: 550; }
.outcome { display: flex; align-items: center; gap: 6px; overflow-wrap: anywhere; color: var(--green); }
.checks .failed { color: var(--red); }
.remove { grid-column: 5; }
.api-hint { margin-top: 10px; }
@container (width < 600px) {
  .check-row { grid-template-columns: minmax(0, 1fr) 82px 32px; gap: 8px; padding: 10px; }
  .check-row:first-child { grid-template-columns: 1fr minmax(0, 1fr); }
  .check-row:first-child .muted, .unused { display: none; }
  .check-row:not(:first-child) input:not(.field-path), .outcome { grid-column: 1 / -1; }
  .remove { grid-column: 3; grid-row: 1; width: 32px; height: 36px; }
  .input, .checks-head .btn { height: 36px; }
}
</style>
