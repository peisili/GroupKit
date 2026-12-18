import { defineConfig, devices } from '@playwright/test'
const port = process.env.GROUPKIT_PREVIEW_PORT ?? '4173'
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './e2e',
  use: { baseURL },
  projects: [
    { name: 'iPhone WebKit', use: { ...devices['iPhone 13'] } },
    { name: 'Desktop Chromium', use: { ...devices['Desktop Chrome'], channel: process.env.GROUPKIT_CHROME_CHANNEL } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port ' + port + ' --strictPort --bypass-lock',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
})


