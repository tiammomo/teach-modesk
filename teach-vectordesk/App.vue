<script setup>
import { computed, nextTick, reactive, ref, shallowRef } from 'vue'
import { ChartNoAxesColumn, Database, Play, ChevronDown } from '@lucide/vue'
import Lab from '../accelerator/Lab.vue'
import { useLab } from '../accelerator/lab.js'
import Gallery from './Gallery.vue'

const lab = useLab('vector')
const form = reactive({rows:100000, batch:32, noise:.04, continuous:false})
const result = shallowRef(null)
const output = ref(null)
const interval = ref(1)
const history = ref([])
const current = computed(()=> result.value?.results.at(-1))
const wait = computed(()=> (current.value.batch-1)*interval.value)
const peak = computed(()=> Math.max(...result.value.results.flatMap(r=>[r.cpuQps,r.gpuQps || 0])))
const rows = computed(()=> result.value.results.flatMap(r=>[
  {device:'CPU', batch:r.batch, qps:r.cpuQps, ms:r.cpuMs},
  ...(r.gpuMs ? [{device:'CUDA', batch:r.batch, qps:r.gpuQps, ms:r.gpuMs}] : [])
]))
const fmt = n=>Math.round(n).toLocaleString('en-US')
const mib = bytes=>(bytes/1048576).toFixed(1)
const ms = v=>v.toFixed(3)
async function run(){
  const data = await lab.run({...form})
  if (!data) return
  result.value=data
  const last=data.results.at(-1)
  history.value.unshift({rows:data.rows, device:data.device, batch:data.batch, noise:data.noise, hits:data.hits,
    qps:last.gpuQps||last.cpuQps, ms:last.gpuMs||last.cpuMs})
  if (history.value.length>6) history.value.pop()
  await nextTick()
  if(output.value?.getBoundingClientRect().top > window.innerHeight / 2){
    output.value.scrollIntoView({block:'start'})
  }
  if(data.batch>1 && history.value.some(r=>r.rows===data.rows && r.batch===data.batch && r.noise!==data.noise)) {
    lab.finish()
  }
}
</script>

