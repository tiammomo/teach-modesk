// Docker renders decimal and binary byte units in different fields. Keep
// the original labels and only convert for chart coordinates.
export function bytes(label) {
  const match = /^(\d+(?:\.\d+)?)\s*([kmgtpe]?)(i?)b$/i.exec(label?.trim())
  if (!match) return null
  const exponent = 'kmgtpe'.indexOf(match[2].toLowerCase()) + 1
  const value = Number(match[1]) * (match[3] ? 1024 : 1000) ** (match[2] ? exponent : 0)
  return Number.isFinite(value) ? value : null
}

export function valuesFor(sample) {
  const [received, sent] = sample.network.split('/')
  const [read, written] = sample.disk.split('/')
  return {
    cpu: /^\d+(?:\.\d+)?%$/.test(sample.cpu) ? parseFloat(sample.cpu) : null,
    memory: bytes(sample.memory.split('/')[0]), received:bytes(received),
    sent:bytes(sent), read:bytes(read), written:bytes(written)
  }
}

// All series on a chart use the same vertical range. Missing samples break
// the line rather than implying zero usage.
export function traces(samples, keys) {
  const values = samples.map(valuesFor)
  const valid = values.flatMap(row=>keys.map(key=>row[key])).filter(Number.isFinite)
  if (!valid.length) return []
  const low = Math.min(...valid), high = Math.max(...valid)
  return keys.map(key=>{
    let pen = 'M'
    const parts = []
    for (const [i,row] of values.entries()) {
      if (!Number.isFinite(row[key])) { pen='M'; continue }
      const x = i / Math.max(values.length-1,1)*300
      const y = high === low ? 20 : 36 - ((row[key]-low) / (high-low))*32
      parts.push(pen + x.toFixed(2) + ',' + y.toFixed(2))
      pen='L'
    }
    return parts.join(' ')
  })
}

export function demoStat(id, step) {
  const offset = parseInt(id.slice(0,2),16)
  const pulse = Math.sin(step*0.72+offset) + Math.sin(step*1.65)*0.5
  const cpu = (10 + offset%40 + pulse*6).toFixed(1)
  const memory = 138 + offset%200 + Math.round(12*Math.cos(step*.45) + 4*pulse)
  return {
    id, cpu:cpu+'%', memory:memory+'MiB / 1GiB', percent:(memory/1024*100).toFixed(1)+'%',
    network:(120+step*1.7+pulse*.5).toFixed(1)+'MB / '+(53+step)+'MB',
    disk:(24+step*.6).toFixed(1)+'MB / '+(11+step*.4).toFixed(1)+'MB',
    pids:String(12+offset%10)
  }
}
