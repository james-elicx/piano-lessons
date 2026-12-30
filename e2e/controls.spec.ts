import type { Page } from "@playwright/test";
import { expect, melody, openStarter, perform, test } from "./piano";

/** The note the sheet asks for, by its left edge. */
const promptAt = async (page: Page) => (await page.locator(".sheet-gate-right").boundingBox())?.x;

test.beforeEach(async ({ page }) => {
  await openStarter(page, /ode to joy/i);
  await page.getByRole("button", { name: "Next step" }).click();
});

test("the first note is marked before anything is played", async ({ page }) => {
  await expect(page.locator(".sheet-gate-right")).toHaveCount(1);
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.locator(".sheet-gate-right")).toHaveCount(1);
});

test("holding a key down does not press the button clicked last", async ({ page }) => {
  const loop = page.getByRole("button", { name: "Repeat these bars" });
  await loop.click();
  await expect(loop).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(loop).toHaveAttribute("aria-pressed", "true");
});

test("going back to the first note works on the range handle and clears mistakes", async ({
  page,
}) => {
  const first = await promptAt(page);
  await perform(page, melody([64, 66, 64], [1, 1, 1], 140));
  await expect(page.getByText("1 wrong")).toBeVisible();
  expect(await promptAt(page)).toBeGreaterThan(first!);

  const handle = await page.locator('[data-edge="start"]').first().boundingBox();
  await page.mouse.click(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await expect.poll(() => promptAt(page)).toBeCloseTo(first!, 0);
  await expect(page.getByText("No mistakes yet")).toBeVisible();
});

test("notes played with the timing test open are not practice", async ({ page }) => {
  await page.getByRole("button", { name: "Practice settings" }).click();
  await page.getByRole("button", { name: "Measure" }).click();
  await expect(page.getByRole("dialog", { name: "Match the app to your piano" })).toBeVisible();
  await perform(page, melody([64, 64], [1, 1], 140));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
});

test("skipping to the end is not listening", async ({ page }) => {
  await page.getByRole("button", { name: "Previous step" }).click();
  for (let i = 0; i < 13; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Start", exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Lesson progress" })).toHaveAttribute(
    "aria-valuenow",
    "0",
  );
});

test("a pause while playing in time ends with a new count-in", async ({ page }) => {
  await page.getByRole("radio", { name: "In time" }).check({ force: true });
  await page.getByRole("slider", { name: "Speed" }).fill("1.5");
  await page.keyboard.press("Space");
  const count = page.locator('[aria-hidden="true"].text-8xl');
  await expect(count).toBeVisible();
  await expect(count).toBeHidden();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(count).toBeVisible();
  await expect(count).toBeHidden();
});

test("a page opened without a click says how to turn on the sound", async ({ page, context }) => {
  const hint = "Click anywhere to turn on the sound";
  await expect(page.getByText(hint)).toBeHidden();
  const direct = await context.newPage();
  // Playwright's own look at a page counts as a click there, so the page itself says when it is ready.
  await direct.addInitScript((hint) => {
    new MutationObserver((_, observer) => {
      if (![...document.querySelectorAll("p")].some((p) => p.textContent === hint)) return;
      observer.disconnect();
      console.info("The hint is shown");
    }).observe(document, { childList: true, subtree: true });
  }, hint);
  const shown = direct.waitForEvent("console", {
    predicate: (message) => message.text() === "The hint is shown",
  });
  await direct.goto(page.url());
  await shown;
  await expect(direct.getByText(hint)).toBeVisible();
  await direct.locator("header").click({ position: { x: 5, y: 5 } });
  await expect(direct.getByText(hint)).toBeHidden();
});

test("note names are printed in the notes until they are turned off", async ({ page }) => {
  const sheet = page.getByRole("region", { name: "Sheet music" });
  const names = sheet.locator("g.note .sheet-name");
  await expect(names.first()).toHaveText("E");
  await page.getByRole("button", { name: "Practice settings" }).click();
  const toggle = page.getByRole("switch", { name: "Note names on the sheet" });
  await toggle.click();
  await expect(names).toHaveCount(0);
  await page.reload();
  await expect(sheet.locator("g.note").first()).toBeVisible();
  await expect(names).toHaveCount(0);
});

test("a loop keeps timing and mistakes until the next key", async ({ page }) => {
  await page.getByRole("button", { name: "Repeat these bars" }).click();
  // The right hand of bars 1 to 4, with one wrong key and a last note that comes late.
  const keys = [64, 66, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62];
  const beats = [0.5, 0.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5, 1, 1, 1];
  const first = await promptAt(page);
  await perform(page, melody(keys, beats, 140));
  await expect.poll(() => promptAt(page)).toBeCloseTo(first!, 0);
  const timing = page.getByLabel("Timing").locator("output");
  await expect(timing).toHaveText(/late$/);
  // The last note is held for two beats before the playhead goes back.
  await page.waitForTimeout(4000);
  await expect(timing).toHaveText(/late$/);
  await expect(page.getByText("1 wrong")).toBeVisible();

  await perform(page, melody([64], [1], 140));
  await expect(page.getByText("No mistakes yet")).toBeVisible();
  await expect(timing).not.toHaveText(/late$/);
});