<template>
  <Lab :lab="lab" title="商品相似检索" subtitle="从图片查重到百万级向量库，比较单条查询与批量检索的速度和首位命中率。">
    <div class="lab-grid">
      <section class="lab-panel">
        <h2><Database :size="17"/> 全库检索实验</h2>
        <form class="lab-fields" @submit.prevent="run">
          <label class="lab-field">向量库容量
            <select v-model.number="form.rows">
              <option v-for="n in [10000,100000,1000000]" :key="n" :value="n">{{n/10000}} 万条</option>
            </select>
          </label>
          <label class="lab-field">每批查询数
            <select v-model.number="form.batch"><option v-for="n in [1,8,16,32]" :key="n" :value="n">{{n}} 条</option></select>
          </label>
          <label class="lab-field"><span>噪声标准差 <output>{{form.noise.toFixed(2)}}</output></span>
            <input type="range" min="0" max=".4" step=".01" v-model.number="form.noise"/>
          </label>
          <p class="lab-tip">抽取源商品，给每个向量分量加入高斯噪声，归一化后按余弦相似度找回排名第一的商品。</p>
          <div class="size">
            <span>数据类型 <code>FP32 × 512</code></span>
            <span>向量库大小 <code>{{mib(form.rows*2048)}} MiB</code></span>
            <span>单批相似度矩阵 <code>{{mib(form.rows*form.batch*4)}} MiB</code></span>
          </div>
          <label class="lab-row continuous"><input type="checkbox" v-model="form.continuous"/> 连续检索 4 秒</label>
          <button class="lab-button primary" :disabled="lab.busy"><Play :size="15"/>运行检索</button>
          <p class="lab-tip">计时使用固定种子的合成向量，与「相似图片」的用户图库分开。{{lab.device==='cuda'?'CUDA 模式同时测量 CPU 基线。':''}}</p>
          <p v-if="form.rows===1000000" class="lab-tip caution">百万库需要约 2.1 GiB 工作内存，CUDA 还需相近大小的可用显存。生成向量可能需十几秒。</p>
        </form>
      </section>
      <div class="views">
        <section class="lab-panel results" v-if="result" ref="output">
          <div class="lab-row title">
            <h2><ChartNoAxesColumn :size="18"/> 检索结果</h2>
            <span class="lab-tip">{{result.rows/10000}} 万条 · 批量 {{result.batch}} · 噪声 {{result.noise.toFixed(2)}}</span>
          </div>
          <div class="metrics" role="status">
            <div>源商品命中<b>{{result.hits}} / {{result.batch}}</b></div>
            <div>{{result.device.toUpperCase()}} 吞吐量<b>{{fmt(current.gpuQps || current.cpuQps)}} <small>条/秒</small></b></div>
            <div v-if="current.gpuMs">CPU / CUDA 一致数<b>{{current.agree}} / {{current.batch}}</b></div>
            <div v-if="current.gpuMs">加速比<b>{{current.speedup.toFixed(2)}}×</b></div>
          </div>
          <div class="bars">
            <div class="line legend"><span>查询批量</span><span>吞吐量（条/秒）</span><span>每批耗时</span></div>
            <div v-for="row in rows" :key="row.device + row.batch" class="line">
              <span>{{row.device}} × {{row.batch}}</span>
              <div class="bar">
                <i :class="{gpu:row.device==='CUDA'}" :style="{width:(100*row.qps/peak)+'%'}"/>
                <code>{{fmt(row.qps)}}</code>
              </div>
              <code>{{ms(row.ms)}} ms</code>
            </div>
          </div>
          <p class="lab-tip" v-if="current.gpuMs">向量库上传 {{ms(result.uploadMs)}} ms，CUDA 缓冲区 {{mib(result.allocatedBytes)}} MiB。每批耗时包含查询上传与索引取回，未计入建库和库上传。</p>
          <p class="lab-tip">预热 1 次，测 {{result.repeats}} 次取中位数。吞吐量由每批条数除以中位耗时折算。</p>
          <div class="load" v-if="result.continuous">
            <div class="lab-row"><strong>{{result.device.toUpperCase()}} 连续检索</strong>
              <b>{{fmt(result.continuous.qps)}} 条/秒</b>
            </div>
            <p>实测 {{result.continuous.seconds.toFixed(3)}} 秒，完成 {{fmt(result.continuous.iterations)}} 批，共 {{fmt(result.continuous.queries)}} 条查询。</p>
          </div>
          <div v-if="current.batch>1" class="estimate">
            <label class="lab-field"><span>相邻请求到达间隔 <output>{{interval.toFixed(1)}} ms</output></span>
              <input type="range" min=".1" max="5" step=".1" v-model.number="interval"/>
            </label>
            <p>平均等候凑批 <b>{{(wait/2).toFixed(2)}} ms</b>，第一条请求约在 <b>{{(wait+(current.gpuMs||current.cpuMs)).toFixed(2)}} ms</b> 后返回。</p>
            <p class="lab-tip">按等间隔到达、凑满立即执行估算，忽略其他排队和网络时间。</p>
          </div>
          <details>
            <summary>检索明细 · Top 1 <ChevronDown :size="15"/></summary>
            <div class="table"><table>
              <thead><tr><th>查询</th><th>源商品</th><th>CPU 首位</th><th v-if="current.gpuMs">CUDA 首位</th><th>余弦相似度</th></tr></thead>
              <tbody><tr v-for="(id,i) in result.source" :key="id">
                <td>{{i+1}}</td><td>#{{id}}</td><td :class="{miss:id!==current.cpuIds[i]}">#{{current.cpuIds[i]}}</td>
                <td v-if="current.gpuMs" :class="{miss:id!==current.gpuIds[i]}">#{{current.gpuIds[i]}}</td><td>{{result.similarity[i].toFixed(4)}}</td>
              </tr></tbody>
            </table></div>
            <p class="lab-tip">红色编号表示没有找回源商品。相似度使用本次设备选出的首位商品与查询向量重算。</p>
          </details>
        </section>
        <section class="lab-panel" v-if="history.length>1">
          <h2>最近运行</h2>
          <div class="table"><table>
            <thead><tr><th>设备</th><th>容量</th><th>噪声</th><th>命中 / 批量</th><th>耗时</th><th>吞吐量</th></tr></thead>
            <tbody><tr v-for="(r,i) in history" :key="i">
              <td>{{r.device.toUpperCase()}}</td><td>{{r.rows/10000}} 万</td><td>{{r.noise.toFixed(2)}}</td>
              <td>{{r.hits}} / {{r.batch}}</td><td>{{ms(r.ms)}} ms</td><td>{{fmt(r.qps)}} 条/秒</td>
            </tr></tbody>
          </table></div>
        </section>
        <Gallery :lab="lab"/>
      </div>
    </div>
  </Lab>
