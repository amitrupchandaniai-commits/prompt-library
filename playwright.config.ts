import { defineConfig, devices } from "@playwright/test"

process.loadEnvFile(".env.local")

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // shared test user + shared library data — run serially to avoid cross-test interference
  workers: 1, // multiple workers still run different spec files concurrently against the same account otherwise
  retries: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState: "e2e/.auth/user.json" },
      dependencies: ["setup"],
    },
  ],
  webServer: {
    // A production build, not `next dev` — dev mode compiles routes
    // on-demand, and the first hit to an unvisited route (e.g. /edit) can be
    // slow enough to make an otherwise-correct navigation assertion flake.
    command: "npm run build && npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 180_000,
  },
})
