<script setup>
import {ref,shallowRef,computed,watch,onMounted,onBeforeUnmount} from 'vue'
import {Play,Pause,Download,Upload,RotateCcw,ChartColumn,Clapperboard,Camera,Subtitles} from '@lucide/vue'
import Lab from '../accelerator/Lab.vue'
import {useLab} from '../accelerator/lab.js'
import {createFilter,makeCanvas} from '../teach-visiondesk/filter.mjs'
import {measure,captionAt,parseCaptions,clipSrt,framesFor,videoSize} from './model.mjs'
import {demo,readVideo,burnCaptions} from './source.mjs'
import {asSrt,pcm16} from './speech.mjs'
import {encodeWebm} from './webm.mjs'

const lab=useLab('video')
const clip=shallowRef(demo)
const draft=ref('')
const input=ref(),srtInput=ref(),preview=ref()
const start=ref(0),end=ref(6),playhead=ref(0),fps=ref(24),resolution=ref(640)
const exposure=ref(0),saturation=ref(1),captions=ref(demo.captions),burn=ref(true)
const engine=ref('webgl'),webgl=ref(false),used=ref('')
const running=ref(false),busy=ref(''),progress=ref(0),threshold=ref(13)
const samples=ref([]),output=ref(null)
const size=computed(()=>videoSize(clip.value.width,clip.value.height,resolution.value))
const cues=computed(()=>{
  try { return {entries:parseCaptions(captions.value)} }
  catch (e){return {entries:[],error:e.message}}
})
const cuts=computed(()=>samples.value.filter(s=>s.delta>=threshold.value))
const encoderAvailable='VideoEncoder' in window
const trimValid=computed(()=>Number.isFinite(start.value)&&Number.isFinite(end.value)&&start.value>=0&&
  end.value<=clip.value.duration+.00001&&end.value-start.value>=.1&&end.value-start.value<=30)
