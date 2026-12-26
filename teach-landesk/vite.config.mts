import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = fileURLToPath(new URL('.', import.meta.url))

// Attribute exactly the libraries rolled into this entry. Workspace packages
// may be hoisted or have nested dependencies with different versions.
function notices(moduleIds: string[]) {
  const packages = new Set<string>()
  for (const id of moduleIds) {
    const match = id.replaceAll('\\', '/').match(/^(.*\/node_modules\/(?:@[\w-]+\/)?[\w-]+)\//)
    if (!match) continue
    const dir = match[1].replace(/^\0/, '')
    if (dir.includes('?')) continue
    packages.add(dir)
  }
  return [...packages]
    .map((dir) => {
      const { name, version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      return name + '@' + version + '\n' + readFileSync(join(dir, 'LICENSE'), 'utf8').trim()
    })
    .sort()
    .join('\n\n')
}

// Keep the offline bundle separate from the embedded, same-origin client.
export default defineConfig(({ mode }) => {
  const classroom = mode === 'classroom'
  return {
    root,
    plugins: [
      react(),
      {
        name: 'lan-dependency-notices',
        generateBundle(_, bundle) {
          const script = bundle['workspace.js']
          if (script?.type !== 'chunk') throw Error('Missing LanDesk script')
          if (classroom && /X-LanDesk|landesk-local/.test(script.code)) {
            throw Error('LanDesk classroom bundle includes the local service client')
          }
          script.code += '\n/*!\n' + notices(script.moduleIds).replaceAll('*/', '* /') + '\n*/\n'
        },
      },
    ],
    publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      target: 'es2022',
      outDir: classroom ? 'web' : 'dist',
      emptyOutDir: !classroom,
      lib: { entry: 'src/main.tsx', name: 'LanDesk', formats: ['iife'], fileName: () => 'workspace.js' },
    },
  }
})
