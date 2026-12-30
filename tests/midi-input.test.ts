import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { MidiInput } from "@/lib/midi/midi-input";
import type { NoteInput } from "@/lib/midi/types";

/** Behaves like Chrome: open and close finish later, and every change fires a state event. */
class FakePort {
  state: MIDIPortDeviceState = "connected";
  connection: MIDIPortConnectionState = "closed";
  onmidimessage: ((event: MIDIMessageEvent) => void) | null = null;
  access: FakeAccess | null = null;
  failsToOpen = false;
  closeDelay = 0;

  constructor(
    readonly id: string,
    readonly name = "Digital Piano",
    readonly manufacturer = "",
  ) {}

  async open() {
    await tick();
    if (this.failsToOpen) throw new DOMException("Busy", "InvalidAccessError");
    this.connection = "open";
    this.access?.changed();
    return this;
  }

  async close() {
    await new Promise((resolve) => setTimeout(resolve, this.closeDelay));
    this.connection = "closed";
    return this;
  }

  send(...bytes: number[]) {
    this.sendAt(performance.now(), ...bytes);
  }

  sendAt(timeStamp: number, ...bytes: number[]) {
    // A closed port delivers nothing, which is how a lost race shows up in real life.
    if (this.connection !== "open") return;
    this.onmidimessage?.({ data: new Uint8Array(bytes), timeStamp } as MIDIMessageEvent);
  }
}

class FakeAccess {
  onstatechange: (() => void) | null = null;
  readonly inputs = new Map<string, FakePort>();

  constructor(...ports: FakePort[]) {
    for (const port of ports) this.plug(port);
  }

  plug(port: FakePort) {
    port.access = this;
    port.state = "connected";
    this.inputs.set(port.id, port);
    this.changed();
  }

  unplug(port: FakePort) {
    port.state = "disconnected";
    port.connection = "closed";
    this.changed();
  }

  changed() {
    this.onstatechange?.();
  }
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

let stored: Record<string, string>;
let request: ReturnType<typeof vi.fn>;

function browser(access: FakeAccess | Error, permission: PermissionState | null = "granted") {
  request = vi.fn(async () => {
    if (access instanceof Error) throw access;
    return access;
  });
  vi.stubGlobal("navigator", {
    requestMIDIAccess: request,
    permissions: {
      query: async () => {
        if (!permission) throw new TypeError("midi is not a permission here");
        return { state: permission };
      },
    },
  });
}

function record(midi: MidiInput) {
  const log: string[] = [];
  const notes: NoteInput[] = [];
  midi.onNote((note) => {
    notes.push(note);
    log.push(`${note.type} ${note.midi}`);
  });
  midi.onPedal((down) => log.push(down ? "pedal down" : "pedal up"));
  midi.onLost(() => log.push("lost"));
  return { log, notes };
}

async function connected(...ports: FakePort[]) {
  const access = new FakeAccess(...ports);
  browser(access);
  const midi = new MidiInput();
  const recording = record(midi);
  await midi.connect();
  await settle();
  return { midi, access, ...recording };
}

beforeEach(() => {
  // A page that has been open for a while, so events can lie a second in the past.
  const now = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => now() + 100_000);
  stored = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => {
      stored[key] = value;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("connects and reports notes with velocity and the event's own time", async () => {
  const piano = new FakePort("a", "Digital Piano", "Yamaha");
  const { midi, notes } = await connected(piano);
  expect(midi.state).toEqual({
    status: "connected",
    devices: [{ id: "a", name: "Yamaha Digital Piano", open: true }],
    selected: "all",
    activeName: "Yamaha Digital Piano",
  });
  expect(request).toHaveBeenCalledWith({ sysex: false });
  const at = performance.now() - 12;
  piano.sendAt(at, 0x90, 60, 127);
  piano.sendAt(at + 5, 0x80, 60, 40);
  expect(notes).toEqual([
    { type: "on", midi: 60, velocity: 1, time: at, source: "midi" },
    { type: "off", midi: 60, velocity: 0, time: at + 5, source: "midi" },
  ]);
});

test("an empty or absurd timestamp becomes the current time", async () => {
  const piano = new FakePort("a");
  const { notes } = await connected(piano);
  const before = performance.now();
  for (const timeStamp of [0, before + 60_000, before - 60_000]) {
    piano.sendAt(timeStamp, 0x90, 60, 80);
  }
  expect(notes).toHaveLength(3);
  for (const { time } of notes) {
    expect(time).toBeGreaterThanOrEqual(before);
    expect(time).toBeLessThanOrEqual(performance.now());
  }
});

test("note-on with velocity 0 is a note-off, and keys outside the piano are ignored", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  piano.send(0x90, 60, 70);
  piano.send(0x90, 60, 0);
  piano.send(0x90, 12, 70);
  piano.send(0x90, 120, 70);
  expect(log).toEqual(["on 60", "off 60"]);
});

test("clock, active sensing and program changes are ignored", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  piano.send(0xf8);
  piano.send(0xfe);
  piano.send(0xc0, 5);
  piano.send(0xe0, 0, 64);
  expect(log).toEqual([]);
});

test("a missed note-off does not lock the key out", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  const at = performance.now() - 1000;
  piano.sendAt(at, 0x90, 60, 70);
  piano.sendAt(at + 500, 0x90, 60, 70);
  piano.sendAt(at + 700, 0x80, 60, 0);
  expect(log).toEqual(["on 60", "on 60", "off 60"]);
});

