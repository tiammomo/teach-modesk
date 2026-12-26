export const glyphs = ['加号','叉号','圆环','方框']

// Same unshifted 12×12 shapes as the Python generator.
export const templates = glyphs.map((_,label)=>Array.from({length:144},(_,i)=>{
  const x=Math.abs(i%12-5.5), y=Math.abs(Math.floor(i/12)-5.5)
  const strokes=[Math.min(x,y)<=.5, x===y, Math.abs(Math.hypot(x,y)-3.5)<=.68, Math.max(x,y)===3.5]
  return strokes[label]?255:0
}))

export function preview(canvas, pixels) {
  if (!canvas) return
  const ctx=canvas.getContext('2d')
  const data=ctx.createImageData(12,12)
  for(const [i,gray] of pixels.entries()) data.data.set([gray,gray,gray,255],i*4)
  ctx.putImageData(data,0,0)
}

export async function toGrayscale(file, invert){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>4*1024**2)
    throw Error('仅支持不超过 4 MiB 的 PNG、JPEG 或 WebP。')
  const bitmap=await createImageBitmap(file,{resizeWidth:12, resizeHeight:12, resizeQuality:'high'})
  try {return fromCanvas(bitmap,invert)}
  finally {bitmap.close()}
}

export function fromCanvas(source, invert=false){
  if(!source?.width||!source.height) throw Error('请选择非空图片。')
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=12
  const ctx=canvas.getContext('2d')
  ctx.fillStyle=invert?'white':'black'
  ctx.fillRect(0,0,12,12)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(source,0,0,12,12)
  const {data}=ctx.getImageData(0,0,12,12)
  return Array.from({length:144},(_,i)=>{
    const k=i*4, v=Math.round(.299*data[k]+.587*data[k+1]+.114*data[k+2])
    return invert?255-v:v
  })
}

export function readModel(text){
  if(typeof text!=='string'||text.length>1024**2)throw Error('权重文件不能超过 1 MiB。')
  let doc
  try{doc=JSON.parse(text)}
  catch{throw Error('权重文件需要有效的 JSON。')}
  if(doc?.format!=='glyph-mlp-v1'||!Array.isArray(doc.glyphs)||doc.glyphs.length!==4||
     !glyphs.every((label,i)=>doc.glyphs[i]===label)||
     !Array.isArray(doc.weights)||doc.weights.length!==2){
    throw Error('仅支持 TrainDesk 导出的四分类权重。')
  }
  const [a,b]=doc.weights
  const width=a?.[0]?.length
  const matrix=(v,rows,cols)=>Array.isArray(v)&&v.length===rows&&
    v.every(row=>Array.isArray(row)&&row.length===cols&&
      row.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e4))
  if(![16,32,64,128].includes(width)||!matrix(a,145,width)||!matrix(b,width+1,4)){
    throw Error('权重尺寸或数值超出范围。')
  }
  return {weights:[a,b],width}
}

export function predict(weights,pixels) {
  const dense = (input,w)=>w[0].map((_,j)=>input.reduce((sum,v,i)=>sum+v*w[i][j],w.at(-1)[j]))
  const h=dense(pixels.map(x=>x/255),weights[0]).map(Math.tanh)
  const logits=dense(h,weights[1])
  const prob=logits.map(v=>Math.exp(v-Math.max(...logits)))
  const score=Math.max(...prob)
  return {label:glyphs[prob.indexOf(score)],score:score/prob.reduce((a,b)=>a+b)}
}
