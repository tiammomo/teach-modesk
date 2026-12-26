<script setup>
import { computed, reactive } from 'vue'
import { Calculator } from '@lucide/vue'
const budget=reactive({layers:32,heads:8,dim:128,context:4096,batch:1,bytes:2})
const fields=[
  ['layers','注意力层数',[12,16,24,28,32,48,64,80]],
  ['heads','KV 头数',[1,4,8,16,32]],
  ['dim','每头维度',[32,48,64,80,96,128,256]],
  ['context','上下文长度',[512,1024,2048,4096,8192,16384,32768,65536]],
  ['batch','并发序列',[1,2,4,8,16,32]],
  ['bytes','每元素字节',[1,2,4]]
]
const bytes=computed(()=>Object.values(budget).reduce((size,n)=>size*n,2))
</script>

<template>
  <section class="lab-panel lab-fields">
    <div class="summary">
      <h2 class="lab-row"><Calculator :size="17"/>KV 缓存估算</h2>
      <strong>{{bytes>=2**30?(bytes/2**30).toFixed(2)+' GiB':(bytes/2**20).toFixed(2)+' MiB'}}</strong>
    </div>
    <div class="budget">
      <label v-for="[key,name,options] in fields" :key="key" class="lab-field">{{name}}
        <select v-model="budget[key]" :aria-label="name"><option v-for="value in options" :key="value" :value="value">{{value}}</option></select>
      </label>
    </div>
    <p class="lab-tip">按 K 和 V 两份数据计算，2 × 层数 × KV 头数 × 每头维度 × 上下文长度 × 并发序列 × 每元素字节。仅作独立估算，未计权重与工作区，不会分配显存。</p>
  </section>
</template>
<style scoped>
.summary{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px}
strong{font:600 19px var(--mono);color:var(--accent)}
.budget{display:grid;grid-template-columns:repeat(auto-fit,minmax(98px,1fr));gap:12px}
</style>
