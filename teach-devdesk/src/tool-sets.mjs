import { tools } from './catalog.js'

const allowed = new Set(tools.map(t=>t.id))
export const builtins = [
  { name:'接口联调', tabs:['json','tree','types','link','time'], active:'tree' },
  { name:'表格清洗', tabs:['sheet','csv','jsonl','mock','sql'], active:'sheet' },
  { name:'配置排查', tabs:['config','diff','regex','cron'], active:'config' },
  { name:'文档整理', tabs:['markdown','stats','lines','image'], active:'markdown' }
]
export function knownTools(list) {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter(id=>allowed.has(id)))]
}
export function knownSets(list) {
  if (!Array.isArray(list)) return []
  const sets=[]
  for(const group of list) {
    if (typeof group?.name!=='string') continue
    const name=group.name.trim()
    if (!name || name.length>24 || [...sets,...builtins].some(g=>g.name===name)) continue
    const tabs=knownTools(group.tabs)
    if (tabs.length) sets.push({name,tabs,active:tabs.includes(group.active)?group.active:tabs[0]})
    if (sets.length>=12) break
  }
  return sets
}
export function loadList(key, clean) {
  try {return clean(JSON.parse(localStorage.getItem(key)))} catch {return []}
}
