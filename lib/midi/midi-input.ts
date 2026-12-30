import type { MidiDevice, MidiState, MidiStatus, NoteInput } from "./types";

const STORAGE_KEY = "piano-lessons.midi";
const LOWEST = 21;
const HIGHEST = 108;
/** Layered sounds and mirrored ports send one key press several times, a few ms apart. */
const SAME_PRESS_MS = 30;
const VIRTUAL_PORT = /iac driver|midi through|loopmidi|virtual|network session|rtpmidi/i;

interface Remembered {
  selected: string;
  /** Ports can get a new id when they are plugged in again. The name finds them. */
  name: string | null;
  /** False after the learner disconnected on purpose. */
  auto: boolean;
  /** Permission was given here before, for browsers that cannot be asked. */
  granted: boolean;
}

interface Port {
  input: MIDIInput;
  status: "closed" | "opening" | "open" | "failed";
}

interface HeldKey {
  port: string;
  channel: number;
  midi: number;
  since: number;
}

/**
 * Notes from every connected piano. Framework-free: one instance lives as long as the app.
 *
 * A piano can vanish, come back as a different object with the same id, or lose a note-off at any
 * time. The rule here is that a key is held only while its own port says so, and whenever that
 * can no longer be trusted, every held key is released first and `onLost` listeners hear about it.
 */
export class MidiInput {
  private current: MidiState = {
    status: "idle",
    devices: [],
    selected: "all",
    activeName: null,
  };
  private remembered: Remembered | null = null;
  private access: MIDIAccess | null = null;
  private readonly ports = new Map<string, Port>();
  private readonly held = new Map<string, HeldKey>();
  private readonly pedals = new Set<string>();

  /** Goes up on every connect and disconnect, so work that finishes late knows it is stale. */
  private generation = 0;
  private connecting: Promise<void> | null = null;
  private closing: Promise<unknown> = Promise.resolve();

  private readonly stateListeners = new Set<() => void>();
  private readonly noteListeners = new Set<(note: NoteInput) => void>();
  private readonly pedalListeners = new Set<(down: boolean) => void>();
  private readonly lostListeners = new Set<() => void>();

  get state(): MidiState {
    return this.current;
  }

  subscribe = (listener: () => void) => listen(this.stateListeners, listener);
  onNote = (listener: (note: NoteInput) => void) => listen(this.noteListeners, listener);
  /** The sustain pedal of any listened-to piano. */
  onPedal = (listener: (down: boolean) => void) => listen(this.pedalListeners, listener);
  /** Held keys can no longer be trusted. Their "off" notes have already been sent. */
  onLost = (listener: () => void) => listen(this.lostListeners, listener);

  /** Asks for permission if needed. Call it from a button. Connecting again starts afresh. */
  connect = (): Promise<void> => {
    if (this.connecting) return this.connecting;
    const attempt = this.open().finally(() => {
      if (this.connecting === attempt) this.connecting = null;
    });
    this.connecting = attempt;
    return attempt;
  };

  /** Connects only if the browser will not ask anything. Safe to call on every page load. */
  autoConnect = async (): Promise<void> => {
    if (this.access || this.connecting) return;
    if (!canUseMidi()) {
      this.update({ status: "unsupported" });
      return;
    }
    const { auto, granted, selected } = this.preferences();
    if (selected !== this.current.selected) this.update({ selected });
    if (!auto) return;
    const { generation } = this;
    const permission = await midiPermission();
    if (generation !== this.generation || this.access || this.connecting) return;
    if (permission === "granted" || (permission === "unknown" && granted)) await this.connect();
  };

  disconnect = () => {
    this.generation++;
    this.connecting = null;
    this.remember({ auto: false });
    this.detach();
    this.update({ status: "idle", devices: [], activeName: null });
  };

  select = (id: string) => {
    if (id === this.current.selected) return;
    const device = this.current.devices.find((candidate) => candidate.id === id);
    this.remember({ selected: id, name: device?.name ?? null });
    this.lose(() => true);
    this.update({ selected: id });
    this.publishDevices();
  };

