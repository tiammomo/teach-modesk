// Original offline still life. The same canvas drawing can be used for
// animated product shots by varying the aperture, light and camera framing.
export const swatches=[
  ['#43bca9','#e9ad5d','#8e442e'],
  ['#e28c62','#274d6b','#152339'],
  ['#415579','#e58a5a','#872d32']
]
export function camera(canvas, {shot=0,t=0,noise=false}={}) {
  const ctx=canvas.getContext('2d')
  const {width:w,height:h}=canvas
  const [bg,accent,shadow]=swatches[shot]
  ctx.save()
  ctx.fillStyle=bg
  ctx.fillRect(0,0,w,h)
  ctx.translate(w/2,h/2)
  const scale=h/510*(1+t*.14)*(shot===1?1.45:1)
  ctx.scale(scale,scale)
  if(shot===1)ctx.translate(-42,0)
  ctx.rotate(-.125+.085*t)
  function gradient(x,y,x1,y1,...colors) {
    const grad=ctx.createLinearGradient(x,y,x1,y1)
    colors.forEach((color,i)=>grad.addColorStop(i/(colors.length-1),color))
    return grad
  }
  function rect(x,y,w,h,r,color) {
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.roundRect(x,y,w,h,r)
    ctx.fill()
  }
  function circle(radius,color,x=0,y=0) {
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.arc(x,y,radius,0,Math.PI*2)
    ctx.fill()
  }
  function text(label,x,y,size,color) {
    ctx.font='bold '+size+'px sans-serif'
    ctx.fillStyle=color
    ctx.fillText(label,x,y)
  }
  const trim=gradient(-239,-10,230,40,'#736e64','#f9f6ed','#c7c4b9','#ebebdf','#fffbf8','#8a8584')
  const metal=gradient(0,-120,58,135,'#f7f6f4','#9b9a97','#4f5154','#131921')
  const frame=gradient(-170,-86,110,97,'#3c4446','#121a20','#465058','#191e28')
  // Dials and strap loops.
  for (const [x,diameter] of [[-175,78],[111,68],[180,37]]) {
    rect(x-diameter/2,-155,diameter,23,6,'#192024')
    rect(x-diameter/2,-151,diameter,13,2,metal)
    for (let i=0;i<diameter-2;i+=4) rect(x-diameter/2+i,-150,1.5,12,0,'#192024')
  }
  for (const x of [-256,210]) rect(x,-68,46,28,11,frame)
  ctx.shadowColor='#12202b73'
  ctx.shadowBlur=26*scale
  ctx.shadowOffsetY=16*scale
  rect(-236,-138,472,283,30,'#343431')
  ctx.shadowColor='transparent'
  rect(-236,-138,472,277,28,trim)
  rect(-232,-132,464,68,25,gradient(-235,-130,230,-108,'#cac5bd','#fffff5','#e3dfd3','#f8f8f2','#d3cdc8'))
  rect(-236,-67,472,192,10,shadow)
  rect(-236,-67,472,180,9,gradient(-230,-55,147,116,shadow,accent,accent,accent,shadow))
  for(let i=0;i<185;i+=5) {
    rect(-229+i,-59,2,163,1,'#23141b13')
    rect(-228+i,-59,1,163,1,'#ffffff2e')
  }
  rect(-213,-119,80,38,8,frame)
  rect(-206,-113,66,26,4,gradient(-206,-113,-155,-79,'#e9efec','#aebbbc','#ece7d8'))
  for(let x=-202;x<-139;x+=4)rect(x,-112,2,24,0,'#ffffff95')
  text('M O Y U A N',-109,-94,14,'#2b343d')
  rect(141,-118,67,37,9,frame)
  rect(147,-112,55,25,5,gradient(147,-112,198,-83,'#747896','#244159','#131626'))
  circle(9,'#d8573d',-195,-34)
  text('M·01',-208,78,20,'#fff5db')
  text('DIGITAL',-204,94,10,'#fff5db')
  ctx.translate(42,11)
  ctx.shadowColor='#10090d96'
  ctx.shadowBlur=13*scale
  ctx.shadowOffsetY=11*scale
  circle(132,'#151921')
  ctx.shadowColor='transparent'
  circle(129,metal)
  circle(124,frame)
  circle(119,'#101721')
  for(let i=0;i<120;i++) {
    ctx.rotate(Math.PI/60)
    rect(-1,-121,2,8,.5,i%10?'#525d60':'#b5bdbb')
  }
  circle(109,frame)
  circle(105,'#171d25')
  circle(94,metal)
  circle(91,'#0b101b')
  circle(85,gradient(-50,-74,41,85,'#50687b','#152441','#070b15','#192f43','#188888'))
  circle(71,'#161b2e')
  const iris=27+17*Math.sin(5*t)
  for(let i=0;i<8;i++) {
    ctx.rotate(Math.PI/4)
    ctx.fillStyle=gradient(0,-iris,38,-61,'#2c4250','#141e30')
    ctx.beginPath()
    ctx.moveTo(0,-iris)
    ctx.lineTo(52,-41)
    ctx.lineTo(0,-69)
    ctx.lineTo(-iris*.72,-iris*.72)
    ctx.closePath()
    ctx.fill()
  }
  circle(iris,'#030914')
  circle(21,'#6cb0f366',-29+19*t,-35)
  circle(11,'#b4f7eb91',-7+11*t,-20)
  circle(26,'#973fa733',19+3*t,43)
  circle(8,'#e16a7666',35,52)
  text('35 mm    1:1.8',-34,103,10,'#e6e3d5')
  ctx.restore()
  if (noise) {
    const frame=ctx.getImageData(0,0,w,h)
    let seed=729
    for(let i=0;i<frame.data.length;i+=4) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const grain=(seed>>>24)*.25-32
      for(let k=0;k<3;k++) frame.data[i+k]+=grain
    }
    ctx.putImageData(frame,0,0)
  }
}
