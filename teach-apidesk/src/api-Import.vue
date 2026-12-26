<script setup>
import { computed, ref, onMounted } from 'vue'
import { ArrowRight, ClipboardPaste, CircleAlert, ShieldCheck } from '@lucide/vue'
import { parseCurl } from './api-curl.mjs'
const props = defineProps({ value: String })
const emit = defineEmits(['import', 'cancel'])
const source = ref(props.value)
const input = ref()
onMounted(() => input.value.focus())
const parsed = computed(() => {
  if (!source.value.trim()) return null
  try { return parseCurl(source.value) }
  catch (error) { return { error: error.message } }
})
</script>

<template>
  <div class="api-import">
    <p class="api-hint"><ShieldCheck :size="15" />仅在浏览器内解析文本，不执行命令。导入后需手动发送。</p>
    <textarea ref="input" v-model="source" aria-label="粘贴 cURL 命令" class="mono"
      placeholder="curl 'https://example.org/api/items' -H 'Accept: application/json'" autocomplete="off" spellcheck="false" />
    <div v-if="parsed?.error" role="alert" class="api-error"><CircleAlert :size="16" />{{ parsed.error }}</div>
    <div v-else-if="parsed" class="api-curl-preview" role="status">
      <div><strong class="api-method" :class="parsed.spec.method">{{ parsed.spec.method }}</strong>
        <span class="mono">{{ parsed.origin }}</span></div>
      <p>{{ parsed.spec.params.length }} 个参数 · {{ parsed.count }} 个请求头 · {{ parsed.spec.bodyType === '无' ? '无请求体' : parsed.spec.bodyType + ' 请求体' }}</p>
      <p v-for="warning in parsed.warnings" :key="warning" class="api-caution">{{ warning }}</p>
    </div>
    <div v-else class="api-hint"><ClipboardPaste :size="15" />支持 Bash 单行或反斜线续行的 cURL，可直接粘贴到请求地址栏。</div>
    <div class="api-modal-actions">
      <button class="btn" @click="emit('cancel')">取消</button>
      <button class="btn primary" :disabled="!parsed?.spec" @click="emit('import', parsed.spec)">导入到新标签页<ArrowRight :size="15" /></button>
    </div>
  </div>
</template>
