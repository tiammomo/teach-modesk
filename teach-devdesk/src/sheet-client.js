export function convert(data, signal) {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const worker = new Worker(new URL('./workbook.worker.js', import.meta.url), {type:'module'})
    const timer = setTimeout(()=>finish(null,'转换超时。请缩小表格后重试。'),15000)
    const cancel = () => finish(null,'已取消转换。')
    function finish(value, message) {
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      worker.terminate()
      if (message) reject(new Error(message))
      else resolve(value)
    }
    signal.addEventListener('abort',cancel,{once:true})
    worker.onmessage = ({data}) => finish(data,data.error)
    worker.onerror = () => finish(null,'表格处理程序无法启动，请刷新后重试。')
    try { worker.postMessage(data,data.buffer ? [data.buffer] : []) }
    catch { finish(null,'无法读取表格数据。') }
  })
}
