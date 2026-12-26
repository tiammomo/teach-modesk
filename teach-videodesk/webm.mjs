// One VP8 video track, no audio. Timecodes in WebM are in milliseconds.
// Build an index of closed clusters so saved clips work with normal seek bars.
function uint(value,n=1) {
  if(!Number.isSafeInteger(value)||value<0)throw Error('无效的 WebM 整数。')
  while(value>=256**n)n++
  const bytes=new Uint8Array(n)
  for(let i=n-1;i>=0;i--){bytes[i]=value%256;value=Math.floor(value/256)}
  return bytes
}
function size(value) {
  let n=1
  while(value>=128**n-1)n++
  const bytes=uint(value,n)
  bytes[0]|=1<<(8-n)
  return bytes
}
function double(value) {
  const buffer=new ArrayBuffer(8)
  new DataView(buffer).setFloat64(0,value)
  return new Uint8Array(buffer)
}
function element(id,...parts) {
  const payload=new Blob(parts)
  return new Blob([uint(id),size(payload.size),payload])
}

export function muxVp8({width,height,fps,duration},chunks) {
  if(!chunks.length||!chunks[0].key)throw Error('未生成首个关键帧。')
  const header=element(0x1a45dfa3,
    element(0x4286,uint(1)),element(0x42f7,uint(1)),
    element(0x42f2,uint(4)),element(0x42f3,uint(8)),
    element(0x4282,'webm'),element(0x4287,uint(2)),element(0x4285,uint(2)))
  const info=element(0x1549a966,
    element(0x2ad7b1,uint(1_000_000)),element(0x4489,double(duration*1000)),
    element(0x4d80,'VideoDesk'),element(0x5741,'VideoDesk'))
  const tracks=element(0x1654ae6b,element(0xae,
    element(0xd7,uint(1)),element(0x73c5,uint(1)),element(0x83,uint(1)),
    element(0x86,'V_VP8'),element(0x23e383,uint(Math.round(1_000_000_000/fps))),
    element(0xe0,element(0xb0,uint(width)),element(0xba,uint(height)))))
  const clusters=[],cues=[]
  let current=[],start=0,offset=info.size+tracks.size
  const finish=()=>{
    if(!current.length)return
    const cluster=element(0x1f43b675,element(0xe7,uint(start)),...current)
    cues.push(element(0xbb,element(0xb3,uint(start)),element(0xb7,element(0xf7,uint(1)),element(0xf1,uint(offset)))))
    clusters.push(cluster)
    offset+=cluster.size
    current=[]
  }
  for (const {timestamp,key,bytes} of chunks) {
    const time=Math.round(timestamp/1000)
    if(key){finish();start=time}
    if(time-start>32767)throw Error('视频关键帧间隔过大。')
    current.push(element(0xa3,uint(0x81),uint(time-start,2),uint(key?0x80:0),bytes))
  }
  finish()
  return new Blob([header,element(0x18538067,info,tracks,...clusters,element(0x1c53bb6b,...cues))],{type:'video/webm'})
}

export async function encodeWebm({canvas,frames,fps,duration,render,signal,progress}) {
  const config={codec:'vp8',width:canvas.width,height:canvas.height,framerate:fps,
    bitrate:Math.max(500000,Math.round(canvas.width*canvas.height*fps*.16))}
  if(!window.VideoEncoder || !(await VideoEncoder.isConfigSupported(config)).supported) {
    throw Error('当前浏览器不支持 VP8 编码。请使用启用 WebCodecs 的新版 Chromium。')
  }
  const chunks=[]
  let error
  const encoder=new VideoEncoder({
    output(chunk) {
      const bytes=new Uint8Array(chunk.byteLength)
      chunk.copyTo(bytes)
      chunks.push({key:chunk.type==='key',timestamp:chunk.timestamp,bytes})
    },
    error(err){error=err}
  })
  try {
    encoder.configure(config)
    for(const [index,{time,timestamp,duration}] of frames.entries()) {
      signal.throwIfAborted()
      await render(time)
      signal.throwIfAborted()
      if(error)throw error
      const frame=new VideoFrame(canvas,{timestamp,duration})
      try {encoder.encode(frame,{keyFrame:index%fps===0})}
      finally {frame.close()}
      // Bound the number of queued frames. Yield to clicks and repaints also
      // when processing a synchronous, generated demo with a fast CPU.
      if(encoder.encodeQueueSize>=8)await encoder.flush()
      if(index%4===0) {
        progress(index+1)
        await new Promise(resolve=>setTimeout(resolve,0))
      }
    }
    await encoder.flush()
    signal.throwIfAborted()
    if(error)throw error
    if(chunks.length!==frames.length)throw Error('帧数不一致，请降低分辨率重试。')
    return muxVp8({...config,fps,duration},chunks)
  } finally {
    if(encoder.state!=='closed')encoder.close()
  }
}
