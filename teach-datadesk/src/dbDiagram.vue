<script setup>
import { computed, ref, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import {
  Table2, KeyRound, Link2, ArrowUpRight, ArrowRight, Minus, Plus, Scan, LocateFixed,
  Hash, CalendarDays, Type,
} from '@lucide/vue'
import { diagram, tableLabel } from './dbRelations'

const props=defineProps(['center','links','selected','field'])
const emit=defineEmits(['select','jump','column'])
const map=computed(()=>diagram(props.center,props.links,props.selected,props.field))
const viewport=ref()
const bounds=ref({width:0,height:0})
const manual=ref(null)
const scale=computed(()=>{
  const fit=Math.min(bounds.value.width/map.value.width,bounds.value.height/map.value.height,1.08)
  return manual.value ?? Math.max(bounds.value.width<660 ? .76 : .64,fit)
})
const px=n=>n+'px'
const observer=new ResizeObserver(([entry])=>{
  const {width,height}=entry.contentRect
  if (width && height) bounds.value={width,height}
})
onMounted(()=>observer.observe(viewport.value))
onBeforeUnmount(()=>observer.disconnect())
function centerView() {
  const area=viewport.value
  if (!area) return
  const main=map.value.main
  area.scrollTo((main.x+main.width/2)*scale.value-area.clientWidth/2,
    (main.y+main.height/2)*scale.value-area.clientHeight/2)
}
watch(()=>props.center,()=>{manual.value=null})
watch([bounds,scale,()=>props.center],()=>nextTick(centerView),{immediate:true})
function changeZoom(amount) {
  manual.value=Math.min(1.6,Math.max(.3,Math.round((scale.value+amount)*100)/100))
}
function fitAll() {
  manual.value=Math.min(1.08,bounds.value.width/map.value.width,bounds.value.height/map.value.height)
  nextTick(centerView)
}
function reset() {
  manual.value=null
  nextTick(centerView)
}
function keydown(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key==='-' || event.key==='_') changeZoom(-.1)
  else if (event.key==='+' || event.key==='=') changeZoom(.1)
  else if (event.key==='0') reset()
  else return
  event.preventDefault()
}
let drag
function start(event) {
  if (event.button!==0 || event.pointerType!=='mouse' || event.target.closest('button,.wire')) return
  const area=viewport.value
  drag={x:area.scrollLeft+event.clientX,y:area.scrollTop+event.clientY}
  area.setPointerCapture(event.pointerId)
}
function move(event) {
  const area=viewport.value
  if (area.hasPointerCapture(event.pointerId) && drag) area.scrollTo(drag.x-event.clientX,drag.y-event.clientY)
}
function icon(box,column) {
  if (column.pk) return KeyRound
  if (box.keys.has(column.name)) return Link2
  if (/int|real|float|decimal|num|double/i.test(column.type)) return Hash
  if (/time|date/i.test(column.type)) return CalendarDays
  return Type
}
function role(box,column) {
  return [column.pk?'主键':'',box.keys.has(column.name)?'外键':''].filter(Boolean).join(' · ')
}
function highlight(box,column) {
  return (box.side==='center' || box.link===props.selected) && box.required.has(column.name)
}
</script>

