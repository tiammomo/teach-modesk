import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { tools } from '../runtime/tools.mjs'
for(const [id,name] of Object.entries(tools)){
  const cwd=new URL('../teach-'+id+'desk/',import.meta.url)
  const files=readdirSync(new URL('test/',cwd)).filter(f=>f.endsWith('.test.mjs'))
  if(!files.length) throw Error('找不到 '+name+' 的测试')
  console.log('▶ '+name)
  execFileSync(process.execPath,['--test',...files.map(f=>'test/'+f)],{cwd,stdio:'inherit'})
}
