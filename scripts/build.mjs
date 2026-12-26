import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 18)) throw Error('需要 Node.js 22.18 或更高版本。')
const setup = process.argv.includes('--setup')
const frames = ['api','data','shell','git','dock','dev','lan'].map(id => 'teach-'+id+'desk')
for (const dir of [...frames,'.']) {
  const cwd=fileURLToPath(new URL('../'+dir+'/',import.meta.url))
  console.log('▶',dir==='.'?'Desk 实训室':dir)
  const run = args => execFileSync(process.platform==='win32'?'npm.cmd':'npm',args,{cwd,stdio:'inherit',shell:process.platform==='win32'})
  if (setup) run(['ci','--ignore-scripts','--no-fund','--no-audit'])
  if (!existsSync(cwd+'node_modules/vite/bin/vite.js')) throw Error('请先执行 npm run setup')
  execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--mode','classroom'],{cwd,stdio:'inherit'})
}
