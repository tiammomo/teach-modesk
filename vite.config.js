import {defineConfig} from 'vite'
import {labDevServer} from './runtime/compute.mjs'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
  plugins:[vue(),labDevServer()],
  server:{host:'127.0.0.1', port:5190},
  build:{target:'es2022',reportCompressedSize:false},
  logLevel:'warn'
})
