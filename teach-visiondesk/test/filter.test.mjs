import {test} from 'node:test'
import assert from 'node:assert/strict'
import {colorFromHex,filterPixels,histogram,fit} from '../filter.mjs'

test('限制长边且保留宽高比，拒绝无效尺寸',()=>{
  assert.deepEqual(fit(2160,3840,2048),[1152,2048])
  assert.deepEqual(fit(20,30,128),[20,30])
  assert.throws(()=>fit(1,NaN,20))
})

test('不加滤镜时原样输出，CPU 降噪保留平坦区及透明像素',()=>{
  const data=new Uint8ClampedArray([83,22,98,210,84,22,98,0])
  assert.deepEqual(filterPixels(data,2,1),data)
  assert.deepEqual(filterPixels(data,2,1,{denoise:80}),data)
  const pulse=new Uint8ClampedArray([50,50,50,255,80,80,80,255,50,50,50,255])
  assert.ok(filterPixels(pulse,3,1,{denoise:100})[4]<80)
  assert.throws(()=>filterPixels(data,1,1))
})

test('色键支持过渡，亮度直方图只统计可见像素',()=>{
  const key=colorFromHex('#00ff00')
  assert.deepEqual(key,[0,255,0])
  assert.throws(()=>colorFromHex('green'))
  const data=new Uint8ClampedArray([0,255,0,255,21,255,0,255,255,255,255,255])
  const result=filterPixels(data,3,1,{key,tolerance:10})
  assert.deepEqual([...result.filter((_,i)=>i%4===3)],[0,128,255])
  const {bins,transparent}=histogram(result)
  assert.equal(transparent,1)
  assert.equal(bins[31],1)
  assert.equal(bins.reduce((a,b)=>a+b),2)
})

test('曝光加一档翻倍，饱和度归零得到灰度值',()=>{
  const data=new Uint8ClampedArray([0,200,0,255])
  assert.deepEqual([...filterPixels(data,1,1,{saturation:0})],[143,143,143,255])
  assert.deepEqual([...filterPixels(data,1,1,{exposure:1})],[0,255,0,255])
})

test('单图自适应放大从水平与垂直梯度中拟合出不同的四相位残差，平坦图像保持不变',async()=>{
  const {train2x,upscalePixels}=await import('../super-resolution.mjs')
  const gradient=(fx,fy)=>{
    const input=new Uint8ClampedArray(24*24*4)
    for(let y=0;y<24;y++)for(let x=0;x<24;x++)
      input.set([x*fx+y*fy,15,255,255],(y*24+x)*4)
    return input
  }
  const horizontal=gradient(8,0)
  const {samples,weights}=train2x(horizontal,24,24)
  assert.equal(samples,100)
  assert.equal(weights.length,32)
  assert.notDeepEqual(weights,train2x(gradient(0,8),24,24).weights)
  const predicted=upscalePixels(horizontal,24,24,weights)
  assert.equal(predicted.length,48*48*4)
  assert.deepEqual([...predicted.slice(4*(24*48+24),4*(24*48+26))],[94,15,255,255,98,15,255,255])
  const flat=gradient(0,0)
  assert.ok(train2x(flat,24,24).weights.every(v=>v===0))
  assert.throws(()=>train2x(new Uint8ClampedArray(4),1,1))
})
