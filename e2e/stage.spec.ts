import { expect, test } from "./piano";

// In 3D everywhere: without a graphics card, as on GitHub, Chrome draws it itself, slowly.
if (process.env.CI)
  test.use({
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio"],
    },
  });

test("the 3D keys are there when no hands are shown", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (/GL_INVALID|3D piano could not start/.test(message.text())) problems.push(message.text());
  });
  await page.goto("/read");
  await expect(page.locator("canvas").first()).toBeVisible();
  // Long enough for the 3D piano to load and draw.
  await page.waitForTimeout(4000);
  expect(problems).toEqual([]);
});
