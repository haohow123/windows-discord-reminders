import { defineConfig, devices } from "@playwright/test"

const url = "http://localhost:4173/windows-discord-reminders/"

// 用真的瀏覽器跑網頁上的操作。規則本身由 vitest（src/**/*.test.ts）測。
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: url,
    locale: "zh-TW",
    timezoneId: "Asia/Taipei",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
        // 顯示傳統捲軸（跟 Windows 一樣會佔寬度），才測得出捲軸出現時版面有沒有晃
        launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
      },
    },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run build && npx vite preview --port 4173 --strictPort",
    url,
    reuseExistingServer: !process.env.CI,
  },
})
