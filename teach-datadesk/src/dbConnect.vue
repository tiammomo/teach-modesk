<script setup>
import {ref} from 'vue'
import {Database, X, ShieldCheck, Loader2} from '@lucide/vue'
import {engines} from './db'
import {api,notify} from './client'

const emit = defineEmits(['connected'])
const dialog = ref()
const engine = ref('sqlite')
const fields = ref({})
const busy = ref(false)
const source = ref()
const error = ref('')
let controller

function change(next) {
  engine.value = next
  error.value=''
  fields.value={path:'',host:'localhost',port:next==='mysql'?3306:5432,user:'',password:'',database:'',tls:true,ca:''}
}
function open(previous) {
  if (import.meta.env.MODE === 'classroom') return notify('课堂版使用合成数据。请使用当前的 moyuan_store 内存数据库。', 'info')
  source.value=previous
  change(previous?.engine || 'sqlite')
  Object.assign(fields.value, previous?.profile)
  dialog.value.showModal()
}
function close() {
  controller?.abort()
  controller=null
  busy.value=false
  source.value=null
  change('sqlite')
  dialog.value.close()
}
async function connect() {
  if (busy.value) return
  busy.value=true
  error.value=''
  const request = new AbortController()
  controller=request
  const input = fields.value
  const {path,host,port,user,database,tls}=input
  // Credentials and private CA material must be re-entered on reconnect.
  const profile={path,host,port,user,database,tls,needsCA:tls && !!input.ca}
  const name = engine.value === 'sqlite' ? path.split(/[\\/]/).pop() : database
  try {
    const data = await api('/api/connect',{...input,ca:tls?input.ca:'',engine:engine.value},{signal:request.signal})
    if (request.signal.aborted) return
    emit('connected',{...data,name,engine:engine.value,profile},source.value)
    close()
  } catch (e) {
    if (!request.signal.aborted) error.value = e.message
  } finally {
    if (controller===request) busy.value=false
  }
}
defineExpose({open})
</script>

<template>
  <dialog ref="dialog" class="modal db-dialog" @cancel.prevent="close" aria-labelledby="db-connect-title">
    <form @submit.prevent="connect" autocomplete="off">
      <div class="db-flex">
        <Database color="var(--accent)" :size="19"/><strong id="db-connect-title">{{source?'重新连接':'新建连接'}}</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" title="关闭" @click="close"><X :size="17"/></button>
      </div>
      <fieldset :disabled="busy">
        <div v-if="!source" class="db-choice">
          <button v-for="id of ['sqlite','postgres','mysql']" type="button" :key="id" :class="{on:engine===id}" @click="change(id)">
            {{ engines[id] }}
          </button>
        </div>
        <label v-if="engine==='sqlite'">本机数据库文件
          <input class="input" :readonly="!!source" required v-model.trim="fields.path" placeholder="请输入服务所在电脑的绝对路径，例如 /data/store.db"/>
        </label>
        <template v-else>
          <div class="db-flex">
            <label style="flex:1">主机<input class="input" :readonly="!!source" required v-model.trim="fields.host" placeholder="数据库地址"/></label>
            <label style="max-width:95px">端口<input class="input" type="number" :readonly="!!source" min="1" max="65535" required v-model.number="fields.port"/></label>
          </div>
          <label>数据库<input class="input" :readonly="!!source" required v-model.trim="fields.database" placeholder="数据库名"/></label>
          <div class="db-flex">
            <label>用户名<input class="input" :readonly="!!source" required v-model.trim="fields.user" placeholder="只读账号"/></label>
            <label>密码<input class="input" type="password" required autocomplete="new-password" v-model="fields.password" placeholder="本次连接使用"/></label>
          </div>
          <label class="db-tls"><input type="checkbox" :disabled="!!source" v-model="fields.tls"/>使用 TLS 并校验证书</label>
          <label v-if="fields.tls">CA 证书{{source?.profile.needsCA?'（请重新填写）':'（可选）'}}
            <textarea :required="!!source?.profile.needsCA" v-model.trim="fields.ca" maxlength="65536" rows="2" spellcheck="false" class="input mono"
              placeholder="使用私有 CA 时粘贴 PEM 证书，请勿填写私钥"></textarea>
          </label>
          <div v-else class="db-error-text">关闭 TLS 将失去传输保护，请仅用于本机测试。</div>
        </template>
      </fieldset>
      <p v-if="source" class="muted">重新连接将保留 SQL 页签与收藏，清除上次结果。请手动运行查询。</p>
      <div class="db-hint"><ShieldCheck :size="16"/>
        <span>{{engine==='sqlite'?'以只读模式打开文件，数据库留在本机。':'请使用仅有查询权限的账号。凭据仅留在本机服务内存，空闲 15 分钟后过期。'}}</span>
      </div>
      <p v-if="error" class="db-error-text" role="alert">{{ error }}</p>
      <div class="db-flex"><span class="spacer"></span><button type="button" class="btn" @click="close">取消</button>
        <button type="submit" class="btn primary" :disabled="busy"><Loader2 v-if="busy" class="db-spin" :size="14"/>{{busy?'连接中':'连接数据库'}}</button>
      </div>
    </form>
  </dialog>
</template>
