import { expect, openStarter, test } from "./piano";

// The recorder looks into the page while it opens, and Chrome counts that as a click.
test.use({ trace: "off" });

test("a page opened without a click says how to turn on the sound", async ({ page, context }) => {
  await openStarter(page, /ode to joy/i);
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
