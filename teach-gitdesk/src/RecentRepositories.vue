<script setup>
import { computed } from 'vue'
import { BookOpen, CircleCheck, FolderGit2, FolderOpen, LoaderCircle, X } from '@lucide/vue'

const props=defineProps({
  entries:Array, query:String, current:String, switching:String, limit:Number
})
defineEmits(['open','sample','switch','forget','clear'])
const matches = name=>name.toLowerCase().includes(props.query.trim().toLowerCase())
const filtered = computed(()=>props.entries.filter(item=>matches([item.name,item.path,item.label].join(' '))))
const modes={history:'历史',compare:'比较',work:'工作区',lab:'冲突练习'}
</script>

<template>
  <button class="tree-row" @click="$emit('open')"><FolderOpen :size="15"/>打开本机仓库</button>
  <button v-if="matches('order-service 订单示例')" class="tree-row" :class="{active:!current}" @click="$emit('sample')">
    <BookOpen :size="15"/>订单示例
  </button>
  <div class="list-head">
    <strong>本页仓库</strong><span>{{entries.length}} / {{limit}}</span><span class="spacer"/>
    <button aria-label="清空仓库清单" :disabled="!entries.length" @click="$emit('clear')">清空清单</button>
  </div>
  <ul aria-label="本页仓库清单">
    <li v-for="item in filtered" :key="item.path">
      <button class="recent-repo" :aria-pressed="current===item.path" :aria-label="'切换仓库 '+item.path"
        :title="item.path" @click="$emit('switch',item.path)">
        <span class="name">
          <LoaderCircle v-if="item.path===switching" class="loader" :size="15"/>
          <CircleCheck v-else-if="current===item.path" :size="15"/>
          <FolderGit2 v-else :size="15"/>
          <strong class="truncate">{{item.name}}</strong>
        </span>
        <bdi class="truncate path" dir="ltr">{{item.path}}</bdi>
        <span class="place">
          {{modes[item.mode]}} · <span class="truncate">{{item.label}}</span>
          <code v-if="item.selected">{{item.selected.slice(0,7)}}</code>
        </span>
      </button>
      <button class="icon-btn" :aria-label="'从清单移除 '+item.path" title="仅从清单移除" @click="$emit('forget',item.path)">
        <X :size="14"/>
      </button>
    </li>
  </ul>
  <p v-if="!filtered.length">{{entries.length?'找不到匹配的仓库。':'打开本机仓库后，可在这里切换。'}}</p>
  <p class="privacy">本页最多记住 {{limit}} 个仓库。刷新后清单消失，移除记录不会修改磁盘文件。</p>
</template>

<style scoped>
.list-head,.name,.place {display:flex;align-items:center;gap:7px}
.list-head {margin:12px 0 6px;border-top:1px solid var(--line);padding:10px 5px 0 8px;color:var(--muted);font-size:12px}
.list-head strong,.name strong {font-weight:570}
.list-head button {font-size:11px;padding:5px;color:var(--subtle)}
ul {list-style:none;margin:0;padding:0}
li {position:relative;margin-bottom:4px}
.recent-repo {flex-direction:column;align-items:stretch;gap:4px;width:100%;padding:9px 10px;text-align:left}
.recent-repo[aria-pressed=true] {background:var(--tint)}
.recent-repo[aria-pressed=true] .name {color:var(--accent)}
.name {padding-right:24px}
.icon-btn {position:absolute;top:5px;right:4px}
.icon-btn:hover {color:var(--red)}
.loader {animation:spin 1s linear infinite}
@keyframes spin {to {transform:rotate(360deg)}}
.path,.place,p {font-size:11px;color:var(--subtle)}
.place code {margin-left:auto;font-size:10.5px}
p {margin:12px 7px;font-size:12px}
.privacy {line-height:1.7;color:var(--muted)}
</style>
