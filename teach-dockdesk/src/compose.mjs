// Use only fields already returned by the list endpoint. A stopped batch
// job with exit code zero is not necessarily a failed service.
export function issueFor(c) {
  if (c.state==='restarting') return '重启中'
  if (c.state==='dead') return '已失效'
  if (c.state==='running' && /\bunhealthy\b/i.test(c.status)) return '检查失败'
  if (c.state==='exited') {
    const code = /^Exited\s+\((-?\d+)\)/i.exec(c.status)?.[1]
    if (code && Number(code)!==0) return '退出码 '+code
  }
  return ''
}

export function projectServices(containers) {
  const byLabel = new Map()
  for (const c of containers) {
    const name = c.service || ''
    if (!byLabel.has(name)) byLabel.set(name,{name, running:0, issues:0, members:[]})
    const group = byLabel.get(name)
    group.members.push(c)
    if (c.state==='running') group.running++
    if (issueFor(c)) group.issues++
  }
  return Array.from(byLabel.values())
}

export function projectRows(groups, {service=null, state='all', query='', priority=true} = {}) {
  const term = query.toLowerCase().trim()
  const result = []
  for (const group of groups) {
    if (service!==null && group.name!==service) continue
    for (const c of group.members) {
      const issue = issueFor(c)
      if (state==='issue' && !issue) continue
      if (state==='up' && c.state!=='running') continue
      if (state==='off' && c.state==='running') continue
      if (term && ![c.name,c.image,c.id,c.project,c.ports,c.service,c.state,c.status,issue]
        .some(value=>value.toLowerCase().includes(term))) continue
      result.push({ c, issue, group })
    }
  }
  if (priority) result.sort((a,b)=>Number(!!b.issue)-Number(!!a.issue))
  return result
}
