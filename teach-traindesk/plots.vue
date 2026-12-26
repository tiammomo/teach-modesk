<script setup>
import {computed} from 'vue'
const props=defineProps({history:{type:Array, required:true}, epochs:Number})
const scale = computed(()=>Math.ceil(Math.max(...props.history.map(x=>x.loss))*10)/10)
const total = computed(()=>props.epochs || Math.max(1,props.history.length-1))
const px = i=> 44 + 505*i/total.value
const py = (v, max)=> 174 - v/max*148
const points = (key,max)=>props.history.map((p,i)=>[px(i),py(p[key],max)].join(',')).join(' ')
</script>
<template>
  <div class="chart">
    <div class="legend"><span>训练损失 · 左轴</span><span>测试准确率 · 右轴</span></div>
    <svg viewBox="0 0 602 204" role="img" aria-label="训练损失和测试准确率随轮次变化">
      <g v-for="tick in [0,.25,.5,.75,1]" :key="tick">
        <line x1="44" x2="549" :y1="py(tick,1)" :y2="py(tick,1)" stroke="var(--line)" stroke-dasharray="4 3"/>
        <text x="36" text-anchor="end" :y="py(tick,1)+4">{{(scale*tick).toFixed(2)}}</text>
        <text x="558" :y="py(tick,1)+4">{{tick*100}}%</text>
      </g>
      <g v-for="i in [0,1,2,3,4]" :key="i">
        <text :x="px(total*i/4)" text-anchor="middle" y="195">{{total*i/4}}</text>
      </g>
      <polyline :points="points('loss',scale)" stroke="var(--accent)"/>
      <polyline :points="points('accuracy',1)" stroke="var(--green)"/>
      <g v-for="(record,i) in history" :key="i">
        <circle :cx="px(i)" :cy="py(record.loss,scale)" r="3.5" fill="var(--accent)"/>
        <circle :cx="px(i)" :cy="py(record.accuracy,1)" r="3.5" fill="var(--green)"/>
        <rect :x="px(i)-220/(total+1)" y="16" :width="440/(total+1)" height="164" fill="transparent">
          <title>第 {{i}} 轮 · 损失 {{record.loss.toFixed(3)}} · 准确率 {{(record.accuracy*100).toFixed(1)}}%</title>
        </rect>
      </g>
    </svg>
    <details>
      <summary>查看每轮数据</summary>
      <div class="values" tabindex="0">
        <table>
          <thead><tr><th>轮次</th><th>训练损失</th><th>测试准确率</th></tr></thead>
          <tbody>
            <tr v-for="(record,i) in history" :key="i">
              <td>{{i}}</td><td>{{record.loss.toFixed(4)}}</td><td>{{(record.accuracy*100).toFixed(2)}}%</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </div>
</template>
<style scoped>
svg{display:block;margin:0 auto;width:100%;max-width:720px}
text{font:12px var(--mono);fill:var(--muted)}
polyline{stroke-width:2.5;fill:none;stroke-linejoin:round}
circle{stroke:var(--surface);stroke-width:1.5}
.legend{display:flex;justify-content:center;flex-wrap:wrap;gap:6px 20px;font-size:12px;color:var(--muted)}
.legend span::before{content:'';display:inline-block;width:12px;height:3px;background:var(--accent);vertical-align:middle;margin-right:6px;border-radius:2px}
.legend span+span::before{background:var(--green)}
summary{color:var(--accent);font-size:12px;text-align:right}
.values{max-height:170px;overflow:auto}
table{width:100%;text-align:center;font-variant-numeric:tabular-nums;font-size:13px}
</style>