<template>
  <section class="db-diagram" aria-label="外键图" @keydown="keydown">
    <div class="canvas-head">
      <span><span class="dot"></span>直接关联 · {{links.length}}</span>
      <span v-if="links.length>=map.cards.length">图中显示 {{map.cards.length-1}} 条，选择其余关系可切换</span>
      <span v-else>外键 <ArrowRight :size="14"/> 引用目标</span>
    </div>
    <div ref="viewport" class="canvas-pan" tabindex="0" role="region" aria-label="关系画布，可用方向键滚动，加减键缩放，0 复位"
      @pointerdown="start" @pointermove="move">
      <div class="sizer" :style="{width:px(map.width*scale),height:px(map.height*scale)}">
        <div class="canvas" :style="{width:px(map.width),height:px(map.height),transform:'scale('+scale+')'}">
          <svg :viewBox="'0 0 '+map.width+' '+map.height" aria-hidden="true">
            <g v-for="path in map.paths" :key="path.line+'-'+path.link.id" class="wire"
              :class="{current:path.active}" @click="emit('select',path.link)">
              <path :d="path.line" class="hit"/>
              <path :d="path.line" class="edge"/>
              <circle :cx="path.x1" :cy="path.y1" r="4"/>
              <path :d="'M '+(path.x2-10)+' '+(path.y2-5)+' l 9 5 -9 5 z'"/>
            </g>
          </svg>
          <article v-for="box in map.cards" :key="box.link?.id??'main'" :data-table="tableLabel(box.table)"
            :class="['entity',box.side,{picked:box.link && box.link===selected}]"
            :style="{left:px(box.x),top:px(box.y),width:px(box.width),height:px(box.height)}">
            <component :is="box.link?'button':'div'" class="entity-title"
                :title="box.link?'聚焦 '+tableLabel(box.table):tableLabel(box.table)"
                :aria-label="box.link?'聚焦 '+tableLabel(box.table):null"
                @click="box.link && emit('jump',box.table)">
              <Table2 :size="16"/>
              <strong class="truncate mono">{{tableLabel(box.table)}}</strong>
              <span v-if="!box.link" class="center-badge">中心表</span>
              <ArrowUpRight v-else :size="15"/>
            </component>
            <component :is="box.link?'button':'div'" class="entity-body"
              :aria-label="box.link?'查看与 '+tableLabel(box.table)+' 的关联':null"
              :aria-pressed="box.link?selected===box.link:null"
              @click="box.link && emit('select',box.link)">
              <component v-for="c in box.fields" :key="c.name" :is="box.link?'span':'button'"
                class="field" :class="{highlight:highlight(box,c)}" :title="[c.name,c.type,role(box,c)].filter(Boolean).join(' · ')"
                @click="!box.link && emit('column',c.name)">
                <component :is="icon(box,c)" :size="14" :class="{key:c.pk,foreign:!c.pk && box.keys.has(c.name)}"/>
                <span class="mono truncate">{{c.name}}</span>
                <small class="truncate mono">{{c.type}}</small>
              </component>
              <span v-if="box.extra" class="extra">另有 {{box.extra}} 个字段</span>
            </component>
          </article>
        </div>
      </div>
    </div>
    <div class="canvas-foot">
      <span class="legend"><KeyRound :size="13" class="key"/>主键<Link2 :size="14" class="foreign"/>外键</span>
      <span class="spacer"></span>
      <div class="zoom">
        <button class="icon-btn" title="缩小关系图" :disabled="scale<=.30" @click="changeZoom(-.1)"><Minus :size="15"/></button>
        <button class="percentage" title="恢复默认缩放" @click="reset">{{Math.round(scale*100)}}%</button>
        <button class="icon-btn" title="放大关系图" :disabled="scale>=1.6" @click="changeZoom(.1)"><Plus :size="15"/></button>
        <button class="icon-btn" title="适应画布" @click="fitAll"><Scan :size="15"/></button>
        <button class="icon-btn" title="定位中心表" @click="centerView"><LocateFixed :size="15"/></button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.db-diagram {
  display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;
  background:radial-gradient(color-mix(in srgb,var(--faint) 21%,transparent) 0.8px,transparent 1px) center/17px 17px,var(--panel)
}
.canvas-head,.canvas-foot,.canvas-head span,.legend,.zoom {display:flex;align-items:center;gap:7px}
.canvas-head,.canvas-foot {color:var(--muted);font-size:12px;flex:none;justify-content:space-between}
.canvas-head {padding:16px 20px 0}
.canvas-foot {padding:0 18px 15px}
.legend svg:nth-child(2) {margin-left:8px}
.zoom {background:var(--surface);box-shadow:0 2px 6px #0418310a;border:1px solid var(--line);border-radius:9px;padding:3px;gap:1px}
.percentage {font-variant-numeric:tabular-nums;width:48px;height:27px;font-weight:550;color:var(--text)}
.zoom button:nth-child(4) {margin-left:5px}
.canvas-pan {display:flex;flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;cursor:grab;user-select:none}
.canvas-pan:active {cursor:grabbing}
.canvas-pan:focus-visible {outline:2px solid var(--accent);outline-offset:-2px}
.sizer {flex:none;margin:auto;position:relative;overflow:clip}
.canvas {position:relative;transform-origin:0 0}
.canvas>svg {width:100%;height:100%;position:absolute;inset:0;z-index:1;pointer-events:none;overflow:visible}
.wire {color:color-mix(in srgb,var(--blue) 72%,var(--muted));fill:currentColor;cursor:pointer;pointer-events:auto}
.edge {fill:none;stroke:currentColor;stroke-width:1.7}
.wire.current,.wire:hover {color:var(--accent)}
.wire.current .edge,.wire:hover .edge {stroke-width:2.7}
.wire circle {stroke:var(--surface);stroke-width:1.4}
.hit {fill:none;stroke:transparent;stroke-width:15px}
.entity {position:absolute;overflow:hidden;background:var(--surface);border-radius:12px;box-shadow:0 4px 14px #1830460c,0 1px 3px #1830460a;cursor:default}
.entity::after {position:absolute;inset:0;content:"";border:1px solid var(--input-border);border-radius:inherit;pointer-events:none}
.center::after,.picked::after {border-color:var(--accent)}
.center {box-shadow:0 0 0 4px var(--tint),0 8px 20px #0824380c}
.entity-title {display:flex;align-items:center;justify-content:flex-start;gap:9px;width:100%;height:44px;padding:0 13px;border-radius:0;border-bottom:1px solid var(--line);background:var(--soft);color:var(--blue)}
.entity-title strong {font-size:13px;font-weight:600;margin-right:auto;color:var(--text)}
.entity-title:hover:is(button),.picked .entity-title {color:var(--accent);background:var(--tint)}
.center .entity-title {background:color-mix(in srgb,var(--brand) 95%,black);color:white;border:0}
.center .entity-title strong {color:white}
.center-badge {font-size:10px;font-weight:500;white-space:nowrap;border-radius:5px;padding:2px 6px;background:#0002}
.entity-body {width:100%;padding:6px 0;display:block;border-radius:0}
button.entity-body:hover {background:var(--panel)}
.field {width:100%;height:28px;display:flex;align-items:center;justify-content:flex-start;padding:0 13px;gap:8px;font-size:12px;border-radius:0}
.field svg {color:var(--faint)}
svg.key {color:var(--orange)}
svg.foreign {color:var(--accent)}
.field small {font-size:10px;margin-left:auto;color:var(--muted);max-width:36%;text-transform:lowercase}
.field.highlight {background:var(--tint);color:var(--accent);font-weight:600}
.field.highlight small {color:var(--subtle)}
.field:hover:is(button) {background:var(--hover)}
.extra {display:block;text-align:center;font-size:11px;height:24px;line-height:24px;color:var(--muted)}
@media(max-width:880px) {
  .canvas-head {padding:10px 12px 0;font-size:11px}
  .canvas-foot {padding:0 10px 8px}
  .zoom {padding:1px}
}
@media(max-width:410px) {.legend {display:none}}
</style>
