// Declarative transforms only. Extension files have no code, URL, local file,
// permission or service hooks. Intermediate output is bounded after each step.
const transforms = {
  trim: (s) => s.trim(),
  lowercase: (s) => s.toLowerCase(),
  uppercase: (s) => s.toUpperCase(),
  clean: (s) =>
    s
      .split(/\r?\n/)
      .map((v) => v.trim())
      .filter(Boolean)
      .join('\n'),
  unique: (s) => Array.from(new Set(s.split(/\r?\n/))).join('\n'),
  sort: (s) => s.split(/\r?\n/).sort().join('\n'),
  errors: (s) =>
    s
      .split(/\r?\n/)
      .filter((line) => /error|fatal|panic|exception|异常|失败/i.test(line))
      .join('\n'),
  json: (s) => JSON.stringify(JSON.parse(s)),
}
export const shelf = [
  { name: '清洗并去重', steps: ['clean', 'unique'] },
  { name: '提取异常行', steps: ['errors', 'clean', 'unique'] },
  { name: '标识符归一化', steps: ['clean', 'lowercase', 'unique', 'sort'] },
]
export function extension(input) {
  if (
    !input ||
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    input.name.length > 32 ||
    Object.keys(input).some((k) => !['name', 'steps'].includes(k)) ||
    /[\p{Cc}\p{Cf}]/u.test(input.name) ||
    !Array.isArray(input.steps) ||
    !input.steps.length ||
    input.steps.length > 8 ||
    !input.steps.every((s) => typeof s === 'string' && Object.hasOwn(transforms, s))
  )
    throw Error('请使用只有 name 和 steps 的扩展文件，最多 8 个支持的步骤。')
  return { name: input.name.trim(), steps: input.steps.slice() }
}
export function transform(input, value) {
  for (const step of extension(input).steps) {
    if (typeof value !== 'string' || value.length > 65536)
      throw Error('输入或中间结果超过 65,536 个字符。')
    value = transforms[step](value)
  }
  if (value.length > 65536) throw Error('输出超过 65,536 个字符。')
  return value
}
