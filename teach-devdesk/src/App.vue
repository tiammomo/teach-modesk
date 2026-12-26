<script setup>
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Star, LayoutGrid, History, Search, X, LockKeyhole } from '@lucide/vue'
import Shell from './Shell.vue'
import { closeSidebar } from './client.js'
import { tools } from './catalog.js'
import TextTool from './TextTool.vue'
const QrTool = defineAsyncComponent(() => import('./QrTool.vue'))
const ImageTool = defineAsyncComponent(() => import('./ImageTool.vue'))
const components = {
  qr:QrTool,
  image:ImageTool,
  sheet:defineAsyncComponent(() => import('./SheetTool.vue')),
  mock:defineAsyncComponent(() => import('./MockTool.vue')),
  color:defineAsyncComponent(() => import('./ColorTool.vue')),
  cron:defineAsyncComponent(() => import('./CronTool.vue'))
}
const nav = [
  {id:'tools',label:'工具',icon:LayoutGrid},
  {id:'star',label:'收藏',icon:Star},
  {id:'history',label:'最近',icon:History}
]
const byId = Object.fromEntries(tools.map(tool=>[tool.id,tool]))
const panel = ref('tools')
const active = ref('json')
const recent = ref(['json'])
const opened = ref(['json'])
const favorites = ref([])
const search = ref('')
const tabbar = ref()
const showActiveTab = () => tabbar.value?.querySelector('.active')?.scrollIntoView({ block:'nearest', inline:'nearest' })
const tabResize = new ResizeObserver(showActiveTab)
onMounted(()=>tabResize.observe(tabbar.value))
onBeforeUnmount(()=>tabResize.disconnect())
const selected = computed(()=>byId[active.value])
const filtered = computed(()=>{
  const query = search.value.trim().toLowerCase()
  const list = panel.value === 'tools' ? tools : (panel.value === 'star' ? favorites.value : recent.value).map(id=>byId[id])
  return list.filter(t=>(t.label+' '+t.alias+' '+t.id).toLowerCase().includes(query))
})
function openTool(id) {
  if (!opened.value.includes(id)) opened.value.push(id)
  recent.value = [id, ...recent.value.filter(value => value !== id)]
  active.value = id
  closeSidebar()
  nextTick(showActiveTab)
}
function hideTab(id) {
  opened.value = opened.value.filter(value=>value !== id)
  if (active.value === id) openTool(recent.value.find(value => opened.value.includes(value)))
}
function toggleFavorite(id) {
  if (favorites.value.includes(id)) favorites.value = favorites.value.filter(value=>value!==id)
  else favorites.value.push(id)
}
const action = t => ({...t, run:()=>openTool(t.id)})
const tabs = computed(()=>opened.value.map(id=>({...action(byId[id]),active:id===active.value})))
const actions = computed(()=>tools.filter(t=>!opened.value.includes(t.id)).map(action))
</script>
<template>
  <Shell :nav="nav" v-model:panel="panel" :actions="actions" :open-tabs="tabs">
    <template #sidebar>
      <div class="side-head">
        <span>{{ panel==='tools'?'开发者工具':panel==='star'?'本页收藏':'最近使用' }}</span>
        <span class="tools-count">{{ filtered.length }}</span>
      </div>
      <div class="side-search">
        <Search :size="15"/>
        <input v-model="search" type="search" placeholder="搜索工具或格式" aria-label="搜索工具" @keydown.enter="filtered[0] && openTool(filtered[0].id)">
      </div>
      <div class="tree">
        <template v-for="(tool,index) in filtered" :key="tool.id">
          <h2 v-if="panel==='tools' && filtered[index-1]?.group !== tool.group" class="dev-group">{{ tool.group }}</h2>
          <div class="tool-item">
            <button class="tree-row" :class="{active:active===tool.id}" :aria-pressed="active===tool.id" @click="openTool(tool.id)">
              <component :is="tool.icon" :size="16"/>
              <span class="truncate">{{tool.label}}</span>
            </button>
            <button class="icon-btn fav" :aria-label="'收藏'+tool.label" :aria-pressed="favorites.includes(tool.id)" :title="favorites.includes(tool.id)?'取消收藏':'本页收藏'" @click="toggleFavorite(tool.id)">
              <Star :size="14" :fill="favorites.includes(tool.id)?'currentColor':'none'"/>
            </button>
          </div>
        </template>
        <p v-if="!filtered.length" class="dev-empty">{{panel==='star' && !favorites.length ? '点击工具旁的星标，添加到本页收藏。' : '没有匹配的工具。'}}</p>
      </div>
      <div class="dev-privacy"><LockKeyhole :size="14"/>内容仅在浏览器内处理</div>
    </template>
    <div class="tabbar" ref="tabbar">
      <div v-for="tab in tabs" :key="tab.id" class="tab dev-tab" :class="{active:tab.active}">
        <button :aria-label="'切换到'+tab.label" :aria-pressed="tab.active" @click="openTool(tab.id)">
          <component :is="tab.icon" :size="16"/>{{tab.label}}
        </button>
        <button v-if="tabs.length>1" class="icon-btn" title="隐藏标签，保留草稿" :aria-label="'隐藏'+tab.label" @click="hideTab(tab.id)"><X :size="14"/></button>
      </div>
    </div>
    <div class="dev-work">
      <KeepAlive>
        <component :is="components[active]||TextTool" :key="active" v-bind="components[active]?{}:{tool:selected}" />
      </KeepAlive>
    </div>
    <template #status>
      <span>{{selected.label}}</span><span class="optional">草稿仅保留在本页</span>
    </template>
    <template #help>
      选择工具后输入或打开文件，结果自动更新。切换工具、隐藏标签会保留本页草稿，刷新后清除。<br>
      编辑器内按 Ctrl / ⌘ + F 查找。单份 UTF-8 文本最多 512 KiB。配置转换丢弃注释，导出前请核对结果。
    </template>
  </Shell>
</template>
