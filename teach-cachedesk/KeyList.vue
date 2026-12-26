<script setup>
import { computed, ref } from 'vue'
import { ArrowDownAZ, ChevronDown, Database, Plus, Search, Timer, X } from '@lucide/vue'
import { types, remaining } from './model.mjs'

const props = defineProps({ state: Object, selected: String, mobile: Boolean })
const emit = defineEmits(['new','pick','close'])
const query = defineModel('query')
const type = defineModel('type')
const order = defineModel('order')
const search = ref()
const rows = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const items = [...props.state.keys].filter(([key, entry]) =>
    (!type.value || type.value === entry.type) && key.toLowerCase().includes(needle))
  if (order.value === 'name') items.sort(([a], [b]) => a.localeCompare(b,'zh-CN',{numeric:true}))
  if (order.value === 'expiry') items.sort(([,a],[,b]) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity))
  if (order.value === 'size') items.sort(([,a],[,b]) => b.size-a.size)
  return items
})
function focus() {
  search.value?.focus()
  search.value?.select()
}
defineExpose({focus})
</script>
<template>
  <aside class="keys" aria-label="键空间">
    <div class="tools">
      <div class="line">
        <Database :size="17" />
        <h2>键空间</h2><span class="count">{{state.keys.size}}</span>
        <span class="push"></span>
        <button class="action" aria-label="新建键" @click="emit('new')"><Plus :size="15"/>新建键</button>
        <button v-if="mobile" aria-label="关闭键空间" @click="emit('close')"><X :size="18"/></button>
      </div>
      <div class="search">
        <Search :size="15" />
        <input v-model="query" ref="search" placeholder="搜索键名" aria-label="搜索键名" @keydown.enter="rows.length && emit('pick',rows[0][0])"/>
        <button v-if="query" aria-label="清空搜索" @click="query='';focus()"><X :size="14"/></button>
        <kbd v-else-if="!mobile">/</kbd>
      </div>
      <div class="filters">
        <label>
          <select v-model="type" aria-label="按类型筛选">
            <option value="">所有类型</option>
            <option v-for="item in types" :key="item" :value="item">{{ item }}</option>
          </select>
          <ChevronDown :size="13"/>
        </label>
        <label>
          <ArrowDownAZ :size="15"/>
          <select v-model="order" aria-label="排序方式">
            <option value="default">默认顺序</option><option value="name">按键名</option>
            <option value="expiry">即将过期</option><option value="size">按大小</option>
          </select>
          <ChevronDown :size="13"/>
        </label>
      </div>
    </div>
    <div class="rows">
      <button v-for="[key,entry] in rows" :key="key" class="item" :title="key" :aria-pressed="selected===key" @click="emit('pick',key)">
        <span class="type" :class="entry.type">{{entry.type}}</span>
        <code>{{ key }}</code>
        <span v-if="entry.expiresAt !== null" class="ttl" :class="{soon: remaining(state,key) <= 60}" :title="'剩余 '+remaining(state,key)+' 秒'">
          <Timer :size="12"/> {{ remaining(state,key) }}s
        </span>
      </button>
      <p v-if="!rows.length && state.keys.size">没有匹配的键<br><button class="link" @click="query='';type=''">清除筛选</button></p>
      <p v-if="!state.keys.size">键空间为空<br><button class="link" @click="emit('new')">创建第一个键</button></p>
    </div>
    <footer>显示 {{rows.length}} / {{state.keys.size}} 个键<span class="push"></span><b></b> 本页内存</footer>
  </aside>
</template>
<style scoped>
.keys { width:100%; height:100%; display:flex; flex-direction:column; background:var(--panel); font-size:13px; }
.tools { padding:15px 15px 8px; flex:none }
.line, .search,.filters,label, .item, .ttl,footer { display:flex; align-items:center; gap:8px }
h2 { font-size:15px; font-weight:650 }
.count { padding:0 7px; background:var(--soft); color:var(--muted); font-size:11px; border-radius:7px }
.push { flex:1 }
.action { font-size:12px; padding:6px 9px; border-radius:7px; display:flex; gap:3px; align-items:center; color:white; font-weight:550; background:var(--brand); box-shadow:0 2px 4px #0001 }
.action:hover { filter:brightness(.9) }
.search { height:34px; padding:0 9px; margin:14px 0 8px; background:var(--surface); border:1px solid var(--line); color:var(--muted); border-radius:7px }
.search:focus-within,select:focus { outline:2px solid var(--accent); outline-offset:0 }
.search input {flex:1; outline:none; color:var(--text)}
input::placeholder {color:var(--muted)}
kbd { border:1px solid var(--line); border-radius:4px; font-size:11px; padding:0 4px; background:var(--panel) }
.filters { justify-content:space-between; color:var(--muted) }
label { position:relative; font-size:12px; gap:5px }
select { appearance:none; border-radius:4px; padding:5px 19px 5px 1px; }
label :last-child { pointer-events:none; position:absolute; right:3px }
.rows { overflow:auto; flex:1; padding:0 8px; scrollbar-width:thin; }
.item { width:100%; min-height:39px; padding:8px; border-radius:7px }
.item:hover { background:var(--soft) }
.item:focus-visible {outline-offset:-2px}
.item[aria-pressed=true] { background:var(--tint); color:color-mix(in srgb,var(--accent) 88%,var(--text)); font-weight:600 }
.item code { flex:1; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; text-align:left; font-size:12px }
.ttl { font-size:10.5px; gap:2px; font-variant-numeric:tabular-nums; color:var(--muted) }
.ttl.soon { color:var(--orange) }
p { text-align:center; margin:40px 0; color:var(--muted); line-height:2 }
.link { color:var(--accent) }
footer { font-size:11.5px; padding:10px 16px; border-top:1px solid var(--line); color:var(--muted); }
footer b { border-radius:50%; width:6px; height:6px; background:var(--green) }
</style>
