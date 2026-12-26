<script setup>
import {onMounted, onUnmounted, ref, reactive, computed, watch} from 'vue'
import {ArrowLeftRight, Download, Pipette, Play, RotateCcw, Upload, Images} from '@lucide/vue'
import GlyphReader from '../teach-traindesk/GlyphReader.vue'
import {train2x} from './super-resolution.mjs'
import Lab from '../accelerator/Lab.vue'
import {useLab} from '../accelerator/lab.js'
import {camera, swatches} from './sample.mjs'
import {createFilter,makeCanvas,fit,colorFromHex,histogram} from './filter.mjs'

const lab=useLab('vision')
const defaults=()=>({denoise:68,remove:false,key:swatches[0][0],tolerance:62,scale:1})
const params=reactive(defaults())
const source=ref(), result=ref(), fileInput=ref()
const split=ref(50), selected=ref(0), items=ref([])
const busy=ref(false), action=ref(''), backend=ref('webgl'), webgl=ref(false)
const picking=ref(false), analysis=ref(null), downloads=ref([]), dirty=ref(false)
const item=computed(()=>items.value[selected.value])
const temporary=makeCanvas(1,1)
let filter,completed=false,stopped=false
const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))

function revoke() {
  downloads.value.forEach(file=>URL.revokeObjectURL(file.url))
  downloads.value=[]
}
function updateParams() {
  revoke()
  dirty.value=true
}
watch([params,backend],updateParams,{flush:'sync'})
function setSource(entries) {
  revoke()
  items.value=entries
  selected.value=0
  picking.value=false
  split.value=50
  analysis.value=null
  dirty.value=true
}
function demo() {
  if(busy.value)return
  const photo=makeCanvas(864,510,true)
  camera(photo,{noise:true})
  Object.assign(params,defaults())
  setSource([{name:'相机示例.png',photo,demo:true}])
  render()
}

