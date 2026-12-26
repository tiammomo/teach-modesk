import {execFileSync} from 'node:child_process'
import {tools} from '../runtime/tools.mjs'
for(const id of [...Object.keys(tools),'lan']){
  console.log('▶', id)
  execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--noEmit','--project','teach-'+id+'desk/tsconfig.json'],{stdio:'inherit'})
}
