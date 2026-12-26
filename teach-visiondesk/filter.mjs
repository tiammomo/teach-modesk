import {upscalePixels} from './super-resolution.mjs'
// Both desks accept an 8-bit RGBA frame. Keep the operations in the same order
// for the reference CPU routine and the fragment shader.
export function colorFromHex(text) {
  if (!/^#[a-f0-9]{6}$/i.test(text)) throw Error('请选择六位十六进制颜色。')
  return [1,3,5].map(i=>Number.parseInt(text.slice(i,i+2),16))
}

const defaults={denoise:0, key:null, tolerance:32, exposure:0, saturation:1}
const spatial=Array.from({length:25},(_,i)=>1+.2*((i%5-2)**2+(Math.floor(i/5)-2)**2))

export function filterPixels(data, w, h, settings={}) {
  const {denoise,key,tolerance,exposure,saturation}={...defaults,...settings}
  if (w*h*4!==data.length) throw Error('图像尺寸和像素数不一致。')
  const result=new Uint8ClampedArray(data.length)
  const gain=2**exposure
  const amount=denoise/100
  const range=1/(12+denoise*.65)**2
  for (let y=0,i=0;y<h;y++) {
    for (let x=0;x<w;x++,i+=4) {
      let r=data[i],g=data[i+1],b=data[i+2],a=data[i+3]
      if (denoise && a) {
        let red=0,green=0,blue=0,sum=0,offset=0
        for(let dy=-2;dy<=2;dy++) {
          const row=Math.max(0,Math.min(y+dy,h-1))*w
          for(let dx=-2;dx<=2;dx++) {
            const j=(row+Math.max(0,Math.min(x+dx,w-1)))*4
            const dist=(r-data[j])**2+(g-data[j+1])**2+(b-data[j+2])**2
            const weight=(data[j+3]/255)/(spatial[offset++]+range*dist)
            red+=weight*data[j]
            green+=weight*data[j+1]
            blue+=weight*data[j+2]
            sum+=weight
          }
        }
        if (sum) {
          r+=(red/sum-r)*amount
          g+=(green/sum-g)*amount
          b+=(blue/sum-b)*amount
        }
      }
      if (key) {
        const distance=Math.sqrt((r-key[0])**2+(g-key[1])**2+(b-key[2])**2)
        const t=Math.min(1,Math.max(0,(distance-tolerance)/22))
        a*=t*t*(3-2*t)
      }
      const luma=.2126*r+.7152*g+.0722*b
      result[i]=(luma+(r-luma)*saturation)*gain
      result[i+1]=(luma+(g-luma)*saturation)*gain
      result[i+2]=(luma+(b-luma)*saturation)*gain
      result[i+3]=a
    }
  }
  return result
}

const vertex=`#version 300 es
void main() {
  vec2 uv=vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position=vec4(2.0*uv-1.0,0,1);
}`

const fragment=`#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D frame;
uniform bool superResolution;
uniform vec4 taps[8];
uniform vec4 adjust;  // denoise amount, range coefficient, gain, saturation
uniform vec4 key;     // target RGB and tolerance. Negative tolerance disables keying.
out vec4 color;
void main(){
  ivec2 bounds=textureSize(frame,0);
  if (superResolution) {
    ivec2 dest=ivec2(gl_FragCoord.x,float(bounds.y*2)-gl_FragCoord.y);
    int phase=(dest.y%2)*2+dest.x%2;
    ivec2 cell=dest/2;
    vec4 center=texelFetch(frame,cell,0);
    center.rgb*=center.a;
    vec4 estimate=center;
    int index=0;
    for(int y=-1;y<=1;y++){
      for(int x=-1;x<=1;x++){
        if(x==0 && y==0)continue;
        vec4 samplePixel=texelFetch(frame,clamp(cell+ivec2(x,y),ivec2(0),bounds-1),0);
        samplePixel.rgb*=samplePixel.a;
        estimate+=taps[index][phase]*(samplePixel-center);
        index++;
      }
    }
    color=(estimate.a<.5/255. || center.a==0.)?vec4(0.):vec4(estimate.rgb/estimate.a,estimate.a);
    return;
  }
  ivec2 p=ivec2(gl_FragCoord.x,float(bounds.y)-gl_FragCoord.y);
  vec4 src=texelFetch(frame,p,0);
  vec3 rgb=src.rgb*255.;
  if (adjust.x>0. && src.a>0.) {
    vec3 total=vec3(0.);
    float sum=0.;
    for(int y=-2;y<=2;y++){
      for(int x=-2;x<=2;x++){
        vec4 pixel=texelFetch(frame,clamp(p+ivec2(x,y),ivec2(0),bounds-1),0);
        vec3 diff=rgb-pixel.rgb*255.;
        float weight=pixel.a/(1.+.2*float(x*x+y*y)+adjust.y*dot(diff,diff));
        total+=weight*pixel.rgb*255.;
        sum+=weight;
      }
    }
    if(sum>0.) rgb=mix(rgb,total/sum,adjust.x);
  }
  float a=src.a;
  if(key.w>=0.) a*=smoothstep(key.w,key.w+22.,distance(rgb,key.rgb));
  float luma=dot(rgb,vec3(.2126,.7152,.0722));
  color=vec4(mix(vec3(luma),rgb,adjust.w)*adjust.z/255.,a);
}`

// Use a single WebGL context per open desk. The output is copied to a normal
// canvas for PNG download, caption compositing, and MediaRecorder.
function createShader() {
  const buffer=document.createElement('canvas')
  const gl=buffer.getContext('webgl2',{alpha:true,premultipliedAlpha:false,antialias:false,depth:false})
  if (!gl) return null
  const release=()=>gl.getExtension('WEBGL_lose_context')?.loseContext()
  try {
    const program=gl.createProgram()
    for (const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader=gl.createShader(kind)
      gl.shaderSource(shader,source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
      gl.attachShader(program,shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    const adjust=gl.getUniformLocation(program,'adjust')
    const sr=gl.getUniformLocation(program,'superResolution')
    const model=gl.getUniformLocation(program,'taps[0]')
    const keyTarget=gl.getUniformLocation(program,'key')
    return {
      release,
      render(source,{denoise,key,tolerance,exposure,saturation,weights}) {
        const ratio=weights?2:1
        const w=source.width*ratio,h=source.height*ratio
        gl.uniform1i(sr,weights?1:0)
        if(weights)gl.uniform4fv(model,weights)
        if (buffer.width!==w || buffer.height!==h) {
          buffer.width=w
          buffer.height=h
        }
        gl.viewport(0,0,w,h)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source)
        gl.uniform4f(adjust,denoise/100,1/(12+denoise*.65)**2,2**exposure,saturation)
        gl.uniform4f(keyTarget,...(key||[0,0,0]),key?tolerance:-1)
        gl.drawArrays(gl.TRIANGLES,0,3)
        if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR) throw Error('WebGL 帧处理失败')
        return buffer
      }
    }
  } catch {
    release()
    return null
  }
}

export function createFilter() {
  let shader
  try { shader=createShader() } catch { shader=null }
  return {
    get available(){ return Boolean(shader) },
    dispose(){ shader?.release(); shader=null },
    render(source,target,options,backend='webgl'){
      const params={...defaults,...options}
      const ratio=params.weights?2:1
      const w=source.width*ratio,h=source.height*ratio
      if(target.width!==w) target.width=w
      if(target.height!==h) target.height=h
      const ctx=target.getContext('2d')
      if (backend==='webgl' && shader) {
        try {
          const result=shader.render(source,params)
          ctx.clearRect(0,0,w,h)
          ctx.drawImage(result,0,0)
          return 'WebGL 2'
        } catch {
          shader.release()
          shader=null
        }
      }
      const {data}=source.getContext('2d').getImageData(0,0,source.width,source.height)
      const out=params.weights?upscalePixels(data,source.width,source.height,params.weights):filterPixels(data,w,h,params)
      ctx.putImageData(new ImageData(out,w,h),0,0)
      return 'CPU'
    }
  }
}

export function makeCanvas(w,h,readOften=false){
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  if (!canvas.getContext('2d',{willReadFrequently:readOften})) throw Error('此浏览器不支持画布。')
  return canvas
}

export function fit(w,h,limit) {
  if (![w,h,limit].every(n=>Number.isFinite(n)&&n>0)) throw Error('无法读取素材尺寸。')
  const scale=Math.min(1,limit/Math.max(w,h))
  return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))]
}

export function histogram(pixels) {
  const bins=new Uint32Array(32)
  let transparent=0
  for(let i=0;i<pixels.length;i+=4) {
    if (!pixels[i+3]) transparent++
    else bins[Math.floor((.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/8)]++
  }
  return {bins,transparent}
}
