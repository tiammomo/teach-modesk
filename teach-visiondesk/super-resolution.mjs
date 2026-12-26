// Single-image super-resolution. Each original 2x2 block is a target. Its
// average and the averages of eight neighbouring blocks form a training pair.
// Learn four local residuals jointly, using a shared stencil across RGB.
const stride=8, phases=4
const neighbors=(w)=>[-w-1,-w,-w+1,-1,1,w-1,w,w+1]

// Solve (X'X + lambda I) W = X'Y for all four subpixels together.
function ridge(gram,rhs,count) {
  const n=stride
  for(let i=0;i<n;i++)gram[i*n+i]+=Math.max(1,count)*.00008
  // Ridge makes the normal matrix strictly positive definite.
  for(let i=0;i<n;i++) {
    const pivot=gram[i*n+i]
    for(let j=i;j<n;j++) gram[i*n+j]/=pivot
    for(let p=0;p<phases;p++) rhs[i*phases+p]/=pivot
    for(let k=0;k<n;k++) {
      if(k===i)continue
      const v=gram[k*n+i]
      for(let j=i;j<n;j++)gram[k*n+j]-=v*gram[i*n+j]
      for(let p=0;p<phases;p++)rhs[k*phases+p]-=v*rhs[i*phases+p]
    }
  }
  return Float32Array.from(rhs)
}

export function train2x(pixels,w,h) {
  if(w<6||h<6||pixels.length!==w*h*4)throw Error('单图自适应放大要求宽高都不小于 6 像素。')
  const dx=neighbors(w).map(v=>v*8)
  const dy=[0,4,w*4,w*4+4]
  const gram=new Float64Array(stride*stride)
  const rhs=new Float64Array(stride*phases)
  const patch=new Float64Array(stride)
  const loss=new Float64Array(phases)
  const columns=Math.floor(w/2)-2
  const total=columns*(Math.floor(h/2)-2)
  const samples=Math.min(total,4096)
  // Alpha-premultiplied samples avoid dark fringes from transparent data.
  function intensity(i){return pixels[i]*pixels[i-i%4+3]/65025}
  function mean(i){
    return (intensity(i)+intensity(i+4)+intensity(i+w*4)+intensity(i+w*4+4))/4
  }
  for(let k=0;k<samples;k++) {
    // A deterministic split of the available patch indices covers the whole image.
    const n=Math.floor((k+.5)*total/samples)
    const y=1+Math.floor(n/columns)
    const x=1+n%columns
    for(let c=0;c<3;c++) {
      const base=8*(y*w+x)+c
      const center=mean(base)
      for(let i=0;i<stride;i++)patch[i]=mean(base+dx[i])-center
      for(let p=0;p<phases;p++)loss[p]=intensity(base+dy[p])-center
      for(let i=0;i<stride;i++){
        for(let j=0;j<stride;j++)gram[i*stride+j]+=patch[i]*patch[j]
        for(let p=0;p<phases;p++)rhs[i*phases+p]+=patch[i]*loss[p]
      }
    }
  }
  return {weights:ridge(gram,rhs,samples*3),samples}
}

export function upscalePixels(pixels,w,h,weights) {
  if(pixels.length!==w*h*4||weights.length!==32)throw Error('子像素模型维度不匹配。')
  const result=new Uint8ClampedArray(w*h*16)
  const near=new Int32Array(8)
  // Work in premultiplied space. A transparent centre stays transparent.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const base=(y*w+x)*4
    if(!pixels[base+3])continue
    let n=0
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++) {
      if(dx||dy)near[n++]=(Math.min(h-1,Math.max(y+dy,0))*w+Math.min(w-1,Math.max(x+dx,0)))*4
    }
    for(let p=0;p<4;p++){
      const out=((2*y+(p>>1))*2*w+2*x+(p&1))*4
      let red=0,green=0,blue=0,alpha=0
      for(let j=0;j<8;j++) {
        const i=near[j],a=pixels[i+3],v=weights[j*4+p]
        red+=v*(a*pixels[i]-pixels[base+3]*pixels[base])
        green+=v*(a*pixels[i+1]-pixels[base+3]*pixels[base+1])
        blue+=v*(a*pixels[i+2]-pixels[base+3]*pixels[base+2])
        alpha+=v*(a-pixels[base+3])
      }
      alpha+=pixels[base+3]
      if(alpha<.5)continue
      result[out+3]=alpha
      result[out]=(red+pixels[base+3]*pixels[base])/alpha
      result[out+1]=(green+pixels[base+3]*pixels[base+1])/alpha
      result[out+2]=(blue+pixels[base+3]*pixels[base+2])/alpha
    }
  }
  return result
}
