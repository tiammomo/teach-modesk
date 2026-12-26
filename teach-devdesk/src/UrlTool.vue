<script setup>
import { ref, computed, nextTick } from 'vue'
import { ArrowDown, ArrowUp, CircleAlert, Copy, Plus, RotateCcw, Trash2 } from '@lucide/vue'
import { parseLink, renderLink, pairLimit } from './url-model.mjs'
import { copyText } from './inspection.js'

const example='https://shop.example.com/v1/orders/MO20261208108?city=%E6%9D%AD%E5%B7%9E&tag=completed&tag=paid&sort=created+at#delivery'
const source=ref(example)
const model=ref()
const error=ref('')
const table=ref()
let sequence=0
function parse(raw) {
  source.value=raw
  error.value=''
  try {
    const parts=parseLink(raw.trim())
    parts.pairs.forEach(pair=>pair.id=++sequence)
    model.value=parts
  } catch(e) {
    error.value=e.message
    model.value=null
  }
}
parse(example)
const result=computed(()=>{
  if (!model.value) return {error:error.value}
  try {return {url:renderLink(model.value)}} catch(e){return {error:e.message}}
})
function add() {
  model.value.pairs.push({id:++sequence,enabled:true,key:'',value:'',equal:true})
  nextTick(()=>table.value?.querySelector('.pair:last-child .key')?.focus())
}
function move(i,delta) {
  const list=model.value.pairs
  list.splice(i+delta,0,...list.splice(i,1))
}
</script>

<template>
  <section class="dev-tool url-tool" aria-label="URL 解析">
    <div class="dev-bar">
      <span class="muted">HTTP / HTTPS · 仅解析文本，不访问网址</span>
      <div class="spacer"/>
      <button class="btn ghost" @click="parse(example)"><RotateCcw :size="15"/>示例</button>
      <button class="btn" :disabled="!result.url" @click="parse(result.url)">回填网址</button>
      <button class="btn primary" :disabled="!result.url" @click="copyText(result.url,'已复制编码后的网址')"><Copy :size="15"/>复制网址</button>
    </div>
    <div class="url-body">
      <label class="url-label">
        <strong>输入网址</strong>
        <textarea class="input mono" :value="source" @input="parse($event.target.value)" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="https://example.com/orders?tag=paid"/>
      </label>
      <label class="url-label">
        <strong>编码结果</strong>
        <textarea class="input mono output" :value="result.url || ''" spellcheck="false" readonly/>
      </label>
      <p v-if="result.error" class="dev-error" role="alert"><CircleAlert :size="17"/>{{result.error}}</p>
      <template v-if="model">
        <div class="parts">
          <label>协议<select class="input" v-model="model.scheme"><option>https</option><option>http</option></select></label>
          <label class="host">主机<input class="input mono" maxlength="255" v-model="model.host" spellcheck="false" autocomplete="off"></label>
          <label>端口<input class="input mono" maxlength="5" inputmode="numeric" v-model="model.port" :placeholder="model.scheme==='http'?'80':'443'"></label>
          <label class="path">路径<input class="input mono" maxlength="16384" v-model="model.path" spellcheck="false" autocomplete="off"></label>
          <label>片段 #<input class="input mono" maxlength="16384" v-model="model.hash" spellcheck="false" autocomplete="off"></label>
        </div>
        <div class="pair-header">
          <h2>查询参数</h2><span class="muted">{{model.pairs.filter(pair=>pair.enabled).length}} / {{model.pairs.length}}</span>
          <div class="spacer"/>
          <label>空格编码
            <select class="input" v-model="model.plus">
              <option :value="true">+</option>
              <option :value="false">%20</option>
            </select>
          </label>
          <button class="btn" :disabled="model.pairs.length>=pairLimit" @click="add"><Plus :size="15"/>添加参数</button>
        </div>
        <p class="muted tip">输入解码后的名称、值和片段。同名参数保留顺序，取消勾选可临时排除该项。路径按编码形式编辑。</p>
        <div class="pair-list" ref="table">
          <div class="pair" v-for="(pair,i) in model.pairs" :key="pair.id" :class="{skipped:!pair.enabled}">
            <input type="checkbox" :aria-label="'启用参数 '+(i+1)" v-model="pair.enabled">
            <input class="input mono key" maxlength="16384" :aria-label="'参数名 '+(i+1)" v-model="pair.key" placeholder="名称" spellcheck="false" autocomplete="off">
            <input class="input mono value" maxlength="16384" :aria-label="'参数值 '+(i+1)" v-model="pair.value" placeholder="值" spellcheck="false" autocomplete="off">
            <button class="btn sm ghost equal" :class="{chosen:pair.equal}" :disabled="!!pair.value" :aria-pressed="pair.equal || !!pair.value" :aria-label="'空值保留等号 '+(i+1)" title="值为空时是否保留等号" @click="pair.equal=!pair.equal">=</button>
            <div class="operations">
              <button class="icon-btn" title="上移" :aria-label="'上移参数 '+(i+1)" :disabled="!i" @click="move(i,-1)"><ArrowUp :size="15"/></button>
              <button class="icon-btn" title="下移" :aria-label="'下移参数 '+(i+1)" :disabled="i===model.pairs.length-1" @click="move(i,1)"><ArrowDown :size="15"/></button>
              <button class="icon-btn" title="删除" :aria-label="'删除参数 '+(i+1)" @click="model.pairs.splice(i,1)"><Trash2 :size="15"/></button>
            </div>
          </div>
        </div>
        <p v-if="!model.pairs.length" class="dev-empty">暂无查询参数，可点击「添加参数」。</p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.url-body { padding:18px; overflow:auto; font-size:1rem; }
