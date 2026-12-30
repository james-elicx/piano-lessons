export type InputSource = "midi" | "screen" | "keyboard";

export interface NoteInput {
  type: "on" | "off";
  midi: number;
  /** 0 to 1. 0 for "off". */
  velocity: number;
  /** ms, performance.now() timebase. For MIDI this is the event's own timeStamp, not arrival time. */
  time: number;
  source: InputSource;
}

export interface MidiDevice {
  id: string;
  name: string;
  open: boolean;
}

export type MidiStatus =
  | "unsupported"
  | "idle"
  | "requesting"
  | "denied"
  | "no-device"
  | "connected"
  | "error";

export interface MidiState {
  status: MidiStatus;
  devices: MidiDevice[];
  /** The chosen device id, or "all". */
  selected: string;
  /** Name to show, for example "Yamaha P-125". Null when nothing is connected. */
  activeName: string | null;
}
