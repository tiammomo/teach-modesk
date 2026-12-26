<script setup>
import { ArrowLeft, Box, CircleAlert, X } from '@lucide/vue'
import { states } from './docker.mjs'

defineProps({
  project:String, groups:Array, entries:Array, selected:String, focus:Boolean
})
const service = defineModel('service')
const priority = defineModel('priority')
defineEmits(['back','clear','select'])
</script>

<template>
  <section class="project-toolbar" aria-label="Compose 服务筛选">
    <button class="icon-btn" title="返回 Compose 项目" aria-label="返回 Compose 项目" @click="$emit('back')"><ArrowLeft :size="16"/></button>
    <button class="btn sm project-label" title="取消项目限定" @click="$emit('clear')"><span class="truncate">{{project}}</span><X :size="13"/></button>
    <select class="input" aria-label="筛选 Compose 服务" v-model="service">
      <option :value="null">全部服务</option>
      <option v-for="g in groups" :key="g.name" :value="g.name">{{g.name||'无服务标签'}} · {{g.running}}/{{g.members.length}}{{g.issues?' · 异常 '+g.issues:''}}</option>
    </select>
    <label class="priority"><input type="checkbox" v-model="priority"/>异常优先</label>
    <div class="spacer"></div>
    <span class="project-counter muted">{{entries.length}} 个容器 · {{entries.filter(e=>e.issue).length}} 个异常</span>
  </section>
  <section v-show="!focus || !entries.length" class="container-list project-containers" :class="{full:!entries.length}" aria-label="容器列表" tabindex="0">
    <div class="service-grid service-heading">
      <span>服务 · 运行数</span><span>容器名称</span><span>状态</span><span>镜像</span><span>端口</span>
    </div>
    <button v-for="{c,issue,group} in entries" :key="c.id"
      class="service-grid service-member" :class="{picked:c.id===selected}" :aria-pressed="c.id===selected"
      @click="$emit('select',c.id)">
      <span class="service">
        <span class="truncate" :title="group.name">{{group.name||'无服务标签'}}</span>
        <small :class="{warning:group.issues}">{{group.running}} / {{group.members.length}} 运行</small>
      </span>
      <span class="member">
        <Box :size="16"/>
        <span class="truncate" :title="c.name">{{c.name}}<small class="mono">{{c.id.slice(0,12)}}</small></span>
      </span>
      <span class="status-cell" :class="{warning:issue}">
        <span class="flag" :class="{running:c.state==='running' && !issue}">
          <CircleAlert v-if="issue" :size="13"/>{{issue||states[c.state]||c.state}}
        </span>
        <small class="truncate" :title="c.status">{{c.status}}</small>
      </span>
      <span class="service-image truncate" :title="c.image">{{c.image}}</span>
      <span class="service-port mono truncate" :title="c.ports">{{c.ports||'未映射'}}</span>
    </button>
    <div v-if="!entries.length" class="empty" role="status">没有匹配的容器。请更改服务、状态或关键词。</div>
    <p v-if="entries.length" class="project-note">按列表状态标出非零退出、重启中、已失效和健康检查失败的容器。服务运行数以项目快照为准。</p>
  </section>
</template>

<style scoped>
.project-toolbar,.priority,.member,.flag { display:flex; align-items:center; gap:7px; }
.project-toolbar { flex:none; padding:0 20px 12px; font-size:12px; }
.priority { flex:none; cursor:pointer; padding:0 5px; color:var(--subtle); }
.project-label { min-width:64px; max-width:35%; color:var(--accent); background:var(--tint); }
.project-toolbar select { height:28px; min-width:100px; max-width:40%; }
.project-counter { flex:none; }
.service-grid {
  display:grid; align-items:center; gap:12px; width:100%; padding:0 20px;
  grid-template-columns:minmax(90px,.8fr) minmax(134px,1.28fr) minmax(90px,.84fr) minmax(110px,1.23fr) minmax(80px,1fr);
  text-align:left; font-size:12px; border-radius:0; border-bottom:1px solid var(--line); color:var(--subtle);
}
.service-heading { position:sticky; top:0; z-index:1; background:var(--panel); min-height:32px; font-size:11.5px; color:var(--muted); border-top:1px solid var(--line); }
.service-member { min-height:54px; scroll-margin-top:32px; }
.service-member.picked { background:var(--tint); box-shadow:inset 3px 0 var(--accent); }
.service-member .member { font-weight:550; color:var(--text); font-size:13px; min-width:0; }
.service-member.picked .member,.service-port { color:var(--accent); }
.service-member small { display:block; font-size:11px; color:var(--muted); font-weight:400; }
.service,.status-cell { min-width:0; }
.service .truncate { display:block; }
.service-member .warning { color:var(--orange); }
.flag { font-weight:550; gap:5px; }
.flag.running { color:var(--green); }
.project-note { color:var(--muted); padding:8px 20px; font-size:11px; }
@container resources (max-width:660px) {
  .project-counter,.service-heading { display:none; }
  .project-toolbar { padding:0 12px 10px; flex-wrap:wrap; gap:5px; }
  .service-member {
    grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) minmax(0,1fr);
    grid-template-areas:'service member status' 'image image port'; gap:5px 8px;
    padding:8px 12px; scroll-margin-top:0;
  }
  .member { grid-area:member; }
  .member svg { display:none; }
  .service { grid-area:service; }
  .status-cell { grid-area:status; }
  .service-image { grid-area:image; }
  .service-port { grid-area:port; }
  .service-image,.service-port { font-size:11px; }
  .project-note { padding:8px 12px; }
}
@container resources (max-width:420px) {
  .project-toolbar .spacer { display:none; }
  .project-toolbar select { flex:auto; max-width:calc(100% - 98px); }
  .project-label { max-width:calc(100% - 36px); }
  .service-member { grid-template-columns:minmax(0,1.5fr) minmax(0,1fr); grid-template-areas:'member status' 'service service' 'image port'; }
  .service { display:flex; gap:8px; align-items:center; }
  .service small { flex:none; }
}
</style>