.url-label { display:grid; grid-template-columns:72px minmax(0,1fr); align-items:start; margin-bottom:12px; }
.url-label strong { margin-top:6px; font-weight:550; }
.url-label textarea { height:64px; min-height:40px; padding:8px 10px; resize:vertical; line-height:1.65; word-break:break-all; }
.output { color:var(--accent); background:var(--panel); }
.dev-error { margin:0 0 12px; }
.parts { border-block:1px solid var(--line); padding:16px 0; display:grid; grid-template-columns:105px 1fr 90px 1.7fr 1fr; gap:12px; }
.parts label { display:grid; gap:6px; min-width:0; color:var(--subtle); }
.parts .input { min-width:0; width:100%; color:var(--text); }
.pair-header,.pair-header label,.operations { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.pair-header { margin:18px 0 6px; }
.pair-header h2 { font-size:1.05rem; font-weight:600; }
.muted,.pair-header label { font-size:12px; }
.tip { margin-bottom:12px; line-height:1.8; }
.pair { display:grid; grid-template-columns:20px minmax(0,1fr) minmax(0,1.9fr) 28px 86px; align-items:center; gap:8px; border-top:1px solid var(--line); padding:8px 0; }
.pair .input { width:100%; }
.pair input[type=checkbox] { justify-self:center; }
.pair.skipped .input { text-decoration:line-through; color:var(--muted); }
.equal.chosen { color:var(--accent); background:var(--tint); }
.operations { gap:1px; flex-wrap:nowrap; }
@container (max-width:940px) {
  .parts { grid-template-columns:90px minmax(0,1fr) 84px; }
  .path { grid-column:span 2; }
}
@container (max-width:630px) {
  .url-body { padding:12px; }
  .url-label { grid-template-columns:minmax(0,1fr); gap:5px; }
  .url-label textarea { height:78px; }
  .parts { grid-template-columns:1fr 1fr; }
  .parts .host,.parts label:last-child { grid-column:span 2; }
  .parts label:nth-child(3) { grid-area:1/2; }
  .pair { grid-template-columns:18px minmax(0,1fr) 28px 86px; gap:6px; }
  .value { grid-area:2 / 2 / 3 / -1; }
}
</style>