  private async open(): Promise<void> {
    if (!canUseMidi()) {
      this.update({ status: "unsupported" });
      return;
    }
    const generation = ++this.generation;
    this.detach();
    this.update({
      status: "requesting",
      devices: [],
      activeName: null,
      selected: this.preferences().selected,
    });
    try {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      // Closing is asynchronous: an old close() that lands after a new open() silences the port.
      await this.closing;
      if (generation !== this.generation) return;
      this.access = access;
      this.remember({ auto: true, granted: true });
      access.onstatechange = this.refresh;
      this.refresh();
    } catch (error) {
      if (generation !== this.generation) return;
      const denied =
        error instanceof Error &&
        (error.name === "NotAllowedError" || error.name === "SecurityError");
      if (denied) this.remember({ granted: false });
      this.update({ status: denied ? "denied" : "error" });
    }
  }

  private detach() {
    if (this.access) this.access.onstatechange = null;
    this.access = null;
    const closed: Promise<unknown>[] = [this.closing];
    for (const { input } of this.ports.values()) {
      input.onmidimessage = null;
      closed.push(input.close().catch(() => {}));
    }
    this.closing = Promise.all(closed);
    const hadPorts = this.ports.size > 0;
    this.ports.clear();
    this.lose(() => true, hadPorts);
  }

  /** Brings `ports` in line with what is plugged in. Runs on every state change of any port. */
  private readonly refresh = () => {
    if (!this.access) return;
    const available = new Map<string, MIDIInput>();
    for (const input of this.access.inputs.values()) {
      if (input.state === "connected") available.set(input.id, input);
    }
    for (const [id, port] of this.ports) {
      const replaced = available.get(id) !== port.input;
      const dropped = port.status === "open" && port.input.connection !== "open";
      if (!replaced && !dropped) continue;
      if (replaced) {
        port.input.onmidimessage = null;
        this.ports.delete(id);
      } else {
        port.status = "closed";
      }
      this.lose((key) => key.port === id, this.listensTo(id));
    }
    for (const [id, input] of available) {
      let port = this.ports.get(id);
      if (!port) {
        port = { input, status: "closed" };
        this.ports.set(id, port);
        input.onmidimessage = (event) => this.receive(id, event);
      }
      if (port.status === "closed") this.openPort(port);
    }
    this.publishDevices();
  };

  private openPort(port: Port) {
    if (port.input.connection === "open") {
      port.status = "open";
      return;
    }
    port.status = "opening";
    const settle = (status: Port["status"]) => {
      if (this.ports.get(port.input.id) !== port) return;
      port.status = status;
      this.publishDevices();
    };
    port.input.open().then(
      () => settle(port.input.connection === "open" ? "open" : "closed"),
      () => settle("failed"),
    );
  }

  private publishDevices() {
    if (!this.access) return;
    const devices: MidiDevice[] = [...this.ports].map(([id, { input, status }]) => ({
      id,
      name: displayName(input),
      open: status === "open",
    }));
    const selected = this.resolveSelection(devices);
    const listened = devices.filter(({ id }) => selected === "all" || id === selected);
    const active =
      listened.find(({ open, name }) => open && !VIRTUAL_PORT.test(name)) ??
      listened.find(({ open }) => open);
    const opening = listened.some(({ id }) => this.ports.get(id)?.status === "opening");
    let status: MidiStatus = "no-device";
    if (active) status = "connected";
    else if (opening) status = "requesting";
    else if (listened.length) status = "error";
    this.update({ status, devices, selected, activeName: active?.name ?? null });
  }

  private resolveSelection(devices: MidiDevice[]): string {
    const { selected } = this.current;
    if (selected === "all" || devices.some(({ id }) => id === selected)) return selected;
    const { name } = this.preferences();
    const same = devices.filter((device) => device.name === name);
    if (same.length !== 1) return selected;
    this.remember({ selected: same[0].id });
    return same[0].id;
  }

  private listensTo(id: string) {
    return this.current.selected === "all" || this.current.selected === id;
  }

  private receive(port: string, event: MIDIMessageEvent) {
    const { data } = event;
    if (!data?.length || !this.listensTo(port)) return;
    const status = data[0];
    if (status === 0xff) {
      this.lose((key) => key.port === port, true);
      return;
    }
    // Clock, active sensing and other system messages say nothing about keys.
    if (status < 0x80 || status >= 0xf0 || data.length < 3) return;
    const channel = status & 0x0f;
    const [, first, second] = data;
    const time = eventTime(event.timeStamp);
    switch (status & 0xf0) {
      case 0x90:
        if (second > 0) this.press({ port, channel, midi: first, since: time }, second / 127);
        else this.lift(port, channel, first, time);
        break;
      case 0x80:
        this.lift(port, channel, first, time);
        break;
      case 0xb0:
        this.control(port, channel, first, second, time);
        break;
    }
  }

