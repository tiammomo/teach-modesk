import start from '../suites/start.json' with { type: 'json' }
import systems from '../suites/systems.json' with { type: 'json' }
import compute from '../suites/compute.json' with { type: 'json' }
import { byId, courses } from './catalog.mjs'

export const presets = [start, systems, compute]
const list = presets.flatMap((p) => p.list)
export const allTools = {
  id: 'all',
  name: '全部工具',
  label: 'MoDesk',
  hint: '按名称或任务搜索，也可以从不同方向挑选工具，组成自己的工作台。',
  list,
}
export const builtins = [...presets, allTools]
export const suiteStorageKey = 'modesk.suites.v1'
export const previewKey = 'modesk.suites.preview.1'
export const maxImportBytes = 16384
export const maxSuites = 40
const format = 'modesk-suite-1'
const userId = /^user-[0-9a-f-]{36}$/
const nameKey = (text) => text.normalize('NFKC').toLowerCase()

export function validateDraft(input, existing = []) {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 32 || /[\p{Cc}\p{Cf}]/u.test(name))
    throw Error('请输入 1 到 32 个字符的组合名称。')
  if (existing.some((item) => nameKey(item.name) === nameKey(name)))
    throw Error('已有同名组合，请换一个名称。')
  const list = input?.list
  if (!Array.isArray(list) || !list.length) throw Error('请至少选择一个工具。')
  if (
    list.length > courses.length ||
    new Set(list).size !== list.length ||
    !list.every((id) => typeof id === 'string' && Object.hasOwn(byId, id))
  ) {
    throw Error('组合中有未知或重复的工具。')
  }
  return { name, list: [...list] }
}

export function restoreSuites(input) {
  const mine = []
  if (Array.isArray(input?.mine)) {
    const saved = input.mine.slice(0, maxSuites)
    const names = new Set(saved.map((s) => (typeof s?.name === 'string' ? nameKey(s.name.trim()) : '')))
    for (const item of saved) {
      if (typeof item?.id !== 'string' || !userId.test(item.id) || mine.some((s) => s.id === item.id))
        continue
      try {
        // Before 3.3, 开发工具 was a valid personal name. Keep its ID and order.
        const draft = validateDraft(item)
        if (nameKey(draft.name) === nameKey(start.name)) {
          let suffix = 1
          do {
            draft.name = start.name + (suffix === 1 ? '（自定义）' : '（自定义 ' + suffix + '）')
            suffix++
          } while (names.has(nameKey(draft.name)))
          names.add(nameKey(draft.name))
        }
        mine.push({ id: item.id, ...validateDraft(draft, [...builtins, ...mine]) })
      } catch {
        /* Ignore only the invalid entry. */
      }
    }
  }
  const current = [...builtins, ...mine].some((s) => s.id === input?.current) ? input.current : start.id
  return { current, mine }
}

export function readSuites(storage) {
  try {
    const raw = storage.getItem(suiteStorageKey) ?? storage.getItem(previewKey)
    return restoreSuites(JSON.parse(raw))
  } catch {
    return restoreSuites()
  }
}

// Share only a title and ordered tool IDs. Never import endpoints, permissions,
// user identifiers, drafts, history or connection settings from a suite file.
export function exportSuite(suite) {
  return JSON.stringify({ format, ...validateDraft(suite) }, null, 2)
}
export function importSuite(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > maxImportBytes)
    throw Error('请选择 16 KiB 以内的组合文件。')
  let input
  try {
    input = JSON.parse(text)
  } catch {}
  if (input?.format !== format) throw Error('请选择 MoDesk 导出的组合 JSON 文件。')
  return validateDraft(input)
}
export function moveItem(list, from, to) {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= list.length ||
    to >= list.length
  )
    return list
  const copy = list.slice()
  copy.splice(to, 0, ...copy.splice(from, 1))
  return copy
}
const terms = {
  data: 'db sql 数据库 sqlite mysql postgresql',
  api: 'rest postman http curl openapi 请求 接口',
  dev: 'json jwt base64 url yaml csv jsonl 格式化 转换 正则 时间戳',
  git: '分支 提交 差异 git',
  lan: '局域网 网卡 设备 台账',
  vision: '图像 图片 分析',
  video: '视频 字幕 转码',
  shell: 'ssh sftp linux',
  dock: 'docker compose',
  cache: 'redis',
  log: 'trace 503',
  queue: 'mq',
  gpu: 'cuda',
  llm: 'ai 大模型',
  train: 'ai 训练',
  vector: 'ai 向量',
}
export function searchTools(input, tools = list) {
  const query = input.trim().toLowerCase().split(/\s+/)
  return tools.filter((id) => {
    const c = byId[id]
    const haystack = [id, c.title, c.name, c.summary, c.tag, terms[id]].join(' ').toLowerCase()
    return query.every((word) => haystack.includes(word))
  })
}
