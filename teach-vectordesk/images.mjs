// A compact spatial descriptor: 64 patches, each contributing 8 values.
// A weak constant channel keeps completely flat mid-gray images well defined.
export function descriptor(pixels) {
  const cells = []
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    let r=0, g=0, b=0, l2=0
    for (let i=0; i<8; i++) for (let j=0; j<8; j++) {
      const k=((y*8+i)*64+x*8+j)*4
      r+=pixels[k]; g+=pixels[k+1]; b+=pixels[k+2]
      const intensity = (pixels[k]+pixels[k+1]+pixels[k+2])/3
      l2+=intensity*intensity
    }
    r/=64; g/=64; b/=64
    cells.push([r,g,b,Math.sqrt(Math.max(0,l2/64-((r+g+b)/3)**2))])
  }
  const averages = [0,1,2].map(c=>cells.reduce((sum,v)=>sum+v[c],0)/64)
  const values = cells.flatMap(([r,g,b,texture])=>[
    r-averages[0], g-averages[1], b-averages[2], r-g, g-b, texture, .18*((r+g+b)/3-127), 6
  ])
  const norm = Math.hypot(...values)
  return values.map(v=>v/norm)
}

export function cosine(a,b) {
  return Math.max(-1, Math.min(1,a.reduce((sum,v,i)=>sum+v*b[i],0)))
}

function encode(name, canvas) {
  const surface = document.createElement('canvas')
  surface.width = surface.height = 64
  const c = surface.getContext('2d')
  c.drawImage(canvas,0,0,64,64)
  return {name, src:canvas.toDataURL('image/png'), vector:descriptor(c.getImageData(0,0,64,64).data)}
}

function artwork(name, type, color, accent, background, shift=0) {
  const el=document.createElement('canvas')
  el.width=el.height=320
  const c=el.getContext('2d')
  c.scale(2,2)
  c.fillStyle=background
  c.fillRect(0,0,160,160)
  c.translate(80+shift,80)
  c.rotate(-.13 + shift/50)
  const soft = c.createLinearGradient(-42,-10,52,20)
  soft.addColorStop(0,accent)
  soft.addColorStop(.45,color)
  soft.addColorStop(1,accent)
  function rect(x,y,w,h,r,fill) {
    c.beginPath()
    c.roundRect(x,y,w,h,r)
    c.fillStyle=fill
    c.fill()
  }
  function circle(x,y,r,fill) {
    c.beginPath()
    c.arc(x,y,r,0,2*Math.PI)
    c.fillStyle=fill
    c.fill()
  }
  function arc(x,y,r,start,end,stroke,width) {
    c.beginPath()
    c.arc(x,y,r,start,end)
    c.strokeStyle=stroke
    c.lineWidth=width
    c.stroke()
  }
  c.shadowColor='#0916322b'
  c.shadowOffsetY=7
  c.shadowBlur=10
  if(type==='phones') {
    arc(0,-2,43,Math.PI*.92,2.08*Math.PI,soft,11)
    c.shadowBlur=0; c.shadowOffsetY=0
    arc(0,-2,39,Math.PI*1.13,1.87*Math.PI,accent,6)
    for(const side of [-1,1]) {
      c.save()
      c.translate(41*side,20)
      c.rotate(side*.28)
      rect(-8,-26,16,27,6,accent)
      rect(-14,-18,28,50,11,soft)
      rect(side===1?-21:9,-19,12,52,6,accent)
      rect(-5,-10,10,22,5,'#ffffff21')
      c.restore()
    }
  } else if (type==='camera') {
    rect(-52,-30,104,71,12,soft)
    c.shadowOffsetY=0; c.shadowBlur=0
    rect(-43,-36,17,7,3,accent)
    rect(-14,-42,41,16,5,accent)
    rect(-52,-29,104,13,6,color)
    rect(-41,-7,15,37,6,accent)
    circle(11,8,28,accent); circle(11,8,22,color); circle(11,8,17,'#20324a')
    circle(8,4,10,'#3b5774'); circle(4,1,4,'#a4ceef')
    circle(41,-21,3,'#fefdeb')
  } else if (type==='cup') {
    arc(27,0,22,-Math.PI*.5,Math.PI*.5,accent,10)
    rect(-42,-31,74,76,16,soft)
    c.shadowOffsetY=0; c.shadowBlur=0
    rect(-42,-34,74,10,5,accent)
    rect(-34,-14,5,37,3,'#ffffff48')
    circle(-6,9,15,'#ffffff32')
  } else {
    rect(-26,-32,52,91,14,soft)
    c.shadowOffsetY=0; c.shadowBlur=0
    rect(-16,-46,32,19,6,color)
    rect(-18,-58,36,16,5,accent)
    rect(-26,-6,52,37,4,'#ffffffaa')
    rect(-14,5,28,4,2,accent)
    rect(-10,14,20,3,2,accent)
    rect(-20,-21,4,65,3,'#ffffff32')
  }
  return encode(name,el)
}

export function samples(){
  return [
    artwork('雾蓝耳机','phones','#5395cb','#1a3c75','#dcecfb'),
    artwork('雾蓝耳机 · 侧偏','phones','#4f91c6','#1b427d','#e1effc',2),
    artwork('苔绿耳机','phones','#63b5a5','#16655d','#e2f4ea'),
    artwork('日落相机','camera','#faad49','#994522','#ffecd0'),
    artwork('山茶红杯','cup','#ef785d','#a43435','#ffe7e1'),
    artwork('冷杉水壶','bottle','#418575','#174c4d','#e4f1ec'),
    artwork('暮蓝相机','camera','#4b77a9','#1c304c','#dce9fc'),
    artwork('山茶红杯 · 侧偏','cup','#ee765a','#a43435','#ffe7e6',2)
  ]
}

export async function fromFile(file){
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 12*1024*1024) {
    throw Error('请选择不超过 12 MiB 的 PNG、JPEG 或 WebP 图片。')
  }
  const bitmap=await createImageBitmap(file)
  try{
    const el=document.createElement('canvas')
    el.width=el.height=320
    const c=el.getContext('2d')
    const k=320/Math.max(bitmap.width,bitmap.height), w=k*bitmap.width, h=k*bitmap.height
    c.fillStyle='#fff'
    c.fillRect(0,0,320,320)
    c.drawImage(bitmap,(320-w)/2,(320-h)/2,w,h)
    return encode(file.name,el)
  } finally {
    bitmap.close()
  }
}
