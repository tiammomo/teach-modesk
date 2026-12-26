export const urlLimit=16384
export const pairLimit=200
const decode = raw => {
  try { return decodeURIComponent(raw) }
  catch { throw new Error('百分号编码不完整或不是有效的 UTF-8。') }
}
function decodeQuery(raw) { return decode(raw.replaceAll('+',' ')) }
function encodeQuery(value,plus) {
  const text=encodeURIComponent(value)
  return plus?text.replaceAll('%20','+'):text
}

export function parseLink(source) {
  if (source.length>urlLimit) throw new Error('网址最长 16384 个字符。')
  if (!/^https?:\/\//i.test(source) || /[\\\u0000-\u001f]/.test(source)) throw new Error('请输入完整的 HTTP 或 HTTPS 网址。')
  let url
  try { url=new URL(source) }
  catch { throw new Error('无法解析网址，请检查主机与端口。') }
  if (url.username || url.password) throw new Error('请先移除网址中的用户名和密码。')
  const parts = url.search ? url.search.slice(1).split('&') : []
  if (parts.length>pairLimit) throw new Error('查询参数最多 200 项。')
  const pairs=parts.map(part=>{
    const index=part.indexOf('=')
    const name=index===-1?part:part.slice(0,index)
    return {key:decodeQuery(name),value:index===-1?'':decodeQuery(part.slice(index+1)),equal:index!==-1,enabled:true}
  })
  decode(url.pathname)
  return {
    scheme:url.protocol.slice(0,-1),host:url.hostname,port:url.port,path:url.pathname,
    hash:decode(url.hash.slice(1)),pairs,plus:url.search.includes('+')
  }
}
export function renderLink(model) {
  const {scheme,host,port,path,hash,pairs,plus}=model
  if (!['http','https'].includes(scheme)) throw new Error('请选择 HTTP 或 HTTPS。')
  if (!host || /[\s@\\/?#]/.test(host) || (host.includes(':') && !/^\[[\da-fA-F:.]+\]$/.test(host))) {
    throw new Error('主机字段请填域名或 IP，不含协议和端口。')
  }
  if (port!=='' && (!/^\d{1,5}$/.test(port) || +port>65535)) throw new Error('端口应为空或 0 至 65535 之间的整数。')
  if (path && (!path.startsWith('/') || /[\\?#\r\n\t]/.test(path))) throw new Error('路径应以 / 开头。问号和井号分别写成 %3F、%23。')
  decode(path)
  let base
  try { base = new URL(scheme+'://'+host+(port?':'+port:'')) }
  catch { throw new Error('无法解析主机。') }
  if (base.username || base.password || base.pathname!=='/' || base.search || base.hash) throw new Error('请检查主机字段。')
  base.pathname=path
  if (pairs.length>pairLimit) throw new Error('查询参数最多 200 项。')
  const query=pairs.filter(p=>p.enabled).map(p=>{
    const key=encodeQuery(p.key,plus)
    const value=encodeQuery(p.value,plus)
    return key + (p.equal || value ? '=' + value : '')
  }).join('&')
  const result=base.href+(query?'?'+query:'')+(hash?'#'+encodeURIComponent(hash):'')
  if (result.length>urlLimit) throw new Error('编码后的网址超过 16384 个字符。')
  return result
}
