import { byId } from './catalog.mjs'
import { endpoints } from '../runtime/ports.mjs'

export const storeKey = 'modesk.preferences.v1'
const legacyKey = 'moyuan.classroom.v1'

export function ids(list) {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter((id) => typeof id === 'string' && Object.hasOwn(byId, id)))]
}

export function restore(input) {
  const recent = ids(input?.recent)
  const local = ids(input?.recentLocal)
  const recentLocal = recent.filter((id) => Object.hasOwn(endpoints, id) && local.includes(id))
  return {
    stars: ids(input?.stars),
    recent,
    ...(recentLocal.length ? { recentLocal } : {}),
    theme: ['dark', 'light'].includes(input?.theme) ? input.theme : '',
  }
}

// Keep one entry per tool. Only an explicit service launch marks it as local.
export function rememberTools(state, opened, local = false) {
  const recent = ids([...opened, ...state.recent])
  const recentLocal = recent.filter((id) => (opened.includes(id) ? local : state.recentLocal?.includes(id)))
  return restore({ ...state, recent, recentLocal })
}

export function readPreferences(storage) {
  try {
    // Only migrate recognized preferences. Never write to the previous version's key.
    const current = storage.getItem(storeKey)
    if (current != null) return restore(JSON.parse(current))
    const { stars, recent, theme } = JSON.parse(storage.getItem(legacyKey)) ?? {}
    return restore({ stars, recent, theme })
  } catch {
    return restore()
  }
}
