import MarkdownIt from 'markdown-it/browser'
import { SaxesParser } from 'saxes'
import xmlFormat from 'xml-formatter'

const encoder = new TextEncoder()
const maxResult = 2 * 1024 * 1024
function reject(message) { throw new Error(message) }

// Only render Markdown-generated structure. Even a relative image must not request a local resource.
const md = new MarkdownIt({html:false, linkify:false})
md.renderer.rules.link_open = () => '<span class="md-link">'
md.renderer.rules.link_close = () => '</span>'
md.renderer.rules.image = (tokens,idx) => '<span class="md-image">〔图片 · ' +
  md.utils.escapeHtml(tokens[idx].content || '无替代文本') + '〕</span>'

function validateXML(text) {
  let depth = 0
  const parser = new SaxesParser({xmlns:true})
  parser.on('doctype',()=>reject('不处理含有 DOCTYPE 的文档。'))
  parser.on('processinginstruction',pi=>{
    if (pi.target.toLowerCase()==='xml-stylesheet') reject('请先移除 XML 样式表声明。')
  })
  parser.on('opentag',()=>{ if (++depth>80) reject('最多处理 80 层嵌套。') })
  parser.on('closetag',()=>depth--)
  parser.on('error',e=>reject('XML 语法错误 · ' + e.message))
  parser.write(text).close()
}

function xml(text,{mode,indent}) {
  validateXML(text)
  const options = {collapseContent:true,strictMode:true}
  const output = mode === 'min' ? xmlFormat.minify(text,options) : xmlFormat(text,{
    ...options, indentation:indent==='tab'?'\t':indent===4?'    ':'  ', lineSeparator:'\n'
  })
  validateXML(output)
  return {text:output,note:'排版可能调整空白字符'}
}

function substitute(pattern,match) {
  return pattern.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (literal,key)=>{
    if (key === '$') return '$'
    if (key === '&') return match[0]
    if (key[0] === '<') {
      const name=key.slice(1,-1)
      return match.groups && Object.hasOwn(match.groups,name) ? (match.groups[name] ?? '') : literal
    }
    const n = Number(key)
    return n>0 && n<match.length ? match[n] ?? '' : literal
  })
}

// Run only in a worker. matchAll advances over empty matches even in Unicode mode.
function regex({source,pattern,flags,replacement,mode}) {
  if (!pattern) reject('请填写正则表达式。')
  if (pattern.length > 512 || replacement.length > 512) reject('表达式和替换模板各限 512 个字符。')
  if (source.length > 65536) reject('正则测试文本最多 65536 个 UTF-16 代码单元。')
  if (!/^[gimsu]*$/.test(flags)) reject('可用标志为 g、i、m、s 和 u。')
  let expression
  try { expression = new RegExp(pattern,flags) }
  catch(e) { reject('正则表达式错误 · ' + e.message) }
  const global = expression.global
  const matches = global ? source.matchAll(expression) : [source.match(expression)].filter(Boolean)
  let previous = 0
  let count = 0
  let output = ''
  for (const match of matches) {
    if (++count > 500) reject('匹配超过 500 处，请缩小输入或调整表达式。')
    const start = match.index
    const end = start + match[0].length
    if (mode === 'replace') {
      output += source.slice(previous,start) + substitute(replacement,match)
    } else {
      const item = [`#${count}   [${start}, ${end})   ${JSON.stringify(match[0])}`]
      match.slice(1).forEach((value,i)=>item.push('  $' + (i+1) + ' = ' + (JSON.stringify(value) ?? '未捕获')))
      for (const [name,value] of Object.entries(match.groups || {})) {
        item.push('  $<' + name + '> = ' + (JSON.stringify(value) ?? '未捕获'))
      }
      output += (count===1 ? '' : '\n\n') + item.join('\n')
    }
    if (output.length > maxResult) reject('结果超过 2 MiB，请缩小输入。')
    previous = end
  }
  const text = mode === 'replace' ? output + source.slice(previous) : output || '没有匹配项'
  return {text, note:`${count} 处匹配` + (mode==='matches'?' · 位置从 0 起，右端不含':'')}
}

export function textExtra(id,options) {
  const {source} = options
  if (encoder.encode(source).byteLength > 512 * 1024) reject('单份文本最多 512 KiB。')
  let result
  if (id === 'xml') result=xml(source,options)
  else if (id === 'regex') result=regex(options)
  else if (id === 'markdown') {
    result = { text:md.render(source), note:'HTML 已转义，链接和图片仅显示文字' }
  } else reject('未知工具。')
  if (encoder.encode(result.text).byteLength > maxResult) reject('结果超过 2 MiB，请缩小输入。')
  return result
}
