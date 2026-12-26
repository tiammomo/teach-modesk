import { field } from './api-model.mjs'

export const templateKey = 'apidesk.env-templates.v1'
export const validVariableName = key => /^[\w.-]+$/.test(key)

export function initialEnvironments(baseUrl, managed = false) {
  const local = { id: 'local', name: '本地示例', builtin: true, variables: [field('baseUrl', baseUrl)] }
  const dev = {
    id: 'development', name: '开发环境', builtin: true,
    variables: [field('baseUrl', managed ? '' : 'http://localhost:8080')],
  }
  return managed ? [dev, local] : [local, dev]
}

// Whitelist names only. Never serialize a draft, variable record, environment ID,
// active selection or any additional data supplied by an imported template.
export function serializeTemplates(environments) {
  return JSON.stringify(environments.filter(env => env.remember && !env.builtin).map(env => ({
    name: env.name, keys: env.variables.map(v => v.key),
  })))
}

export function restoreTemplates(serialized, existing) {
  const templates = []
  const names = new Set(existing.map(env => env.name))
  try {
    const raw = JSON.parse(serialized || '[]')
    if (!Array.isArray(raw)) return templates
    for (const entry of raw) {
      const { name, keys } = entry || {}
      if (typeof name !== 'string' || !name.trim() || name.length > 30 || names.has(name.trim())) continue
      if (!Array.isArray(keys) || keys.some(k => typeof k !== 'string' || !validVariableName(k))) continue
      if (new Set(keys).size !== keys.length) continue
      names.add(name.trim())
      templates.push({
        id: crypto.randomUUID(), name: name.trim(), remember: true,
        variables: keys.map(key => field(key)),
      })
    }
  } catch { /* Ignore invalid storage without overwriting it on page load. */ }
  return templates
}

export function copyEnvironment(source, existing) {
  const base = source.name.slice(0, 21)
  let name = base + ' 副本'
  let number = 2
  while (existing.some(item => item.name === name)) name = base + ' 副本 ' + number++
  return {
    id: crypto.randomUUID(), name, remember: false,
    variables: source.variables.filter(v => v.key).map(v => field(v.key)),
  }
}