async function readFiles(e) {
  const files=[...e.target.files]
  e.target.value=''
  if(!files.length || busy.value) return
  busy.value=true
  action.value='读取图片'
  lab.error=''
  try {
    if(files.length>6)throw Error('每批最多导入 6 张图片。')
    const entries=[]
    for(const file of files) {
      if(file.size>20*1024**2 || !/^image\/(png|jpeg|webp)$/.test(file.type))throw Error('请选择单张不超过 20 MiB 的 PNG、JPEG 或 WebP。')
      const bitmap=await createImageBitmap(file).catch(()=>{ throw Error('图片解码失败，请检查文件。') })
      try {
        const [w,h]=fit(bitmap.width,bitmap.height,2048)
        const photo=makeCanvas(w,h,true)
        photo.getContext('2d').drawImage(bitmap,0,0,w,h)
        entries.push({name:file.name,photo,resized:w!==bitmap.width||h!==bitmap.height})
      } finally { bitmap.close() }
    }
    if(stopped)return
    setSource(entries)
    params.remove=false
    params.scale=1
    params.denoise=40
  } catch(e){lab.error=e.message;return}
  finally {busy.value=false}
  render()
}
function calculate(entry,output) {
  const photo=entry.photo
  const start=performance.now()
  let engine=filter.render(photo,temporary,{
    denoise:params.denoise,
    key:params.remove?colorFromHex(params.key):null,
    tolerance:params.tolerance
  },backend.value)
  const ctx=output.getContext('2d',{willReadFrequently:true})
  let training
  if(params.scale==='learn'){
    const input=temporary.getContext('2d').getImageData(0,0,photo.width,photo.height)
    const began=performance.now()
    const model=train2x(input.data,photo.width,photo.height)
    training={samples:model.samples,ms:performance.now()-began}
    engine=filter.render(temporary,output,model,backend.value)
  } else {
    output.width=photo.width*params.scale
    output.height=photo.height*params.scale
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(temporary,0,0,output.width,output.height)
  }
  if(!filter.available){webgl.value=false;backend.value='cpu'}
  const pixels=ctx.getImageData(0,0,output.width,output.height).data
  const elapsed=performance.now()-start
  const {bins,transparent}=histogram(pixels)
  const max=Math.max(...bins,1)
  return {
    engine, training, elapsed, width:output.width, height:output.height,
    bars:[...bins].map(v=>v?Math.max(2,v/max*100):0), coverage:transparent/(pixels.length/4)
  }
}
function showCurrent() {
  const photo=item.value.photo
  const canvas=source.value
  canvas.width=photo.width
  canvas.height=photo.height
  canvas.getContext('2d').drawImage(photo,0,0)
  analysis.value=calculate(item.value,result.value)
  dirty.value=false
}
async function render(index=selected.value) {
  if(busy.value || !items.value.length)return
  busy.value=true
  picking.value=false
  action.value='正在处理'
  lab.error=''
  try {
    await tick()
    if(stopped)return
    selected.value=index
    showCurrent()
  } catch (e){lab.error=e.message;dirty.value=true}
  finally {busy.value=false}
}
function checkSplit(){
  if(!completed && !dirty.value && !busy.value && item.value?.demo && params.remove &&
    analysis.value?.coverage>.2 && analysis.value.coverage<.85 && split.value<=30) {
    completed=true
    lab.finish()
  }
}
function sample(event){
  if(!picking.value || busy.value)return
  const {left,top,width,height}=event.currentTarget.getBoundingClientRect()
  const photo=item.value.photo
  const x=Math.max(0,Math.min(photo.width-1,Math.floor((event.clientX-left)*photo.width/width)))
  const y=Math.max(0,Math.min(photo.height-1,Math.floor((event.clientY-top)*photo.height/height)))
  const rgb=photo.getContext('2d').getImageData(x,y,1,1).data
  params.key='#'+[...rgb.slice(0,3)].map(c=>c.toString(16).padStart(2,'0')).join('')
  picking.value=false
}
const encode=canvas=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法生成 PNG。')),'image/png'))
async function save(all=false) {
  if(busy.value || !item.value)return
  busy.value=true
  lab.error=''
  action.value='生成 PNG'
  revoke()
  try {
    const entries=all?items.value:[item.value]
    const buffer=makeCanvas(1,1,true)
    if(dirty.value)showCurrent()
    for(const [index,entry] of entries.entries()){
      action.value='导出 '+(index+1)+' / '+entries.length
      await tick()
      if(stopped)return
      if(entry!==item.value)calculate(entry,buffer)
      const blob=await encode(entry===item.value?result.value:buffer)
      if(stopped)return
      const name=entry.name.replace(/\.[^.]+$/,'')+'-处理.png'
      const url=URL.createObjectURL(blob)
      downloads.value.push({name,url})
      if(!all){
        const link=document.createElement('a')
        link.href=url
        link.download=name
        link.click()
      }
    }
  } catch(e){lab.error=e.message}
  finally {busy.value=false}
}

onMounted(()=>{
  filter=createFilter()
  webgl.value=filter.available
  if(!webgl.value)backend.value='cpu'
  demo()
})
onUnmounted(()=>{stopped=true;filter?.dispose();revoke()})
</script>

