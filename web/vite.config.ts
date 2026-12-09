/// <reference types="vitest/config" />
import { readFileSync } from "node:fs"
import { fileURLToPath, URL } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

// beanfun-launcher 從這個網址下載最新的預設清單
const publishPreset: Plugin = {
  name: "publish-preset",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "preset.json", source: readFileSync(new URL("./src/lib/preset.json", import.meta.url)) })
  },
}

export default defineConfig({
  base: "/windows-discord-reminders/",
  plugins: [react(), tailwindcss(), publishPreset],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
