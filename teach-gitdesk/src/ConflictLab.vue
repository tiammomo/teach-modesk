<script setup>
import { computed, ref } from 'vue'
import { ArrowDown, Download, RotateCcw, CircleCheck } from '@lucide/vue'
import { download } from './history.mjs'

const { source } = defineProps({source:Object})
const file = body => 'export function billable(orders) {\n'+body+'\n}\n'
const a = "  return orders.filter(o => o.paidAt)"
const b = "  return orders.filter(o => o.status !== 'refunded')"
const variants = source ? [
  {label:'当前版本',name:'ours · 2',text:source.ours},
  {label:'合入版本',name:'theirs · 3',text:source.theirs}
] : [
  {label:'当前分支',name:'main',text:file(a)},
  {label:'合入分支',name:'fix/refund',text:file(b)}
]
const original = source ?
  '<<<<<<< ours\n'+source.ours+'\n=======\n'+source.theirs+'\n>>>>>>> theirs\n' :
  file('<<<<<<< HEAD\n'+a+'\n=======\n'+b+'\n>>>>>>> fix/refund')
const filename = source ? source.path.split('/').pop()+'.merged.txt' : 'billable.js'
const output = ref(original)
const blocked = computed(()=>!output.value.trim() || /^\s*(?:<{7}|={7}|>{7}|\|{7})/m.test(output.value))
</script>
<template>
  <section class="lab">
    <h2>{{source ? '编辑冲突副本' : '合并冲突练习'}}</h2>
    <p v-if="source"><code>{{source.path}}</code> · 对照索引中的双方完整文件。关闭窗口将丢弃草稿，请先导出。</p>
    <p v-else>练习文件 <code>billable.js</code> · 仅保留已支付且未退款的订单。选择一个版本，再编辑结果以同时满足两个条件。</p>
    <div class="versions">
      <div v-for="variant in variants" :key="variant.name">
        <header>{{variant.label}} <code>{{variant.name}}</code></header>
        <pre tabindex="0">{{variant.text}}</pre>
        <button class="btn sm" @click="output = variant.text"><ArrowDown :size="14"/>采用{{variant.label}}</button>
      </div>
    </div>
    <header>合并结果 <span class="spacer" /><button class="btn sm" @click="output = original"><RotateCcw :size="14"/>{{source?'重置副本':'重置练习'}}</button></header>
    <textarea class="mono" v-model="output" aria-label="合并结果" spellcheck="false" wrap="off"/>
    <footer>
      <span class="muted" v-if="blocked">请填写内容并清除冲突标记。</span>
      <span v-else><CircleCheck :size="14"/> 未检测到冲突标记，请自行验证逻辑。</span>
      <button class="btn primary" :disabled="blocked" @click="download(output,filename)"><Download :size="15"/>导出结果</button>
    </footer>
    <p>编辑在浏览器内完成。导出的文件由你自行检查和保存，工作区和暂存区都不会被修改。</p>
  </section>
</template>
<style scoped>
.lab {padding:24px;overflow:auto}
h2 {font-size:17px}
p {overflow-wrap:anywhere;margin:10px 0 20px;color:var(--muted)}
.versions {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,325px),1fr));gap:14px;margin-bottom:20px}
.versions div {padding:14px;border:1px solid var(--line);background:var(--panel);border-radius:9px;min-width:0}
pre {overflow:auto;max-height:28vh;padding:14px 0;font-size:12px}
header,footer,footer span {display:flex;align-items:center;gap:8px}
header {font-weight:600}
header code,footer span:not(.muted) {color:var(--green)}
footer {justify-content:space-between;flex-wrap:wrap}
textarea {height:236px;font-size:13px;line-height:1.65;border:1px solid var(--input-border);border-radius:8px;width:100%;padding:14px;margin:12px 0}
@media(max-width:600px){.lab{padding:14px}}
</style>
