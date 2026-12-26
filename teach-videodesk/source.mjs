import {camera} from '../teach-visiondesk/sample.mjs'
import {demoCaptions} from './model.mjs'

export const demo={
  name:'相机短片', width:1280, height:720, duration:6, captions:demoCaptions,
  draw(canvas,time) {
    const shot=Math.min(2,Math.floor(time/2))
    camera(canvas,{shot,t:(time-2*shot)/2})
  }
}

function waitFor(video,event,signal) {
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const done=error=>{
      clearTimeout(timer)
      video.removeEventListener(event,ok)
      video.removeEventListener('error',fail)
      signal?.removeEventListener('abort',stop)
      if(error)reject(error)
      else resolve()
    }
    const timer=setTimeout(()=>done(Error('读取视频超时，请改用时长更短的视频。')),10000)
    const fail=()=>done(Error('视频解码失败。请选择此浏览器支持的 MP4 或 WebM。'))
    const ok=()=>done()
    const stop=()=>done(signal.reason)
    video.addEventListener(event,ok)
    video.addEventListener('error',fail)
    signal?.addEventListener('abort',stop)
  })
}

export async function readVideo(file,signal) {
  if (file.size>200*1024**2) throw Error('请选择不超过 200 MiB 的本地视频。')
  const el=document.createElement('video')
  el.muted=true
  el.playsInline=true
  el.preload='auto'
  const url=URL.createObjectURL(file)
  function release(){
    el.pause()
    el.removeAttribute('src')
    el.load()
    URL.revokeObjectURL(url)
  }
  try {
    el.src=url
    await waitFor(el,'loadeddata',signal)
    if(!Number.isFinite(el.duration)||el.duration<.1||el.duration>600||!el.videoWidth||!el.videoHeight) {
      throw Error('请输入 0.1 秒至 10 分钟且有明确时长的视频。')
    }
    return {
      file, name:file.name, width:el.videoWidth, height:el.videoHeight, duration:el.duration,
      captions:'', release, el,
      async seek(t,signal) {
        const target=Math.min(Math.max(0,t),el.duration-.001)
        if(!el.seeking && Math.abs(el.currentTime-target)<.0001 && el.readyState>=2)return
        el.currentTime=target
        await waitFor(el,'seeked',signal)
      },
      draw(canvas){canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height)}
    }
  } catch(e){release();throw e}
}

export function burnCaptions(canvas,lines) {
  if(!lines.length)return
  const {width:w,height:h}=canvas
  const ctx=canvas.getContext('2d')
  ctx.save()
  const size=Math.max(1,Math.min(h*.052,w*.072))
  ctx.font='600 '+size+'px "Noto Sans SC Variable",sans-serif'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  const max=Math.min(w*.9,Math.max(...lines.map(line=>ctx.measureText(line).width))+size*1.4)
  const top=h*.92-size*(1.25*lines.length+.55)
  ctx.fillStyle='#0b1022c9'
  ctx.beginPath()
  ctx.roundRect((w-max)/2,top,max,size*(1.25*lines.length+.55),size*.25)
  ctx.fill()
  ctx.fillStyle='white'
  lines.forEach((line,i)=>ctx.fillText(line,w/2,top+size*(.92+i*1.25),max-size))
  ctx.restore()
}
