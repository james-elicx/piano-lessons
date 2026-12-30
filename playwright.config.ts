import { defineConfig } from "@playwright/test";

const ci = Boolean(process.env.CI);
/**
 * GitHub's computers have no graphics card. Without one the 3D piano is drawn so slowly that playing
 * in time fails, so the tests there use the flat keyboard. e2e/stage.spec.ts still draws in 3D.
 */
const graphics = ci ? ["--disable-3d-apis"] : ["--use-angle=metal", "--enable-gpu"];

/** Drives the real app in Google Chrome with a simulated MIDI piano (see e2e/piano.ts). */
export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  // The app, its server and Chrome share two cores there. Being slow is not a failure.
  workers: ci ? 1 : 6,
  forbidOnly: ci,
  reporter: ci ? [["list"], ["github"]] : "list",
  timeout: ci ? 120_000 : 45_000,
  expect: { timeout: ci ? 30_000 : 5000 },
  use: {
    baseURL: "http://localhost:5274",
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: [...graphics, "--mute-audio"] },
    screenshot: "only-on-failure",
    trace: ci ? "retain-on-failure" : "off",
  },
  webServer: {
    command: "vp dev --port 5274 --strictPort",
    // A server of its own, next to the one you may have open: see scripts/local-worker.ts.
    env: { PIANO_TESTING: "1", VINEXT_NO_DEV_LOCK: "1" },
    url: "http://localhost:5274",
    reuseExistingServer: !ci,
    timeout: 120_000,
  },
});