  private press(key: HeldKey, velocity: number) {
    if (key.midi < LOWEST || key.midi > HIGHEST) return;
    const id = `${key.port}:${key.channel}:${key.midi}`;
    const twins = [...this.held].filter(([other, held]) => other !== id && held.midi === key.midi);
    const samePress = twins.some(([, twin]) => Math.abs(key.since - twin.since) < SAME_PRESS_MS);
    // Anything else already holding this pitch missed its note-off. Every positive note-on is a
    // fresh attack, or one lost message would lock the key out for the rest of the session.
    if (!samePress) for (const [other] of twins) this.held.delete(other);
    this.held.set(id, key);
    if (samePress) return;
    this.emit({ type: "on", midi: key.midi, velocity, time: key.since, source: "midi" });
  }

  private lift(port: string, channel: number, midi: number, time: number) {
    if (!this.held.delete(`${port}:${channel}:${midi}`)) return;
    if ([...this.held.values()].some((key) => key.midi === midi)) return;
    this.emit({ type: "off", midi, velocity: 0, time, source: "midi" });
  }

  private control(port: string, channel: number, controller: number, value: number, time: number) {
    const id = `${port}:${channel}`;
    if (controller === 64) this.setPedal(id, value >= 64);
    // 121 resets controllers. 120 and 123 to 127 all mean that every note on the channel is off.
    if (controller === 121) this.setPedal(id, false);
    if (controller === 120 || controller >= 123) {
      for (const key of this.held.values()) {
        if (key.port === port && key.channel === channel) this.lift(port, channel, key.midi, time);
      }
    }
  }

  private setPedal(id: string, down: boolean) {
    const before = this.pedals.size > 0;
    if (down) this.pedals.add(id);
    else this.pedals.delete(id);
    const after = this.pedals.size > 0;
    if (before !== after) for (const listener of this.pedalListeners) listener(after);
  }

  /** Releases the matching keys and their pedals, then reports the loss if anything was held. */
  private lose(matches: (key: Pick<HeldKey, "port">) => boolean, always = false) {
    let lost = always;
    const time = performance.now();
    for (const key of this.held.values()) {
      if (!matches(key)) continue;
      lost = true;
      this.lift(key.port, key.channel, key.midi, time);
    }
    for (const id of this.pedals) {
      if (matches({ port: id.slice(0, id.lastIndexOf(":")) })) this.setPedal(id, false);
    }
    if (lost) for (const listener of this.lostListeners) listener();
  }

  private emit(note: NoteInput) {
    for (const listener of this.noteListeners) listener(note);
  }

  private update(change: Partial<MidiState>) {
    const next = { ...this.current, ...change };
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.current = next;
    for (const listener of this.stateListeners) listener();
  }

  private preferences(): Remembered {
    if (this.remembered) return this.remembered;
    const fallback: Remembered = { selected: "all", name: null, auto: true, granted: false };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (typeof saved?.selected === "string") Object.assign(fallback, saved);
    } catch {
      // Private windows can refuse storage. MIDI works without it.
    }
    this.remembered = fallback;
    return fallback;
  }

  private remember(change: Partial<Remembered>) {
    this.remembered = { ...this.preferences(), ...change };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.remembered));
    } catch {
      // See above.
    }
  }
}

function listen<T>(listeners: Set<T>, listener: T) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const canUseMidi = () => typeof navigator.requestMIDIAccess === "function";

async function midiPermission(): Promise<PermissionState | "unknown"> {
  try {
    return (await navigator.permissions.query({ name: "midi" })).state;
  } catch {
    return "unknown";
  }
}

/** The event's own time, unless the driver left it empty or on another clock. */
function eventTime(timeStamp: number) {
  const now = performance.now();
  const age = now - timeStamp;
  return timeStamp > 0 && age > -50 && age < 5000 ? Math.min(timeStamp, now) : now;
}

/** "Digital Piano" from Yamaha becomes "Yamaha Digital Piano". */
function displayName({ name, manufacturer }: MIDIInput) {
  const model = name?.trim() || "MIDI piano";
  const maker = manufacturer?.trim() ?? "";
  const usable = maker && !/generic|unknown|microsoft|apple|alsa/i.test(maker);
  return usable && !model.toLowerCase().includes(maker.toLowerCase().split(" ")[0])
    ? `${maker} ${model}`
    : model;
}
