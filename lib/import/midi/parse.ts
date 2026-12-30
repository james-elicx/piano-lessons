import { ImportError } from "@/lib/score/types";

/**
 * A small Standard MIDI File reader. We need the channel of every note, SMPTE time and tolerance for
 * truncated files, none of which @tonejs/midi keeps.
 */

export interface RawNote {
  tick: number;
  endTick: number;
  midi: number;
  /** 1 to 127. */
  velocity: number;
  channel: number;
  track: number;
}

export interface MidiFile {
  /** Ticks per quarter note. */
  ppq: number;
  /** Quarter notes per minute. Empty when the file never says. */
  tempos: { tick: number; bpm: number }[];
  timeSignatures: { tick: number; beats: number; beatType: number }[];
  keySignatures: { tick: number; fifths: number; minor: boolean }[];
  /** Sorted by tick, then pitch. Drums are left out. */
  notes: RawNote[];
  trackNames: string[];
  /** General MIDI program by `${track}:${channel}`. */
  programs: Map<string, number>;
}

const DRUM_CHANNEL = 9;
const NOT_MIDI = "This file could not be read as a MIDI file.";

const text = (bytes: Uint8Array) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
};

/** Finds "MThd", which RIFF-wrapped (.rmi) files put a few bytes in. */
function findHeader(bytes: Uint8Array): number {
  for (let i = 0; i + 14 <= bytes.length && i < 64; i++)
    if (
      bytes[i] === 0x4d &&
      bytes[i + 1] === 0x54 &&
      bytes[i + 2] === 0x68 &&
      bytes[i + 3] === 0x64
    )
      return i;
  throw new ImportError(NOT_MIDI, "Check that it ends in .mid, or export it again and retry.");
}

export function parseMidi(buffer: ArrayBuffer): MidiFile {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let position = findHeader(bytes);
  const headerLength = view.getUint32(position + 4);
  const division = view.getUint16(position + 12);
  position += 8 + headerLength;

  const file: MidiFile = {
    ppq: division,
    tempos: [],
    timeSignatures: [],
    keySignatures: [],
    notes: [],
    trackNames: [],
    programs: new Map(),
  };
  const clockTime = (division & 0x8000) !== 0;
  if (clockTime) {
    // Real-time ticks: count them as beats of 120 so one quarter is half a second.
    const framesPerSecond = 256 - (division >> 8);
    file.ppq = ((framesPerSecond === 29 ? 29.97 : framesPerSecond) * (division & 0xff)) / 2;
  }
  if (!file.ppq) throw new ImportError(NOT_MIDI, "Export the file again and retry.");

  let track = 0;
  while (position + 8 <= bytes.length) {
    const isTrack = text(bytes.subarray(position, position + 4)) === "MTrk";
    const start = position + 8;
    const end = Math.min(bytes.length, start + view.getUint32(position + 4));
    if (isTrack) readTrack(bytes.subarray(start, end), track++, file);
    position = end;
  }
  if (clockTime) file.tempos = [];

  file.notes.sort((a, b) => a.tick - b.tick || a.midi - b.midi);
  file.tempos.sort((a, b) => a.tick - b.tick);
  file.timeSignatures.sort((a, b) => a.tick - b.tick);
  file.keySignatures.sort((a, b) => a.tick - b.tick);
  if (!file.notes.length)
    throw new ImportError(
      "This MIDI file has no piano notes in it.",
      "Choose a file that has the melody or the piano part.",
    );
  return file;
}

function readTrack(bytes: Uint8Array, track: number, file: MidiFile) {
  let position = 0;
  let tick = 0;
  let status = 0;
  const sounding = new Map<number, RawNote[]>();
  file.trackNames[track] = "";

  const variableLength = () => {
    let value = 0;
    for (let i = 0; i < 4 && position < bytes.length; i++) {
      const byte = bytes[position++];
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) break;
    }
    return value;
  };
  const release = (channel: number, midi: number) => {
    const note = sounding.get(channel * 128 + midi)?.shift();
    if (note) note.endTick = tick;
  };

  while (position < bytes.length) {
    tick += variableLength();
    if (position >= bytes.length) break;
    if (bytes[position] & 0x80) status = bytes[position++];
    if (status === 0xff) {
      const type = bytes[position++];
      const length = variableLength();
      const data = bytes.subarray(position, position + length);
      position += length;
      if (type === 0x2f) break;
      if (type === 0x03 && !file.trackNames[track]) file.trackNames[track] = text(data).trim();
      if (type === 0x51 && data.length >= 3) {
        const microseconds = data[0] * 65536 + data[1] * 256 + data[2];
        if (microseconds) file.tempos.push({ tick, bpm: 60_000_000 / microseconds });
      }
      if (type === 0x58 && data.length >= 2 && data[0] > 0 && data[1] <= 5)
        file.timeSignatures.push({ tick, beats: data[0], beatType: 2 ** data[1] });
      if (type === 0x59 && data.length >= 2) {
        const fifths = (data[0] << 24) >> 24;
        if (Math.abs(fifths) <= 7) file.keySignatures.push({ tick, fifths, minor: data[1] === 1 });
      }
    } else if (status === 0xf0 || status === 0xf7) {
      position += variableLength();
    } else {
      const kind = status >> 4;
      const channel = status & 0x0f;
      const first = bytes[position++];
      const second = kind === 0xc || kind === 0xd ? 0 : bytes[position++];
      if (kind < 0x8 || first === undefined || second === undefined) break;
      if (kind === 0xc) file.programs.set(`${track}:${channel}`, first);
      if (channel === DRUM_CHANNEL) continue;
      if (kind === 0x9 && second > 0) {
        const note = { tick, endTick: -1, midi: first, velocity: second, channel, track };
        const key = channel * 128 + first;
        const held = sounding.get(key);
        if (held) held.push(note);
        else sounding.set(key, [note]);
        file.notes.push(note);
      } else if (kind === 0x8 || kind === 0x9) release(channel, first);
    }
  }
  for (const held of sounding.values())
    for (const note of held) note.endTick = Math.max(tick, note.tick + file.ppq / 4);
}
