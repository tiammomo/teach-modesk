<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronDown, ChevronUp, CaseSensitive, Search, X } from '@lucide/vue'
import { formatJSON } from './api-model.mjs'
const props = defineProps({ response: Object, pretty: Boolean })

// Render tokens as Vue text nodes. Keep raw number literals intact for large IDs.
function tokenize(line) {
  const parts = []
  const re = /"(?:[^"\\]|\\.)*"(?=:)|"(?:[^"\\]|\\.)*"|true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  let pos = 0
  for (const hit of line.matchAll(re)) {
    const t = hit[0]
    const end = hit.index + t.length
    const kind = t.startsWith('"') ? (line[end] === ':' ? 'key' : 'str') : 'literal'
    if (hit.index > pos) parts.push({ text: line.slice(pos, hit.index) })
    parts.push({ text: t, kind })
    pos = end
  }
  parts.push({ text: line.slice(pos) })
  return parts
}
const preview = computed(() => {
  const raw = props.response.body
  let text = raw.slice(0, 120000)
  let json = false
  if (props.pretty && raw.length === text.length && !props.response.binary) {
    try {
      text = formatJSON(raw)
      json = true
    } catch { /* Display plain text for non-JSON payloads. */ }
  }
  const lines = text.slice(0, 120000).split('\n', 801)
  const clipped = lines.length > 800 || raw.length > 120000 || text.length > 120000
  return { clipped, lines: lines.slice(0, 800).map(line => json ? tokenize(line) : [{ text: line }]) }
})

const finding = ref(false)
const term = ref('')
const exact = ref(false)
const selected = ref(0)
const input = ref()
const viewport = ref()
const maxMatches = 1000
const results = computed(() => {
  const { lines } = preview.value
  if (!finding.value || !term.value) return { count: 0, lines }
  const escaped = term.value.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')
  const regexp = new RegExp(escaped, exact.value ? 'gu' : 'giu')
  let count = 0
  let limited = false
  const output = lines.map(parts => {
    if (limited) return parts
    const text = parts.map(p => p.text).join('')
    const hits = []
    for (const match of text.matchAll(regexp)) {
      if (count >= maxMatches) { limited = true; break }
      hits.push({ start: match.index, end: match.index + match[0].length, id: count++ })
    }
    if (!hits.length) return parts
    // Split syntax tokens at hit boundaries so a phrase can span JSON keys,
    // punctuation and values without stripping highlighting or injecting HTML.
    const spans = []
    let index = 0
    let offset = 0
    for (const part of parts) {
      const end = offset + part.text.length
      while (offset < end) {
        const hit = hits[index]
        const inside = hit && offset >= hit.start
        const stop = hit ? Math.min(end, inside ? hit.end : hit.start) : end
        spans.push({ text: text.slice(offset, stop), kind: part.kind, hit: inside ? hit.id : undefined })
        offset = stop
        if (hit && offset === hit.end) index++
      }
    }
    return spans
  })
  return { count, limited, lines: output }
})
function openFind() {
  finding.value = true
  nextTick(() => { input.value?.focus(); input.value?.select() })
}
function closeFind() {
  term.value = ''
  finding.value = false
  viewport.value?.focus({ preventScroll: true })
}
function reveal() {
  nextTick(() => viewport.value?.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
}
function step(delta) {
  const n = results.value.count
  if (n) { selected.value = (selected.value + n + delta) % n; reveal() }
}
watch(results, () => { selected.value = 0; reveal() })
defineExpose({ openFind })
</script>

<template>
  <div v-if="!response.body" class="api-empty">此响应没有正文</div>
  <div v-if="finding" class="api-find" role="search" @keydown.esc.stop.prevent="closeFind">
    <label>
      <Search :size="14" />
      <input ref="input" v-model="term" aria-label="查找响应正文" placeholder="查找响应正文" maxlength="200"
        autocomplete="off" spellcheck="false" @keydown.enter.stop.prevent="step($event.shiftKey ? -1 : 1)" />
      <span v-if="term" aria-live="polite">{{ results.count ? selected + 1 : 0 }} / {{ results.count }}{{ results.limited ? '+' : '' }}</span>
      <span v-else-if="preview.clipped">仅预览区</span>
    </label>
    <button class="icon-btn" :aria-pressed="exact" title="区分大小写" @click="exact = !exact"><CaseSensitive :size="16" /></button>
    <button class="icon-btn" :disabled="!results.count" title="上一个匹配项" @click="step(-1)"><ChevronUp :size="16" /></button>
    <button class="icon-btn" :disabled="!results.count" title="下一个匹配项" @click="step(1)"><ChevronDown :size="16" /></button>
    <button class="icon-btn" title="关闭查找" @click="closeFind"><X :size="15" /></button>
  </div>
  <div v-if="response.body" ref="viewport" class="api-code mono" tabindex="0">
    <div v-if="preview.clipped" class="api-note">仅预览部分内容，可下载完整响应。</div>
    <div v-for="(line, i) in results.lines" :key="i" class="code-line">
      <span class="code-no" aria-hidden="true">{{ i + 1 }}</span>
      <template v-for="(part, k) in line" :key="k">
        <mark v-if="part.hit !== undefined" :class="{ current: selected === part.hit }">{{ part.text }}</mark>
        <span v-else :class="part.kind">{{ part.text }}</span>
      </template>
    </div>
  </div>
</template>
