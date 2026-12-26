import { inspectDocument, generateType } from './json-inspect.mjs'
import { countText } from './text-stats.mjs'

self.onmessage=({data:{kind,source,options,sequence}})=>{
  try {
    const result = kind==='tree' ? inspectDocument(source) : kind==='types' ? generateType(source,options) : countText(source)
    self.postMessage({sequence,result})
  } catch(e) {
    self.postMessage({sequence,error:(e.message || '请核对输入后重试。').slice(0,400)})
  }
}
