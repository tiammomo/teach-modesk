import {clock,parseCaptions} from './model.mjs'

export function pcm16(buffer,start,end) {
  const rate=16000
  const first=Math.round(start*rate)
  const frames=Math.min(buffer.length,Math.round(end*rate))-first
  if(buffer.sampleRate!==rate || first<0 || !Number.isFinite(frames) || frames<1600 || frames>rate*30)
    throw Error('选区内没有足够的音频，请核对时间。')
  const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
  const bytes=new Uint8Array(frames*2)
  const out=new DataView(bytes.buffer)
  for(let i=0;i<frames;i++){
    let sum=0
    for(const channel of channels) sum+=channel[first+i]
    out.setInt16(2*i,Math.round(Math.min(1,Math.max(-1,sum/channels.length))*32767),true)
  }
  let binary=''
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(binary)
}

export function asSrt(entries,offset){
  const srt=entries.map(({start,end,lines},i)=>[i+1,clock(offset+start)+' --> '+clock(offset+end),...lines].join('\n')).join('\n\n')
  parseCaptions(srt)
  return srt
}
