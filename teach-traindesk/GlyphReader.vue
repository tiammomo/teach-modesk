<script setup>
import {computed,ref,shallowRef} from 'vue'
import {Upload} from '@lucide/vue'
import {glyphs,templates,preview,toGrayscale,predict,readModel,fromCanvas} from './glyphs.js'

const props=defineProps({source:{type:Object,default:null}})
const file=ref(null),image=ref(null),model=shallowRef(null),busy=ref(false),error=ref('')
const selected=ref(0),input=shallowRef(templates[0]),invert=ref(false),filename=ref('')
const prediction=computed(()=>model.value&&input.value?predict(model.value.weights,input.value):null)
async function load(e,weights){
  const selectedFile=e.target.files[0]
  e.target.value=''
  if(!selectedFile || busy.value)return
  busy.value=true
  error.value=''
  try{
    if(weights) {
      model.value=null
      if(selectedFile.size>1024**2) throw Error('权重文件不能超过 1 MiB。')
      model.value=readModel(await selectedFile.text())
      filename.value=selectedFile.name
    } else {
      input.value=await toGrayscale(selectedFile,invert.value)
      selected.value=-1
    }
  }catch(err){
    error.value=err instanceof DOMException?'文件读取失败，请换一个文件。':err.message
  }finally{busy.value=false}
}
function select(i){
  selected.value=i
  input.value=templates[i]
  error.value=''
}
function useSource(){
  try{
    input.value=fromCanvas(props.source,invert.value)
    selected.value=-2
    error.value=''
  }catch{error.value='无法读取处理结果，请先处理图片。'}
}
</script>
<template>
  <section class="lab-panel lab-fields reader" aria-label="图形识别">
    <div class="lab-row">
      <h2>用 TrainDesk 权重识别图形</h2>
      <a href="/train/">前往训练 →</a>
    </div>
    <p class="lab-tip">导入 TrainDesk 导出的 JSON，在浏览器中识别四种图形。仅支持小型分类器，任意照片也会被分到其中一类。</p>
    <input ref="file" type="file" hidden aria-label="TrainDesk 权重文件" accept=".json,application/json" @change="load($event,true)">
    <input ref="image" type="file" hidden aria-label="待识别图形文件" accept="image/png,image/jpeg,image/webp" @change="load($event,false)">
    <div class="lab-row">
      <button type="button" class="lab-button primary" :disabled="busy" @click="file.click()"><Upload :size="14"/>导入权重</button>
      <span v-if="model" class="lab-tip">{{filename}} · {{model.width}} 个隐藏单元</span>
    </div>
    <p v-if="error" role="alert">{{error}}</p>
    <div v-if="model" class="sample">
      <canvas :ref="el=>preview(el,input)" width="12" height="12" aria-label="12 × 12 灰度图"/>
      <div class="lab-fields">
        <div class="lab-row">
          <button v-for="(g,i) in glyphs" :key="g" type="button" class="lab-button" :aria-pressed="selected===i" :disabled="busy" @click="select(i)">{{g}}</button>
        </div>
        <div class="lab-row">
          <button type="button" class="lab-button" :disabled="busy" @click="image.click()">选择识别图片</button>
          <button v-if="source" type="button" class="lab-button" :disabled="busy" @click="useSource">读取当前原图</button>
          <label class="lab-row"><input type="checkbox" :disabled="busy" v-model="invert">下次读取时反色</label>
        </div>
        <strong v-if="prediction" role="status">预测为{{prediction.label}} · {{(prediction.score*100).toFixed(1)}}%</strong>
      </div>
    </div>
  </section>
</template>
<style scoped>
.reader{container-type:inline-size}
.reader a{color:var(--accent);font-size:13px;margin-left:auto}
.reader [role=alert]{color:var(--red);font-size:13px}
.reader [aria-pressed=true]{color:var(--accent);background:var(--tint);border-color:var(--accent)}
.sample{display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.sample canvas{width:110px;height:110px;image-rendering:pixelated;border-radius:9px}
.sample div.lab-fields{flex:1 1 300px;gap:9px}
.sample strong{color:var(--accent)}
.sample label{font-size:13px;color:var(--muted)}
</style>