<template>
  <Lab :lab="lab" title="图像处理" subtitle="逐像素对比保边降噪和色键分离的效果。图片仅在此浏览器中处理。" browser>
    <div class="lab-grid">
      <section class="lab-panel lab-fields">
        <div class="lab-row">
          <button class="lab-button" :disabled="busy" @click="fileInput.click()"><Upload :size="15"/>导入图片</button>
          <button class="lab-button" :disabled="busy" @click="demo"><RotateCcw :size="15"/>重置示例</button>
          <input hidden ref="fileInput" type="file" multiple accept="image/png,image/jpeg,image/webp" @change="readFiles" aria-label="选择图片"/>
        </div>
        <p class="lab-tip">单张 ≤ 20 MiB，最多 6 张。长边超出 2048 像素时按比例缩小。</p>
        <fieldset class="lab-fields" :disabled="busy">
          <label class="lab-field">处理引擎
            <select v-model="backend">
              <option value="webgl" :disabled="!webgl">WebGL 2 {{webgl?'· 片元着色器':'不可用'}}</option>
              <option value="cpu">CPU · JavaScript</option>
            </select>
          </label>
          <label class="slider"><span>保边降噪</span><b>{{params.denoise}}%</b>
            <input v-model.number="params.denoise" type="range" min="0" max="100" aria-label="保边降噪"/>
          </label>
          <label class="toggle"><input type="checkbox" v-model="params.remove" @change="picking=false"/>去除底色</label>
          <template v-if="params.remove">
            <div class="key">
              <input aria-label="底色" type="color" v-model="params.key"/>
              <code>{{params.key}}</code>
              <button class="lab-button" :aria-pressed="picking" @click="picking=!picking"><Pipette :size="14"/>{{picking?'取消':'取色'}}</button>
            </div>
            <label class="slider"><span>颜色容差</span><b>{{params.tolerance}}</b>
              <input v-model.number="params.tolerance" type="range" min="0" max="220" aria-label="颜色容差"/>
            </label>
          </template>
          <label class="lab-field">输出倍率
            <select v-model="params.scale">
              <option :value="1">1× 保持尺寸</option><option :value="2">2× 高质量插值</option>
              <option value="learn">2× 单图学习超分辨率</option>
            </select>
          </label>
          <p class="lab-tip" v-if="params.scale==='learn'">CPU 用本图的降采样样本训练 4 个子像素预测器，选定引擎执行放大。重复纹理越少，结果越不稳定，可能出现振铃。</p>
        </fieldset>
        <button class="lab-button primary" :disabled="busy" @click="render()"><Play :size="15"/>{{busy?action:'处理图像'}}</button>
        <p class="lab-tip" v-if="dirty&&!busy" role="status">参数已更改，处理后更新右侧结果。</p>
        <p class="lab-tip" v-else>WebGL 由浏览器选择硬件或软件实现。计时包含帧处理、缩放和像素读回。</p>
      </section>
      <section class="lab-panel preview">
        <div class="files" v-if="items.length>1">
          <button v-for="(file,i) in items" :key="i" class="lab-button" :aria-pressed="selected===i" @click="render(i)" :disabled="busy">{{i+1}} · {{file.name}}</button>
        </div>
        <div class="bar">
          <strong :title="item?.name">{{item?.name}}</strong>
          <span class="lab-tip" v-if="item">{{item.photo.width}} × {{item.photo.height}}{{item.resized?' · 已缩小':''}}</span>
          <div class="lab-row">
            <button class="lab-button" :disabled="busy||!analysis||dirty" @click="save()"><Download :size="15"/>导出 PNG</button>
            <button class="lab-button" v-if="items.length>1" :disabled="busy" @click="save(true)"><Images :size="15"/>批量处理</button>
          </div>
        </div>
        <div class="stage">
          <div class="picture" :class="{picking}" :style="{'--split':(picking?100:split)+'%'}" @click="sample">
            <canvas ref="result" aria-label="输出图像"/>
            <canvas ref="source" class="original" aria-label="原始图像"/>
            <template v-if="!picking">
              <span v-if="split>=16" class="tag before">原图</span>
              <span v-if="split<=84" class="tag after">结果</span>
              <i class="divider"><ArrowLeftRight :size="17"/></i>
              <input class="wipe" aria-label="原图占比" type="range" min="0" max="100" v-model.number="split" @change="checkSplit"/>
            </template>
            <span v-else class="tag before">在原图上点选底色</span>
          </div>
        </div>
        <div class="bar modes">
          <div class="lab-row">
            <button v-for="[value,text] in [[100,'原图'],[50,'对比'],[0,'结果']]" :key="value" class="lab-button" :aria-pressed="split===value" @click="split=value;checkSplit()">{{text}}</button>
          </div>
          <p class="lab-tip">拖动分隔线 · 结果 {{100-split}}%</p>
        </div>
        <div class="insight" v-if="analysis">
          <div>输出像素<b>{{analysis.width}} × {{analysis.height}}</b></div>
          <div>{{analysis.training?'总耗时':analysis.engine+' 耗时'}}<b>{{analysis.elapsed.toFixed(1)}} ms</b></div>
          <div>完全透明<b>{{(analysis.coverage*100).toFixed(1)}}%</b></div>
          <div>亮度分布<span class="chart"><i v-for="(v,i) in analysis.bars" :key="i" :style="{height:v+'%'}"/></span></div>
        </div>
        <p class="lab-tip" v-if="analysis?.training">单图回归 · {{analysis.training.samples}} 个训练块 · CPU 训练 {{analysis.training.ms.toFixed(1)}} ms · {{analysis.engine}} 推理 · 32 个权重</p>
        <div class="files" v-if="downloads.length" aria-label="下载处理结果">
          <a v-for="file in downloads" :key="file.url" :href="file.url" :download="file.name" class="lab-button"><Download :size="14"/>{{file.name}}</a>
        </div>
      </section>
    </div>
    <div class="classifier"><GlyphReader :source="item?.photo"/></div>
  </Lab>
