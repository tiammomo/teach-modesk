<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Check, CornerDownLeft, PanelsTopLeft, Search, X } from '@lucide/vue'

const props = defineProps({ commands:Array, tabs:Array })
const dialog = ref(null)
const shown = ref(false)
const input = ref(null)
const query = ref('')
const position = ref(0)
const results = computed(() => {
  const keywords = query.value.toLowerCase().trim().split(/\s+/)
  const tabs = props.tabs.map(t => ({
    icon:PanelsTopLeft, ...t, id:'tab-' + t.id, group:'已打开的标签'
  }))
  return [...tabs, ...props.commands].filter(item => {
    const text = [item.label,item.group,item.alias,item.id].join(' ').toLowerCase()
    return !item.disabled && keywords.every(term => text.includes(term))
  })
})

watch(query, () => { position.value = 0 })
watch(results, list => {
  if (position.value >= list.length) position.value = 0
})
async function open() {
  query.value = ''
  position.value = 0
  shown.value = true
  await nextTick()
  if (!dialog.value.open) dialog.value.showModal()
  input.value.focus()
  dialog.value.querySelector('.results').scrollTop = 0
}
async function move(step) {
  const n = results.value.length
  if (!n) return
  position.value = (position.value + n + step) % n
  await nextTick()
  dialog.value.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'})
}
function choose(item) {
  if (!item) return
  dialog.value.close()
  item.run()
}
function keys(e) {
  if (e.isComposing) return
  if (e.key === 'ArrowDown') move(1)
  else if (e.key === 'ArrowUp') move(-1)
  else if (e.key === 'Enter') choose(results.value[position.value])
  else return
  e.preventDefault()
  e.stopPropagation()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="dialog" class="palette" aria-label="命令面板" @click.self="dialog.close()" @close="shown = false">
    <template v-if="shown">
    <div class="palette-head">
      <Search :size="19" class="muted" />
      <input ref="input" v-model="query" type="text" autocomplete="off" spellcheck="false" autofocus
        aria-label="搜索操作和标签" placeholder="搜索操作和标签…" role="combobox" aria-expanded="true"
        aria-autocomplete="list" aria-controls="command-list"
        :aria-activedescendant="results.length ? 'choice-'+position : undefined" @keydown="keys">
      <button class="icon-btn" aria-label="关闭命令面板" @click="dialog.close()"><X :size="16" /></button>
    </div>
    <div id="command-list" role="listbox" aria-label="操作和标签" class="results">
      <template v-for="(item,i) in results" :key="item.id">
        <h4 v-if="item.group !== results[i-1]?.group" role="presentation">{{ item.group }}</h4>
        <button :id="'choice-'+i" role="option" type="button" tabindex="-1" :aria-selected="i === position"
          @pointermove="position=i" @mousedown.prevent @click="choose(item)">
          <component :is="item.icon" :size="16" />
          <span class="truncate">{{ item.label }}</span>
          <span class="spacer" />
          <small v-if="item.active"><Check :size="13"/>当前</small>
          <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
          <CornerDownLeft v-else-if="i === position" :size="14" />
        </button>
      </template>
      <p v-if="!results.length" role="status">没有匹配的操作或标签</p>
    </div>
    <footer>
      <span><ArrowUp :size="12"/><ArrowDown :size="12"/>选择</span>
      <span><CornerDownLeft :size="12"/>确认</span>
      <span>Esc 关闭</span>
    </footer>
    </template>
  </dialog>
</template>

<style scoped>
.palette {
  width:min(536px,94vw); max-width:unset; position:fixed; margin:0 auto; top:min(15vh,110px);
  border-radius:15px; padding:0; color:var(--text); background:var(--surface); overflow:hidden;
  border:1px solid var(--line); box-shadow:0 22px 80px #0a102a42;
}
.palette[open] { display:flex; flex-direction:column; max-height:75dvh; }
.palette::backdrop { background:#10182d55; backdrop-filter:blur(2px); }
.palette-head { display:flex; align-items:center; gap:10px; flex:none; padding:13px 15px 13px 18px; border-bottom:1px solid var(--line); }
input { flex:1; font-size:15px; outline:none; }
.results { padding:6px 8px 10px; overflow:auto; max-height:420px; scrollbar-width:thin; }
h4 { font-size:11px; font-weight:550; padding:10px 11px 4px; color:var(--muted); }
.results button { width:100%; gap:10px; justify-content:start; text-align:left; padding:8px 11px; height:37px; }
.results svg { color:var(--muted); }
.results button[aria-selected=true],.results button[aria-selected=true] svg { background:var(--tint); color:var(--accent); }
small { display:inline-flex; align-items:center; gap:4px; color:var(--muted); }
kbd { color:var(--muted); padding:0 5px; }
p { padding:32px 12px; text-align:center; color:var(--muted); }
footer,footer span { display:flex; align-items:center; gap:4px; }
footer { padding:9px 18px; gap:18px; font-size:11px; color:var(--muted); background:var(--panel); border-top:1px solid var(--line); }
</style>
