<script setup>
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { ArrowRight, Boxes, ChartNoAxesCombined, Play } from '@lucide/vue'
import Lab from '../accelerator/Lab.vue'
import { useLab } from '../accelerator/lab.js'
import Budget from './Budget.vue'

const lab=useLab('llm')
const models={orders:'微型 · 订单流转',service:'微型 · 服务排障',ollama:'本机 Ollama',gateway:'本机 OpenAI 兼容网关'}
const prompts={
  orders:['订单已支付，','订单已发货，','订单已取消，','库存不足，'],
  service:['通知发送失败，','请求耗时过长，','缓存已经过期，','消息出现积压，']
}
const form=reactive({model:'orders',prompt:prompts.orders[0],steps:24,bits:32,batch:1,cache:false,temperature:0})
const external=computed(()=>!Object.hasOwn(prompts,form.model))
const ack=ref(false), selected=shallowRef(null), history=shallowRef([]), pos=ref(0)
const token=computed(()=>selected.value?.trace?.[pos.value])
const pair=computed(()=>selected.value && history.value.find(v=>v.key===selected.value.key && v.config.cache!==selected.value.config.cache))
const context=computed(()=>[...selected.value.input,...selected.value.outputs[0]].slice(0,token.value.length))
const projected=computed(()=>{
  const n=[...form.prompt].length, steps=form.steps
  return form.batch*(form.cache?n+steps-1:n*steps+steps*(steps-1)/2)
})
const precision=n=>n===32?'FP32':'INT'+n
const kib=n=>(n/1024).toFixed(2)+' KiB'
const percent=n=>(n*100).toFixed(1)+'%'
let id=0
watch(()=>form.model,model=>{
  ack.value=false
  form.prompt=prompts[model]?.[0]||''
  selected.value=null
  lab.error=''
})
function choose(row){
  selected.value=row
  pos.value=0
}
async function infer(){
  if(!form.prompt.trim() || (external.value&&!ack.value)) return
  const {model,prompt,temperature,steps,cache,...other}=form
  const params={model,prompt,temperature,steps}
  const key=JSON.stringify([lab.device,params,other])
  const data=await lab.run(external.value?params:{...params,cache,...other})
  if(!data) return
  if(data.external){choose(data); return}
  const row={...data,key,id:++id}
  history.value=[row,...history.value].slice(0,8)
  choose(row)
  if(pair.value) lab.finish()
}
</script>

