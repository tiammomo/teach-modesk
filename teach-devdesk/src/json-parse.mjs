import { parseTree } from 'jsonc-parser'

function fail(message) { throw new Error(message) }
function locate(text, offset) {
  const lines = text.slice(0, offset).split('\n')
  return `第 ${lines.length} 行，第 ${lines.at(-1).length + 1} 列`
}

// The native parser checks strict JSON grammar. The tree retains key order and raw number tokens.
export function jsonTree(text) {
  try {
    JSON.parse(text)
  } catch (e) {
    const offset = /position (\d+)/.exec(e.message)?.[1]
    const point = offset ? locate(text, +offset) : locate(text, text.length)
    fail('JSON 语法错误 · ' + point + '\n' + e.message)
  }
  const errors = []
  const tree = parseTree(text, errors, {disallowComments:true})
  if (errors.length || !tree) fail('无法解析此 JSON 文档。')
  function check(node, depth) {
    if (depth > 80) fail('最多处理 80 层嵌套。')
    if (node.type === 'object') {
      const seen = new Set()
      for (const { children: [key, value] } of node.children) {
        if (seen.has(key.value)) fail(locate(text,key.offset) + ' · 对象内存在重复的字段名。')
        seen.add(key.value)
        check(value, depth + 1)
      }
    } else if (node.type === 'array') node.children.forEach(child => check(child, depth + 1))
  }
  check(tree, 0)
  return tree
}
