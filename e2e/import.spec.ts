import tonejs from "@tonejs/midi";
import { odeToJoy } from "../lib/dev/fixture";
import { addMusic, expect, openHome, signIn, test } from "./piano";

test.beforeEach(({ page }) => signIn(page).then(() => {}));

const upload = (name: string, buffer: Buffer) => ({
  name,
  mimeType: "application/octet-stream",
  buffer,
});

function midiFile() {
  const midi = new tonejs.Midi();
  midi.header.setTempo(100);
  const right = midi.addTrack();
  const left = midi.addTrack();
  [67, 69, 71, 72, 74, 72, 71, 69].forEach((note, i) =>
    right.addNote({ midi: note, ticks: i * 480, durationTicks: 480 }),
  );
  [43, 47].forEach((note, i) => left.addNote({ midi: note, ticks: i * 1920, durationTicks: 1920 }));
  return Buffer.from(midi.toArray());
}

for (const [kind, name, bytes] of [
  ["MusicXML", "ode.musicxml", () => Buffer.from(odeToJoy().musicxml)],
  ["MIDI", "tune.mid", midiFile],
] as const) {
  test(`a ${kind} file becomes a lesson`, async ({ page }) => {
    await openHome(page);
    await page.waitForLoadState("networkidle");
    await addMusic(page, upload(name, bytes()));
    await page.getByRole("dialog").getByRole("link", { name: "Start learning" }).click();
    await page.waitForURL(/\/practice\//);
    await expect(page.locator("svg g.note").first()).toBeVisible();
    await expect(page.getByText(/^Bars? 1/).first()).toBeVisible();
  });
}

test("music is added in a window of its own", async ({ page }) => {
  await openHome(page);
  await expect(page.getByRole("region", { name: "Choose a piece" })).toBeVisible();
  await page.getByRole("button", { name: "Add sheet music" }).click();
  const dialog = page.getByRole("dialog", { name: "Add sheet music" });
  await page.screenshot({ path: "test-results/add-music.png" });

  const picker = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: /choose/i }).click();
  await (
    await picker
  ).setFiles([
    upload("ode.musicxml", Buffer.from(odeToJoy().musicxml)),
    upload("tune.mid", midiFile()),
  ]);
  await expect(dialog.getByRole("link", { name: "Start learning" })).toHaveCount(2);
  await page.screenshot({ path: "test-results/add-music-done.png" });

  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Add sheet music" }).click();
  await expect(dialog.getByRole("link")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("a file dropped on the page opens that window", async ({ page }) => {
  await openHome(page);
  await expect(page.getByRole("region", { name: "Choose a piece" })).toBeVisible();
  const files = await page.evaluateHandle(
    (bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], "tune.mid"));
      return data;
    },
    [...midiFile()],
  );
  await page.dispatchEvent("body", "dragover", { dataTransfer: files });
  await expect(page.getByText("Drop to add sheet music")).toBeVisible();
  await page.dispatchEvent("body", "drop", { dataTransfer: files });
  await expect(
    page.getByRole("dialog").getByRole("link", { name: "Start learning" }),
  ).toBeVisible();
});

test("a PDF explains what to do instead", async ({ page }) => {
  await openHome(page);
  await page.waitForLoadState("networkidle");
  await addMusic(page, upload("song.pdf", Buffer.from("%PDF-1.7\n%stub")));
  await expect(page.getByText(/picture of the notes/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose another file" })).toBeVisible();
  await page.screenshot({ path: "test-results/pdf.png" });
});
