import { sendHttp } from './transport'
import ProfilePicker from '../../packages/web/ProfilePicker'
import { authTarget, sameTarget, authProfile } from './api-credentials.mjs'
import * as React from 'react'
import * as deskUI from '../../packages/web/state'
import {
  ArrowDownToLine,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Clock3,
  CodeXml,
  Copy,
  CornerDownLeft,
  Database,
  Expand,
  Folder,
  FolderOpen,
  Folders,
  Globe2,
  History,
  LoaderCircle,
  Minimize2,
  Plus,
  Save,
  Search,
  Send,
  Server,
  Settings2,
  Shield,
  FileInput,
  CirclePlay,
  Square,
  Trash2,
  X,
  CircleAlert,
  CircleCheck,
  Braces,
  Layers3,
  CopyPlus,
  ClipboardPaste,
} from 'lucide-react'
import Shell from '../../packages/core/Shell.tsx'
import Pairs from './api-Pairs.tsx'
import Code from './api-Code.tsx'
import CurlImport from './api-Import.tsx'
import Documents from './api-Documents.tsx'
import Runner from './api-Runner.tsx'
import Checks from './api-Checks.tsx'
import { createChecks } from './response-checks.mjs'
import { managed, orderExample, closeSidebar, notify } from '../../packages/shared/client'
import {
  compile,
  curl,
  field,
  formatJSON,
  methods,
  syncParams,
  request,
  samples,
  withParams,
  withoutAuth,
  hasSensitiveFields,
  messageSnapshot,
} from './api-model.mjs'
import {
  copyEnvironment,
  initialEnvironments,
  restoreTemplates,
  serializeTemplates,
  templateKey,
  validVariableName,
} from './api-environments.mjs'
import './api.css'