<template>
  <Lab :lab="lab" title="语言模型推理" subtitle="从一段输入开始，观察注意力、缓存和权重量化怎样影响逐字生成。">
    <div class="lab-grid">
      <form class="lab-panel lab-fields" @submit.prevent="infer">
        <h2>推理配置</h2>
        <fieldset :disabled="lab.busy" class="lab-fields">
          <label class="lab-field">模型
            <select v-model="form.model" aria-label="模型"><option v-for="(label,id) in models" :key="id" :value="id">{{label}}</option></select>
          </label>
          <label class="lab-field">
            {{external?'输入提示词':'续写开头'}}
            <textarea v-model="form.prompt" rows="3" required :maxlength="external?512:48" :placeholder="external?'输入要发给本机服务的内容':'试试下方示例'"/>
          </label>
          <div v-if="!external" class="lab-row examples">
            <button type="button" v-for="q in prompts[form.model]" :key="q" @click="form.prompt=q">{{q.slice(0,-1)}}</button>
          </div>
          <div class="options">
            <label class="lab-field">{{external?'生成上限':'生成词元数'}}
              <select v-model="form.steps" :aria-label="external?'生成上限':'生成词元数'"><option v-for="n in [8,16,24,32,64]" :key="n" :value="n">{{n}}</option></select>
            </label>
            <label class="lab-field">采样温度
              <select v-model="form.temperature" aria-label="采样温度"><option v-for="t in [0,0.5,1,1.5]" :key="t" :value="t">{{t||'0 · 贪心'}}</option></select>
            </label>
            <template v-if="!external">
              <label class="lab-field">权重量化
                <select v-model="form.bits" aria-label="权重量化"><option v-for="n in [32,8,4]" :key="n" :value="n">{{precision(n)}}</option></select>
              </label>
              <label class="lab-field">并行序列数
                <select v-model="form.batch" aria-label="并行序列数"><option v-for="n in [1,2,4,8]" :key="n" :value="n">{{n}}</option></select>
              </label>
            </template>
          </div>
          <template v-if="!external">
            <label class="toggle"><input type="checkbox" v-model="form.cache">启用 KV 缓存</label>
            <p class="lab-tip">模型将{{form.cache?'复用已有键值，只投影新加入的字符。':'在每一步重新投影完整前缀。'}}量化权重会先解包回 FP32 再参与计算。</p>
          </template>
          <template v-else>
            <p class="lab-tip">只向已配置的本机服务提交输入、生成上限和温度。实际设备和缓存由服务决定，顶部选择仅用于内置模型。</p>
            <label class="toggle"><input type="checkbox" v-model="ack">我已确认服务只走本机路由</label>
          </template>
          <button type="submit" class="lab-button primary" :disabled="!lab.status?.ready || !form.prompt.trim() || (external&&!ack)"><Play :size="15"/>{{lab.busy?'推理中…':'运行推理'}}</button>
        </fieldset>
      </form>
      <div class="lab-fields results">
        <template v-if="external">
          <section v-if="selected?.external" class="lab-panel lab-fields">
            <h2>{{selected.model}}</h2>
            <p class="response">{{selected.output}}</p>
            <p class="lab-tip">请求总耗时 {{selected.ms.toFixed(1)}} ms · {{selected.tokens==null?'服务未报告词元数':selected.tokens+' 个输出词元'}}<template v-if="selected.rate"> · {{selected.rate.toFixed(2)}} 词元/秒（含请求开销）</template></p>
          </section>
          <section class="lab-panel lab-fields">
            <h2>连接 {{models[form.model]}}</h2>
            <p v-if="form.model==='ollama'">在运行课堂前设置 <code>DESK_OLLAMA_MODEL</code> 为本机已安装的模型名。课堂只连接 <code>127.0.0.1:11434/api/generate</code>。</p>
            <p v-else>在运行课堂前设置 <code>DESK_LLM_GATEWAY_MODEL</code> 和 <code>DESK_LLM_GATEWAY_PORT</code>。如需要凭证，在服务端设置 <code>DESK_LLM_GATEWAY_KEY</code>。路径固定为 <code>/v1/chat/completions</code>。</p>
            <p class="lab-tip">只允许 IPv4 回环地址。服务本身可能转发请求，请限制上游并使用不含敏感信息的练习文本。切回微型模型即可离线完成练习。</p>
          </section>
        </template>
        <template v-else>
          <section v-if="!selected" class="lab-panel lab-fields">
            <div class="lab-row spread"><h2 class="lab-row"><Boxes :size="18"/>逐字预测</h2><span class="lab-tip">字符级 · 单头注意力 · 48 维</span></div>
            <div class="prompt">
              <span v-for="(c,i) in [...form.prompt]" :key="i">{{c}}</span>
              <ArrowRight :size="17"/><strong>?</strong>
            </div>
            <div class="estimate">
              <div>输入长度<b>{{[...form.prompt].length}} 字</b></div>
              <div>计划生成<b>{{form.batch*form.steps}} 词元</b></div>
              <div>预计 KV 投影<b>{{form.prompt.trim()?projected:'—'}} 词元</b></div>
            </div>
            <p class="lab-tip">这个微型模型从四句业务语料学习续写，每个字符对应一个词元。使用示例开头，运行后点击任意输出字符查看候选词和注意力分布。它只演示推理机制，无法回答通用问题。</p>
          </section>
          <section v-else class="lab-panel lab-fields">
            <div class="lab-row spread">
              <h2>生成结果 · #{{selected.id}}</h2>
              <span class="lab-tip">{{models[selected.config.model]}} · {{selected.device.toUpperCase()}} · {{precision(selected.config.bits)}} · KV {{selected.config.cache?'开':'关'}}</span>
            </div>
            <div class="estimate" role="status">
              <div>首词延迟<b>{{selected.firstMs.toFixed(2)}} ms</b></div>
              <div>总吞吐量<b>{{Math.round(selected.rate).toLocaleString()}} 词元/秒</b></div>
              <div>KV 投影<b>{{selected.projected}} 词元</b></div>
            </div>
            <div class="tokens">
              <span>{{selected.input}}</span>
              <button v-for="(item,i) in selected.trace" :key="i" :aria-label="'第 '+(i+1)+' 个输出词元 '+item.char" :aria-pressed="pos===i" @click="pos=i">{{item.char}}</button>
            </div>
            <p v-if="selected.unknown" class="lab-tip">{{selected.unknown}} 个字不在词表中，以 � 代替。可使用提供的示例开头重试。</p>
            <details v-if="selected.outputs.length>1">
              <summary>全部 {{selected.outputs.length}} 条并行输出</summary>
              <ol><li v-for="(value,i) in selected.outputs" :key="i">{{value}}</li></ol>
            </details>
            <div class="inspect">
              <div>
                <h3>第 {{pos+1}} 步 · 候选词概率</h3>
                <div class="bar" v-for="[word,p] in token.top" :key="word"><b>{{word}}</b><span><i :style="{width:percent(p)}"/></span>{{percent(p)}}</div>
              </div>
              <div>
                <h3>预测「{{token.char}}」时的注意力</h3>
                <div class="heatmap">
                  <span v-for="(v,i) in token.attention" :key="i" :style="{'--level':(6+v*85)+'%'}" :title="context[i]+' · '+percent(v)">{{context[i]}}</span>
                </div>
                <p class="lab-tip">颜色越深，注意力权重越高。仅展示第一条序列。</p>
              </div>
            </div>
            <div class="lab-tip">
              解码 {{selected.ms.toFixed(2)}} ms · KV 缓存 {{kib(selected.cacheBytes)}} · {{selected.weights.toLocaleString()}} 个权重，占 {{kib(selected.packedBytes)}} · 最大量化误差 {{selected.maxError.toFixed(4)}}<br>
              计时包括采样和记录注意力，不含模型拟合。缓存保存在主存中，CUDA 模式加速投影矩阵乘法。
            </div>
          </section>
          <section v-if="history.length" class="lab-panel lab-fields">
            <div class="lab-row spread">
              <h2 class="lab-row"><ChartNoAxesCombined :size="18"/>运行对照</h2>
              <span class="lab-tip">当前页最近 8 次 · 点击查看</span>
            </div>
            <div class="history">
              <button v-for="row in history" :key="row.id" :aria-pressed="selected===row" @click="choose(row)">
                <b>#{{row.id}} · {{precision(row.config.bits)}}</b><span>{{row.config.batch}} 路 · KV {{row.config.cache?'开':'关'}}</span>
                <span>{{row.projected}} 次投影</span><span>{{kib(row.packedBytes)}}</span><b>{{row.ms.toFixed(2)}} ms</b>
              </button>
            </div>
            <p v-if="selected && pair" class="lab-tip">与 #{{pair.id}} 对照，启用缓存后减少 {{Math.abs(selected.projected-pair.projected)}} 个词元的 KV 投影。两次续写{{selected.outputs.every((line,i)=>line===pair.outputs[i])?'完全一致。':'存在差异，请检查采样与浮点误差。'}}</p>
            <p v-else class="lab-tip">保持模型、设备、输入和其他参数相同，切换 KV 缓存再运行一次。上表容量指权重所占空间。</p>
          </section>
        </template>
        <Budget/>
      </div>
    </div>
  </Lab>