const labels=computed(()=>trimValid.value?clipSrt(cues.value.entries,start.value,end.value):'')
const source=makeCanvas(640,360,true)
let filter,raf,paintId,controller,completed=false,disposed=false
const jumpController=new AbortController()
const format=t=>t.toFixed(2)+' s'
const loadFont=()=>document.fonts.load('600 20px "Noto Sans SC Variable"',captions.value).catch(()=>{})
watch(captions,async()=>{
  await loadFont()
  if(filter&&!disposed&&!busy.value&&!running.value)draw(playhead.value)
},{immediate:true})
function invalidate(){
  if(output.value)URL.revokeObjectURL(output.value.url)
  output.value=null
}
function draw(t) {
  const [w,h]=size.value
  if(source.width!==w||source.height!==h){source.width=w;source.height=h}
  clip.value.draw(source,t)
  used.value=filter.render(source,preview.value,{exposure:exposure.value,saturation:saturation.value},engine.value)
  if (!filter.available){webgl.value=false;engine.value='cpu'}
  if(burn.value)burnCaptions(preview.value,captionAt(cues.value.entries,t))
}
function pause(){
  cancelAnimationFrame(raf)
  running.value=false
  clip.value.el?.pause()
}
async function jump(t,verify=false) {
  if(busy.value||disposed)return
  pause()
  const id=paintId=Symbol()
  playhead.value=Math.max(0,Math.min(t,clip.value.duration))
  try {
    await clip.value.seek?.(playhead.value,jumpController.signal)
    if(disposed||paintId!==id)return
    draw(playhead.value)
    if(verify && !completed && clip.value===demo && (t===2||t===4)) {
      completed=true
      lab.finish()
    }
  } catch(e){if(id===paintId&&!disposed)lab.error=e.message}
}
async function play(){
  if(busy.value||running.value)return
  lab.error=''
  const id=paintId=Symbol()
  const file=clip.value.el
  const offset=playhead.value>=clip.value.duration-.01?0:playhead.value
  running.value=true
  try {
    if(file){
      await clip.value.seek(offset,jumpController.signal)
      if(disposed||id!==paintId||!running.value)return
      await file.play()
    }
    const began=performance.now()
    let last=-1
    function frame(now) {
      if(disposed||!running.value||id!==paintId)return
      const t=file?file.currentTime:offset+(now-began)/1000
      playhead.value=Math.max(0,Math.min(clip.value.duration,t))
      if(t-last>=1/fps.value || t>=clip.value.duration){
        draw(playhead.value)
        last=t
      }
      if(t>=clip.value.duration||file?.ended)pause()
      else raf=requestAnimationFrame(frame)
    }
    frame(began)
  } catch(e){if(id===paintId&&!disposed){pause();lab.error='播放失败，请检查视频解码支持。'}}
}
function load(entry){
  pause()
  paintId=null
  clip.value.release?.()
  invalidate()
  draft.value=''
  clip.value=entry
  captions.value=entry.captions
  burn.value=true
  playhead.value=0
  start.value=0
  end.value=Math.floor(Math.min(30,entry.duration)*1000)/1000
  exposure.value=0
  saturation.value=1
  fps.value=24
  resolution.value=640
  samples.value=[]
  threshold.value=13
  lab.error=''
  draw(0)
}
async function task(name,work){
  if(busy.value)return
  pause()
  paintId=null
  lab.error=''
  busy.value=name
  progress.value=0
  controller=new AbortController()
  try {await work(controller.signal)}
  catch(e){if(!controller.signal.aborted&&!disposed)lab.error=e.message}
  finally {
    busy.value=''
    if(!disposed)await jump(playhead.value)
  }
}
function open(event) {
  const file=event.target.files[0]
  event.target.value=''
  if(!file)return
  task('解码',async signal=>{
    const entry=await readVideo(file,signal)
    if(signal.aborted){entry.release();return}
    load(entry)
  })
}
async function openSrt(event){
  const file=event.target.files[0]
  event.target.value=''
  if(!file)return
  await task('读取字幕',async signal=>{
    if(file.size>65536)throw Error('SRT 文件不能超过 64 KiB。')
    const text=await file.text()
    signal.throwIfAborted()
    parseCaptions(text)
    captions.value=text
    burn.value=true
  })
}
function recognize(){
  task('转写',async signal=>{
    draft.value=''
    const info=await lab.refresh()
    signal.throwIfAborted()
    if(!info?.asr)throw Error('本机转写未启用。请配置 DESK_ASR_PORT 和 DESK_ASR_MODEL，或导入 SRT。')
    if(!info.ready)throw Error('请先执行 npm run setup:compute。')
    const file=clip.value.file
    if(!file || file.size>32*1024**2 || !trimValid.value) throw Error('请选择不超过 32 MiB 的有声视频和有效片段。')
    const audio=await new OfflineAudioContext(1,1,16000).decodeAudioData(await file.arrayBuffer())
      .catch(()=>{throw Error('浏览器无法读取此视频的音轨，请导入 SRT 字幕。')})
    signal.throwIfAborted()
    const pcm=pcm16(audio,start.value,end.value)
    progress.value=35
    signal.addEventListener('abort',()=>lab.cancel(),{once:true})
    const data=await lab.run({pcm})
    signal.throwIfAborted()
    if(data) draft.value=asSrt(data.entries,start.value)
  })
}
function analyze() {
  task('分析',async signal=>{
    const probe=makeCanvas(64,36,true)
    const ctx=probe.getContext('2d')
    const points=[]
    let previous
    for(let i=0;i<24;i++){
      signal.throwIfAborted()
      const t=i*clip.value.duration/24
      await clip.value.seek?.(t,signal)
      clip.value.draw(probe,t)
      const frame=ctx.getImageData(0,0,64,36).data
      points.push({time:t,...measure(frame,previous)})
      previous=frame
      progress.value=Math.round(100*(i+1)/24)
      await new Promise(resolve=>setTimeout(resolve,0))
    }
    signal.throwIfAborted()
    samples.value=points
  })
}
function transcode(){
  task('编码',async signal=>{
    invalidate()
    const frames=framesFor(start.value,end.value,fps.value)
    if(burn.value)await loadFont()
    signal.throwIfAborted()
    const began=performance.now()
    draw(playhead.value)
    const blob=await encodeWebm({
      canvas:preview.value, frames, fps:fps.value, duration:end.value-start.value, signal,
      render:async t=>{
        await clip.value.seek?.(t,signal)
        signal.throwIfAborted()
        playhead.value=t
        draw(t)
      },
      progress:i=>{progress.value=Math.round(100*i/frames.length)}
    })
    signal.throwIfAborted()
    output.value={bytes:blob.size,url:URL.createObjectURL(blob),frames:frames.length,ms:performance.now()-began}
  })
}
function save(blob,name) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
function still(){
  preview.value.toBlob(blob=>{
    if(blob)save(blob,'frame.png')
    else lab.error='当前帧无法导出。'
  })
}
function subtitle(){save(new Blob([labels.value],{type:'text/plain;charset=utf-8'}),'clip.srt')}
watch([start,end,fps,resolution,engine,exposure,saturation,captions,burn],()=>{
  invalidate()
  if(filter&&!busy.value&&!running.value)draw(playhead.value)
})
onMounted(()=>{
  filter=createFilter()
  webgl.value=filter.available
  if(!webgl.value)engine.value='cpu'
  draw(0)
})
onBeforeUnmount(()=>{
  disposed=true
  pause()
  controller?.abort()
  jumpController.abort()
  clip.value.release?.()
  filter?.dispose()
  invalidate()
})
</script>

