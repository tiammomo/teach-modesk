<script setup>
import { ref } from 'vue'
import { Eye, EyeOff, KeyRound, LockKeyhole, Save, Trash2, X } from '@lucide/vue'

const props = defineProps({ groups: Array })
const emit = defineEmits(['save', 'connect', 'remove'])
const modal = ref(null)
const form = ref(null)
const draft = ref({})
const saveHost = ref(true)
const showPassword = ref(false)
const password = ref('')
const key = ref('')
const selectedFile = ref('')
const readingKey = ref(false)
let fileContents = ''
const passphrase = ref('')
const original = ref(null)
const canRemove = ref(false)
const error = ref('')
let keyRequest = 0

function report(message) {
  error.value = message
}

function clearKey() {
  ++keyRequest
  key.value = ''
  selectedFile.value = ''
  fileContents = ''
  readingKey.value = false
}
function resetSecrets() {
  clearKey()
  error.value = ''
  password.value = ''
  passphrase.value = ''
  showPassword.value = false
}
function open(profile, saved = true) {
  original.value = profile
  canRemove.value = !!profile && saved
  resetSecrets()
  draft.value = profile ? { ...profile } : {
    name: '', group: '', host: '', port: 22, username: '', auth: 'password',
  }
  saveHost.value = saved
  modal.value.showModal()
}
function save(connect) {
  if (!form.value.reportValidity()) return
  const { name, group, host, port, username, auth } = draft.value
  if (!host || !username) return report('请填写主机地址和用户名。')
  if (!/^[\da-z.:-]+$/i.test(host) || /\s/.test(username)) return report('请输入有效的主机和用户名。')
  if (connect && readingKey.value) return report('请等待私钥读取完成。')
  const privateKey = (fileContents || key.value).trim()
  if (connect && !(auth === 'password' ? password.value : privateKey)) {
    return report(auth === 'password' ? '请输入密码。' : '请提供私钥。')
  }
  // Persist only these explicitly selected public fields.
  const profile = {
    id: original.value?.id || crypto.randomUUID(), name: name || host,
    group: group || '我的主机', host: host.toLowerCase(), port, username, auth,
  }
  if (!connect || saveHost.value) emit('save', profile)
  if (connect) {
    const credentials = auth === 'password' ? { password: password.value }
      : { privateKey: privateKey + '\n', passphrase: passphrase.value }
    emit('connect', profile, credentials)
  }
  resetSecrets()
  modal.value.close()
}
async function loadKey(event) {
  const file = event.target.files?.[0]
  if (!file) return
  event.target.value = ''
  clearKey()
  const request = keyRequest
  if (file.size > 65535) return report('私钥文件过大。')
  readingKey.value = true
  try {
    const content = await file.text()
    if (request !== keyRequest || !modal.value.open || !event.target.isConnected) return
    if (!content.trim()) return report('私钥文件为空。')
    // Keep the uploaded private key out of the DOM and configuration objects.
    fileContents = content
    selectedFile.value = file.name
  } catch {
    if (request === keyRequest) report('私钥读取失败。')
  } finally {
    if (request === keyRequest) readingKey.value = false
  }
}
function remove() {
  if (!window.confirm('确定删除“' + original.value.name + '”的连接信息？已打开的会话和信任指纹会保留。')) return
  emit('remove', original.value.id)
  modal.value.close()
}
defineExpose({ open })
</script>

<template>
  <dialog ref="modal" class="modal ssh-dialog" aria-label="SSH 连接信息" @close="resetSecrets">
    <form ref="form" autocomplete="off" @submit.prevent="save(true)" @input="error = ''">
      <h2>{{ original ? '连接到主机' : '新建连接' }}
        <span class="spacer"></span><button class="icon-btn" title="关闭" type="button" @click="modal.close()"><X :size="18" /></button>
      </h2>
      <div class="ssh-form-row">
        <label>连接名称<input class="input" v-model.trim="draft.name" placeholder="默认使用主机地址" maxlength="64" /></label>
        <label>分组<input class="input" v-model.trim="draft.group" placeholder="我的主机" maxlength="32" list="ssh-groups" /></label>
        <datalist id="ssh-groups"><option v-for="group of groups" :key="group" :value="group"></option></datalist>
      </div>
      <div class="ssh-form-row">
        <label>主机地址<input autofocus class="input" v-model.trim="draft.host" required placeholder="域名或 IP 地址" maxlength="253" /></label>
        <label class="ssh-port">端口<input class="input mono" type="number" min="1" max="65535" v-model.number="draft.port" required /></label>
      </div>
      <label>用户名<input class="input" v-model.trim="draft.username" required maxlength="128" placeholder="SSH 用户名" /></label>
      <div class="ssh-auth">
        <button type="button" :aria-pressed="draft.auth === 'password'" @click="draft.auth = 'password'; resetSecrets()">
          <LockKeyhole :size="15" />密码
        </button>
        <button type="button" :aria-pressed="draft.auth === 'key'" @click="draft.auth = 'key'; resetSecrets()">
          <KeyRound :size="15" />私钥
        </button>
      </div>
      <label v-if="draft.auth === 'password'">密码
        <span class="ssh-password">
          <input class="input" :type="showPassword ? 'text' : 'password'" v-model="password" autocomplete="new-password" maxlength="4096" placeholder="连接时输入" />
          <button type="button" class="icon-btn" title="显示或隐藏密码" @click.prevent="showPassword = !showPassword">
            <component :is="showPassword ? EyeOff : Eye" :size="15" />
          </button>
        </span>
      </label>
      <template v-else>
        <div v-if="selectedFile" class="ssh-key-file">
          <KeyRound :size="15" /><span class="truncate">{{ selectedFile }}</span><span class="spacer"></span>
          <button type="button" class="icon-btn" title="移除私钥文件" @click="clearKey"><X :size="15" /></button>
        </div>
        <label v-else>私钥文件<input type="file" @change="loadKey" /></label>
        <label v-if="!selectedFile">或粘贴私钥<textarea class="input mono ssh-private" :disabled="readingKey" v-model="key" maxlength="65535" spellcheck="false" placeholder="OpenSSH / PEM"></textarea></label>
        <label>私钥口令<input class="input" type="password" v-model="passphrase" autocomplete="new-password" maxlength="4096" placeholder="未加密的私钥可留空" /></label>
      </template>
      <label class="ssh-save"><input type="checkbox" v-model="saveHost"> 仅在本机保存连接信息，不保存登录凭据</label>
      <p v-if="error" role="alert" class="ssh-danger">{{ error }}</p>
      <div class="ssh-actions">
        <button v-if="canRemove" title="删除连接" class="icon-btn ssh-danger" type="button" @click="remove"><Trash2 :size="16" /></button>
        <span class="spacer"></span>
        <button class="btn" type="button" @click="modal.close()">取消</button>
        <button class="btn" type="button" @click="save(false)"><Save :size="14" />仅保存</button>
        <button class="btn primary" type="submit" :disabled="readingKey">连接</button>
      </div>
    </form>
  </dialog>
</template>