test("a layered sound on two channels is one key press", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  const at = performance.now() - 1000;
  piano.sendAt(at, 0x90, 60, 70);
  piano.sendAt(at + 1, 0x91, 60, 70);
  piano.sendAt(at + 200, 0x80, 60, 0);
  piano.sendAt(at + 201, 0x81, 60, 0);
  expect(log).toEqual(["on 60", "off 60"]);
});

test("after a missed note-off on the second channel the next press still releases cleanly", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  const at = performance.now() - 1000;
  piano.sendAt(at, 0x90, 60, 70);
  piano.sendAt(at + 1, 0x91, 60, 70);
  piano.sendAt(at + 200, 0x80, 60, 0);
  piano.sendAt(at + 500, 0x90, 60, 70);
  piano.sendAt(at + 700, 0x80, 60, 0);
  expect(log).toEqual(["on 60", "on 60", "off 60"]);
});

test("all-notes-off releases that channel without calling the keys lost", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  piano.send(0x90, 60, 70);
  piano.send(0x90, 64, 70);
  piano.send(0x91, 40, 70);
  piano.send(0xb0, 123, 0);
  expect(log).toEqual(["on 60", "on 64", "on 40", "off 60", "off 64"]);
});

test("System Reset releases everything and reports the loss", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  piano.send(0xb0, 64, 127);
  piano.send(0x90, 60, 70);
  piano.send(0xff);
  expect(log).toEqual(["pedal down", "on 60", "off 60", "pedal up", "lost"]);
});

test("the sustain pedal reports changes only", async () => {
  const piano = new FakePort("a");
  const { log } = await connected(piano);
  for (const value of [10, 64, 90, 127, 63, 0]) piano.send(0xb0, 64, value);
  expect(log).toEqual(["pedal down", "pedal up"]);
});

test("unplugging releases held keys, and plugging in again carries on", async () => {
  const piano = new FakePort("a");
  const { midi, access, log } = await connected(piano);
  piano.send(0x90, 60, 70);
  access.unplug(piano);
  expect(log).toEqual(["on 60", "off 60", "lost"]);
  expect(midi.state).toMatchObject({ status: "no-device", devices: [], activeName: null });

  access.plug(piano);
  await settle();
  expect(midi.state.status).toBe("connected");
  piano.send(0x90, 62, 70);
  expect(log.at(-1)).toBe("on 62");
});

test("a new port object with the same id replaces the old one", async () => {
  const old = new FakePort("a");
  const { midi, access, log } = await connected(old);
  old.send(0x90, 60, 70);
  const replacement = new FakePort("a");
  access.plug(replacement);
  await settle();
  expect(log).toEqual(["on 60", "off 60", "lost"]);
  expect(midi.state.status).toBe("connected");
  old.send(0x90, 61, 70);
  replacement.send(0x90, 62, 70);
  expect(log.slice(3)).toEqual(["on 62"]);
});

test("a piano switched on after connecting is picked up", async () => {
  const { midi, access, log } = await connected();
  expect(midi.state.status).toBe("no-device");
  const piano = new FakePort("a");
  access.plug(piano);
  await settle();
  expect(midi.state.status).toBe("connected");
  piano.send(0x90, 60, 70);
  expect(log).toEqual(["on 60"]);
});

test("a port that closes by itself is opened again", async () => {
  const piano = new FakePort("a");
  const { midi, access, log } = await connected(piano);
  piano.send(0x90, 60, 70);
  piano.connection = "closed";
  access.changed();
  expect(log).toEqual(["on 60", "off 60", "lost"]);
  await settle();
  expect(midi.state.status).toBe("connected");
});

test("connecting again waits for the old port to finish closing", async () => {
  const piano = new FakePort("a");
  piano.closeDelay = 20;
  const { midi, log } = await connected(piano);
  await midi.connect();
  await vi.waitFor(() => {
    expect(piano.connection).toBe("open");
    expect(midi.state.status).toBe("connected");
  });
  piano.send(0x90, 60, 70);
  expect(log).toEqual(["lost", "on 60"]);
});