<template>
  <Lab :lab="lab" title="视频分析" subtitle="从采样色差定位切镜，调整画面与字幕，再逐帧编码。画面在浏览器处理，可选用本机服务识别语音。" browser>
    <div class="lab-grid">
      <section class="lab-panel lab-fields">
        <fieldset :disabled="!!busy" class="lab-fields">
          <div class="lab-row">
            <button class="lab-button" @click="input.click()"><Upload :size="15"/>导入视频</button>
            <button class="lab-button" @click="load(demo)"><RotateCcw :size="15"/>示例短片</button>
            <input type="file" ref="input" hidden accept="video/*" aria-label="选择视频" @change="open"/>
          </div>
          <p class="lab-tip">本地视频 ≤ 200 MiB，最长 10 分钟。预览和导出均为无声画面。</p>
          <label class="lab-field">画面处理
            <select v-model="engine">
              <option value="webgl" :disabled="!webgl">WebGL 2 {{webgl?'· 片元着色器':'不可用'}}</option>
              <option value="cpu">CPU · JavaScript</option>
            </select>
          </label>
          <label class="slider">曝光<b>{{exposure.toFixed(1)}} EV</b>
            <input type="range" min="-1.5" max="1.5" step=".1" v-model.number="exposure" aria-label="曝光"/>
          </label>
          <label class="slider">饱和度<b>{{Math.round(saturation*100)}}%</b>
            <input type="range" min="0" max="2" step=".05" v-model.number="saturation" aria-label="饱和度"/>
          </label>
          <div class="lab-row">
            <label class="toggle"><input type="checkbox" v-model="burn"/>烧录字幕</label>
            <button class="lab-button" @click="srtInput.click()"><Subtitles :size="16"/>导入 SRT</button>
            <input hidden type="file" ref="srtInput" accept=".srt,text/plain" aria-label="选择字幕" @change="openSrt"/>
          </div>
          <details>
            <summary>编辑字幕 · {{cues.entries.length}} 条</summary>
            <label class="lab-field">
              <textarea aria-label="SRT 字幕" rows="5" maxlength="65536" v-model="captions" placeholder="1&#10;00:00:00,000 --> 00:00:01,500&#10;第一句字幕"></textarea>
              <span class="lab-tip">使用原片时间，每条字幕之间留一行空行。</span>
            </label>
          </details>
          <p v-if="cues.error" class="warning" role="alert">{{cues.error}}</p>
          <details>
            <summary>本机语音转字幕</summary>
            <div class="lab-fields">
              <p class="lab-tip">导入不超过 32 MiB 的有声视频，在下方选好起止时间。仅在点击转写后，将选区音轨发给教师配置的本机语音服务。示例短片无音轨。</p>
              <button class="lab-button" :disabled="!clip.file||clip.file.size>32*1024**2||!trimValid" @click="recognize">转写选区音轨</button>
              <template v-if="draft">
                <textarea readonly rows="5" aria-label="转写预览" :value="draft"/>
                <button class="lab-button" @click="captions=draft;draft='';burn=true">用转写结果替换全部字幕</button>
              </template>
            </div>
          </details>
          <hr/>
          <h2>片段导出</h2>
          <div class="pair">
            <label class="lab-field">起点（秒）<input type="number" min="0" :max="clip.duration" step=".1" v-model.number="start"/></label>
            <label class="lab-field">终点（秒）<input type="number" min="0" :max="clip.duration" step=".1" v-model.number="end"/></label>
          </div>
          <div class="pair">
            <label class="lab-field">长边上限
              <select v-model.number="resolution"><option v-for="n in [480,640,960,1280]" :key="n" :value="n">{{n}} px</option></select>
            </label>
            <label class="lab-field">目标帧率
              <select v-model.number="fps"><option v-for="n in [12,24,30]" :key="n" :value="n">{{n}} fps</option></select>
            </label>
          </div>
          <p class="lab-tip" :class="{warning:!trimValid}">单次导出 0.1 至 30 秒，请在原片时长内设置起止时间。</p>
          <button class="lab-button primary" :disabled="!trimValid||!encoderAvailable||!!(burn&&cues.error)" @click="transcode"><Clapperboard :size="16"/>转码为 WebM</button>
          <p class="lab-tip" v-if="!encoderAvailable">当前浏览器缺少 WebCodecs，请在新版 Chromium 里转码。</p>
          <button class="lab-button" @click="subtitle" v-if="labels"><Download :size="15"/>导出片段字幕</button>
        </fieldset>
      </section>
      <section class="lab-panel preview">
        <div class="lab-row bar">
          <strong>{{clip.name}}</strong>
          <span class="lab-tip">{{clip.width}} × {{clip.height}} → {{size.join(' × ')}} · {{used}}</span>
          <button class="lab-button" @click="still" :disabled="!!busy"><Camera :size="15"/>保存当前帧</button>
        </div>
        <div class="screen"><canvas ref="preview" aria-label="视频画面"/></div>
        <div class="transport">
          <button class="lab-button primary" @click="running?pause():play()" :disabled="!!busy" :aria-label="running?'暂停':'播放'"><component :is="running?Pause:Play" :size="16"/></button>
          <input type="range" aria-label="播放位置" min="0" :max="clip.duration" step=".01" :value="playhead" @input="jump(Number($event.target.value))" :disabled="!!busy"/>
          <code>{{format(playhead)}} / {{format(clip.duration)}}</code>
        </div>
        <div class="lab-row process" role="status" v-if="busy">
          <b>{{busy}}中 · {{progress}}%</b>
          <progress :value="progress" max="100"/>
          <button class="lab-button" @click="controller?.abort()">取消</button>
        </div>
        <div v-if="output" class="lab-row process" role="status">
          <b>VP8 · {{output.frames}} 帧 · {{(output.bytes/1024).toFixed(1)}} KiB · 用时 {{format(output.ms/1000)}}</b>
          <a class="lab-button primary" download="clip.webm" :href="output.url"><Download :size="16"/>下载 WebM</a>
        </div>
        <div class="lab-row bar">
          <h2>镜头变化</h2>
          <label class="lab-row">阈值 {{threshold}}% <input aria-label="切镜阈值" type="range" min="2" max="50" v-model.number="threshold"/></label>
          <button class="lab-button" @click="analyze" :disabled="!!busy"><ChartColumn :size="15"/>分析镜头</button>
        </div>
        <template v-if="samples.length">
          <div class="bars" aria-label="原片色差图">
            <span class="level" :style="{bottom:threshold+'%'}"/>
            <button v-for="s in samples" :key="s.time" :disabled="!!busy" @click="jump(s.time,true)"
              :title="format(s.time)+' · 色差 '+s.delta.toFixed(1)+'% · 亮度 '+s.brightness.toFixed(1)+'%'"
              :aria-label="format(s.time)+' 色差 '+s.delta.toFixed(1)+'%'">
              <i :class="{peak:s.delta>=threshold}" :style="{height:Math.max(3,s.delta)+'%'}"/>
            </button>
          </div>
          <div class="lab-row">
            <b>{{cuts.length}} 处候选切镜</b>
            <button class="lab-button" v-for="cut in cuts" :key="cut.time" @click="jump(cut.time,true)" :disabled="!!busy">跳转 {{format(cut.time)}}</button>
          </div>
        </template>
        <p class="lab-tip">均匀抽取原片 24 帧，计算相邻帧 RGB 平均绝对差。高于或等于阈值的时间点可能发生了切镜，点击峰值回看。</p>
        <p class="lab-tip">WebGL 和 VP8 编码由浏览器选择硬件或软件实现。耗时包含逐帧定位、画面处理、编码和封装。</p>
      </section>
    </div>
  </Lab>
