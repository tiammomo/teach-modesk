<script setup>
import { computed, reactive, ref, shallowRef } from 'vue'
import { ChartNoAxesCombined, Download, ImagePlus, Network, Play, X } from '@lucide/vue'
import Lab from '../accelerator/Lab.vue'
import { useLab } from '../accelerator/lab.js'
import Plots from './plots.vue'
import { glyphs, templates, preview, toGrayscale, predict } from './glyphs.js'

const lab=useLab('train')
const form=reactive({method:'full',noise:0.28,samples:512,width:32,rate:0.01,batch:64,epochs:12,rank:4})
const fields=[
  ['samples','训练样本',[256,512,1024]], ['noise','噪声强度',[0.12,0.28,0.45,0.65]],
  ['width','隐藏单元',[16,32,64,128]], ['rate','学习率',[0.001,0.003,0.01,0.03]],
  ['batch','批大小',[32,64,128]], ['epochs','训练轮数',[4,8,12,24]]
]
const methods={full:'全量训练',lora:'LoRA 微调'}
const versions=shallowRef([]), current=shallowRef(null), filter=ref(null), custom=shallowRef([])
const label=ref(0), invert=ref(false), reading=ref(false), input=ref(null)
let revision=0, version=0
const live=computed(()=>lab.busy && lab.progress?.history?.length ? lab.progress : null)
const gpu=computed(()=>lab.status?.gpu)
const percent=x=>(x*100).toFixed(1)+'%'
const last=run=>run.history.at(-1)
const trainable=computed(()=>form.method==='full' ? 145*form.width+(form.width+1)*4 : (145+form.width)*form.rank)
const samples=computed(()=>current.value?.test.filter(x=>filter.value
  ? x.label===filter.value[0] && x.predicted===filter.value[1] : x.label!==x.predicted) || [])
const comparison=computed(()=>versions.value.find(x=>x.key===current.value?.key && x.config.method!==current.value.config.method))
const resultLabel=run=>run.config.method==='lora'?'LoRA · r'+run.config.rank:'全量'

async function train(){
  const values={...form}
  const {method,rank,...comparable}=values
  const key=JSON.stringify([revision,lab.device,comparable])
  const data=await lab.run({...values,extra:custom.value})
  if(!data) return
  const record={...data,key,version:++version}
  versions.value=[record,...versions.value].slice(0,8)
  choose(record)
  if(comparison.value) lab.finish()
}
function choose(record){
  current.value=record
  filter.value=null
}
function download(){
  const r=current.value
  const data=JSON.stringify({...r.checkpoint,glyphs,config:r.config,history:r.history,matrix:r.matrix})
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}))
  link.download='glyph-mlp-v'+r.version+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
async function importSamples(event) {
  const files=[...event.target.files]
  event.target.value=''
  if(!files.length) return
  reading.value=true
  lab.error=''
  const added=[]
  try{
    if(custom.value.length+files.length>64)throw Error('可添加的样本总数为 64 张。')
    for(const file of files) added.push({pixels:await toGrayscale(file,invert.value),label:label.value})
    custom.value=[...custom.value,...added]
    revision++
  }catch(e){
    lab.error=e instanceof DOMException?'图片无法解码，请更换文件。':e.message
  }finally{reading.value=false}
}
function remove(i){
  custom.value=custom.value.filter((_,j)=>j!==i)
  revision++
}
</script>