test("disconnecting while the permission prompt is open stays disconnected", async () => {
  const piano = new FakePort("a");
  let allow: (access: FakeAccess) => void = () => {};
  browser(new FakeAccess());
  request.mockImplementation(() => new Promise((resolve) => (allow = resolve)));
  const midi = new MidiInput();
  const pending = midi.connect();
  expect(midi.state.status).toBe("requesting");
  await settle();
  midi.disconnect();
  allow(new FakeAccess(piano));
  await pending;
  await settle();
  expect(midi.state).toMatchObject({ status: "idle", devices: [] });
  expect(piano.connection).toBe("closed");
});

test("disconnect releases held keys and stops listening", async () => {
  const piano = new FakePort("a");
  const { midi, log } = await connected(piano);
  piano.send(0x90, 60, 70);
  midi.disconnect();
  expect(log).toEqual(["on 60", "off 60", "lost"]);
  piano.send(0x90, 62, 70);
  expect(log).toHaveLength(3);
});

test("a port another program is using is an error, not a connection", async () => {
  const piano = new FakePort("a");
  piano.failsToOpen = true;
  const { midi } = await connected(piano);
  expect(midi.state).toMatchObject({ status: "error", activeName: null });
  piano.failsToOpen = false;
  await midi.connect();
  await settle();
  expect(midi.state.status).toBe("connected");
});

test("refused permission and missing Web MIDI have their own status", async () => {
  browser(new DOMException("No", "NotAllowedError"));
  const refused = new MidiInput();
  await refused.connect();
  expect(refused.state.status).toBe("denied");

  vi.stubGlobal("navigator", {});
  const unsupported = new MidiInput();
  await unsupported.autoConnect();
  expect(unsupported.state.status).toBe("unsupported");
});

test("a virtual port never hides the real piano", async () => {
  const { midi, access } = await connected(
    new FakePort("v", "IAC Driver Bus 1", "Apple Inc."),
    new FakePort("a", "P-125", "Yamaha"),
  );
  expect(midi.state.activeName).toBe("Yamaha P-125");
  access.unplug(access.inputs.get("a")!);
  expect(midi.state.activeName).toBe("IAC Driver Bus 1");
});

test("only the selected device is heard, and switching releases held keys", async () => {
  const one = new FakePort("a", "One");
  const two = new FakePort("b", "Two");
  const { midi, log } = await connected(one, two);
  one.send(0x90, 60, 70);
  midi.select("b");
  one.send(0x90, 62, 70);
  two.send(0x90, 64, 70);
  expect(log).toEqual(["on 60", "off 60", "lost", "on 64"]);
  expect(midi.state).toMatchObject({ selected: "b", activeName: "Two" });
});

test("the selected device is remembered, even when it returns with another id", async () => {
  const { midi } = await connected(new FakePort("a", "One"), new FakePort("b", "Two"));
  midi.select("b");

  browser(new FakeAccess(new FakePort("a", "One"), new FakePort("c", "Two")));
  const next = new MidiInput();
  await next.autoConnect();
  await settle();
  expect(next.state).toMatchObject({ status: "connected", selected: "c", activeName: "Two" });
});

test("a selected device that is not plugged in reads as missing", async () => {
  const { midi, access } = await connected(new FakePort("a", "One"), new FakePort("b", "Two"));
  midi.select("b");
  access.unplug(access.inputs.get("b")!);
  expect(midi.state).toMatchObject({ status: "no-device", selected: "b", activeName: null });
});

test("autoConnect never causes a prompt", async () => {
  for (const permission of ["prompt", "denied"] as const) {
    browser(new FakeAccess(new FakePort("a")), permission);
    await new MidiInput().autoConnect();
    expect(request).not.toHaveBeenCalled();
  }
  // This browser cannot be asked, so only a connection that worked before counts.
  browser(new FakeAccess(new FakePort("a")), null);
  await new MidiInput().autoConnect();
  expect(request).not.toHaveBeenCalled();
  await new MidiInput().connect();
  const next = new MidiInput();
  await next.autoConnect();
  await settle();
  expect(request).toHaveBeenCalledTimes(2);
  expect(next.state.status).toBe("connected");
});

test("autoConnect respects an earlier disconnect", async () => {
  const { midi } = await connected(new FakePort("a"));
  midi.disconnect();
  request.mockClear();
  await new MidiInput().autoConnect();
  expect(request).not.toHaveBeenCalled();
});

test("works when storage is blocked", async () => {
  const blocked = () => {
    throw new DOMException("Blocked", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
  const piano = new FakePort("a", "One");
  const { midi, log } = await connected(piano, new FakePort("b", "Two"));
  midi.select("a");
  piano.send(0x90, 60, 70);
  expect(log).toEqual(["on 60"]);
});
