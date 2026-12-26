import {existsSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const exe=fileURLToPath(new URL('../bin/MoDesk'+(process.platform==='win32'?'.exe':''),import.meta.url))
const auto=process.argv[2]==='--auto'
const args=process.argv.slice(auto ? 3 : 2)
const child=auto && !existsSync(exe)
  ? spawn(process.execPath,[fileURLToPath(new URL('../classroom.mjs',import.meta.url)),...args],{stdio:'inherit'})
  : spawn(exe,args,{stdio:'inherit'})
for(const event of ['SIGTERM','SIGINT'])process.once(event,()=>child.kill(event))
child.once('error',()=>{console.error('请先执行 npm run build:full。');process.exitCode=1})
child.once('exit',code=>{process.exitCode=code??0})
