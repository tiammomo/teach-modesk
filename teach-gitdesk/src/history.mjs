// Keep a lane for each pending parent. The lane numbers stay stable between rows.
export function graph(commits) {
  const lanes = []
  return commits.map(commit => {
    const edges = []
    const allocate = hash => {
      let index = lanes.indexOf(hash)
      if (index === -1) {
        index = lanes.indexOf(null)
        if (index === -1) index = lanes.length
        lanes[index] = hash
      }
      return index
    }
    const before = lanes.slice()
    const at = allocate(commit.hash)
    lanes[at] = null
    const join = (from, to, color, top) => {
      const x = 14 + 15 * from, y = 14 + 15 * to
      edges.push({color, d:top ? 'M'+x+' 0V19' : 'M'+x+' 19 C'+x+' 30 '+y+' 27 '+y+' 38'})
    }
    before.forEach((hash,lane) => {
      if (!hash) return
      join(lane,lane,lane,true)
      if (lane !== at) join(lane,lane,lane,false)
    })
    commit.parents.forEach((hash,i) => {
      if (!i && !lanes.includes(hash)) lanes[at] = hash
      const lane = allocate(hash)
      join(at,lane,i ? lane : at,false)
    })
    return {...commit,at,edges,lanes:lanes.length}
  })
}

export function parseDiff(text) {
  let old = 0, next = 0, added = 0, removed = 0
  const rows = []
  let active = false
  for (const line of text.split('\n')) {
    const header = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (header) {
      old = Number(header[1])
      next = Number(header[2])
      active = true
      rows.push({kind:'hunk',line})
    } else if (active && line) {
      if (line[0] === '+') { rows.push({kind:'add',next:next++,line}); added++ }
      else if (line[0] === '-') { rows.push({kind:'del',old:old++,line}); removed++ }
      else if (line[0] === ' ') rows.push({kind:'same',old:old++,next:next++,line})
      else rows.push({kind:'note',line})
    }
  }
  return {rows, added, removed}
}

export function download(text,name) {
  const url = URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
