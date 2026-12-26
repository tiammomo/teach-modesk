import test from 'node:test'
import assert from 'node:assert/strict'
import { textExtra } from '../src/text-extras.mjs'
import { cronPreview } from '../src/cron.mjs'
import { colorValues, setOpacity } from '../src/color.mjs'
import { markdownPage } from '../src/markdown-page.mjs'

const regex = (source,pattern,replacement='',flags='gu',mode='replace') => textExtra('regex',{source,pattern,flags,mode,replacement})
test('named groups, whole match, literal dollars and zero-length Unicode matches',()=>{
  assert.equal(regex('MO10 MO12','(?<prefix>MO)([0-9]+)','$<prefix>.$2 $$ ($&)').text,'MO.10 $ (MO10) MO.12 $ (MO12)')
  assert.equal(regex('📦货','(?=.)','+').text,'+📦+货')
  assert.equal(regex('a a','(a)','[$1]','').text,'[a] a')
  assert.match(regex('test','(x)?t','','g','matches').text,/未捕获/)
  assert.throws(()=>regex('','('),/正则表达式错误/)
  assert.throws(()=>regex('a'.repeat(501),'a'),/500/)
  assert.throws(()=>regex('a'.repeat(65537),'a'),/65536/)
  assert.throws(()=>regex('abc','abc','','gg'),/错误/)
})

test('Markdown strips link and image loading and escapes source HTML',()=>{
  const markdown = [
    '# 练习','<iframe src="x"></iframe>','<script>alert()</script>',
    '![订单](https://example.invalid/1.jpg)','[查看](https://example.invalid/)',
    '<https://example.invalid/>','![<b>](data:image/png;base64,AAA)'
  ].join('\n\n')
  const {text} = textExtra('markdown',{source:markdown})
  assert.ok(text.startsWith('<h1>练习</h1>'))
  assert.match(text,/&lt;script&gt;/)
  assert.doesNotMatch(text,/<(iframe|a |img|script|b)>?|href=/)
  assert.match(markdownPage(text),/default-src 'none'/)
})
test('XML validates namespace bindings, forbids DTD, preserves CDATA',()=>{
  const xml = (source,mode='pretty')=>textExtra('xml',{source,mode}).text
  assert.equal(xml('<root><a/></root>'),'<root>\n  <a/>\n</root>')
  assert.equal(xml('<root>\n  <a/>\n</root>','min'),'<root><a/></root>')
  assert.ok(xml('<root><![CDATA[<a>]]></root>').includes('<![CDATA[<a>]]>'))
  assert.throws(()=>xml('<r><x></r>'),/XML 语法错误/)
  assert.throws(()=>xml('<r><x:y/></r>'),/XML 语法错误/)
  assert.throws(()=>xml('<!DOCTYPE r><r/>'),/DOCTYPE/)
  assert.throws(()=>xml('<?xml-stylesheet href="file" ?><r/>'),/样式表/)
})
test('Cron previews support seconds, distant leap days, weekdays and independent time zones',()=>{
  const at = '2026-12-26T01:00:00Z'
  const start = (pattern,zone='Asia/Shanghai')=>cronPreview(pattern,zone,at,1).runs[0].utc
  assert.equal(start('0 9 * * 1-5'),'2026-12-28 01:00:00')
  assert.equal(start('0 9 * * MON-FRI','UTC'),'2026-12-28 09:00:00')
  assert.equal(start('0 9 * * 1-5','America/New_York'),'2026-12-28 14:00:00')
  assert.equal(start('*/30 * * * * *'),'2026-12-26 01:00:30')
  assert.equal(start('0 0 29 2 *','UTC'),'2028-02-29 00:00:00')
  assert.throws(()=>start('0 1 31 2 *'),/未找到/)
  assert.throws(()=>start('100 * * * *'),/分钟/)
  assert.throws(()=>start('12 3'),/5 段/)
  assert.throws(()=>start('0 * * * *','Invalid/Zone'))
})
test('Color converts HEX, RGB and HSL with alpha',()=>{
  assert.equal(colorValues('fff').rgb,'rgb(255, 255, 255)')
  assert.equal(colorValues('hsl(120, 100%, 50%)').hex,'#00FF00')
  assert.equal(colorValues('rgba(255,0,255,0.5)').opacity,50)
  assert.equal(setOpacity('#00FFFF',50),'#00FFFF80')
  assert.equal(colorValues('#123456').shades[2],'#123456')
  assert.throws(()=>colorValues('not valid'),/HEX/)
})
