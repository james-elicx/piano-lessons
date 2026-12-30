import { expect, test } from "vite-plus/test";
import { SampleBank } from "@/lib/audio/samples";

/** Loads instantly unless told otherwise, and remembers the order of requests. */
function bank(
  options: { fails?: (name: string) => boolean; hold?: (name: string) => boolean } = {},
) {
  const asked: string[] = [];
  const held = new Map<string, () => void>();
  const samples = new SampleBank(async (name) => {
    asked.push(name);
    if (options.hold?.(name)) await new Promise<void>((resolve) => held.set(name, resolve));
    if (options.fails?.(name)) throw new Error("404");
    return { name } as unknown as AudioBuffer;
  });
  return { samples, asked, held };
}

const nameOf = (picked: ReturnType<SampleBank["pick"]>) =>
  (picked?.buffer as unknown as { name: string } | undefined)?.name;
const rest = () => new Promise((resolve) => setTimeout(resolve, 10));

test("the middle layer of the piece comes first, and is enough to be ready", async () => {
  const { samples, asked } = bank({ hold: (name) => !name.endsWith("-10") });
  await samples.load([60, 67]);
  expect(asked.slice(0, 4)).toEqual(["60-10", "63-10", "66-10", "60-7"]);
  expect(samples.progress.ready).toBe(true);
  // A soft note asks for the soft layer, but does not wait for it.
  expect(nameOf(samples.pick(60, 0.2))).toBe("60-10");
});

test("afterwards the whole keyboard can sound at the right pitch and dynamics", async () => {
  const { samples } = bank();
  await samples.load([60, 67]);
  await rest();
  expect(samples.progress).toMatchObject({ ready: true, failed: false });
  expect(samples.progress.loaded).toBe(samples.progress.total);
  for (let midi = 21; midi <= 108; midi++) {
    const picked = samples.pick(midi, 0.6)!;
    const root = Number(nameOf(picked)!.split("-")[0]);
    expect(Math.abs(midi - root)).toBeLessThanOrEqual(1);
    expect(12 * Math.log2(picked.speed)).toBeCloseTo(midi - root, 0);
  }
  expect(nameOf(samples.pick(60, 0.3))).toBe("60-7");
  expect(nameOf(samples.pick(60, 0.95))).toBe("60-13");
  expect(samples.pick(60, 0.9)!.level).toBeGreaterThan(samples.pick(60, 0.4)!.level);
});

test("a missing recording is replaced by the nearest one at the right pitch", async () => {
  const { samples } = bank({ fails: (name) => name.startsWith("60-") });
  await samples.load([60, 67]);
  expect(samples.progress.ready).toBe(true);
  const picked = samples.pick(60, 0.6)!;
  expect(nameOf(picked)).toBe("63-10");
  expect(12 * Math.log2(picked.speed)).toBeCloseTo(-3, 1);
});

test("without any recording it says so, stays silent, and can try again", async () => {
  let offline = true;
  const { samples } = bank({ fails: () => offline });
  await samples.load([60, 60]);
  expect(samples.progress).toMatchObject({ ready: false, failed: true });
  expect(samples.pick(60, 0.6)).toBeNull();
  await rest();
  offline = false;
  await samples.load([60, 60]);
  expect(samples.progress).toMatchObject({ ready: true, failed: false });
  expect(nameOf(samples.pick(60, 0.6))).toBe("60-10");
});
