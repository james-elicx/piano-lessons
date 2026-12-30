import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { AudioClock } from "@/lib/audio/clock";

let now = 0;
beforeEach(() => {
  now = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

/** An output that started at performance time 9000 and is heard `latency` ms after rendering. */
function output(latency: number, stamp: "good" | "zero" | "none" = "good") {
  const context = {
    startedAt: 9000,
    latency,
    baseLatency: 0,
    get currentTime() {
      return (now - this.startedAt) / 1000;
    },
    get outputLatency() {
      return this.latency / 1000;
    },
    getOutputTimestamp() {
      if (stamp === "zero") return { contextTime: 0, performanceTime: 0 };
      return { contextTime: (now - this.startedAt - this.latency) / 1000, performanceTime: now };
    },
  };
  if (stamp === "none") Object.assign(context, { getOutputTimestamp: undefined });
  return { context, clock: new AudioClock(context as unknown as AudioContext) };
}

test("a sound is started early by the delay of the output, however the browser reports it", () => {
  for (const stamp of ["good", "zero", "none"] as const) {
    const { clock } = output(30, stamp);
    // Heard at 10100, so rendered at 10070, which is 1070 ms after the context started.
    expect(clock.toAudioTime(10_100)).toBeCloseTo(1.07);
  }
});

test("switching to slow headphones takes effect at once", () => {
  const { context, clock } = output(20);
  for (let i = 0; i < 50; i++) {
    now += 16;
    clock.toAudioTime(now);
  }
  context.latency = 180;
  now += 16;
  expect(clock.toAudioTime(now)).toBeCloseTo((now - 9000 - 180) / 1000);
});
