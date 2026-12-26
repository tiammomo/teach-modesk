<script setup>
import { computed, ref, shallowRef } from 'vue'
import { ImagePlus, RotateCcw, ScanSearch, Check } from '@lucide/vue'
import { samples, cosine, fromFile } from './images.mjs'
const {lab}=defineProps({lab:{type:Object, required:true}})
const images=shallowRef(samples())
const query=ref(0)
const threshold=ref(.9)
const selected=computed(()=>images.value[query.value])
const local=shallowRef(null)
const upload=ref(null)
const loading=ref(false)
const message=ref('')
const candidates=computed(()=>images.value.map((v,index)=>({...v,index})).filter(x=>x.index!==query.value))
const ranked=computed(()=>candidates.value.map((img,i)=>({
  ...img, score:local.value?.scores[i] ?? cosine(selected.value.vector,img.vector)
})).sort((a,b)=>b.score-a.score))
const similar=computed(()=>ranked.value.filter(r=>r.score>=threshold.value).length)
function select(index){
  query.value=index
  local.value=null
  message.value=''
}
function reset(){
  images.value=samples()
  select(0)
}
async function loadImages(event){
  const files=Array.from(event.target.files)
  event.target.value=''
  if (!files.length) return
  if (files.length<2 || files.length>48) {
    message.value='请一次选择 2 到 48 张图片。'
    return
  }
  loading.value=true
  message.value=''
  try{
    const next=[]
    for(const file of files) next.push(await fromFile(file))
    images.value=next
    select(0)
  }catch(error){
    message.value=error.name==='Error'?error.message:'本批图片未能完整解码，已保留原图库。'
  }finally{
    loading.value=false
  }
}
async function verify(){
  const vectors=[selected.value.vector,...candidates.value.map(v=>v.vector)]
  local.value=await lab.run({action:'match',vectors})
}
</script>
<template>
  <section class="lab-panel imgs">
    <div class="lab-row heading">
      <h2>相似图片</h2>
      <input type="file" ref="upload" hidden multiple accept="image/png,image/jpeg,image/webp" @change="loadImages"/>
      <button class="lab-button" @click="upload.click()" :disabled="loading || lab.busy"><ImagePlus :size="15"/>{{loading?'正在读取…':'导入图片'}}</button>
      <button class="lab-button" @click="reset" :disabled="loading || lab.busy"><RotateCcw :size="14"/>示例</button>
    </div>
    <p v-if="message" role="alert">{{message}}</p>
    <p class="lab-tip">点选任意候选图作为新查询图。可一次导入 2–48 张图片替换图库，每张不超过 12 MiB。</p>
    <div class="gallery">
      <div class="reference">
        <span class="lab-tip">当前查询图</span>
        <img :src="selected.src" :alt="selected.name"/>
        <strong :title="selected.name">{{selected.name}}</strong>
        <div class="fingerprint" role="img" aria-label="512 维图像特征，暖色为负，冷色为正">
          <i v-for="(v,i) in selected.vector" :key="i" :style="{background:v>0?'#4588ed':'#eb9143',opacity:Math.min(1,.04+11*Math.abs(v))}"/>
        </div>
        <span class="lab-tip">512 维特征 · 蓝正橙负</span>
      </div>
      <div class="ranking">
        <label class="limit">
          <span>相似阈值 <b>{{threshold.toFixed(2)}}</b></span>
          <input aria-label="相似阈值" v-model.number="threshold" type="range" min="0" max="1" step=".01"/>
          <span>{{similar}} 张达标</span>
        </label>
        <div class="tiles">
          <button v-for="r in ranked" :key="r.index" :title="r.name" @click="select(r.index)" :disabled="lab.busy||loading">
            <img :src="r.src" :alt="r.name"/>
            <span>{{r.name}}</span>
            <code :class="{hit:r.score>=threshold}">{{r.score.toFixed(4)}} <Check v-if="r.score>=threshold" :size="14" aria-label="达标"/></code>
          </button>
        </div>
      </div>
    </div>
    <div class="lab-row foot">
      <button class="lab-button" @click="verify" :disabled="lab.busy||loading"><ScanSearch :size="16"/>用 {{lab.device.toUpperCase()}} 核对图片</button>
      <span class="lab-tip" aria-live="polite">
        {{local ? (local.device==='cuda'?'CUDA 与 CPU 最大差值 '+local.maxError.toExponential(2):'已用 CPU 计算相似度'):'当前排序由浏览器计算'}}
      </span>
    </div>
    <p class="lab-tip">比较 8 × 8 分区的颜色与纹理，适合寻找构图相近的重复图。核对时仅向本机提交数字特征。相似度可为负，无法判断商品语义。</p>
  </section>
</template>
<style scoped>
.imgs{container-type:inline-size}
.heading{margin-bottom:10px}.heading h2{margin-right:auto}
[role=alert]{font-size:13px;color:var(--red);margin-bottom:10px}
.gallery{display:grid;grid-template-columns:minmax(135px,24%) minmax(0,1fr);gap:24px;margin:18px 0}
.reference{align-self:start;display:grid;gap:8px;min-width:0;text-align:center;padding:14px 10px;background:var(--panel);border-radius:12px}
img{width:100%;aspect-ratio:1;border-radius:10px;display:block}
.reference img{max-width:185px;margin:auto}
strong,.tiles span{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.fingerprint{display:grid;grid-template-columns:repeat(32,1fr);gap:1px;aspect-ratio:2/1;max-width:170px;width:100%;margin:5px auto 0}
.limit{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:12px;padding:0 2px}
.limit b{font:600 13px var(--mono);color:var(--accent)}
.limit span:last-child{color:var(--green);font-weight:600}
.limit input{flex:1;min-width:64px;cursor:pointer}
.tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;margin-top:12px;max-height:410px;overflow:auto;padding:3px}
.tiles button{text-align:left;min-width:0;border-radius:10px;padding:3px;border:1px solid transparent}
.tiles button:hover{background:var(--panel);border-color:var(--accent)}
.tiles span{font-size:12px;margin:6px 2px 1px}
.tiles code{margin:0 2px;display:flex;align-items:center;gap:3px;font-size:12px;color:var(--muted)}
.tiles code.hit{color:var(--green);font-weight:600}
.foot{padding-top:14px;border-top:1px solid var(--line);margin-bottom:10px}
@container(max-width:610px){
 .gallery{grid-template-columns:minmax(0,1fr);gap:12px}
 .reference{grid-template-columns:92px minmax(0,1fr);text-align:left;gap:4px 12px;align-items:center}
 .reference img{grid-row:1/5}
 .fingerprint{margin:0;aspect-ratio:4/1}
 .tiles{grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
}
</style>
