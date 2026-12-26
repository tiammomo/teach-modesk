<script setup>
import { reactive, ref } from 'vue'
import { CheckCircle2, CircleAlert, Copy, Download, RotateCcw } from '@lucide/vue'
import SourcePanel from './SourcePanel.vue'
import CodePane from './CodePane.vue'
import { order } from './inspect-sample.js'
import { useInspection, copyText } from './inspection.js'
import { saveBlob } from './media.js'

const source = ref(order)
const defaults = {name:'Order',optional:false,readonly:false}
const settings = reactive({...defaults})
const {result,error,pending}=useInspection('types',source,settings)
function reset() {
  source.value=order
  Object.assign(settings,defaults)
}
function save() {
  saveBlob(new Blob([result.value.code],{type:'text/plain;charset=utf-8'}),'devdesk-types.ts')
}
</script>

<template>
  <section class="dev-tool types-tool" aria-label="JSON 转 TypeScript">
    <div class="dev-bar">
      <label>类型名<input class="input mono" v-model="settings.name" maxlength="64" spellcheck="false" autocomplete="off"></label>
      <label><input type="checkbox" v-model="settings.optional">全部可选</label>
      <label><input type="checkbox" v-model="settings.readonly">只读</label>
      <div class="spacer"/>
      <button class="btn ghost" @click="reset"><RotateCcw :size="15"/>示例</button>
      <button class="btn" @click="save" :disabled="pending || !result"><Download :size="15"/>下载 .ts</button>
      <button class="btn primary" :disabled="pending || !result" @click="copyText(result.code,'已复制 TypeScript 类型')"><Copy :size="15"/>复制类型</button>
    </div>
    <div class="dev-grid">
      <SourcePanel v-model="source"/>
      <section class="dev-pane" :aria-busy="pending">
        <div class="dev-title">
          <h2>类型定义</h2>
          <span v-if="result && !pending" class="dev-success"><CheckCircle2 :size="14"/>TypeScript</span>
        </div>
        <div v-if="error" role="alert" class="dev-error"><CircleAlert :size="17"/>{{error}}</div>
        <template v-else-if="result">
          <p v-if="result.unsafe" class="warning">长整数可能超出 JavaScript 的精确范围。字段仍推断为 number，编号建议由接口返回字符串。</p>
          <CodePane label="TypeScript 类型" :value="result.code" readonly wrap/>
          <div class="dev-detail">合并所有数组样本，部分对象缺少的字段用 ? 标注。</div>
        </template>
        <p v-else class="dev-empty">{{pending?'生成中…':'输入 JSON 后自动推断类型。'}}</p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.types-tool label .input { width:132px; }
.warning { padding:9px 14px; color:var(--orange); background:color-mix(in srgb, var(--orange) 7%, var(--surface)); font-size:12px; }
@container (max-width:710px) {
  .types-tool .dev-grid:not(.uuid) { min-height:600px; }
}
</style>
