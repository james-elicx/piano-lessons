"use client";

import { useEffect, useRef, useState } from "react";
import { PianoAudio, type AudioState } from "@/lib/audio/piano-audio";
import { ScoreScheduler } from "@/lib/audio/score-scheduler";
import { odeToJoy } from "@/lib/dev/fixture";
import { ComputerKeyboard } from "@/lib/midi/computer-keyboard";
import type { NoteInput } from "@/lib/midi/types";
import { midiInput, useMidi } from "@/lib/midi/use-midi";
import { TempoMap } from "@/lib/score/time";

const BUTTON =
  "min-h-11 rounded-control bg-raised px-4 text-ink disabled:opacity-40 aria-pressed:bg-ink aria-pressed:text-room";
const PRIMARY = "min-h-11 rounded-control bg-ink px-4 text-room";
const CARD = "flex flex-col gap-3 rounded-card border border-line bg-panel p-5";
const TEST_KEYS = [60, 62, 64, 65, 67, 69, 71, 72];
const { score } = odeToJoy();

type LogEntry = NoteInput & { id: number; delay: number };
type Demo = "metronome" | "piece" | null;

/** Runs the scheduler over the fixture with a plain clock instead of the practice engine. */
function runDemo(audio: PianoAudio, demo: "metronome" | "piece") {
  const scheduler = new ScoreScheduler(score, audio);
  const tempo = new TempoMap(score.tempos);
  const pass = tempo.toSeconds(score.length) * 1000;
  const countIn = tempo.toSeconds(4) * 1000;
  let origin = performance.now() + countIn;
  let frame = 0;
  const tick = () => {
    const now = performance.now();
    while (now - origin >= pass) origin += pass;
    const beat = tempo.toBeat((now - origin) / 1000);
    scheduler.sync({
      now,
      status: beat < 0 ? "count-in" : "running",
      beat,
      timeAtBeat: (target) => {
        const at = origin + tempo.toSeconds(target) * 1000;
        return at >= now ? at : at + pass;
      },
      startBeat: 0,
      endBeat: score.length,
      loop: true,
      play: demo === "piece" ? "both" : "none",
      click: demo === "metronome",
    });
    frame = requestAnimationFrame(tick);
  };
  tick();
  return () => {
    cancelAnimationFrame(frame);
    scheduler.stop();
  };
}

export default function InputOutputPage() {
  const midi = useMidi();
  const [audio, setAudio] = useState<PianoAudio | null>(null);
  const [sound, setSound] = useState<AudioState | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [octave, setOctave] = useState(4);
  const [demo, setDemo] = useState<Demo>(null);
  const nextId = useRef(0);

  useEffect(() => {
    const piano = new PianoAudio();
    const keyboard = new ComputerKeyboard();
    const play = (note: NoteInput) => {
      if (note.type === "on") {
        void piano.unlock();
        piano.noteOn(note.midi, note.velocity);
      } else piano.noteOff(note.midi);
      const entry = { ...note, id: nextId.current++, delay: performance.now() - note.time };
      setLog((entries) => [entry, ...entries].slice(0, 16));
    };
    const stops = [
      piano.subscribe(() => setSound(piano.state)),
      midiInput.onNote(play),
      midiInput.onPedal((down) => piano.pedal(down)),
      keyboard.onNote(play),
      keyboard.subscribe(() => setOctave(keyboard.octave)),
      keyboard.attach(),
    ];
    void piano.load([60, 72]);
    setAudio(piano);
    Object.assign(window, { pianoAudio: piano });
    return () => {
      for (const stop of stops) stop();
      piano.dispose();
    };
  }, []);

  useEffect(() => {
    if (audio && demo) return runDemo(audio, demo);
  }, [audio, demo]);

  const toggle = async (next: "metronome" | "piece") => {
    await audio?.unlock();
    setDemo((current) => (current === next ? null : next));
  };
  const press = (note: number) => {
    void audio?.unlock();
    audio?.noteOn(note, 0.7);
  };

  return (
    <main className="mx-auto grid max-w-5xl gap-5 p-6 md:grid-cols-2">
      <h1 className="text-2xl font-semibold md:col-span-2">Input and sound check</h1>

      <section className={CARD}>
        <h2 className="text-lg font-semibold">Piano</h2>
        <p className="text-soft">
          Status: <span data-testid="midi-status">{midi.status}</span>
          {midi.activeName && `, ${midi.activeName}`}
        </p>
        <div className="flex gap-3">
          <button className={PRIMARY} onClick={() => void midi.connect()}>
            Connect piano
          </button>
          <button className={BUTTON} onClick={midi.disconnect}>
            Disconnect
          </button>
        </div>
        <label className="flex flex-col gap-1">
          Listen to
          <select
            className={BUTTON}
            value={midi.selected}
            onChange={(event) => midi.select(event.target.value)}
          >
            <option value="all">All devices</option>
            {midi.devices.map(({ id, name, open }) => (
              <option key={id} value={id}>
                {name} {open ? "" : "(not open)"}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className={CARD}>
        <h2 className="text-lg font-semibold">Sound</h2>
        <p className="text-soft" data-testid="sound-status">
          {sound?.running ? "On" : "Off until you press something"}. Loaded {sound?.loaded ?? 0} of{" "}
          {sound?.total ?? 0} recordings. {sound?.ready ? "Ready." : "Not ready yet."}
        </p>
        <div className="flex flex-wrap gap-2">
          {TEST_KEYS.map((note) => (
            <button
              key={note}
              className={BUTTON}
              onPointerDown={() => press(note)}
              onPointerUp={() => audio?.noteOff(note)}
              onPointerLeave={() => audio?.noteOff(note)}
            >
              {note}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            className={BUTTON}
            aria-pressed={demo === "metronome"}
            onClick={() => void toggle("metronome")}
          >
            Metronome
          </button>
          <button
            className={BUTTON}
            aria-pressed={demo === "piece"}
            onClick={() => void toggle("piece")}
          >
            Play Ode to Joy
          </button>
          <button className={BUTTON} onClick={() => audio?.stopAll()}>
            Stop all sound
          </button>
        </div>
        <label className="flex items-center gap-3">
          Piano volume
          <input
            className="accent-ink"
            type="range"
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.9}
            onChange={(event) => audio?.setVolume(event.target.valueAsNumber)}
          />
        </label>
      </section>

      <section className={`${CARD} md:col-span-2`}>
        <h2 className="text-lg font-semibold">Notes</h2>
        <p className="text-soft">
          Play your piano, or the keys A W S E D F T G Y H U J K. Z and X change the octave, now{" "}
          {octave}.
        </p>
        <table className="w-full tabular-nums" data-testid="log">
          <thead className="text-soft">
            <tr>
              {["Time (ms)", "Event", "Key", "Velocity", "Source", "Arrived after (ms)"].map(
                (title) => (
                  <th key={title} className="py-1 pr-4 text-start font-medium">
                    {title}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {log.map((note) => (
              <tr key={note.id} className="border-t border-line">
                <td className="py-1">{note.time.toFixed(1)}</td>
                <td>{note.type}</td>
                <td>{note.midi}</td>
                <td>{note.velocity.toFixed(2)}</td>
                <td>{note.source}</td>
                <td>{note.delay.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
