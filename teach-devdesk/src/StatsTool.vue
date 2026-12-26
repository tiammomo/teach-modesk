<script setup>
import { computed,ref } from 'vue'
import { CircleAlert, Copy, Download, RotateCcw } from '@lucide/vue'
import SourcePanel from './SourcePanel.vue'
import { copyText,useInspection } from './inspection.js'
import { saveBlob } from './media.js'

const sample = `墨圆商店 · 发货说明
订单 MO20261208108 共 2 件商品，已从杭州发出。
订单金额 599 元，感谢您的支持。

Your order is on its way.
Track your order from the store page.`
const labels={
  characters:'总字符', nonSpace:'不含空白', chinese:'汉字', english:'英文单词',
  digits:'数字字符', bytes:'UTF-8 字节', lines:'总行数', nonEmpty:'非空行',
  blank:'空白行',unique:'去重后行数',codePoints:'Unicode 码点',units:'UTF-16 单元'
}
const source=ref(sample)
const {result,error,pending}=useInspection('stats',source)
const selected=ref('words')
const report=computed(()=>result.value ? Object.entries(labels).map(([key,label])=>label+'\t'+result.value.metrics[key]).join('\n'):'')
function download() {
  saveBlob(new Blob([JSON.stringify(result.value,null,2)],{type:'application/json;charset=utf-8'}),'devdesk-stats.json')
}
</script>
<template>
  <section class="dev-tool stats-tool" aria-label="文本统计">
    <div class="dev-bar">
      <div class="dev-options">
        <button :aria-pressed="selected==='words'" @click="selected='words'">英文词频</button>
        <button :aria-pressed="selected==='han'" @click="selected='han'">汉字频次</button>
      </div>
      <div class="spacer"/>
      <button class="btn ghost" @click="source=sample"><RotateCcw :size="15"/>示例</button>
      <button class="btn" :disabled="pending || !result" @click="download"><Download :size="15"/>下载 JSON</button>
      <button class="btn primary" :disabled="pending || !result" @click="copyText(report,'已复制统计结果')"><Copy :size="15"/>复制统计</button>
    </div>
    <div class="dev-grid">
      <SourcePanel v-model="source" format="txt"/>
      <section class="dev-pane" :aria-busy="pending">
        <div class="dev-title"><h2>字符与行数</h2><span class="spacer"/><span class="muted">{{pending?'统计中…':'换行按 LF 计算'}}</span></div>
        <div v-if="error" role="alert" class="dev-error"><CircleAlert :size="17"/>{{error}}</div>
        <div v-else-if="result" class="summary" tabindex="0" role="region" aria-label="文本统计明细">
          <dl>
            <div v-for="(label,key) in labels" :key="key">
              <dt>{{label}}</dt><dd :data-metric="key">{{result.metrics[key].toLocaleString('zh-CN')}}</dd>
            </div>
          </dl>
          <p class="muted">{{result.exact?'组合表情计为一个字符。':'当前浏览器按 Unicode 码点统计。'}}英文按连续英文字母计算，保留词中的撇号。</p>
          <h3>{{selected==='words'?'英文词频':'汉字频次'}}<small>前 8 项</small></h3>
          <div v-for="[term,count] in result[selected]" :key="term" class="frequency">
            <span class="truncate" :title="term">{{term}}</span>
            <div><i :style="{width:100*count/result[selected][0][1]+'%'}"/></div>
            <span>{{count}}</span>
          </div>
          <p v-if="!result[selected].length" class="muted">没有匹配的文字。</p>
        </div>
      </section>
    </div>
  </section>
</template>
<style scoped>
.summary { overflow:auto; padding:0 18px 18px; }
.summary:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
dl { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); margin:0 0 12px; }
dl div { padding:15px 2px 12px; border-bottom:1px solid var(--line); }
dt,.muted,small { font-size:12px; color:var(--muted); font-weight:400; }
dd { font-weight:590; font-size:1.45rem; margin:3px 0 0; font-variant-numeric:tabular-nums; }
dl div:first-child dd { color:var(--accent); }
h3 { display:flex; justify-content:space-between; align-items:center; gap:10px; font-size:1.05rem; margin:22px 0 10px; }
.frequency { display:grid; grid-template-columns:minmax(60px,22%) 1fr auto; gap:12px; align-items:center; height:31px; }
.frequency div,.frequency i { height:7px; background:var(--soft); border-radius:5px; }
.frequency i { display:block; background:var(--brand); }
.frequency span:last-child { font-variant-numeric:tabular-nums; color:var(--subtle); }
@container (max-width:710px) {
  .stats-tool .dev-grid:not(.uuid) { min-height:620px; grid-template-rows:minmax(215px,0.72fr) minmax(405px,1.28fr); }
  .summary { padding:0 12px 12px; }
  dd { font-size:1.15rem; }
  dl div { padding:9px 2px; }
}
</style>