</template>

<style scoped>
h2{display:flex;align-items:center;gap:8px;margin-bottom:16px}
h2 svg{color:var(--accent)}
output{float:right;color:var(--accent);font:600 13px var(--mono)}
input[type=range]{cursor:pointer}
.size{background:var(--panel);display:grid;gap:9px;padding:13px;border-radius:9px;font-size:12px;color:var(--muted)}
.size span{display:flex;justify-content:space-between;gap:8px}
.size code{color:var(--text);font-weight:500}
.caution{color:var(--orange)}
.views{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
.results{container-type:inline-size}
.title{justify-content:space-between;margin-bottom:16px}
.title h2{margin-bottom:0}
.metrics{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));margin-bottom:18px}
.metrics div{color:var(--muted);font-size:12px}
.metrics b{display:block;color:var(--text);font-size:21px;font-weight:620;margin-top:3px;font-variant-numeric:tabular-nums}
.metrics small{font-size:12px;font-weight:500}
.bars{display:grid;gap:12px;padding:16px 0;margin-bottom:12px;border-block:1px solid var(--line)}
.line{display:grid;grid-template-columns:85px 1fr 100px;align-items:center;gap:10px;font-size:12px}
.line>:last-child{text-align:right}
.legend{color:var(--muted)}
.bar{position:relative;background:var(--panel);border-radius:6px;overflow:hidden;height:27px}
.bar i{display:block;height:100%;background:color-mix(in srgb,var(--accent) 21%,transparent);border-right:3px solid var(--accent)}
.bar .gpu{background:color-mix(in srgb,var(--green) 21%,transparent);border-color:var(--green)}
.bar code{position:absolute;inset:0;padding:4px 8px;font-weight:500}
.continuous{font-size:13px;cursor:pointer}
.load{border-left:3px solid var(--green);background:color-mix(in srgb,var(--green) 7%,var(--surface));border-radius:7px;padding:10px 14px;font-size:13px;margin-top:12px}
.load .lab-row{justify-content:space-between;margin-bottom:5px;color:var(--green)}
.load b{font:600 14px var(--mono)}
.estimate{padding:12px 14px;border-radius:9px;background:var(--panel);margin-top:12px;font-size:13px}
.estimate p{margin-top:6px}
.estimate b{color:var(--accent);font:600 13px var(--mono)}
summary{font-size:13px;color:var(--accent);display:flex;align-items:center;gap:6px;margin-top:13px}
details[open] summary svg{transform:rotate(180deg)}
.table{overflow:auto;max-height:315px;margin-top:8px}
table{border-collapse:collapse;width:100%;white-space:nowrap;font-size:12px;text-align:left}
td,th{border-bottom:1px solid var(--line);padding:9px 13px 9px 0}
th{font-weight:500;color:var(--muted);position:sticky;top:0;background:var(--surface)}
td{font-family:var(--mono)}.miss{color:var(--red)}
@container(max-width:440px){
 .line{grid-template-columns:72px 1fr 83px;gap:4px}
 .metrics b{font-size:18px}
}
</style>
