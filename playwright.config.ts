import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 30000 },
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4199/',
    channel: process.env.TEST_BROWSER || 'chromium',
    launchOptions: { args: ['--mute-audio', '--no-proxy-server'] },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'node "' +
      fileURLToPath(new URL('./bin/vite.js', import.meta.resolve('vite/package.json'))) +
      '" preview --host 127.0.0.1 --port 4199 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4199',
    reuseExistingServer: false,
  },
})
