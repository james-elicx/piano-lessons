import { defineConfig } from "@playwright/test";

/** Drives the real app in Google Chrome with a simulated MIDI piano (see e2e/piano.ts). */
export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  workers: 6,
  timeout: 45_000,
  use: {
    baseURL: "http://localhost:5274",
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: ["--use-angle=metal", "--enable-gpu", "--mute-audio"] },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "vp dev --port 5274 --strictPort",
    // A server of its own, next to the one you may have open: see scripts/local-worker.ts.
    env: { PIANO_TESTING: "1", VINEXT_NO_DEV_LOCK: "1" },
    url: "http://localhost:5274",
    reuseExistingServer: true,
  },
});
