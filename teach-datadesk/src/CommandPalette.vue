<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Check, CornerDownLeft, PanelsTopLeft, Search, X, Pin, PinOff } from '@lucide/vue'

const props = defineProps({ commands:Array, tabs:Array, pins:Array })
const emit = defineEmits(['pin'])
const filters = [
  {id:'all',label:'全部'}, {id:'actions',label:'操作'}, {id:'tabs',label:'标签'}, {id:'pins',label:'已固定'},
]
const scope = ref('all')
const message = ref('')
const selected = computed(() => results.value[position.value])
const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
const dialog = ref(null)
const shown = ref(false)
const input = ref(null)
const query = ref('')
const position = ref(0)
const activeScope = computed(() => ({'>':'actions','@':'tabs','*':'pins'})[query.value.trimStart()[0]] || scope.value)
const unavailable = computed(() => props.pins.filter(id => !props.commands.some(c => c.id===id && !c.disabled)))
function removeUnavailable() {
  for (const id of unavailable.value) emit('pin',id)
  message.value=''
  input.value.focus()
}
const results = computed(() => {
  const text = query.value.trim()
  const kind = activeScope.value
  const keywords = text.replace(/^[>@*]\s*/, '').toLowerCase().split(/\s+/)
  const tabs = props.tabs.map(t => ({
    icon:PanelsTopLeft, ...t, id:'tab-' + t.id, group:'已打开的标签', tab:true
  }))
  const fixed = props.pins.map(id => props.commands.find(c=>c.id===id)).filter(Boolean)
    .map(c => ({...c, group:'已固定', pinned:true}))
  const entries = [...fixed,...tabs,...props.commands.filter(c=>!props.pins.includes(c.id))]
  return entries.filter(item => {
    if ((kind==='tabs' && !item.tab) || (kind==='actions' && item.tab) || (kind==='pins' && !item.pinned)) return false
    // Internal random tab ids have no useful search meaning.
    const haystack = [item.label,item.group,item.alias,item.tab ? '' : item.id].join(' ').toLowerCase()
    return !item.disabled && keywords.every(term => haystack.includes(term))
  })
})

watch([query,scope], () => {
  position.value = 0
  message.value = ''
  if (shown.value) nextTick(() => dialog.value?.querySelector('.results')?.scrollTo(0,0))
})
watch(results, list => {
  if (position.value >= list.length) position.value = 0
})
function filter(id) {
  query.value = query.value.trimStart().replace(/^[>@*]\s*/, '')
  scope.value = id
  input.value.focus()
}
async function pin(item=selected.value) {
  if (!item || item.tab) return
  if (!item.pinned && props.pins.length>=4) {
    message.value='最多固定 4 个操作，请在「已固定」中取消一个。'
    input.value.focus()
    return
  }
  message.value=''
  emit('pin',item.id)
  await nextTick()
  position.value = Math.max(0,results.value.findIndex(c => c.id===item.id))
  input.value?.focus()
  await move(0)
}
async function open() {
  message.value = ''
  scope.value = 'all'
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
  else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { if (!e.repeat) pin() }
  else if (e.key === 'Enter') { if (!e.repeat) choose(selected.value) }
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
    <div class="scopes" role="group" aria-label="搜索范围">
      <button v-for="f of filters" :key="f.id" :aria-pressed="activeScope===f.id" @click="filter(f.id)">{{f.label}}</button>
      <span class="spacer"></span>
      <span class="total">{{ results.length }} 项</span>
    </div>
    <div id="command-list" role="listbox" aria-label="操作和标签" class="results">
      <template v-for="(item,i) in results" :key="item.id">
        <h4 v-if="item.group !== results[i-1]?.group" role="presentation">{{ item.group }}</h4>
        <button :id="'choice-'+i" role="option" type="button" tabindex="-1" :aria-selected="i === position"
          @mousedown.prevent @click="choose(item)">
          <component :is="item.icon" :size="16" />
          <span class="truncate">{{ item.label }}</span>
          <span class="spacer" />
          <small v-if="item.active"><Check :size="13"/>当前</small>
          <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
          <CornerDownLeft v-else-if="i === position" :size="14" />
          <span v-if="!item.tab" class="pin-hit" :class="{pinned:item.pinned}" aria-hidden="true"
            :title="(item.pinned ? '取消固定' : '固定')+' · '+item.label" @click.stop="pin(item)">
            <Pin :size="14" :fill="item.pinned?'currentColor':'none'"/>
          </span>
        </button>
      </template>
    </div>
    <div v-if="activeScope==='pins' && unavailable.length" class="unavailable">
      <span>{{unavailable.length}} 个固定操作在此处不可用</span>
      <button class="pin" @click="removeUnavailable">解除固定</button>
    </div>
    <p v-if="!results.length && !(activeScope==='pins' && unavailable.length)" role="status">{{ activeScope==='pins' && !props.pins.length ? '在「操作」中点击图钉，即可固定常用操作。' : '没有匹配的操作或标签' }}</p>
    <div v-if="message" class="limit" role="status">{{message}}</div>
    <footer>
      <span><ArrowUp :size="12"/><ArrowDown :size="12"/>选择</span>
      <span><CornerDownLeft :size="12"/>确认</span>
      <span class="esc">Esc 关闭</span>
      <span class="spacer"></span>
      <button v-if="selected && !selected.tab" class="pin" :title="modifier+' + Enter'" @click="pin()">
        <component :is="selected.pinned ? PinOff : Pin" :size="13"/>
        {{selected.pinned ? '取消固定' : '固定操作'}}
      </button>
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
.scopes { display:flex; flex:none; align-items:center; gap:5px; padding:9px 14px; border-bottom:1px solid var(--line); }
.scopes button { font-size:12px; padding:4px 10px; color:var(--muted); }
.scopes button[aria-pressed=true] { color:var(--accent); background:var(--tint); font-weight:550; }
.total { font-size:11px; color:var(--muted); }
.pin { padding:4px 7px; color:var(--accent); font-size:12px; }
.limit { padding:6px 16px; color:var(--orange); font-size:12px; }
.pin-hit { width:32px; height:32px; flex:none; display:grid; place-items:center; border-radius:6px; margin-right:-6px; }
.results .pin-hit svg { background:transparent; }
.results .pin-hit.pinned svg,.results .pin-hit:hover svg { color:var(--accent); }
.pin-hit:hover { background:var(--surface); box-shadow:0 1px 3px #0001; }
.unavailable { display:flex; flex:none; align-items:center; justify-content:space-between; gap:8px; padding:8px 14px; font-size:12px; color:var(--muted); }
@media (hover:hover) {
  .pin-hit:not(.pinned) { opacity:0; }
  .results button:hover .pin-hit,.results button[aria-selected=true] .pin-hit { opacity:1; }
}
footer { min-height:45px; flex:none; padding:6px 14px; }
@media(max-width:500px) {
  .esc { display:none; }
  .scopes { gap:3px; padding:7px 9px; }
  .scopes button { padding-inline:6px; }
  footer { gap:8px; }
  kbd { display:none; }
}
@media(max-height:540px) {
  .palette { top:2dvh; }
  .palette[open] { max-height:96dvh; }
  .palette-head,.scopes,footer { padding-block:5px; }
}
</style>
