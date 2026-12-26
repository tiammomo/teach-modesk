import {test} from 'node:test'
import assert from 'node:assert/strict'
import {glyphs,templates,predict,readModel} from '../glyphs.js'

function fixture(){
  const first=Array.from({length:145},()=>Array(16).fill(0))
  const last=Array.from({length:17},()=>Array(4).fill(0))
  // Center glyph templates in the first four hidden units.
  for (const [i,glyph] of templates.entries()) {
    for (const [j,pixel] of glyph.entries()) first[j][i]=pixel?0.2:-0.2
    first.at(-1)[i]=-glyph.filter(Boolean).length*0.2
    last[i][i]=12
  }
  return {format:'glyph-mlp-v1',glyphs,weights:[first,last]}
}

test('读取四分类权重，按训练时约定的层顺序、激活和偏置复算',()=>{
  const model=readModel(JSON.stringify(fixture()))
  assert.equal(model.width,16)
  for (const [i,pixels] of templates.entries()) {
    const {label,score}=predict(model.weights,pixels)
    assert.equal(label,glyphs[i])
    assert.ok(score>.98 && score<=1)
  }
})
test('拒绝过大文件、错误版本、标签错位、非数值或越界权重、层宽不匹配',()=>{
  assert.throws(()=>readModel(' '.repeat(1024**2+1)),/MiB/)
  assert.throws(()=>readModel('[]'),/权重/)
  assert.throws(()=>readModel('{'),/JSON/)
  for (const update of [
    x=>x.format='unknown', x=>x.glyphs=[...glyphs].reverse(), x=>x.weights.push([]),
    x=>x.weights[0][0][0]='1', x=>x.weights[0].pop(), x=>x.weights[1].pop(),
    x=>x.weights[1][0][3]=1e20, x=>x.weights[1][4].push(2), x=>x.weights[0][0]=null,
  ]){
    const data=fixture()
    update(data)
    assert.throws(()=>readModel(JSON.stringify(data)))
  }
})
