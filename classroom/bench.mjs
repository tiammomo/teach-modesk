import { byId } from './catalog.mjs'

export const benchLimit = 4

// URLs describe a set of classroom tools only. Never accept an origin, request,
// command, credentials or service-control instructions as panel state.
export function readBench(search) {
  const query = new URLSearchParams(search)
  if (query.getAll('tools').length !== 1) return null
  const tools = query.get('tools').split(',')
  if (
    tools.length < 2 ||
    tools.length > benchLimit ||
    new Set(tools).size !== tools.length ||
    !tools.every((id) => Object.hasOwn(byId, id))
  )
    return null
  return tools
}

export function benchLink(tools) {
  const search = '?tools=' + tools.join(',')
  if (!readBench(search)) throw Error('请选择 2 至 4 个不同的工作台。')
  return '/bench/' + search
}

// Keep existing iframes in their original DOM order. Moving a live iframe,
// even between adjacent grid cells, can reload it and discard the draft.
export function arrange(previous, tools, left, right, active, single = false) {
  const first = tools.includes(left) ? left : tools.find((key) => key !== right)
  const second = tools.includes(right) ? right : tools.find((key) => key !== first)
  const focus = [first, second].includes(active) ? active : first
  const required = single ? [focus] : [first, second]
  const mounted = [...new Set([...previous.filter((id) => tools.includes(id)), ...required])]
  return { tools, mounted, left: first, right: second, active: focus }
}

export function switchTab(layout, key, single = false) {
  const { tools, mounted, left, right, active } = layout
  if (!tools.includes(key)) return layout
  if (key === left || key === right) return arrange(mounted, tools, left, right, key, single)
  return arrange(mounted, tools, active === left ? key : left, active === right ? key : right, key, single)
}

export function backgroundTabs({ mounted, left, right, active }, single) {
  return mounted.filter((id) => (single ? id !== active : id !== left && id !== right))
}