</template>
<style scoped>
.classifier{margin-top:18px}
fieldset{margin:0;padding:0;border:0;min-width:0}
.lab-grid{align-items:start}.preview{display:grid;gap:14px;min-width:0;container-type:inline-size}
.slider,.toggle,.key,.bar,.files{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.slider{justify-content:space-between}.slider b,.key code{font:500 13px var(--mono);color:var(--accent)}
.slider input{width:100%;accent-color:var(--accent)}.toggle input{width:16px;height:16px;margin:0;accent-color:var(--accent)}
.key input{width:36px;height:30px;cursor:pointer}.key .lab-button,.bar .lab-row{margin-left:auto}
.bar strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.files>*{max-width:100%;overflow-wrap:anywhere;white-space:normal}
[aria-pressed=true]{background:var(--tint);border-color:var(--accent);color:var(--accent)}
.stage{background:var(--panel);border:1px solid var(--line);border-radius:10px;overflow:hidden;text-align:center}
.picture{position:relative;max-width:100%;display:inline-block;vertical-align:middle;text-align:left;background:repeating-conic-gradient(#d3d6de 0 25%,#f9f9fb 0 50%) 0 0 / 22px 22px}
canvas{display:block;max-width:100%;max-height:52vh;object-fit:contain}
.original,.wipe{position:absolute;inset:0;width:100%;height:100%;margin:0}.original{clip-path:inset(0 calc(100% - var(--split)) 0 0)}
.wipe{opacity:0;cursor:ew-resize;touch-action:pan-y}.picture:focus-within{outline:3px solid var(--accent);outline-offset:-3px}
.picking{cursor:crosshair}
.tag{position:absolute;top:12px;background:#151e2bd9;color:white;border-radius:5px;font-size:12px;padding:4px 9px;pointer-events:none}
.before{left:12px}.after{right:12px}
.divider{position:absolute;left:var(--split);top:0;height:100%;width:2px;background:#fff;box-shadow:0 0 8px #0005;pointer-events:none}
.divider svg{position:absolute;top:50%;transform:translate(-50%,-50%);background:white;border-radius:50%;box-sizing:content-box;padding:7px;color:#171c28;box-shadow:0 2px 9px #0003}
.modes{justify-content:space-between}.modes .lab-row{margin-left:0}
.insight{border-top:1px solid var(--line);padding-top:13px;display:grid;gap:14px;grid-template-columns:repeat(4,1fr);font-size:12px;color:var(--muted)}
.insight b{display:block;margin-top:5px;color:var(--text);font:600 14px var(--mono)}
.chart{height:22px;display:flex;gap:1px;align-items:end}.chart i{flex:1;background:var(--accent)}
@container (max-width:540px){.insight{grid-template-columns:repeat(2,1fr)}.bar .lab-row{margin-left:0}.bar strong{flex:1 0 100%}}
</style>