<template>
  <Lab :lab="lab" title="训练图形分类器" subtitle="让网络识别偏移、带噪声的图形。用同一份预训练权重比较全量更新与 LoRA。">
    <div class="lab-grid">
      <form class="lab-panel lab-fields" @submit.prevent="train">
        <h2>训练配置</h2>
        <fieldset :disabled="lab.busy || reading" class="lab-fields">
          <div class="method" role="group" aria-label="更新方式">
            <button v-for="(name,id) in methods" :key="id" type="button" :aria-pressed="form.method===id" @click="form.method=id">{{name}}</button>
          </div>
          <div class="options">
            <label v-for="[id,title,options] in fields" :key="id" class="lab-field">
              {{title}}
              <select v-model="form[id]" :aria-label="title"><option v-for="n in options" :key="n" :value="n">{{n}}</option></select>
            </label>
          </div>
          <label v-if="form.method==='lora'" class="lab-field">低秩矩阵的秩
            <select v-model="form.rank" aria-label="低秩矩阵的秩"><option v-for="n in [2,4,8]" :key="n" :value="n">{{n}}</option></select>
          </label>
          <p class="lab-tip">{{form.method==='full'?'更新两个全连接层和偏置。':'冻结原网络，只在第一层学习两个低秩矩阵。'}}本次更新 <b>{{trainable.toLocaleString()}}</b> 个参数。</p>
          <button type="submit" class="lab-button primary" :disabled="!lab.status?.ready"><Play :size="15"/>{{lab.busy?'训练中…':'开始训练'}}</button>
        </fieldset>
        <details>
          <summary>添加标注图片 · {{custom.length}} / 64</summary>
          <fieldset class="lab-fields extra" :disabled="lab.busy||reading">
            <label class="lab-field">所选图片的真实类别
              <select v-model="label" aria-label="所选图片的真实类别"><option v-for="(name,i) in glyphs" :key="name" :value="i">{{name}}</option></select>
            </label>
            <label class="lab-row"><input type="checkbox" v-model="invert"/>白底深色图形，反转颜色</label>
            <input ref="input" type="file" hidden multiple accept="image/png,image/jpeg,image/webp" @change="importSamples">
            <button type="button" class="lab-button" @click="input.click()"><ImagePlus :size="15"/>{{reading?'读取中…':'选择图片'}}</button>
            <p class="lab-tip">每张不超过 4 MiB。缩为 12 × 12 灰度图后加入本机训练集，测试集保持不变。</p>
            <div class="lab-row">
              <button v-for="(image,i) in custom" :key="i" class="sample" type="button" :aria-label="'移除样本 '+(i+1)" @click="remove(i)">
                <canvas :ref="el=>preview(el,image.pixels)" width="12" height="12"/>
                {{glyphs[image.label]}}<X :size="10"/>
              </button>
            </div>
          </fieldset>
        </details>
      </form>
      <div class="lab-fields main">
        <section v-if="lab.busy" class="lab-panel lab-fields">
          <div class="lab-row spread">
            <h2>训练进度</h2>
            <span v-if="lab.device==='cuda' && gpu?.used!=null && gpu?.total" class="lab-tip">整卡显存 {{gpu.used}} / {{gpu.total}} MiB</span>
          </div>
          <template v-if="live">
            <div class="lab-row spread" role="status">
              <b>第 {{live.history.length-1}} / {{live.epochs}} 轮</b>
              <span>训练损失 {{last(live).loss.toFixed(3)}}</span>
              <span>测试准确率 {{percent(last(live).accuracy)}}</span>
            </div>
            <progress aria-label="已完成轮数" :value="live.history.length-1" :max="live.epochs"/>
            <Plots :history="live.history" :epochs="live.epochs"/>
          </template>
          <p v-else role="status" class="lab-tip">等待预训练基线。短任务可能直接显示最终曲线。</p>
        </section>
        <section v-if="!current && !lab.busy" class="lab-panel lab-fields">
          <div class="lab-row spread"><h2>图形数据集</h2><span class="lab-tip">4 类 · 单通道 · 12 × 12 像素</span></div>
          <div class="shapes">
            <figure v-for="(pixels,i) in templates" :key="i">
              <canvas :ref="el=>preview(el,pixels)" width="12" height="12" :aria-label="glyphs[i]+'模板'"/>
              <figcaption>{{glyphs[i]}}</figcaption>
              <small>训练 {{form.samples/4 + custom.filter(x=>x.label===i).length}} · 测试 32</small>
            </figure>
          </div>
          <p class="lab-tip">上方是无噪声模板。基础模型先学习 256 张轻微偏移的图像，再适应带噪声的训练集。每次运行都用固定种子重新生成数据。</p>
        </section>
        <section v-if="!current && !lab.busy" class="lab-panel lab-fields">
          <h2 class="lab-row"><Network :size="18"/>网络结构</h2>
          <div class="net">
            <div v-for="(layer,i) in ['灰度输入','隐藏层 · tanh','输出 · softmax']" :key="layer">
              <div class="nodes" aria-hidden="true"><i v-for="n in [12,Math.log2(form.width),4][i]" :key="n"/></div>
              <b>{{[144,form.width,4][i]}}</b>{{layer}}
            </div>
          </div>
          <p class="lab-tip">运行后查看训练损失曲线、测试准确率和错分样本。CUDA 加速矩阵乘法，小规模训练的传输开销可能高于计算时间。</p>
        </section>
        <template v-if="current && !lab.busy">
          <section class="lab-panel lab-fields">
            <div class="lab-row spread">
              <h2 class="lab-row"><ChartNoAxesCombined :size="18"/>版本 {{current.version}} · {{resultLabel(current)}} · {{current.device.toUpperCase()}}</h2>
              <button class="lab-button" @click="download"><Download :size="15"/>导出权重</button>
            </div>
            <div class="stats" role="status">
              <div>训练损失<b>{{last(current).loss.toFixed(3)}}</b></div>
              <div>测试准确率<b>{{percent(last(current).accuracy)}}</b></div>
              <div>更新参数<b>{{current.trainable.toLocaleString()}}</b></div>
              <div>训练与评估<b>{{current.ms.toFixed(1)}} ms</b></div>
            </div>
            <Plots :history="current.history"/>
            <p class="lab-tip">第 0 轮是预训练基线。{{current.trainSize}} 张训练图，{{current.testSize}} 张测试图，隐藏层 {{current.config.width}} 单元，噪声 {{current.config.noise}}，学习率 {{current.config.rate}}，批大小 {{current.config.batch}}。</p>
          </section>
          <section class="lab-panel lab-fields">
            <div class="lab-row spread"><h2>版本对照</h2><span class="lab-tip">当前页最近 8 次 · 点击切换</span></div>
            <div class="history">
              <button v-for="v in versions" :key="v.version" :aria-pressed="current===v" @click="choose(v)">
                <b>V{{v.version}} · {{resultLabel(v)}}</b><span>{{v.device.toUpperCase()}} · {{v.config.epochs}} 轮</span>
                <span>{{v.trainable}} 参数</span><b>{{percent(last(v).accuracy)}}</b>
              </button>
            </div>
            <p v-if="comparison" class="lab-tip">配对版本 V{{comparison.version}} 的数据、设备和训练设置相同。当前版本与它的准确率相差 {{Math.abs(100*(last(current).accuracy-last(comparison).accuracy)).toFixed(2)}} 个百分点。</p>
            <p v-else class="lab-tip">保持数据、设备和其他设置不变，切换到{{current.config.method==='full'?' LoRA 微调':'全量训练'}}后再试一次。</p>
          </section>
          <section class="lab-panel inspect">
            <div>
              <h2>混淆矩阵</h2><p class="lab-tip">行是真实类别，列是模型预测。点击数字筛选。</p>
              <table>
                <thead><tr><th scope="col">实际</th><th v-for="name in glyphs" :key="name">{{name}}</th></tr></thead>
                <tbody>
                  <tr v-for="(row,i) in current.matrix" :key="i">
                    <th>{{glyphs[i]}}</th>
                    <td v-for="(n,j) in row" :key="j">
                      <button :disabled="!n" :aria-pressed="filter?.[0]===i && filter?.[1]===j" :aria-label="glyphs[i]+'预测为'+glyphs[j]+'共'+n+'张'" :style="{'--shade':i===j?'var(--green)':'var(--orange)','--amount':(6+n*0.8)+'%'}" @click="filter=[i,j]">{{n}}</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div>
              <div class="lab-row spread">
                <h2>{{filter?glyphs[filter[0]]+' → '+glyphs[filter[1]]:'错分样本'}} · {{samples.length}}</h2>
                <button v-if="filter" class="clear" @click="filter=null">查看全部错分</button>
              </div>
              <p class="lab-tip">真实 → 预测 · 模型对该预测的置信度</p>
              <div class="gallery" tabindex="0">
                <figure v-for="(s,i) in samples" :key="i">
                  <canvas :ref="el=>preview(el,s.pixels)" width="12" height="12"/>
                  <figcaption>{{glyphs[s.label]}} → {{glyphs[s.predicted]}}<br>{{percent(s.score)}}</figcaption>
                </figure>
                <p v-if="!samples.length" class="lab-tip">本次测试集没有错分。</p>
              </div>
            </div>
          </section>
          <section v-if="custom.length" class="lab-panel lab-fields">
            <h2>用选中权重识别当前补充样本</h2>
            <div class="gallery" tabindex="0">
              <figure v-for="(s,i) in custom" :key="i">
                <canvas :ref="el=>preview(el,s.pixels)" width="12" height="12"/>
                <figcaption>{{glyphs[s.label]}} → {{predict(current.checkpoint.weights,s.pixels).label}}</figcaption>
              </figure>
            </div>
          </section>
        </template>
      </div>
    </div>
  </Lab>
