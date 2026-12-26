import { defineConfig } from '@playwright/test'

const port = Number(process.env.DESK_TEST_PORT || 14316)
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined }
  },
  webServer: {
    command: 'node server/index.mjs',
    env: { PORT: String(port) },
    // The server prints this only after listen() succeeds. Avoid probing an unopened port.
    wait: { stdout: /DockDesk\s+http:\/\/127\.0\.0\.1:\d+/ }
  }
})
