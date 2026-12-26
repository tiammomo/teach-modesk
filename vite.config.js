import { defineConfig } from 'vite'
import { labDevServer } from './runtime/compute.mjs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
  plugins: [react(), tailwindcss(), labDevServer()],
  server: { host: '127.0.0.1', port: 5190 },
  build: { target: 'es2022', reportCompressedSize: false },
  logLevel: 'warn',
})