export default deskUI.view('App', ($input, $send) => {
  const panel = deskUI.cell('collection')
  const nav = [
    {
      id: 'collection',
      label: '集合',
      icon: Folders,
    },
    {
      id: 'history',
      label: '历史',
      icon: History,
    },
    {
      id: 'env',
      label: '环境',
      icon: Layers3,
    },
  ]
  const runner = deskUI.cell()
  function showRunner() {
    closeSidebar()
    runner.value.open(managed ? activeEnvId.value : undefined)
  }
  const documents = deskUI.cell()
  function showDocuments() {
    closeSidebar()
    documents.value.open()
  }
  function importDocuments(entries, target) {
    if (target === 'tabs') {
      const drafts = entries.map((entry) => makeTab(entry, true))
      tabs.value.push(...drafts)
      selectTab(drafts[0].id)
      notify('已打开 ' + drafts.length + ' 个草稿，请核对后再发送。', 'info')
    } else {
      const records = entries.map((entry) => ({
        ...clone(entry),
        local: true,
        persist: false,
        temporary: true,
        id: crypto.randomUUID(),
      }))
      saved.value.unshift(...records)
      records.forEach((record) => folded.value.delete(record.group))
      panel.value = 'collection'
      query.value = ''
      open(records[0])
      notify('已导入 ' + records.length + ' 个临时请求，刷新后清除。', 'info')
    }
  }
  const actions = [
    {
      id: 'documents',
      label: '导入接口文档',
      alias: 'Postman OpenAPI JSON',
      icon: FileInput,
      run: showDocuments,
    },
    {
      id: 'runner',
      label: '集合运行器',
      icon: CirclePlay,
      run: showRunner,
    },
    {
      id: 'new',
      label: '新建请求',
      icon: Plus,
      run: () => open(),
    },
    {
      id: 'import',
      label: '导入 cURL',
      icon: ClipboardPaste,
      run: () => beginImport(),
    },
    {
      id: 'duplicate',
      label: '创建请求副本',
      icon: CopyPlus,
      run: () => duplicate(),
    },
    {
      id: 'environment',
      label: '管理环境变量',
      icon: Globe2,
      run: () => editEnvironment(),
    },
  ]
  const query = deskUI.cell('')
  const folded = deskUI.cell(new Set())
  const history = deskUI.cell([])
  const storeKey = 'apidesk.saved.v1'
  function loadSaved() {
    try {
      const items = JSON.parse(localStorage.getItem(storeKey) || '[]')
      const validRow = (row) => row && typeof row.key === 'string' && typeof row.value === 'string'
      return items
        .filter(
          (item) =>
            item &&
            ['id', 'name', 'group', 'url'].every((k) => typeof item[k] === 'string') &&
            item.id &&
            item.name &&
            item.group &&
            methods.includes(item.method) &&
            typeof item.body === 'string' &&
            [item.params, item.headers, item.form ?? []].every(
              (rows) => Array.isArray(rows) && rows.every(validRow),
            ),
        )
        .map(withoutAuth)
    } catch {
      return []
    }
  }
  const saved = deskUI.cell(loadSaved())
  const groups = deskUI.derive(() => {
    const result = new Map()
    const match = query.value.trim().toLowerCase()
    for (const item of managed ? saved.value : [...saved.value, ...samples]) {
      if (![item.name, item.method, item.url, item.group].join(' ').toLowerCase().includes(match)) continue
      if (!result.has(item.group)) result.set(item.group, [])
      result.get(item.group).push(item)
    }
    return result
  })
  function fold(group) {
    if (folded.value.has(group)) folded.value.delete(group)
    else folded.value.add(group)
  }
  const isOpen = (group) => !!query.value || !folded.value.has(group)
  const clone = (item) => JSON.parse(JSON.stringify(item))
  const localHost = location.host
  const baseUrl = location.origin + '/demo'
  const defaults = initialEnvironments(baseUrl, managed)
  const environments = deskUI.cell([...defaults])
  try {
    environments.value.push(...restoreTemplates(localStorage.getItem(templateKey), defaults))
  } catch {
    /* Keep built-in environments if browser storage is unavailable. */
  }
  const activeEnvId = deskUI.cell(defaults[0].id)
  const env = deskUI.derive(() => environments.value.find((item) => item.id === activeEnvId.value))
  const envDraft = deskUI.cell(null)
  const draftBefore = deskUI.cell('')
  const draftIndex = deskUI.cell(0)
  const envName = deskUI.cell()
  const editingEnv = deskUI.derive(
    () => mode.value === '环境管理' && JSON.stringify(envDraft.value) !== draftBefore.value,
  )
  let nextId = 0
  function makeTab(data, draft = false) {
    const spec = clone(data)
    spec.form ??= []
    return {
      id: ++nextId,
      spec,
      baseline: draft ? '' : JSON.stringify(spec),
      boundAuth: null,
      pane: '查询参数',
      response: null,
      controller: null,
      error: '',
      detail: '响应体',
      pretty: true,
      sent: '',
      env: null,
      checks: createChecks(spec.id),
    }
  }
  const tabs = deskUI.cell(
    managed ? [makeTab(request())] : [makeTab(samples[orderExample ? 1 : 0]), makeTab(samples[2])],
  )
  const active = deskUI.cell(tabs.value[0].id)
  const tab = deskUI.derive(() => tabs.value.find((t) => t.id === active.value))
  const switchTabs = deskUI.derive(() =>
    tabs.value.map((t) => ({
      id: t.id,
      label: t.spec.method + ' ' + t.spec.name,
      active: active.value === t.id,
      run: () => selectTab(t.id),
    })),
  )
  const spec = deskUI.derive(() => tab.value.spec)
  const target = deskUI.derive(() => authTarget(spec.value, env.value))
  const credentials = deskUI.derive(() => authProfile(spec.value, target.value))
  function unlockCredentials(saved) {
    const current = authTarget(spec.value, env.value)
    if (!sameTarget(saved, current)) return false
    const profile = authProfile(saved, current)
    if (!profile) return false
    const { auth, token, user, password } = profile
    Object.assign(spec.value, { auth, token, user, password })
    tab.value.boundAuth = current
  }
  function verifyTarget(t) {
    if (t.boundAuth && !sameTarget(t.boundAuth, authTarget(t.spec, env.value))) {
      throw new Error('请求目标或环境已改变，请重新配置认证。')
    }
  }
  // Inactive tabs can contain unlocked secrets too. Invalidate them when a
  // global environment change or a URL edit would change their destination.
  deskUI.track(
    () => tabs.value.filter((t) => t.boundAuth && !sameTarget(t.boundAuth, authTarget(t.spec, env.value))),
    (changed) => {
      for (const t of changed) {
        t.boundAuth = null
        Object.assign(t.spec, { token: '', user: '', password: '' })
      }
      if (changed.length) notify('请求目标或环境已改变，已清空回填的认证信息。', 'info')
    },
    { flush: 'sync' },
  )
  const response = deskUI.derive(() => tab.value.response)
  function readComparison() {
    if (!response.value?.body || response.value.binary) throw new Error('请先发送请求并获取非空文本响应。')
    return {
      text: response.value.body,
      label: '响应体 · ' + response.value.status,
    }
  }
  const dirty = (t) => JSON.stringify(t.spec) !== t.baseline
  const stale = deskUI.derive(
    () => tab.value.env !== activeEnvId.value || tab.value.sent !== messageSnapshot(spec.value),
  )
  const panes = deskUI.derive(() => [
    {
      name: '查询参数',
      count: spec.value.params.filter((p) => p.enabled && p.key).length,
    },
    {
      name: '请求头',
      count: spec.value.headers.filter((p) => p.enabled && p.key).length,
    },
    {
      name: '请求体',
      count: spec.value.bodyType !== '无' && !noBody.value ? 1 : 0,
    },
    {
      name: '认证',
      icon: Shield,
    },
    {
      name: '设置',
      icon: Settings2,
    },
  ])
  const noBody = deskUI.derive(() => ['GET', 'HEAD'].includes(spec.value.method))
  const urlInput = deskUI.cell()
  const focusUrl = deskUI.cell(false)
  const maximized = deskUI.cell(false)
  const tabbar = deskUI.cell()
  const editor = deskUI.cell()
  const composerHeight = deskUI.cell(null)
  const composer = deskUI.cell()
  const composerPercent = deskUI.cell(46)
  const observeSize = new ResizeObserver(() => {
    if (composer.value && editor.value?.clientHeight) {
      composerPercent.value = Math.round((composer.value.offsetHeight / editor.value.scrollHeight) * 100)
    }
  })
  function selectTab(id) {
    active.value = id
    maximized.value = false
    deskUI.afterPaint(() =>
      tabbar.value?.querySelector('.active')?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      }),
    )
  }
  function open(specification = request(), draft = false) {
    let found = specification.id && tabs.value.find((t) => t.spec.id === specification.id)
    if (!found) {
      found = makeTab(specification, draft)
      tabs.value.push(found)
    }
    selectTab(found.id)
    closeSidebar()
    if (!specification.url) deskUI.afterPaint(() => urlInput.value?.focus())
  }
  function duplicate() {
    const next = withoutAuth(spec.value)
    if (hasSensitiveFields(next)) {
      return notify('参数或正文可能包含明文凭证，请改用环境变量后再复制。', 'error')
    }
    delete next.id
    delete next.group
    delete next.local
    delete next.persist
    delete next.temporary
    next.name = next.name.slice(0, 55) + ' 副本'
    next.replay = false
    const pane = tab.value.pane
    open(next, true)
    tab.value.pane = pane
    notify('已创建副本，未复制认证凭据和常见密钥请求头。', 'info')
  }
  const pendingClose = deskUI.cell(null)
  function closeTab(t) {
    if (dirty(t) || t.controller) {
      pendingClose.value = t
      show('关闭请求')
      return
    }
    discard(t)
  }
  function discard(t) {
    t.controller?.abort()
    const index = tabs.value.indexOf(t)
    tabs.value.splice(index, 1)
    if (!tabs.value.length) open()
    else if (active.value === t.id) selectTab(tabs.value[Math.max(0, index - 1)].id)
  }
  function editUrl(value) {
    spec.value.url = value
    spec.value.params = syncParams(value, spec.value.params)
  }
  function updateUrl() {
    spec.value.url = withParams(spec.value.url, spec.value.params)
  }
  function formatBody() {
    try {
      spec.value.body = formatJSON(spec.value.body)
    } catch {
      notify('请检查 JSON 格式及格式化后的大小（不超过 1 MiB）', 'error')
    }
  }
  const modal = deskUI.cell()
  const mode = deskUI.cell('')
  const dialogError = deskUI.cell('')
  const saveDraft = deskUI.cell({})
  const curlText = deskUI.cell('')
  const importSource = deskUI.cell('')
  const code = deskUI.cell()
  function beginImport(source = '') {
    importSource.value = source
    show('导入 cURL')
  }
  function pasteCurl(event) {
    const text = event.clipboardData?.getData('text/plain')
    if (!/^\s*curl(?:\.exe)?\s/.test(text)) return
    event.preventDefault()
    beginImport(text)
  }
  function importRequest(data) {
    modal.value.close()
    open(data, true)
    if (data.bodyType !== '无') tab.value.pane = '请求体'
    notify('已导入草稿，请核对地址和凭证后手动发送。', 'info')
  }
  function resetDialog() {
    curlText.value = ''
    importSource.value = ''
    pendingClose.value = null
    envDraft.value = null
    draftBefore.value = ''
    mode.value = ''
  }
  function findResponse() {
    closeSidebar()
    tab.value.detail = '响应体'
    deskUI.afterPaint(() => code.value?.openFind())
  }
  function show(kind) {
    dialogError.value = ''
    mode.value = kind
    deskUI.afterPaint(() => {
      if (!modal.value.open) modal.value.showModal()
    })
  }
  function canDiscardEnvironment() {
    return !editingEnv.value || confirm('当前环境有未应用的修改。放弃修改吗？')
  }
  function closeDialog() {
    if (canDiscardEnvironment()) modal.value.close()
  }
  function editEnvironment(
    index = environments.value.findIndex((e) => e.id === activeEnvId.value),
    copy = false,
  ) {
    if (!canDiscardEnvironment()) return false
    const source = environments.value[draftIndex.value]
    draftIndex.value = index
    envDraft.value =
      index < environments.value.length
        ? clone(environments.value[index])
        : copy
          ? copyEnvironment(source, environments.value)
          : {
              id: crypto.randomUUID(),
              name: '新环境',
              remember: false,
              variables: [field('baseUrl')],
            }
    draftBefore.value = JSON.stringify(envDraft.value)
    show('环境管理')
    if (index >= environments.value.length)
      deskUI.afterPaint(() => {
        envName.value?.focus()
        envName.value?.select()
      })
    return true
  }
  function changeEnvironment(event) {
    if (!editEnvironment(Number(event.target.value))) event.target.value = draftIndex.value
  }
  function replaceEnvironments(next) {
    try {
      const templates = serializeTemplates(next)
      if (templates !== serializeTemplates(environments.value)) {
        if (templates === '[]') localStorage.removeItem(templateKey)
        else localStorage.setItem(templateKey, templates)
      }
    } catch {
      dialogError.value = '无法更新浏览器模板，请检查存储空间或权限。'
      return false
    }
    environments.value = next
    return true
  }
  function removeEnvironment() {
    const item = environments.value[draftIndex.value]
    if (!item || item.builtin) return
    const active = item.id === activeEnvId.value
    const fallback = active ? '将切换至' + defaults[0].name + '，已有响应仍会保留。' : ''
    if (!confirm('确认删除「' + item.name + '」及其本机模板吗？本次编辑也会丢弃。' + fallback)) return
    const next = environments.value.filter((e) => e.id !== item.id)
    if (!replaceEnvironments(next)) return
    if (active) activeEnvId.value = defaults[0].id
    modal.value.close()
    notify(active ? '已删除环境，已切换至' + defaults[0].name + '。' : '已删除环境。')
  }
  function commitEnv() {
    const draft = envDraft.value
    if (draft.id !== 'local') {
      const variables = draft.variables.filter((v) => v.key)
      if (draft.variables.some((v) => !v.key && v.value)) return (dialogError.value = '请补全变量名。')
      if (
        variables.some((v) => !validVariableName(v.key)) ||
        new Set(variables.map((v) => v.key)).size !== variables.length
      ) {
        return (dialogError.value = '变量名仅支持字母、数字、下划线、点和短横线，且不能重复。')
      }
      const name = draft.name.trim()
      if (!name || environments.value.some((e) => e.id !== draft.id && e.name === name)) {
        return (dialogError.value = '请填写不重复的环境名称。')
      }
      const previous = environments.value[draftIndex.value]
      const next = [...environments.value]
      next[draftIndex.value] = {
        ...draft,
        name,
        variables,
      }
      if (!replaceEnvironments(next)) return
      if (previous && JSON.stringify(previous.variables) !== JSON.stringify(variables)) {
        tabs.value
          .filter((t) => t.env === draft.id)
          .forEach((t) => {
            t.env = null
          })
      }
    }
    activeEnvId.value = draft.id
    modal.value.close()
    closeSidebar()
    notify('已切换至' + env.value.name)
  }
  function beginSave() {
    if (pendingClose.value) selectTab(pendingClose.value.id)
    saveDraft.value = {
      name: spec.value.name,
      group: ((spec.value.local || spec.value.documentSource) && spec.value.group) || '我的接口',
      persist: !!spec.value.persist,
    }
    show('保存请求')
  }
  function store(items) {
    try {
      const persistent = (entries) => JSON.stringify(entries.filter((item) => item.persist))
      if (persistent(items) !== persistent(saved.value)) localStorage.setItem(storeKey, persistent(items))
    } catch {
      dialogError.value = '无法写入浏览器存储，请检查存储空间或权限'
      return false
    }
    saved.value = items
    return true
  }
  function save() {
    const { name, group, persist } = saveDraft.value
    if (!name.trim() || !group.trim()) return (dialogError.value = '请填写请求名称和集合')
    const id = spec.value.local ? spec.value.id : crypto.randomUUID()
    const meta = {
      local: true,
      temporary: false,
      id,
      name: name.trim(),
      group: group.trim(),
      persist,
    }
    const record = {
      ...withoutAuth(spec.value),
      ...meta,
    }
    if (hasSensitiveFields(record)) {
      dialogError.value = '参数或正文可能包含明文凭证，请改用环境变量后再保存。'
      return
    }
    if (URL.canParse(record.url) && (new URL(record.url).username || new URL(record.url).password)) {
      dialogError.value = '请先将地址中的凭证移至认证面板'
      return
    }
    if (!store([record, ...saved.value.filter((item) => item.id !== id)])) return
    Object.assign(spec.value, meta)
    tab.value.baseline = JSON.stringify(spec.value)
    query.value = ''
    folded.value.delete(meta.group)
    panel.value = 'collection'
    if (pendingClose.value) discard(pendingClose.value)
    modal.value.close()
    notify(persist ? '已保存到当前浏览器' : '已保存到当前会话')
  }
  function remove(item) {
    if (!confirm('确认从集合中删除「' + item.name + '」吗？')) return
    if (!store(saved.value.filter((s) => s.id !== item.id))) return
    const t = tabs.value.find((t) => t.spec.id === item.id)
    if (t) {
      delete t.spec.id
      delete t.spec.local
      delete t.spec.persist
    }
  }
  function clearTemporary() {
    const ids = new Set(saved.value.filter((s) => s.temporary && !s.persist).map((s) => s.id))
    if (!confirm('移除本页临时导入的 ' + ids.size + ' 个请求？已打开的标签将保留为未保存草稿。')) return
    saved.value = saved.value.filter((s) => !ids.has(s.id))
    for (const { spec } of tabs.value) {
      if (!ids.has(spec.id)) continue
      delete spec.id
      delete spec.local
      delete spec.temporary
    }
  }
  async function send() {
    const t = tab.value
    if (t.controller) return t.controller.abort()
    const controller = new AbortController()
    try {
      verifyTarget(t)
      const payload = compile(t.spec, env.value.variables)
      const destination = new URL(payload.url)
      const local = destination.origin === location.origin && destination.pathname.startsWith('/demo/')
      if (t.spec.documentSource) {
        // Confirm the resolved host, without revealing private environment values in the path.
        const template = t.spec.url.trim().split('?')[0]
        const path = env.value.id === 'local' ? template.replace(/^\{\{baseUrl\}\}/, '') : template
        const target = destination.origin + (path.includes('{{') ? '/…' : destination.pathname)
        const prompt =
          '请核对导入请求的实际目标（不展示查询参数）。\n' +
          payload.method +
          '  ' +
          target +
          '\n\n请确认参数、正文及认证信息可发送至该服务。'
        if (!confirm(prompt)) return
      } else if (!local && !['GET', 'HEAD', 'OPTIONS'].includes(payload.method) && t.spec.example) {
        if (
          !confirm(
            '示例请求已指向其他服务。确认向 ' + destination.origin + ' 发送 ' + payload.method + ' 吗？',
          )
        )
          return
      }
      t.controller = controller
      t.error = ''
      t.response = null
      if (t.detail !== '校验') t.detail = '响应体'
      t.sent = messageSnapshot(t.spec)
      t.env = activeEnvId.value
      const original = JSON.stringify(t.spec)
      const sample = local && samples.find((item) => original === JSON.stringify(item))
      const log = {
        status: undefined,
        spec: sample || (t.spec.replay && !hasSensitiveFields(t.spec) ? withoutAuth(t.spec) : null),
        method: t.spec.method,
        time: new Date().toLocaleTimeString('zh-CN'),
      }
      t.response = await sendHttp(payload, controller.signal)
      log.status = t.response.status
      history.value.unshift(log)
      history.value.length = Math.min(history.value.length, 50)
    } catch (error) {
      if (t.response) notify(error.message, 'error')
      else t.error = controller.signal.aborted ? '请求已取消' : error.message
    } finally {
      t.controller = null
    }
  }
  function openHistory(item) {
    open({
      ...clone(item.spec),
      id: undefined,
      local: false,
      persist: false,
    })
  }
  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value)
      notify('已复制到剪贴板')
      return true
    } catch {
      notify('无法访问剪贴板，请手动选择文本复制', 'error')
      return false
    }
  }
  function showCurl() {
    try {
      verifyTarget(tab.value)
      curlText.value = curl(compile(spec.value, env.value.variables))
      show('导出 cURL')
    } catch (error) {
      notify(error.message, 'error')
    }
  }
  function download() {
    const { body, binary, rawBase64 } = response.value
    const data =
      binary || typeof rawBase64 === 'string'
        ? Uint8Array.from(atob(rawBase64 ?? body), (ch) => ch.charCodeAt(0))
        : body
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([data], {
        type: 'application/octet-stream',
      }),
    )
    link.download = binary ? 'response.bin' : 'response.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  const formatBytes = (bytes) => (bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB')
  const statusClass = (code) => (code >= 400 ? 'bad' : code >= 300 ? 'redirect' : 'success')
  function resizeByKey(event) {
    const current = event.currentTarget.previousElementSibling.offsetHeight
    const min = 205
    const max = Math.max(min, editor.value.clientHeight - 150)
    const positions = {
      Home: min,
      End: max,
      ArrowUp: current - 24,
      ArrowDown: current + 24,
      Enter: null,
    }
    if (!Object.hasOwn(positions, event.key)) return
    event.preventDefault()
    const target = positions[event.key]
    composerHeight.value = target === null ? null : Math.max(min, Math.min(max, target))
  }
  function drag(event) {
    const handle = event.currentTarget
    const { top, height } = editor.value.getBoundingClientRect()
    handle.setPointerCapture(event.pointerId)
    handle.onpointermove = (e) => {
      composerHeight.value = Math.max(205, Math.min(height - 150, e.clientY - top))
    }
    handle.onlostpointercapture = () => {
      handle.onpointermove = null
    }
  }
  function beforeUnload(e) {
    if (!runner.value?.running && !editingEnv.value && !tabs.value.some((t) => dirty(t) || t.controller))
      return
    e.preventDefault()
    e.returnValue = true
  }
  function keyboard(e) {
    if (e.isComposing || e.defaultPrevented || document.querySelector('dialog[open], .overlay')) return
    if (e.key === 'Escape') maximized.value = false
    if (!e.ctrlKey && !e.metaKey) return
    if (e.key.toLowerCase() === 'f' && !e.shiftKey && response.value?.body) {
      e.preventDefault()
      findResponse()
    }
    if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault()
      send()
    }
    if (e.key.toLowerCase() === 's') {
      e.preventDefault()
      beginSave()
    }
  }
  deskUI.mountEffect(() => {
    observeSize.observe(composer.value)
    observeSize.observe(editor.value)
    window.addEventListener('keydown', keyboard)
    window.addEventListener('beforeunload', beforeUnload)
    if (managed) urlInput.value?.focus()
    else send()
  })
  deskUI.cleanupEffect(() => {
    observeSize.disconnect()
    window.removeEventListener('keydown', keyboard)
    window.removeEventListener('beforeunload', beforeUnload)
    tabs.value.forEach((t) => t.controller?.abort())
  })
  return () => (
    <>
      <Shell
        {...deskUI.attributeProps($input)}
        panel={panel.value}
        onUpdatePanel={($value: any) => {
          panel.value = $value
        }}
        nav={nav}
        actions={actions}
        openTabs={switchTabs.value}
        readComparison={readComparison}
        tools={
          <>
            <button
              title={'环境管理'}
              className={'btn api-env-btn'}
              onClick={($event: any) => {
                editEnvironment()
              }}
            >
              <Globe2 size={15} />
              <span className={'truncate'}>{deskUI.text(env.value.name)}</span>
              <ChevronDown size={13} />
            </button>
            <button
              title={'导入 cURL'}
              aria-label={'导入 cURL'}
              className={'btn api-import-button'}
              onClick={($event: any) => {
                beginImport()
              }}
            >
              <ClipboardPaste size={15} />
              <span className={'optional'}>{'导入 cURL'}</span>
            </button>
            <button
              title={'新建请求'}
              className={'btn primary'}
              onClick={($event: any) => {
                open()
              }}
            >
              <Plus size={16} />
              <span className={'optional'}>{'新建请求'}</span>
            </button>
          </>
        }
        sidebar={
          <>
            {panel.value === 'collection' ? (
              <React.Fragment>
                <div className={'side-head'}>
                  {' 接口集合'}
                  <span className={'spacer'} />
                  <button title={'集合运行器'} onClick={showRunner} className={'btn sm ghost'}>
                    <CirclePlay size={15} />
                    {'运行集合'}
                  </button>
                  <button
                    title={'新建请求'}
                    className={'icon-btn'}
                    onClick={($event: any) => {
                      open()
                    }}
                  >
                    <Plus size={17} />
                  </button>
                </div>
                <label className={'side-search'}>
                  <Search size={14} />
                  <input
                    value={query.value ?? ''}
                    placeholder={'搜索接口、路径或方法'}
                    aria-label={'搜索接口'}
                    onChange={($event: any) => {
                      query.value = $event.target.value
                    }}
                  />
                  {query.value ? (
                    <button
                      title={'清除搜索'}
                      className={'icon-btn'}
                      onClick={($event: any) => {
                        query.value = ''
                      }}
                    >
                      <X size={13} />
                    </button>
                  ) : null}
                </label>
                <div className={'api-docs-trigger'}>
                  <button aria-label={'导入接口文档'} onClick={showDocuments} className={'btn sm'}>
                    <FileInput size={14} />
                    {'导入接口文档'}
                  </button>
                  {saved.value.some((s) => s.temporary && !s.persist) ? (
                    <button title={'清空临时导入'} onClick={clearTemporary} className={'icon-btn'}>
                      <Trash2 size={14} />
                    </button>
                  ) : null}
                </div>
                <div className={'tree api-tree'}>
                  {deskUI.entries(groups.value).map(([[group, items]], $index0) => (
                    <section key={group}>
                      <button
                        aria-expanded={isOpen(group)}
                        className={'tree-row api-group'}
                        onClick={($event: any) => {
                          fold(group)
                        }}
                      >
                        <deskUI.Dynamic
                          as={isOpen(group) ? ChevronDown : ChevronRight}
                          size={14}
                          className={'muted'}
                        />
                        <deskUI.Dynamic
                          as={isOpen(group) ? FolderOpen : Folder}
                          size={17}
                          className={'api-folder'}
                        />
                        <span className={'truncate'}>{deskUI.text(group)}</span>
                        <span className={'spacer'} />
                        <span className={'api-count'}>{deskUI.text(items.length)}</span>
                      </button>
                      {isOpen(group) ? (
                        <div className={'api-branch'}>
                          {deskUI.entries(items).map(([item], $index1) => (
                            <div key={item.id} className={'api-leaf'}>
                              <button
                                title={item.name + ' · ' + item.url}
                                className={deskUI.classes('tree-row', {
                                  active: spec.value.id === item.id,
                                })}
                                onClick={($event: any) => {
                                  open(item)
                                }}
                              >
                                <span className={deskUI.classes('api-method', item.method)}>
                                  {deskUI.text(item.method)}
                                </span>
                                <span className={'truncate'}>{deskUI.text(item.name)}</span>
                              </button>
                              {item.local ? (
                                <button
                                  title={'删除请求'}
                                  className={'icon-btn api-remove'}
                                  onClick={($event: any) => {
                                    remove(item)
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  ))}
                  {!groups.value.size ? (
                    <div className="api-empty">
                      {query.value.trim() ? '没有匹配的请求' : (
                        <>
                          <FolderOpen size={28} strokeWidth={1.4} />
                          <strong>还没有保存的请求</strong>
                          <span>保存请求或导入接口文档后，可在这里按集合查找。</span>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
                {!managed && (
                  <div className={'api-demo'}>
                    <Server size={17} />
                    <div>
                      <strong>{'本地示例服务'}</strong>
                      <span className={'mono'}>{deskUI.text(localHost)}</span>
                    </div>
                    <button
                      title={'复制示例服务地址'}
                      className={'icon-btn'}
                      onClick={($event: any) => {
                        copy(baseUrl)
                      }}
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                )}
              </React.Fragment>
            ) : panel.value === 'history' ? (
              <React.Fragment>
                <div className={'side-head'}>
                  {'请求历史 '}
                  <button
                    title={'清空历史'}
                    disabled={!history.value.length}
                    className={'icon-btn'}
                    onClick={($event: any) => {
                      history.value = []
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className={'tree'}>
                  {deskUI.entries(history.value).map(([item, i], $index2) => (
                    <button
                      key={i}
                      disabled={!item.spec}
                      className={'tree-row api-history'}
                      onClick={($event: any) => {
                        openHistory(item)
                      }}
                    >
                      <span className={deskUI.classes('api-method', item.method)}>
                        {deskUI.text(item.method)}
                      </span>
                      <span className={'truncate'}>
                        {deskUI.text(item.spec?.name || '仅记录状态')}
                        <small>{deskUI.text(item.time)}</small>
                      </span>
                      <span className={'spacer'} />
                      <span className={deskUI.classes('api-badge', statusClass(item.status))}>
                        {deskUI.text(item.status)}
                      </span>
                    </button>
                  ))}
                  {!history.value.length ? <div className={'api-empty'}>{'暂无请求记录'}</div> : null}
                </div>
                <p className={'api-note'}>
                  {'本页保留最近 50 条记录。示例可直接打开。自定义请求需在「设置」中开启保留内容才能重放。'}
                </p>
              </React.Fragment>
            ) : (
              <React.Fragment>
                <div className={'side-head'}>
                  {'环境变量 '}
                  <button
                    title={'新增环境'}
                    className={'icon-btn'}
                    onClick={($event: any) => {
                      editEnvironment(environments.value.length)
                    }}
                  >
                    <Plus size={17} />
                  </button>
                </div>
                <div className={'tree'}>
                  {deskUI.entries(environments.value).map(([item, i], $index3) => (
                    <button
                      key={item.id}
                      className={deskUI.classes('tree-row', {
                        active: item.id === activeEnvId.value,
                      })}
                      onClick={($event: any) => {
                        editEnvironment(i)
                      }}
                    >
                      <Globe2 size={15} />
                      <span className={'truncate'}>{deskUI.text(item.name)}</span>
                      <span className={'spacer'} />
                      {item.id === activeEnvId.value ? <CircleCheck size={15} /> : null}
                    </button>
                  ))}
                </div>
                <p className={'api-note'}>
                  {'点击环境进行编辑或切换。可选择记住环境名称和变量名，刷新后变量值清空。'}
                </p>
              </React.Fragment>
            )}
          </>
        }
        status={
          <>
            <span className={'dot'} />
            <span>{deskUI.text(env.value.name)}</span>
            <span className={'optional'}>{'·'}</span>
            <span className={'optional'}>
              {deskUI.text(tabs.value.length)}
              {' 个标签页'}
            </span>
          </>
        }
        help={
          <>
            <p>
              <kbd>{'Ctrl / ⌘'}</kbd>
              {' + '}
              <kbd>{'Enter'}</kbd>
              {' 发送或取消请求，'}
              <kbd>{'Ctrl / ⌘'}</kbd>
              {' + '}
              <kbd>{'S'}</kbd>
              {' 保存。'}
            </p>
            <p>
              <kbd>{'Ctrl / ⌘'}</kbd>
              {' + '}
              <kbd>{'F'}</kbd>
              {' 查找响应正文。直接把 cURL 命令粘贴到地址栏，可预览并导入草稿。'}
            </p>
            <p>
              {
                '在集合侧栏选择「导入接口文档」，可预览本地 Postman v2.1 或 OpenAPI 3 的 JSON 文件，选为草稿或临时集合。'
              }
            </p>
            <p>
              {'拖动分隔线调整响应区高度，双击恢复。请求中的 '}
              <code>{'{{baseUrl}}'}</code>
              {' 指向当前环境的服务地址。内置示例只模拟写入。'}
            </p>
          </>
        }
      >
        <div ref={deskUI.attach(tabbar)} className={'tabbar api-tabbar'}>
          {deskUI.entries(tabs.value).map(([t], $index4) => (
            <div
              key={t.id}
              className={deskUI.classes('tab', {
                active: t.id === active.value,
              })}
            >
              <button
                onClick={($event: any) => {
                  selectTab(t.id)
                }}
              >
                <span className={deskUI.classes('api-method', t.spec.method)}>
                  {deskUI.text(t.spec.method)}
                </span>
                <span className={'truncate'}>{deskUI.text(t.spec.name)}</span>
                {dirty(t) ? <span title={'有未保存的修改'} className={'api-changed'} /> : null}
              </button>
              <button
                title={'关闭' + t.spec.name}
                className={'api-close'}
                onClick={($event: any) => {
                  closeTab(t)
                }}
              >
                <X size={13} />
              </button>
            </div>
          ))}
          <button
            title={'打开新标签页'}
            className={'icon-btn'}
            onClick={($event: any) => {
              open()
            }}
          >
            <Plus size={17} />
          </button>
        </div>
        <div ref={deskUI.attach(editor)} className={'api-editor'}>
          <section
            ref={deskUI.attach(composer)}
            className={'api-compose'}
            style={deskUI.styles(
              !maximized.value ? {} : { display: 'none' },
              composerHeight.value
                ? {
                    height: composerHeight.value + 'px',
                  }
                : {},
            )}
          >
            <div className={'api-action'}>
              <Folder size={16} className={'api-folder'} />
              <span className={'muted truncate'}>{deskUI.text(spec.value.group || '草稿')}</span>
              <ChevronRight size={13} className={'muted'} />
              <strong className={'truncate'}>{deskUI.text(spec.value.name)}</strong>
              <span className={'spacer'} />
              <button
                title={'集合运行器'}
                aria-label={'集合运行器'}
                onClick={showRunner}
                className={'icon-btn'}
              >
                <CirclePlay size={17} />
              </button>
              <button
                title={'创建请求副本'}
                aria-label={'创建请求副本'}
                onClick={duplicate}
                className={'icon-btn'}
              >
                <CopyPlus size={15} />
              </button>
              <button title={'导出 cURL'} onClick={showCurl} className={'btn sm ghost'}>
                <CodeXml size={16} />
                {'cURL'}
              </button>
              <button title={'保存请求 (Ctrl / ⌘ + S)'} onClick={beginSave} className={'btn sm'}>
                <Save size={14} />
                {'保存'}
              </button>
            </div>
            <div className={'api-request'}>
              <div className={'api-address'}>
                <label className={deskUI.classes('api-verb', spec.value.method)}>
                  <select
                    value={spec.value.method ?? ''}
                    aria-label={'请求方法'}
                    onChange={($event: any) => {
                      spec.value.method = $event.target.value
                    }}
                  >
                    {deskUI.entries(methods).map(([method], $index5) => (
                      <option key={method}>{deskUI.text(method)}</option>
                    ))}
                  </select>
                  <ChevronDown size={14} />
                </label>
                <div className={'api-url mono'}>
                  {!focusUrl.value && spec.value.url ? (
                    <div aria-hidden={'true'} className={'api-formatted'}>
                      {deskUI.entries(spec.value.url.split(/({{[\w.-]+}})/g)).map(([part, i], $index6) => (
                        <span
                          key={i}
                          className={deskUI.classes({
                            variable: i % 2,
                          })}
                        >
                          {deskUI.text(part)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <input
                    ref={deskUI.attach(urlInput)}
                    value={spec.value.url}
                    aria-label={'请求地址'}
                    autoComplete={'off'}
                    spellCheck={'false'}
                    placeholder={'输入请求地址或使用环境变量'}
                    onPaste={pasteCurl}
                    onFocus={($event: any) => {
                      focusUrl.value = true
                    }}
                    onBlur={($event: any) => {
                      focusUrl.value = false
                    }}
                    onKeyDown={($event: any) => {
                      if (
                        $event.key === 'Enter' &&
                        !$event.ctrlKey &&
                        !$event.altKey &&
                        !$event.shiftKey &&
                        !$event.metaKey
                      ) {
                        if (!$event.isComposing && !$event.repeat) {
                          $event.preventDefault()
                          send()
                        }
                      }
                    }}
                    onChange={($event: any) => {
                      editUrl($event.target.value)
                    }}
                  />
                </div>
              </div>
              <button
                title={'发送或取消请求 (Ctrl / ⌘ + Enter)'}
                onClick={send}
                className={deskUI.classes('btn primary api-send', {
                  pending: tab.value.controller,
                })}
              >
                <deskUI.Dynamic as={tab.value.controller ? Square : Send} size={16} />{' '}
                {deskUI.text(tab.value.controller ? '取消' : '发送')}{' '}
                <CornerDownLeft size={12} className={'optional'} />
              </button>
            </div>
            <div className={'api-panes'}>
              {deskUI.entries(panes.value).map(([item], $index7) => (
                <button
                  key={item.name}
                  className={deskUI.classes({
                    active: item.name === tab.value.pane,
                  })}
                  onClick={($event: any) => {
                    tab.value.pane = item.name
                  }}
                >
                  {item.icon ? <deskUI.Dynamic as={item.icon} size={14} /> : null} {deskUI.text(item.name)}
                  {item.count ? <span className={'api-count'}>{deskUI.text(item.count)}</span> : null}
                </button>
              ))}
            </div>
            <div className={'api-fields'}>
              {tab.value.pane === '查询参数' ? (
                <Pairs rows={spec.value.params} title={'参数'} notes={true} onEdit={updateUrl} />
              ) : tab.value.pane === '请求头' ? (
                <Pairs rows={spec.value.headers} title={'请求头'} notes={true} />
              ) : tab.value.pane === '请求体' ? (
                <React.Fragment>
                  {noBody.value ? (
                    <div className={'api-empty'}>
                      {deskUI.text(spec.value.method)}
                      {' 请求不携带请求体'}
                    </div>
                  ) : (
                    <div className={'api-body-input'}>
                      <div className={'api-form-row'}>
                        {deskUI.entries(['无', 'JSON', '表单', '文本']).map(([option], $index8) => (
                          <label key={option}>
                            <input
                              checked={spec.value.bodyType === option}
                              type={'radio'}
                              value={option}
                              onChange={($event: any) => {
                                spec.value.bodyType = option
                              }}
                            />
                            {deskUI.text(option)}
                          </label>
                        ))}
                        <span className={'spacer'} />
                        {spec.value.bodyType === 'JSON' ? (
                          <button onClick={formatBody} className={'btn sm ghost'}>
                            <Braces size={14} />
                            {'格式化'}
                          </button>
                        ) : null}
                      </div>
                      {spec.value.bodyType === '表单' ? (
                        <React.Fragment>
                          <Pairs rows={spec.value.form} title={'字段'} notes={true} />
                          <span className={'api-hint mono'}>{'application/x-www-form-urlencoded'}</span>
                        </React.Fragment>
                      ) : spec.value.bodyType !== '无' ? (
                        <textarea
                          value={spec.value.body ?? ''}
                          aria-label={'请求体内容'}
                          spellCheck={'false'}
                          placeholder={'输入请求体'}
                          className={'mono'}
                          onChange={($event: any) => {
                            spec.value.body = $event.target.value
                          }}
                        />
                      ) : null}
                    </div>
                  )}
                </React.Fragment>
              ) : tab.value.pane === '认证' ? (
                <div className={'api-form-row api-auth'}>
                  <select
                    value={spec.value.auth ?? ''}
                    aria-label={'认证方式'}
                    className={'input'}
                    onChange={($event: any) => {
                      spec.value.auth = $event.target.value
                    }}
                  >
                    <option>{'无需认证'}</option>
                    <option>{'Bearer Token'}</option>
                    <option>{'Basic Auth'}</option>
                  </select>
                  {spec.value.auth === 'Bearer Token' ? (
                    <input
                      value={spec.value.token ?? ''}
                      type={'password'}
                      autoComplete={'off'}
                      aria-label={'Bearer Token'}
                      placeholder={'输入 Token 或环境变量'}
                      className={'input'}
                      onChange={($event: any) => {
                        spec.value.token = $event.target.value
                      }}
                    />
                  ) : null}
                  {spec.value.auth === 'Basic Auth' ? (
                    <React.Fragment>
                      <input
                        value={spec.value.user ?? ''}
                        autoComplete={'off'}
                        aria-label={'用户名'}
                        placeholder={'用户名'}
                        className={'input'}
                        onChange={($event: any) => {
                          spec.value.user = $event.target.value
                        }}
                      />
                      <input
                        value={spec.value.password ?? ''}
                        type={'password'}
                        autoComplete={'off'}
                        aria-label={'密码'}
                        placeholder={'密码'}
                        className={'input'}
                        onChange={($event: any) => {
                          spec.value.password = $event.target.value
                        }}
                      />
                    </React.Fragment>
                  ) : null}
                  {import.meta.env.MODE === 'classroom' ? (
                    <span className="api-hint">认证信息仅用于当前标签页</span>
                  ) : (
                    <div className="api-auth-vault">
                      <ProfilePicker
                        key={tab.value.id + ':' + JSON.stringify(target.value)}
                        kind="api"
                        value={credentials.value ?? {}}
                        canSave={!!credentials.value}
                        onLoad={unlockCredentials}
                      />
                      <div className="api-hint">
                        {target.value ? (
                          <>
                            <strong>{env.value.name}</strong> · <code>{target.value.origin}</code>
                            <span> · 仅加密保存当前认证方式的凭据，切换目标或环境会清空回填内容。</span>
                          </>
                        ) : '请先填写可解析的请求地址，认证配置仅能在相同目标和环境中解锁。'}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className={'api-form-row api-auth'}>
                  <label>
                    {'超时（秒）'}
                    <input
                      value={spec.value.timeout ?? ''}
                      type={'number'}
                      min={'1'}
                      max={'60'}
                      className={'input'}
                      onChange={($event: any) => {
                        spec.value.timeout = deskUI.numberInput($event.target.value)
                      }}
                    />
                  </label>
                  <span className={'api-hint'}>{'支持 1–60 秒 · 校验 TLS 证书 · 不自动跟随重定向'}</span>
                  <label className={'api-history-pref'}>
                    <input
                      checked={!!spec.value.replay}
                      type={'checkbox'}
                      onChange={($event: any) => {
                        spec.value.replay = $event.target.checked
                      }}
                    />
                    {'在本页历史中保留此请求的地址、参数、非认证请求头和正文，供再次打开。'}
                  </label>
                </div>
              )}
            </div>
          </section>
          <div
            title={'拖动或使用上下键调整高度，双击或按回车恢复'}
            role={'separator'}
            tabIndex={0}
            aria-label={'请求与响应区域高度'}
            aria-orientation={'horizontal'}
            aria-valuenow={composerPercent.value}
            onKeyDown={resizeByKey}
            onPointerDown={drag}
            className={'api-divider'}
            style={deskUI.styles(!maximized.value ? {} : { display: 'none' })}
            onDoubleClick={($event: any) => {
              composerHeight.value = null
            }}
          />
          <section className={'api-response'}>
            <div className={'api-response-head'}>
              <strong>{'响应'}</strong>
              {response.value ? (
                <React.Fragment>
                  <span className={deskUI.classes('api-badge', statusClass(response.value.status))}>
                    <span className={'api-light'} />
                    {deskUI.text(response.value.status)} {deskUI.text(response.value.statusText)}
                  </span>
                  <span title={'收到响应头 ' + response.value.ttfb + ' ms'} className={'api-meta'}>
                    <Clock3 size={14} />
                    {deskUI.text(response.value.ms)}
                    {' ms'}
                  </span>
                  <span className={'api-meta'}>
                    <Database size={13} />
                    {deskUI.text(formatBytes(response.value.bytes))}
                  </span>
                  {stale.value ? <span className={'api-hint optional'}>{'上次响应'}</span> : null}
                </React.Fragment>
              ) : null}
              <span className={'spacer'} />
              {response.value?.body ? (
                <button
                  title={'查找响应内容'}
                  aria-label={'查找响应内容'}
                  onClick={findResponse}
                  className={'icon-btn'}
                >
                  <Search size={15} />
                </button>
              ) : null}
              {response.value ? (
                <button
                  title={'复制响应体'}
                  className={'icon-btn'}
                  onClick={($event: any) => {
                    copy(response.value.body)
                  }}
                >
                  <Copy size={15} />
                </button>
              ) : null}
              {response.value ? (
                <button title={'下载响应体'} onClick={download} className={'icon-btn'}>
                  <ArrowDownToLine size={16} />
                </button>
              ) : null}
              <button
                title={maximized.value ? '还原' : '展开响应'}
                className={'icon-btn'}
                onClick={($event: any) => {
                  maximized.value = !maximized.value
                }}
              >
                <deskUI.Dynamic as={maximized.value ? Minimize2 : Expand} size={16} />
              </button>
            </div>
            {response.value ? (
              <React.Fragment>
                <div className={'api-panes'}>
                  <button
                    className={deskUI.classes({
                      active: tab.value.detail === '响应体',
                    })}
                    onClick={($event: any) => {
                      tab.value.detail = '响应体'
                    }}
                  >
                    {'响应体'}
                  </button>
                  <button
                    className={deskUI.classes({
                      active: tab.value.detail === '响应头',
                    })}
                    onClick={($event: any) => {
                      tab.value.detail = '响应头'
                    }}
                  >
                    {' 响应头'}
                    <span className={'api-count'}>{deskUI.text(response.value.headers.length)}</span>
                  </button>
                  <button
                    aria-pressed={tab.value.detail === '校验'}
                    className={deskUI.classes({
                      active: tab.value.detail === '校验',
                    })}
                    onClick={($event: any) => {
                      tab.value.detail = '校验'
                    }}
                  >
                    {' 校验'}
                    <span className={'api-count'}>{deskUI.text(tab.value.checks.fields.length + 1)}</span>
                  </button>
                  <span className={'spacer'} />
                  {tab.value.detail === '响应体' && !response.value.binary ? (
                    <div className={'api-toggle'}>
                      <button
                        className={deskUI.classes({
                          chosen: tab.value.pretty,
                        })}
                        onClick={($event: any) => {
                          tab.value.pretty = true
                        }}
                      >
                        <Braces size={13} />
                        {'格式化'}
                      </button>
                      <button
                        className={deskUI.classes({
                          chosen: !tab.value.pretty,
                        })}
                        onClick={($event: any) => {
                          tab.value.pretty = false
                        }}
                      >
                        {'原始'}
                      </button>
                    </div>
                  ) : tab.value.detail === '响应体' && response.value.binary ? (
                    <span className={'api-hint'}>{'Base64'}</span>
                  ) : null}
                </div>
                {tab.value.detail === '响应体' ? (
                  <Code
                    ref={deskUI.attach(code)}
                    key={tab.value.id}
                    response={response.value}
                    pretty={tab.value.pretty}
                  />
                ) : tab.value.detail === '校验' ? (
                  <Checks
                    key={tab.value.id}
                    modelValue={tab.value.checks}
                    onUpdateModelValue={($value: any) => {
                      tab.value.checks = $value
                    }}
                    response={response.value}
                    stale={stale.value}
                  />
                ) : (
                  <div className={'api-header-list mono'}>
                    {deskUI.entries(response.value.headers).map(([[key, value], i], $index9) => (
                      <div key={i}>
                        <span>{deskUI.text(key)}</span>
                        <span>{deskUI.text(value)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </React.Fragment>
            ) : tab.value.controller ? (
              <div className={'api-empty'}>
                <LoaderCircle size={22} className={'api-spin'} />
                {'等待响应…'}
              </div>
            ) : tab.value.error ? (
              <div className={'api-empty api-error'}>
                <CircleAlert size={20} />
                {deskUI.text(tab.value.error)}
              </div>
            ) : spec.value.documentSource ? (
              <div className={'api-empty'}>
                <Shield size={23} />
                {'已从 '}
                {deskUI.text(spec.value.documentSource)}
                {' 导入，发送前请核对地址和参数。'}
              </div>
            ) : (
              <div className={'api-empty'}>
                <Send size={24} />
                {'发送请求后，在这里查看响应'}
              </div>
            )}
          </section>
        </div>
      </Shell>
      <Documents
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(documents)}
        onImport={importDocuments}
      />
      <Runner
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(runner)}
        tabs={tabs.value}
        saved={saved.value}
        environments={environments.value}
      />
      <dialog
        {...deskUI.attributeProps($input)}
        ref={deskUI.attach(modal)}
        aria-label={mode.value}
        onClose={resetDialog}
        className={'modal api-modal'}
        onCancel={($event: any) => {
          $event.preventDefault()
          deskUI.invoke(closeDialog, $event)
        }}
      >
        <div className={'api-modal-head'}>
          <strong>{deskUI.text(mode.value)}</strong>
          <button title={'关闭'} onClick={closeDialog} className={'icon-btn'}>
            <X size={17} />
          </button>
        </div>
        {mode.value === '导入 cURL' ? (
          <CurlImport
            value={importSource.value}
            onImport={importRequest}
            onCancel={($event: any) => {
              modal.value.close()
            }}
          />
        ) : mode.value === '关闭请求' && pendingClose.value ? (
          <React.Fragment>
            <p className={'api-close-note'}>
              {'「'}
              {deskUI.text(pendingClose.value.spec.name)}
              {'」'}
              {deskUI.text(dirty(pendingClose.value) ? '有未保存的修改。' : '')}
              {deskUI.text(pendingClose.value.controller ? '关闭将中止当前请求。' : '')}
            </p>
            <div className={'api-modal-actions'}>
              <button
                className={'btn'}
                onClick={($event: any) => {
                  modal.value.close()
                }}
              >
                {'取消'}
              </button>
              <button
                className={'btn api-error'}
                onClick={($event: any) => {
                  discard(pendingClose.value)
                  modal.value.close()
                }}
              >
                {deskUI.text(dirty(pendingClose.value) ? '放弃修改' : '中止并关闭')}
              </button>
              {dirty(pendingClose.value) ? (
                <button onClick={beginSave} className={'btn primary'}>
                  {'保存并关闭'}
                </button>
              ) : null}
            </div>
          </React.Fragment>
        ) : mode.value === '保存请求' ? (
          <form
            onSubmit={($event: any) => {
              $event.preventDefault()
              deskUI.invoke(save, $event)
            }}
          >
            <label>
              {'请求名称'}
              <input
                value={saveDraft.value.name ?? ''}
                required={true}
                maxLength={60}
                className={'input'}
                onChange={($event: any) => {
                  saveDraft.value.name = $event.target.value
                }}
              />
            </label>
            <label>
              {'集合'}
              <input
                value={saveDraft.value.group ?? ''}
                required={true}
                maxLength={40}
                list={'api-groups'}
                className={'input'}
                onChange={($event: any) => {
                  saveDraft.value.group = $event.target.value
                }}
              />
            </label>
            <datalist id={'api-groups'}>
              {deskUI.entries(new Set(saved.value.map((s) => s.group))).map(([name], $index10) => (
                <option key={name}>{deskUI.text(name)}</option>
              ))}
            </datalist>
            <label className={'api-check'}>
              <input
                checked={!!saveDraft.value.persist}
                type={'checkbox'}
                onChange={($event: any) => {
                  saveDraft.value.persist = $event.target.checked
                }}
              />
              {'保留在此浏览器，下次打开时可用'}
            </label>
            <p className={'api-hint'}>
              {
                '不保存认证面板凭证、常见密钥头和名称含变量且值为明文的请求头。地址、参数、其余请求头和正文会原样保存，请用环境变量代替敏感值。未勾选时仅保留到刷新。'
              }
            </p>
            <div className={'api-modal-actions'}>
              <button
                type={'button'}
                className={'btn'}
                onClick={($event: any) => {
                  modal.value.close()
                }}
              >
                {'取消'}
              </button>
              <button className={'btn primary'}>{'保存请求'}</button>
            </div>
          </form>
        ) : mode.value === '环境管理' && envDraft.value ? (
          <form
            autoComplete={'off'}
            className={'api-environment'}
            onSubmit={($event: any) => {
              $event.preventDefault()
              deskUI.invoke(commitEnv, $event)
            }}
          >
            <div className={'api-form-row'}>
              <select
                aria-label={'切换环境'}
                value={draftIndex.value}
                onChange={changeEnvironment}
                className={'input'}
              >
                {deskUI.entries(environments.value).map(([item, i], $index11) => (
                  <option key={item.id} value={i}>
                    {deskUI.text(item.name)}
                  </option>
                ))}
                {draftIndex.value >= environments.value.length ? (
                  <option value={draftIndex.value}>{'新环境'}</option>
                ) : null}
              </select>
              <button
                type={'button'}
                className={'btn'}
                onClick={($event: any) => {
                  editEnvironment(environments.value.length)
                }}
              >
                <Plus size={15} />
                {'新增环境'}
              </button>
            </div>
            {envDraft.value.id === 'local' ? (
              <React.Fragment>
                <p className={'api-hint'}>{'内置环境只读。示例请求由本机服务处理，不写入真实数据。'}</p>
                <div className={'api-form-row mono'}>
                  {'baseUrl '}
                  <ArrowRight size={14} />
                  {deskUI.text(baseUrl)}
                </div>
              </React.Fragment>
            ) : (
              <React.Fragment>
                {!envDraft.value.builtin ? (
                  <label>
                    {'环境名称'}
                    <input
                      ref={deskUI.attach(envName)}
                      value={envDraft.value.name ?? ''}
                      maxLength={30}
                      required={true}
                      className={'input'}
                      onChange={($event: any) => {
                        envDraft.value.name = $event.target.value
                      }}
                    />
                  </label>
                ) : null}
                <Pairs key={envDraft.value.id} rows={envDraft.value.variables} title={'变量'} masked={true} />
                {!envDraft.value.builtin ? (
                  <label className={'api-check'}>
                    <input
                      checked={!!envDraft.value.remember}
                      type={'checkbox'}
                      onChange={($event: any) => {
                        envDraft.value.remember = $event.target.checked
                      }}
                    />
                    {'在此浏览器记住模板（仅名称和变量名） '}
                  </label>
                ) : null}
                <p className={'api-hint'}>
                  {'通过 '}
                  <code>{'{{变量名}}'}</code>
                  {' 引用。变量值仅在本页生效。刷新后从' + defaults[0].name + '开始，请重新填写模板中的空值。'}
                </p>
              </React.Fragment>
            )}
            <div className={'api-env-tools'}>
              {draftIndex.value < environments.value.length ? (
                <React.Fragment>
                  <button
                    type={'button'}
                    title={'复制环境'}
                    className={'btn sm ghost'}
                    onClick={($event: any) => {
                      editEnvironment(environments.value.length, true)
                    }}
                  >
                    <CopyPlus size={15} />
                    {'复制环境结构 '}
                  </button>
                  <span className={'api-hint'}>{'仅复制变量名'}</span>
                  <span className={'spacer'} />
                  {!envDraft.value.builtin ? (
                    <button type={'button'} onClick={removeEnvironment} className={'btn sm ghost api-error'}>
                      <Trash2 size={14} />
                      {'删除环境 '}
                    </button>
                  ) : null}
                </React.Fragment>
              ) : null}
            </div>
            <div className={'api-modal-actions'}>
              <button type={'button'} onClick={closeDialog} className={'btn'}>
                {'取消'}
              </button>
              <button className={'btn primary'}>
                {deskUI.text(envDraft.value.id === 'local' ? '使用此环境' : '应用环境')}
              </button>
            </div>
          </form>
        ) : mode.value === '导出 cURL' ? (
          <React.Fragment>
            <textarea
              readOnly={true}
              aria-label={'cURL 命令'}
              value={curlText.value}
              className={'mono'}
              onFocus={($event: any) => {
                $event.target.select()
              }}
            />
            <p className={'api-hint'}>
              {'命令包含展开后的环境变量和认证信息，请勿分享敏感数据。适用于 Bash 或 Zsh。'}
            </p>
            <div className={'api-modal-actions'}>
              <button
                className={'btn primary'}
                onClick={($event: any) => {
                  copy(curlText.value).then((ok) => ok && modal.value.close())
                }}
              >
                <Copy size={15} />
                {'复制 cURL'}
              </button>
            </div>
          </React.Fragment>
        ) : null}
        {dialogError.value ? (
          <div role={'alert'} className={'api-error'}>
            {deskUI.text(dialogError.value)}
          </div>
        ) : null}
      </dialog>
    </>
  )
})
