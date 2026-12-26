<script setup>
import { ref, shallowRef } from 'vue'
import { Dices, RefreshCw } from '@lucide/vue'
import { presets, sampleTable } from './table-data.mjs'
import TableView from './TableView.vue'
const kind = ref('orders')
const count = ref(50)
const seed = ref(108)
const table = shallowRef(null)
const error = ref('')
const version = ref(0)
function generate(random=false) {
  try {
    if (random) seed.value = 1 + Math.floor(Math.random()*999999)
    table.value = sampleTable(kind.value,count.value,seed.value)
    version.value++
    error.value = ''
  } catch(e) { error.value = e.message; table.value = null }
}
generate()
</script>
<template>
  <section class="dev-tool" aria-label="模拟数据">
    <div class="dev-bar">
      <div class="dev-options" role="group" aria-label="数据模板">
        <button v-for="(name,id) in presets" :key="id" :aria-pressed="kind===id" @click="kind=id; generate()">{{name}}</button>
      </div>
      <label>条数<input class="input" type="number" min="1" max="1000" v-model.number="count" @input="table=null" @keydown.enter="generate()"></label>
      <label>种子<input class="input" type="number" min="1" max="999999" v-model.number="seed" @input="table=null" @keydown.enter="generate()"></label>
      <button class="btn primary" @click="generate()"><RefreshCw :size="14"/>生成数据</button>
      <button class="btn" @click="generate(true)"><Dices :size="14"/>随机种子</button>
    </div>
    <p class="note">虚构测试数据 · 使用相同模板、条数与种子可重复生成相同结果。最多生成 1000 条。</p>
    <TableView v-if="table" :table="table" :key="version"/>
    <div v-else-if="error" class="dev-error" role="alert">{{error}}</div>
    <p v-else class="dev-empty">按回车或点击「生成数据」查看新结果。</p>
  </section>
</template>
<style scoped>
.note {font-size:12px; color:var(--muted); background:var(--panel); padding:9px 16px; border-bottom:1px solid var(--line)}
</style>
