import {
  type ElementHandle,
  expect,
  type Locator,
  type Page,
  test as base,
} from "@playwright/test";

declare global {
  interface Window {
    /** Sends raw MIDI bytes from the simulated piano, at a performance.now() time. */
    midiSend(bytes: number[], at?: number): void;
    midiUnplug(): void;
  }
}

/** Runs in the page before the app: a one-input MIDI system, at the same boundary as real hardware. */
function installPiano() {
  const port = Object.assign(new EventTarget(), {
    id: "piano-1",
    name: "Test Piano",
    type: "input",
    state: "connected",
    connection: "closed",
    onmidimessage: null as ((event: Event) => void) | null,
    async open() {
      port.connection = "open";
      return port;
    },
    async close() {
      port.connection = "closed";
      return port;
    },
  });
  const access = Object.assign(new EventTarget(), {
    inputs: new Map([[port.id, port]]),
    outputs: new Map(),
    onstatechange: null as (() => void) | null,
  });
  Object.defineProperty(navigator, "requestMIDIAccess", { value: async () => access });
  window.midiSend = (bytes, at = performance.now()) => {
    const event = new Event("midimessage");
    Object.defineProperty(event, "data", { value: new Uint8Array(bytes) });
    Object.defineProperty(event, "timeStamp", { value: at });
    port.onmidimessage?.(event);
  };
  window.midiUnplug = () => {
    port.state = "disconnected";
    access.inputs.clear();
    access.onstatechange?.();
  };
}

export interface PlayedNote {
  keys: number[];
  /** Ms after the start of the performance. */
  at: number;
}

/**
 * Plays with the page's own timers, so Playwright's round trips do not disturb the timing. To play
 * along with the app, give the button that starts it: both clocks then start together.
 */
export const perform = async (page: Page, notes: PlayedNote[], leadMs = 0, start?: Locator) =>
  page.evaluate(
    async ({ notes, leadMs, button }) => {
      button?.click();
      const start = performance.now() + leadMs;
      await Promise.all(
        notes.map(
          ({ keys, at }) =>
            new Promise<void>((done) =>
              setTimeout(
                () => {
                  // Stamped when it was due, as real pianos do, however late a busy page gets to it.
                  for (const key of keys) window.midiSend([0x90, key, 80], start + at);
                  setTimeout(() => {
                    for (const key of keys) window.midiSend([0x80, key, 0]);
                    done();
                  }, 110);
                },
                start + at - performance.now(),
              ),
            ),
        ),
      );
    },
    {
      notes,
      leadMs,
      button: ((await start?.elementHandle()) ?? null) as ElementHandle<HTMLElement> | null,
    },
  );

/** Even or written rhythm: `beats` are the gaps after each note. */
export function melody(keys: (number | number[])[], beats: number[], bpm: number): PlayedNote[] {
  let at = 0;
  return keys.map((key, i) => {
    const note = { keys: [key].flat(), at };
    at += (beats[i] * 60_000) / bpm;
    return note;
  });
}

export const PUBLIC_SCORES = "**/api/catalogue";
export const ADMIN = "admin@example.test";
const PASSWORD = "only-for-tests";

/** Signs this page in, to a new account unless an address is given. Do it before opening a page. */
export async function signIn(page: Page, email = `${crypto.randomUUID()}@example.test`) {
  const post = (path: string, data: object) =>
    page.request.post(`/api/auth/${path}`, { data, headers: { origin: "http://localhost:5274" } });
  const made = await post("sign-up/email", { email, password: PASSWORD, name: "Test" });
  // The admin is there from an earlier test.
  if (!made.ok())
    expect((await post("sign-in/email", { email, password: PASSWORD })).ok()).toBe(true);
  return email;
}

export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      await page.addInitScript(installPiano);
      // Other tests put scores there at the same time. Tests that need some bring their own.
      await page.route(PUBLIC_SCORES, (route) => route.fulfill({ json: [] }));
      await use(problems);
      expect(problems, "uncaught errors in the page").toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * The server draws the page, so seeing a button does not mean that it works yet. It does once the
 * browser asks for the rest of the list.
 */
export async function openHome(page: Page, load: () => Promise<unknown> = () => page.goto("/")) {
  await Promise.all([page.waitForResponse(PUBLIC_SCORES), load()]);
}

/** The part of the home page with everything there is, or with what was found. */
export const listOf = (page: Page) => page.locator("#pieces");
export const search = (page: Page) => page.getByRole("searchbox");
/** One of the choices in the menu beside the search. */
export async function filterBy(page: Page, name: string, option: string) {
  await page.getByRole("button", { name: "More filters" }).click();
  await page
    .getByRole("dialog", { name: "More filters" })
    .getByRole("combobox", { name })
    .selectOption(option);
  await page.keyboard.press("Escape");
}

export async function connectPiano(page: Page) {
  await page.getByRole("button", { name: "Connect piano" }).click();
  await expect(page.getByRole("button", { name: /Test Piano/ })).toBeVisible();
  await page.keyboard.press("Escape");
}

export async function openStarter(page: Page, title: RegExp) {
  await openHome(page);
  await page.getByRole("button", { name: title }).first().click();
  await page.waitForURL(/\/practice\//);
  await connectPiano(page);
  // The sheet and piano are ready once the first note is engraved.
  await expect(page.locator("svg g.note").first()).toBeVisible();
}

/** Adds a file through the window for adding music, which then shows what became of it. */
export async function addMusic(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  await page.getByRole("button", { name: "Add sheet music" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=file]").setInputFiles(file);
  await expect(dialog.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(dialog.getByText(/^Reading/)).toHaveCount(0);
}

export { expect } from "@playwright/test";
