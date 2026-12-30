import { expect, melody, openStarter, perform, test } from "./piano";

const KEYS = [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62];
const BEATS = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5, 0.5, 2];

test("listening once completes the first step", async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await page.getByRole("slider", { name: "Speed" }).fill("1.5");
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Next: Right hand/ })).toBeVisible({
    timeout: 20_000,
  });
});

test("the app waits, starts from the piano, and passes a clean right hand", async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await page.getByRole("button", { name: "Next step" }).click();
  await perform(page, melody(KEYS.slice(0, 3), BEATS, 140));
  // Nothing moves on without the learner, however long they take.
  await page.waitForTimeout(1500);
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await perform(page, melody(KEYS.slice(3), BEATS.slice(3), 140));
  await expect(page.getByRole("heading", { name: "Clean pass" })).toBeVisible();
  await expect(page.getByText("100%").first()).toBeVisible();
});

test("a wrong key is reported and does not advance", async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await page.getByRole("button", { name: "Next step" }).click();
  await perform(page, melody([64, 66, 66], [1, 1, 1], 140));
  await expect(page.getByText("2 wrong")).toBeVisible();
  await perform(page, melody(KEYS.slice(1), BEATS.slice(1), 140));
  await expect(page.getByText(/right notes/i)).toBeVisible();
  await expect(page.getByText("94%")).toBeVisible();
});

test("playing in time is judged against the beat", async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await page.getByRole("button", { name: "Next step" }).click();
  await page.getByRole("radio", { name: "In time" }).check({ force: true });
  await page.getByRole("slider", { name: "Speed" }).fill("1.5");
  // 150% of 88 bpm, after one bar of count-in.
  const start = page.getByRole("button", { name: "Start", exact: true });
  await perform(page, melody(KEYS, BEATS, 132), (4 * 60_000) / 132, start);
  const inTime = page.locator("dt", { hasText: "In time" }).locator("+ dd");
  await expect(inTime).toHaveText("100%");
});

test("unplugging the piano pauses practice", async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await page.getByRole("button", { name: "Next step" }).click();
  await perform(page, melody(KEYS.slice(0, 2), BEATS, 140));
  await page.evaluate(() => window.midiUnplug());
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
});

test("progress survives a reload", async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await page.getByRole("button", { name: "Next step" }).click();
  await perform(page, melody(KEYS, BEATS, 140));
  await expect(page.getByRole("heading", { name: "Clean pass" })).toBeVisible();
  await page.reload();
  const ring = page.getByRole("progressbar", { name: "Lesson progress" });
  await expect(ring).not.toHaveAttribute("aria-valuenow", "0");
});
