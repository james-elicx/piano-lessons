"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { appAudio } from "@/lib/audio/app-audio";
import type { NoteInput } from "@/lib/midi/types";

const CLICKS = 12;
/** The first clicks are for finding the beat. */
const IGNORED = 4;
const GAP_MS = 700;

/** Offset between the click the learner hears and the note the app receives, or null if unclear. */
export function measureLatency(clicks: readonly number[], notes: readonly number[]) {
  const offsets = clicks
    .slice(IGNORED)
    .flatMap((click) => {
      const nearest = notes
        .map((note) => note - click)
        .sort((a, b) => Math.abs(a) - Math.abs(b))[0];
      return nearest !== undefined && Math.abs(nearest) < GAP_MS / 2 ? [nearest] : [];
    })
    .sort((a, b) => a - b);
  if (offsets.length < (CLICKS - IGNORED) * 0.6) return null;
  const middle = offsets[Math.floor(offsets.length / 2)];
  const spread =
    offsets[Math.floor(offsets.length * 0.8)] - offsets[Math.floor(offsets.length * 0.2)];
  return spread > 140 ? null : Math.round(middle);
}

/** Taps along to a click, so "late" means the player was late and not the cable or the speakers. */
export function LatencyDialog({
  open,
  onClose,
  onMeasured,
  listen,
}: {
  open: boolean;
  onClose: () => void;
  onMeasured: (latencyMs: number) => void;
  /** Takes over the learner's notes while measuring. Returns a function that gives them back. */
  listen: (handler: (note: NoteInput) => void) => () => void;
}) {
  const [phase, setPhase] = useState<"ready" | "running" | "unclear" | number>("ready");
  const [heard, setHeard] = useState(0);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (open) setPhase("ready");
    return () => stop.current?.();
  }, [open]);

  const start = async () => {
    stop.current?.();
    const audio = appAudio();
    await audio.unlock();
    setHeard(0);
    setPhase("running");
    const from = performance.now() + 600;
    const clicks = Array.from({ length: CLICKS }, (_, i) => from + i * GAP_MS);
    const sounds = clicks.map((at, i) => audio.click({ at, accent: i % 4 === 0 }));
    const notes: number[] = [];
    const release = listen((note) => {
      if (note.type !== "on") return;
      notes.push(note.time);
      setHeard(notes.length);
    });
    const timer = setTimeout(
      () => {
        stop.current?.();
        setPhase(measureLatency(clicks, notes) ?? "unclear");
      },
      600 + CLICKS * GAP_MS,
    );
    stop.current = () => {
      clearTimeout(timer);
      release();
      for (const sound of sounds) sound.cancel();
      stop.current = null;
    };
  };

  return (
    <Dialog open={open} onClose={onClose} title="Match the app to your piano">
      <p className="text-soft">
        Sound and MIDI both take a moment to travel. Play any one key exactly with each click, 12
        times, and the app works out the delay so your timing is judged fairly.
      </p>
      <p className="my-5 min-h-7 text-lg font-semibold" aria-live="polite">
        {phase === "running" && `Notes heard: ${heard}`}
        {phase === "unclear" && "The notes were too uneven to measure. Try once more."}
        {typeof phase === "number" &&
          `Measured delay: ${Math.abs(phase)} ms ${phase < 0 ? "early" : "late"}`}
      </p>
      <DialogActions>
        {typeof phase === "number" ? (
          <>
            <Button onClick={start}>Measure again</Button>
            <Button
              variant="primary"
              onClick={() => {
                onMeasured(phase);
                onClose();
              }}
            >
              Use this
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={phase === "running"} onClick={start}>
              Start the clicks
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
