import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = fileURLToPath(new URL('.', import.meta.url))

// Keep the dependency notices in the JS itself so they travel with the
// standalone file:// demo, embedded Go binary and classroom snapshot.
function notices() {
  const packages: Record<string, { dev?: boolean; version: string }> = JSON.parse(
    readFileSync(join(root, 'package-lock.json'), 'utf8'),
  ).packages
  return Object.entries(packages)
    .filter(([path, meta]) => path && !meta.dev)
    .map(([path, meta]) => {
      if (!/^node_modules\/(?:@[\w-]+\/)?[\w-]+$/.test(path)) throw Error('Unexpected dependency ' + path)
      const license = readFileSync(join(root, path, 'LICENSE'), 'utf8')
      return path.slice('node_modules/'.length) + '@' + meta.version + '\n' + license.trim()
    })
    .join('\n\n')
}

// Classic scripts work from a ZIP extracted to file:// as well as Go embed.
export default defineConfig({
  root,
  plugins: [
    react(),
    {
      name: 'lan-dependency-notices',
      generateBundle(_, bundle) {
        const script = bundle['workspace.js']
        if (script?.type !== 'chunk') throw Error('Missing LanDesk script')
        script.code += '\n/*!\n' + notices().replaceAll('*/', '* /') + '\n*/\n'
      },
    },
  ],
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    target: 'es2022',
    outDir: 'web',
    emptyOutDir: false,
    lib: { entry: 'src/main.tsx', name: 'LanDesk', formats: ['iife'], fileName: () => 'workspace.js' },
  },
})
