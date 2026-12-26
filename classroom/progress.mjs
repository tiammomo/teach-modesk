import {byId,tracks} from './catalog.mjs'
export const storeKey='moyuan.classroom.v1'
export const ids = list => Array.isArray(list) ? [...new Set(list.filter(id=>typeof id==='string'&&Object.hasOwn(byId,id)))] : []
export function restore(input) {
  return { stars:ids(input?.stars),recent:ids(input?.recent),done:ids(input?.done),
    theme:['dark','light'].includes(input?.theme)?input.theme:'',
    track:tracks.some(t=>t.id===input?.track)?input.track:tracks[0].id }
}
export function readProgress(storage) {
  try {return restore(JSON.parse(storage.getItem(storeKey)))}catch {return restore()}
}
export function report(state) {
  return JSON.stringify({format:'desk-classroom-1',completed:ids(state.done),favorites:ids(state.stars)},null,2)
}
export function downloadReport(state) {
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([report(state)],{type:'application/json'}))
  link.download='desk-progress.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1200)
}
export function mergeReport(state, raw) {
  const data=JSON.parse(raw)
  if (data?.format!=='desk-classroom-1'||!Array.isArray(data.completed)||!Array.isArray(data.favorites)) throw Error('请选择 Desk 实训室导出的学习记录。')
  state.done=ids([...state.done,...data.completed])
  state.stars=ids([...state.stars,...data.favorites])
}
export function nextTask(track,done) {
  return track.list.find(id=>!done.includes(id))||track.list[0]
}
