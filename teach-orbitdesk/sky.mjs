// Decoded coordinates use three consecutive planes, just like the CUDA kernel.
export function unpack(frame) {
  const raw = atob(frame.positions)
  const coordinates = new Float32Array(raw.length / 2)
  for (let i = 0; i < coordinates.length; i++) {
    const word = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)
    coordinates[i] = ((word << 16) >> 16) * frame.scale
  }
  return coordinates
}

// A layout sketch only. All playback frames and diagnostic values come from the solver.
export function layout(scene, n) {
  let state = 137
  const random = () => ((state = Math.imul(1664525, state) + 1013904223 >>> 0) / 4294967296)
  const v = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const side = i < n / 2 ? -1 : 1
    const r = Math.sqrt(.012 + .988 * random()), a = random() * 2 * Math.PI
    const x = r * Math.cos(a), y = r * Math.sin(a)
    const z = (random() + random() + random() - 1.5) * (scene === 'collapse' ? .78 : .072)
    v[i] = scene === 'merger' ? x * .54 + .86 * side : x
    v[i+n] = scene === 'merger' ? y * .54 + .12 * side : y
    v[i+2*n] = scene === 'merger' ? z + .12 * y * side : z
  }
  return v
}

function sprite(color) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 48
  const c = canvas.getContext('2d')
  const light = c.createRadialGradient(24, 24, 0, 24, 24, 24)
  light.addColorStop(0, '#ffffff')
  light.addColorStop(.11, color + 'fb')
  light.addColorStop(.22, color + '95')
  light.addColorStop(.5, color + '24')
  light.addColorStop(1, color + '00')
  c.fillStyle = light
  c.fillRect(0, 0, 48, 48)
  return canvas
}

const colors = ['#60cbff', '#ffa363']
const sprites = colors.map(sprite)

export function paint(canvas, { scene, frames, index, zoom, tilt, trails }) {
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  const dpr = Math.min(devicePixelRatio || 1, 2)
  if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
    canvas.width = Math.round(w*dpr)
    canvas.height = Math.round(h*dpr)
  }
  const ctx = canvas.getContext('2d')
  const now = frames[Math.floor(index)], next = frames[Math.ceil(index)] || now
  const n = now.length / 3
  const alpha = index % 1
  const angle = tilt * Math.PI / 180, co = Math.cos(angle), si = Math.sin(angle)
  const scale = zoom * Math.min(w / (scene === 'merger' ? 3.4 : 2.9), h / 2.5)
  const centerX = w/2, centerY = h/2
  const color = i => scene === 'merger' && i >= n/2 ? 1 : 0
  function xy(a, i) {
    return [centerX + a[i] * scale, centerY - (co * a[i+n] - si * a[i+2*n]) * scale]
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.save()
  ctx.strokeStyle = '#8babff22'
  ctx.setLineDash([2, 5])
  ctx.beginPath()
  for (const radius of [.5, 1, 1.5, 2, 2.5]) {
    ctx.moveTo(centerX + radius*scale, centerY)
    ctx.ellipse(centerX, centerY, radius * scale, radius * scale * co, 0, 0, Math.PI*2)
  }
  ctx.moveTo(0, centerY)
  ctx.lineTo(w, centerY)
  ctx.moveTo(centerX, 0)
  ctx.lineTo(centerX, h)
  ctx.stroke()
  ctx.restore()

  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  if (trails && index > 0) {
    // Trace a bounded subset but draw every particle itself.
    ctx.lineWidth = 1
    for (let i = 0; i < n; i += Math.ceil(n / 140)) {
      ctx.strokeStyle = colors[color(i)] + '6a'
      ctx.beginPath()
      for (let f = Math.max(0, Math.floor(index)-14); f <= Math.floor(index); f++) {
        const [x, y] = xy(frames[f], i)
        ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
  }
  const diameter = Math.max(4, Math.min(16, 360 / Math.sqrt(n)))
  for (let i = 0; i < n; i++) {
    const [x, y] = xy(now, i), [endX, endY] = xy(next, i)
    const size = diameter * (.8 + (i % 11) * .045)
    ctx.drawImage(sprites[color(i)], x + alpha * (endX-x) - size/2, y + alpha * (endY-y) - size/2, size, size)
  }
  ctx.restore()
  ctx.fillStyle = '#b9cbe1'
  ctx.font = '11px monospace'
  const unit = scale > 250 ? .2 : scale > 90 ? .5 : 1
  ctx.fillRect(18, h-22, scale * unit, 1)
  ctx.fillRect(18, h-24, 1, 5)
  ctx.fillRect(18+scale*unit, h-24, 1, 5)
  ctx.fillText(unit + ' u', 20, h-31)
}
