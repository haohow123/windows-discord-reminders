import { defineConfig, devices } from "@playwright/test"

const url = "http://localhost:4173/windows-discord-reminders/"

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: url,
    locale: "zh-TW",
    timezoneId: "Asia/Taipei",
    colorScheme: "dark",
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
    command: `${process.env.CI ? "" : "npm run build && "}npx vite preview --port 4173 --strictPort`,
    url,
    reuseExistingServer: false,
  },
})
