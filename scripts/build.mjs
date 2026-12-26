import {execFileSync, spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tools} from '../runtime/tools.mjs'

const [major,minor]=process.versions.node.split('.').map(Number)
if(major<22||(major===22&&minor<18))throw Error('需要 Node.js 22.18 或更高版本。')
const root=fileURLToPath(new URL('../',import.meta.url))
const full=process.argv.includes('--full')
const windows=process.platform==='win32'
const run=(cmd,args,env={})=>execFileSync(cmd,args,{cwd:root,stdio:'inherit',env:{...process.env,...env}})
if(process.argv.includes('--setup')){
  if(!process.env.npm_execpath)throw Error('请从 npm run setup 运行依赖安装。')
  run(process.execPath,[process.env.npm_execpath,'ci','--ignore-scripts','--no-fund','--no-audit'])
}
const vite=join(root,'node_modules','vite','bin','vite.js')
if(!existsSync(vite))throw Error('请先执行 npm run setup')
const folders=[...Object.keys(tools),'lan'].map(id=>'teach-'+id+'desk')
const jobs=[...folders,'.'].map(dir=>[dir,'classroom'])
if(full)for (const dir of folders) jobs.push([dir,'production'])
async function worker(){
  while(jobs.length){
    const [dir,mode]=jobs.shift()
    const extra=mode==='production'&&dir!=='teach-landesk'?['--outDir','dist-full']:[]
    console.log('▶',dir==='.'?'MoDesk':dir,mode)
    await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,[vite,'build','--mode',mode,...extra],{cwd:join(root,dir),stdio:'inherit'})
      child.once('error',reject)
      child.once('exit',code=>code===0?resolve():reject(Error(dir+' 构建失败')))
    })
  }
}
await Promise.all([worker(),worker()])
if(full){
  mkdirSync(join(root,'bin'),{recursive:true})
  const env={GOWORK:'off',CGO_ENABLED:'0'}
  run('go',['build','-trimpath','-o','bin/',...folders.map(d=>'./'+d)],env)
  run('go',['build','-trimpath','-o',windows?'bin/MoDesk.exe':'bin/MoDesk','./cmd/modesk'],env)
}
