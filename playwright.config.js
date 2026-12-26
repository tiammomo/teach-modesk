import {defineConfig} from '@playwright/test'
const port = Number(process.env.CLASS_TEST_PORT || 15410)
const baseURL = 'http://127.0.0.1:' + port
const dev = process.env.CLASS_DEV === '1'
export default defineConfig({
  testMatch: ['**/teach-{log,queue,cache,gpu,vision,video,vector,train,llm,orbit}desk/e2e/*.spec.js', '**/class-tests/*.spec.js'],
  workers:1, timeout:30000,
  use:{baseURL,viewport:{width:1440,height:900},launchOptions:{executablePath:process.env.CHROMIUM_EXECUTABLE_PATH||undefined}},
  webServer: {
    gracefulShutdown: process.platform==='win32' ? undefined : {signal:'SIGTERM',timeout:5000},
    cwd:process.env.CLASSROOM_DIRECTORY || process.cwd(), command:dev ? 'npm run dev -- --port '+port+' --strictPort' : 'node classroom.mjs',env:{PORT:String(port)},url:baseURL}
})
