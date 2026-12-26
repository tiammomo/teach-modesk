const encoder=new TextEncoder()
function frequency(matches) {
  const counts=new Map()
  for(const term of matches) counts.set(term,(counts.get(term)||0)+1)
  return Array.from(counts.entries()).sort((a,b)=>b[1]-a[1]).slice(0,8)
}
export function countText(raw) {
  const text=raw.replace(/\r\n?/g,'\n')
  const bytes=encoder.encode(text).length
  if (bytes>512*1024) throw new Error('单份文本最多 512 KiB。')
  const lines=text?text.split('\n'):[]
  const english=text.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) || []
  const chinese=text.match(/\p{Script=Han}/gu) || []
  let visible=0
  let nonSpace=0
  const exact=typeof Intl.Segmenter==='function'
  const splitter=exact?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null
  for (const line of lines) {
    if (!/[^\x00-\x7f]/.test(line)) {
      visible+=line.length
      nonSpace+=line.replace(/\s/g,'').length
      continue
    }
    for (const part of splitter ? splitter.segment(line) : line) {
      visible++
      if (!/^\s+$/u.test(splitter?part.segment:part)) nonSpace++
    }
  }
  const nonEmpty=lines.reduce((sum,line)=>sum+Number(line.trim()!==''),0)
  return {
    metrics:{
      characters:visible+Math.max(0,lines.length-1), nonSpace, chinese:chinese.length, english:english.length,
      digits:(text.match(/\p{Nd}/gu)||[]).length, bytes, codePoints:[...text].length, units:text.length,
      lines:lines.length, nonEmpty, blank:lines.length-nonEmpty, unique:new Set(lines).size
    },
    exact, words:frequency(english.map(w=>w.toLowerCase())), han:frequency(chinese)
  }
}
