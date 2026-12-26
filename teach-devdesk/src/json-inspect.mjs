import { jsonTree } from './json-parse.mjs'

const encoder = new TextEncoder()
function parse(text) {
  if (encoder.encode(text).length>512*1024) throw new Error('JSON 输入最多 512 KiB。')
  return jsonTree(text)
}

// Send an acyclic list to the UI. Keep offsets into the original input, not rounded JS numbers.
export function inspectDocument(text) {
  const nodes=[]
  function walk(node,key,parent,depth) {
    if (nodes.length>=10000) throw new Error('文档超过 10000 个节点，请拆分后查看。')
    const {offset,length,type}=node
    const row = {id:nodes.length,key,parent,depth,type,offset,length,children:[]}
    nodes.push(row)
    if (type==='object') {
      for (const prop of node.children) {
        const [k,v]=prop.children
        row.children.push(walk(v,k.value,row.id,depth+1))
      }
    } else if (type==='array') {
      node.children.forEach((item,i)=>row.children.push(walk(item,String(i),row.id,depth+1)))
    } else {
      row.value=type==='string' ? node.value : text.slice(offset,offset+length)
    }
    return row.id
  }
  walk(parse(text),'$',null,0)
  return nodes
}

const reserved = new Set(('any as asserts async await bigint boolean break case catch class const constructor continue debugger declare default delete do else enum export extends false finally for from function if implements import in infer instanceof interface is keyof let module namespace never new null number object of private protected public readonly require return satisfies static string super switch symbol this throw true try type typeof undefined unique unknown var void while with yield Array ReadonlyArray Record').split(' '))
const identifier=/^[A-Za-z_$][A-Za-z0-9_$]*$/
function keyString(key) {
  return identifier.test(key) ? key : JSON.stringify(key).replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
}

// Merge sibling object shapes, including objects nested inside arrays of differing lengths.
export function generateType(text,{name='Order',optional=false,readonly=false}={}) {
  if (!identifier.test(name) || name.length>64 || reserved.has(name)) {
    throw new Error('类型名称应为可用的英文标识符，最多 64 个字符，不能使用保留字。')
  }
  const root = parse(text)
  const read = readonly ? 'readonly ' : ''
  let count=0
  let unsafe = false
  function merge(nodes,depth) {
    if ((count+=nodes.length)>10000) throw new Error('文档超过 10000 个节点，请拆分后生成类型。')
    if (!nodes.length) return 'unknown'
    const kinds = new Map()
    for (const node of nodes) {
      if (node.type==='number' && (!Number.isFinite(node.value) || (Number.isInteger(node.value) && !Number.isSafeInteger(node.value)))) unsafe=true
      if (!kinds.has(node.type)) kinds.set(node.type,[])
      kinds.get(node.type).push(node)
    }
    const output=[]
    const pad='  '.repeat(depth)
    for (const [kind,samples] of kinds) {
      if (kind==='array') {
        const elements=samples.flatMap(sample=>sample.children)
        output.push((readonly?'ReadonlyArray':'Array')+'<'+merge(elements,depth)+'>')
      } else if (kind==='object') {
        const fields = new Map()
        for (const obj of samples) {
          for (const {children:[key,value]} of obj.children) {
            if (!fields.has(key.value)) fields.set(key.value,[])
            fields.get(key.value).push(value)
          }
        }
        if (!fields.size) {
          output.push(readonly ? '{ readonly [key: string]: unknown }' : 'Record<string, unknown>')
          continue
        }
        const properties=[]
        for (const [key,values] of fields) {
          const marker = optional || values.length < samples.length ? '?' : ''
          properties.push(pad+'  '+read+keyString(key)+marker+': '+merge(values,depth+1)+';')
        }
        output.push('{\n'+properties.join('\n')+'\n'+pad+'}')
      } else output.push(kind)
    }
    return output.join(' | ')
  }
  const code = 'export type '+name+' = '+merge([root],0)+';\n'
  if (encoder.encode(code).length>2*1024*1024) throw new Error('类型定义超过 2 MiB，请减少输入样本。')
  return {code,unsafe}
}
