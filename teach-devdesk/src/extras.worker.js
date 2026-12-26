import { textExtra } from './text-extras.mjs'

self.onmessage = ({data:{id, options, sequence}}) => {
  try {
    self.postMessage({sequence, ...textExtra(id, options)})
  } catch (e) {
    self.postMessage({sequence, error:(e.message || '无法转换，请检查输入。').slice(0,500)})
  }
}