</template>

<style scoped>
fieldset{padding:0;margin:0;border:0}
.examples{gap:6px}
.examples button{color:var(--accent);background:var(--tint);border-radius:7px;font-size:12px;padding:4px 9px}
.options,.inspect{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.toggle{display:flex;gap:6px;align-items:center;font-size:13px;cursor:pointer}
.spread{justify-content:space-between}
.results{container-type:inline-size}
.prompt,.tokens,.heatmap{display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.prompt{padding:26px 12px;border-radius:12px;background:var(--tint);justify-content:center;color:var(--accent)}
.prompt span,.prompt strong{font-size:20px;display:grid;place-content:center;background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:9px;width:40px;height:50px}
.prompt strong{border:1px dashed var(--accent);background:transparent;color:var(--accent)}
.estimate{display:grid;grid-template-columns:repeat(auto-fit,minmax(122px,1fr));gap:10px}
.estimate div{padding:12px;font-size:12px;color:var(--muted);background:var(--panel);border-radius:10px}
.estimate b{display:block;font:600 clamp(14px,2.1cqi,20px) var(--mono);margin-top:6px;color:var(--text)}
.tokens{border-block:1px solid var(--line);padding:12px 0}
.tokens span{color:var(--muted)}
.tokens button,.heatmap span{display:grid;place-content:center;border-radius:6px;width:29px;height:32px;font-size:15px;background:var(--tint);color:var(--accent)}
.tokens button:hover{outline:1px solid var(--accent)}
.tokens button[aria-pressed=true]{background:var(--brand);color:white}
.inspect{gap:24px}
.inspect h3{margin-bottom:10px}
.heatmap{gap:3px;margin-bottom:6px}
.heatmap span{background:color-mix(in srgb,var(--accent) var(--level),var(--surface));color:var(--text);font-size:13px;width:24px;height:26px}
.bar{display:grid;grid-template-columns:22px 1fr 52px;gap:5px;text-align:right;align-items:center;font:12px var(--mono);padding:4px 0}
.bar b{text-align:left;font-size:14px}
.bar span,.bar i{display:block;height:8px;background:var(--soft);border-radius:8px}
.bar i{background:var(--accent)}
summary{font-size:13px;color:var(--accent)}
.response{white-space:pre-wrap}
.history{display:grid;gap:4px;font-size:13px}
.history button{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;align-items:center;text-align:left;padding:10px;border-radius:8px;font-variant-numeric:tabular-nums}
.history button:hover,.history [aria-pressed=true]{color:var(--accent);background:var(--tint)}
.history button b:last-child{text-align:right}
@container (max-width:610px){
  .inspect{grid-template-columns:1fr}
  .history button{grid-template-columns:repeat(2,minmax(0,1fr));font-size:12px}
  .history button b:last-child{text-align:left}
  .prompt span,.prompt strong{width:26px;height:32px;font-size:15px}
}
</style>
