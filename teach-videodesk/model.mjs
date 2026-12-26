export function parseCaptions(text) {
  if (text.length>65536) throw Error('字幕文本请控制在 64 KiB 以内。')
  // Strict SRT. The contents are painted as plain text, never used as HTML.
  const normalized=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim()
  if (!normalized) return []
  const toTime=s=>{
    const m=/^(\d{2}):([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(s)
    if(!m)return NaN
    return +m[1]*3600 + +m[2]*60 + +m[3] + +m[4]/1000
  }
  const entries=[]
  for(const block of normalized.split(/\n[ \t]*\n+/)) {
    const lines=block.split('\n').map(l=>l.trim())
    if(/^\d+$/.test(lines[0]))lines.shift()
    const bounds=lines.shift()?.split(/\s*-->\s*/)
    const [start,end]=bounds.map(toTime)
    if(bounds.length!==2 || !Number.isFinite(start+end) || end<=start || !lines.length) {
      throw Error('第 '+(entries.length+1)+' 条字幕格式不正确，请检查时间码和正文。')
    }
    if(lines.length>2||lines.some(l=>l.length>90))throw Error('每条字幕最多两行，每行最多 90 个字符。')
    if(entries.length && start<entries.at(-1).end)throw Error('请按时间顺序排放字幕，避免时间重叠。')
    entries.push({start,end,lines})
  }
  return entries
}

export function clock(seconds) {
  const ms=Math.max(0,Math.round(seconds*1000))
  const nums=[Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60]
  return nums.map(n=>String(n).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0')
}

// Keep the SRT time base aligned with the exported trim.
export function clipSrt(entries,start,end) {
  return entries.filter(c=>c.start<end&&c.end>start).map((c,i)=>
    [i+1,clock(Math.max(c.start-start,0))+' --> '+clock(Math.min(c.end,end)-start),...c.lines].join('\n')
  ).join('\n\n')
}

export function captionAt(entries,t){
  return entries.find(c=>t>=c.start&&t<c.end)?.lines||[]
}

// Use a fixed small frame to make the metric comparable across resolutions.
export function measure(pixels,previous) {
  let brightness=0,delta=0
  for(let i=0;i<pixels.length;i+=4) {
    brightness+=.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2]
    if(previous)for(let k=i;k<=i+2;k++)delta+=Math.abs(pixels[k]-previous[k])
  }
  const pct=400/(pixels.length*255)
  return {brightness:brightness*pct,delta:delta*pct/3}
}

export function framesFor(start,end,fps) {
  if (!Number.isFinite(start)||!Number.isFinite(end)||start<0||end-start<.1||end-start>30) {
    throw Error('请设置 0.1 至 30 秒的导出区间。')
  }
  if(![12,24,30].includes(fps))throw Error('不支持该帧率。')
  const frames=Math.ceil((end-start)*fps-1e-8)
  return Array.from({length:frames},(_,i)=>{
    const ts=Math.round(i*1e6/fps)
    const next=Math.round(Math.min(end-start,(i+1)/fps)*1e6)
    return {time:start+i/fps,timestamp:ts,duration:next-ts}
  })
}

export function videoSize(w,h,longSide){
  if(![w,h].every(n=>Number.isFinite(n)&&n>0))throw Error('无法读取视频尺寸。')
  const ratio=Math.min(1,longSide/Math.max(w,h))
  return [w,h].map(v=>Math.max(2,Math.round(v*ratio/2)*2))
}

export const demoCaptions=`1
00:00:00,000 --> 00:00:02,000
M·01   |   轻装出发

2
00:00:02,000 --> 00:00:04,000
35 mm   /   F1.8

3
00:00:04,000 --> 00:00:06,000
留住眼前的光`
