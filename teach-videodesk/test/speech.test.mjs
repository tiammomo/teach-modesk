import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pcm16,asSrt} from '../speech.mjs'
test('音轨转换混合声道、裁切并按原片时间生成字幕',()=>{
  const audio={numberOfChannels:2,length:16000,sampleRate:16000,
    getChannelData:i=>new Float32Array(16000).fill(i===0?0:1)}
  const bytes=Buffer.from(pcm16(audio,.2,.6),'base64')
  assert.equal(bytes.length,12800)
  assert.equal(bytes.readInt16LE(0),16384)
  assert.throws(()=>pcm16(audio,2,6))
  assert.equal(asSrt([{start:0,end:.4,lines:['片段一']}],.2),'1\n00:00:00,200 --> 00:00:00,600\n片段一')
})
