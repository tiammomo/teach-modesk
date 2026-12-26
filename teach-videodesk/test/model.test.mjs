import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseCaptions,clipSrt,captionAt,framesFor,videoSize,measure,demoCaptions} from '../model.mjs'
import {muxVp8} from '../webm.mjs'

test('字幕分段左闭右开，截取时将第一帧对齐时间零点',()=>{
  const cues=parseCaptions(demoCaptions.replace(/\n/g,'\r\n'))
  assert.deepEqual(captionAt(cues,2),['35 mm   /   F1.8'])
  assert.deepEqual(captionAt(cues,6),[])
  const clipped=parseCaptions(clipSrt(cues,1.75,3.5))
  assert.deepEqual(clipped.map(c=>[c.start,c.end]),[[0,.25],[.25,1.75]])
  assert.throws(()=>parseCaptions('00:00:00,000 --> 00:00:61,000\n无效时间'))
  assert.throws(()=>parseCaptions(demoCaptions+'\n\n'+demoCaptions),/重叠/)
})

test('目标帧率决定微秒时间戳，最后一帧依照截取区间截短',()=>{
  const frames=framesFor(1,1.55,24)
  assert.equal(frames.length,14)
  assert.equal(frames.at(-1).timestamp+frames.at(-1).duration,550000)
  assert.equal(framesFor(1,1.5,12).length,6)
  assert.throws(()=>framesFor(0,31,30))
  assert.throws(()=>framesFor(4,3,24))
  assert.deepEqual(videoSize(720,1280,640),[360,640])
  assert.deepEqual(videoSize(320,240,640),[320,240])
})

test('色差在 0 到 100 范围内，与是否有字幕无关',()=>{
  const black=[0,0,0,255],white=[255,255,255,255]
  assert.equal(measure(black).delta,0)
  assert.equal(measure(white,black).delta,100)
  assert.equal(measure(black,black).brightness,0)
})

test('WebM 以关键帧开头，带 EBML 文件签名、VP8 轨道和索引',async()=>{
  const options={width:640,height:360,duration:1,fps:12}
  const key={key:true,timestamp:0,bytes:new Uint8Array([1,2,3])}
  assert.throws(()=>muxVp8(options,[]))
  const webm=muxVp8(options,[key])
  assert.equal(webm.type,'video/webm')
  const bytes=Buffer.from(await webm.arrayBuffer())
  assert.equal(bytes.readUInt32BE(),0x1a45dfa3)
  assert.ok(bytes.includes('V_VP8'))
  assert.ok(bytes.includes(Buffer.from('1c53bb6b','hex')))
})