</template>

<style scoped>
progress{display:block;width:100%;height:8px;accent-color:var(--brand)}
fieldset{margin:0;padding:0;border:0}
.options,.method{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.method{background:var(--soft);padding:4px;border-radius:9px;gap:3px}
.method button{font-size:13px;font-weight:550;padding:7px 2px;border-radius:7px;color:var(--muted)}
.method [aria-pressed=true]{background:var(--surface);color:var(--accent);box-shadow:0 1px 5px #08234011}
.spread{justify-content:space-between}
details{border-top:1px solid var(--line);padding-top:14px;font-size:13px}
summary,.clear{color:var(--accent);font-size:13px}
.extra{margin-top:14px}
.shapes,.stats,.net,.inspect{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.main{container-type:inline-size}
.shapes figure,.stats div,.net>div{border-radius:11px;background:var(--panel);text-align:center;padding:20px 6px 14px}
canvas{width:56px;aspect-ratio:1;image-rendering:pixelated;border-radius:6px;display:block;margin:0 auto 5px}
.shapes canvas{width:min(100%,92px);margin-bottom:12px}
.shapes small,.stats div,.net>div{font-size:12px;color:var(--muted)}
.stats div{padding:12px 4px}
.stats b,.net b{display:block;color:var(--text);font:600 clamp(15px,2.8cqi,22px) var(--mono);margin-top:4px}
.net{grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;background:var(--tint);border-radius:12px;overflow:hidden}
.net>div{border-radius:0;background:transparent}
.net b{margin:10px auto 4px}
.nodes{display:flex;gap:4px;align-items:center;justify-content:center;height:24px}
.nodes i{width:9%;max-width:9px;aspect-ratio:1;border-radius:50%;background:var(--accent)}
.nodes i:nth-child(2n){opacity:.48}
.history{display:grid;gap:4px;font-size:13px}
.history button{display:grid;grid-template-columns:1.3fr 1fr 1fr .7fr;border-radius:7px;gap:4px;text-align:left;padding:10px;align-items:center;font-variant-numeric:tabular-nums}
.history button b:last-child{text-align:right}
.history button:hover,.history [aria-pressed=true]{color:var(--accent);background:var(--tint)}
.inspect{grid-template-columns:minmax(225px,.8fr) minmax(0,1fr);gap:22px}
table{width:100%;border-spacing:4px;table-layout:fixed;margin-top:8px}
th{font-size:12px;color:var(--muted);font-weight:500}
td button{font:500 13px var(--mono);padding:7px 0;width:100%;border-radius:6px;background:color-mix(in srgb,var(--shade) var(--amount),var(--surface))}
td [aria-pressed=true]{outline:2px solid var(--accent)}
.gallery{display:flex;flex-wrap:wrap;gap:13px;margin-top:14px;max-height:234px;overflow:auto}
.gallery figure,.sample{font-size:11px;text-align:center}
@container (max-width:570px){
  .shapes,.stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
  .shapes figure{padding:12px 6px}
  .shapes canvas{width:62px}
  .inspect{grid-template-columns:1fr}
  .history button{grid-template-columns:1fr 1fr;font-size:12px}
  .history button span:nth-child(2){text-align:right}
  .nodes{gap:1px}
}
</style>