</template>
<style scoped>
fieldset{border:0;margin:0;padding:0;min-width:0}
hr{width:100%;border:0;border-top:1px solid var(--line);margin:0}
.slider,.toggle{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.slider{justify-content:space-between}.slider b{font:500 13px var(--mono);color:var(--accent)}.slider input{width:100%}
.toggle input{margin:0;width:16px;height:16px}.toggle{margin-right:auto}
details summary{font-size:13px;color:var(--accent)}details .lab-field{margin-top:8px}
.warning{color:var(--red);font-size:13px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.preview{display:grid;gap:14px;container-type:inline-size}
.bar{justify-content:space-between}.bar strong{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:100%}
.bar label{font-size:13px;color:var(--muted)}.bar input{width:105px}
.screen{background:#121620;border-radius:10px;overflow:hidden}
canvas{width:100%;max-height:48vh;object-fit:contain;display:block}
.transport{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:14px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:14px}
.transport code{font-size:13px;font-variant-numeric:tabular-nums;white-space:nowrap}
.process{justify-content:space-between;background:var(--tint);padding:12px;border-radius:10px;color:var(--accent);font-size:13px}
progress{flex:1;min-width:35px;accent-color:var(--brand)}
.bars{display:flex;gap:3px;position:relative;height:84px;background:linear-gradient(to top,var(--panel),transparent)}
.bars button{flex:1;display:flex;align-items:end;min-width:0}.bars button:hover{background:var(--tint)}
.bars i{background:var(--muted);width:100%;border-radius:2px}.bars i.peak{background:var(--accent)}
.level{position:absolute;left:0;right:0;border-top:1px dashed var(--accent);pointer-events:none}
@container (max-width:420px){.transport{grid-template-columns:auto minmax(0,1fr);gap:6px 10px}.transport code{grid-column:1/-1;justify-self:center}}
</style>
