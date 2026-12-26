import { compressedAssets } from '../scripts/web-assets.mjs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss(), compressedAssets()],
  build: { target: 'es2022', reportCompressedSize: false },
  logLevel: 'warn',
})
