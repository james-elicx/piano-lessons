import { expect, test, vi } from "vite-plus/test";
import type { Engraver } from "@/components/sheet/engrave";
import { SteadyEngraver } from "@/components/sheet/steady-engraver";

const ROLL = "<arpeggiate default-x='1'/>";
const CHORD = "<harmony><root/></harmony>";
const request = (musicxml: string) => ({ musicxml, width: 100, height: 100, zoom: 1 });

/** Like Verovio: once crashed, the same instance never works again. */
const fragile = (crashesOn: RegExp) =>
  vi.fn(async () => {
    let dead = false;
    return {
      engrave({ musicxml }: { musicxml: string }) {
        dead ||= crashesOn.test(musicxml);
        if (dead) throw new Error("memory access out of bounds");
        return { musicxml };
      },
    } as unknown as Engraver;
  });

test("a score that prints keeps all its signs", async () => {
  const load = fragile(/never/);
  const engraver = new SteadyEngraver(load);
  const xml = `<note>${ROLL}</note>${CHORD}`;
  expect(await engraver.engrave(request(xml))).toEqual({ musicxml: xml });
  expect(load).toHaveBeenCalledOnce();
});

test("a crash costs the roll signs first, then the chord names", async () => {
  const xml = `<note>${ROLL}</note>${CHORD}`;
  expect(await new SteadyEngraver(fragile(/arpeggiate/)).engrave(request(xml))).toEqual({
    musicxml: `<note></note>${CHORD}`,
  });
  expect(await new SteadyEngraver(fragile(/harmony/)).engrave(request(xml))).toEqual({
    musicxml: "<note></note>",
  });
});

test("a new window size does not crash again, and the next score starts whole", async () => {
  const load = fragile(/arpeggiate default/);
  const engraver = new SteadyEngraver(load);
  await engraver.engrave(request(`<note>${ROLL}</note>`));
  await engraver.engrave({ ...request(`<note>${ROLL}</note>`), width: 300 });
  expect(load).toHaveBeenCalledTimes(3);
  expect(await engraver.engrave(request("<arpeggiate/>"))).toEqual({ musicxml: "<arpeggiate/>" });
});

test("a score that cannot be printed at all is reported, and the next one works", async () => {
  const engraver = new SteadyEngraver(fragile(/broken/));
  await expect(engraver.engrave(request("broken"))).rejects.toThrow("memory access");
  expect(await engraver.engrave(request("fine"))).toEqual({ musicxml: "fine" });
});
