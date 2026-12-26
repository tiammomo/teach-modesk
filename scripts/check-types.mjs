import { execFileSync } from 'node:child_process'
import { tools } from '../runtime/tools.mjs'

for (const id of [...Object.keys(tools), 'lan']) {
  const cwd = new URL('../teach-' + id + 'desk/', import.meta.url)
  console.log('▶', id)
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { cwd, stdio: 'inherit' })
}
