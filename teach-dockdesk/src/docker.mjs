export const states = {
  running: '运行中', restarting: '重启中', created: '已创建', paused: '已暂停',
  exited: '已停止', dead: '已失效', removing: '移除中'
}
export const verbs = { start: '启动', stop: '停止', restart: '重启' }
export function actionsFor(state) {
  if (['running','restarting'].includes(state)) return ['stop','restart']
  if (['created','exited'].includes(state)) return ['start']
  return []
}
export function groupProjects(containers) {
  const projects = new Map()
  for (const item of containers) {
    if (!item.project) continue
    if (!projects.has(item.project)) projects.set(item.project, { name:item.project, running:0, members:[] })
    const group = projects.get(item.project)
    group.members.push(item)
    if (item.state === 'running') group.running++
  }
  return Array.from(projects.values())
}
export function reference(image) {
  return image.tag === '<none>' ? image.repository : image.repository + ':' + image.tag
}
export function imageMatches(image, c) {
  const id = image.id.replace(/^sha256:/,'')
  return (image.repository !== '<none>' && (reference(image) === c.image ||
    (image.tag === 'latest' && image.repository === c.image))) ||
    (id && [image.id, id, id.slice(0,12),'sha256:' + id.slice(0,12)].includes(c.image))
}
export function parseLogs(text) {
  return text.replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/).filter(Boolean).map(line => {
    const m = /^(\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d)(?:\.\d+)?Z)\s+(.*)$/.exec(line)
    const content = m ? m[3] : line
    const level = /\b(ERROR|FATAL|WARN(?:ING)?|DEBUG|INFO)\b/i.exec(content)?.[0].toUpperCase() || ''
    const severity = level.startsWith('WARN') ? 'warn' : ['ERROR','FATAL'].includes(level) ? 'error' : level.toLowerCase() || 'other'
    return { line, time: m?.[2], iso: m?.[1], content, severity }
  })
}
