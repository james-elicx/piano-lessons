"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PracticeSession } from "@/components/practice/session";
import { SheetView } from "@/components/sheet/sheet-view";
import { IconButton } from "@/components/ui/button";
import { Slider } from "@/components/ui/controls";
import { appAudio } from "@/lib/audio/app-audio";
import type { Playable } from "@/lib/library/read-item";
import { getSettings } from "@/lib/library/store";
import { TempoMap } from "@/lib/score/time";
import { clock } from "./format";

const nothing = () => {};
const SILENT_EVENTS = {
  result: nothing,
  gate: nothing,
  clear: nothing,
  pass: nothing,
  listened: nothing,
};

/** Plays the whole piece from the top as soon as the piano can sound. */
export default function PreviewPlayer({ piece: { score, musicxml } }: { piece: Playable }) {
  const [session] = useState(
    () =>
      new PracticeSession(
        score,
        {
          mode: "listen",
          hands: "both",
          startBeat: 0,
          endBeat: score.length,
          speed: 1,
          loop: false,
          countInPulses: 0,
        },
        appAudio(),
        { metronome: false, accompany: false, midiSound: false },
        SILENT_EVENTS,
        0,
      ),
  );
  const { status } = useSyncExternalStore(session.subscribe, session.getView, session.getView);
  const [ready, setReady] = useState(false);
  const playing = status === "running";

  useEffect(() => {
    let current = true;
    const stop = session.run();
    const pitches = score.notes.map((note) => note.midi);
    const audio = appAudio();
    void audio.unlock();
    void Promise.all([
      audio.load([Math.min(...pitches), Math.max(...pitches)]),
      getSettings().then(({ volume }) => audio.setVolume(volume)),
    ]).then(() => {
      if (!current) return;
      setReady(true);
      if (!document.hidden) session.start();
    });
    // Out of sight, the page's frames stop, and with them the notes.
    const onHide = () => document.hidden && session.pause();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", onHide);
      stop();
    };
  }, [session, score]);

  return (
    <>
      <div className="h-[min(20rem,45dvh)] overflow-hidden rounded-control">
        <SheetView
          musicxml={musicxml}
          score={score}
          playhead={session.playhead}
          hands="both"
          range={null}
          onSeek={(beat) => session.seek(beat)}
          zoom={0.8}
          showFingering={false}
        />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <IconButton
          variant="secondary"
          icon={playing ? "pause" : "play"}
          label={playing ? "Pause" : "Play"}
          aria-disabled={!ready}
          // So that Space plays and pauses straight away.
          autoFocus
          onClick={() => ready && session.toggle()}
        />
        <Position session={session} score={score} />
      </div>
    </>
  );
}

/** Apart from the player, because it changes every second. */
function Position({ session, score }: { session: PracticeSession; score: Playable["score"] }) {
  const tempo = useMemo(() => new TempoMap(score.tempos), [score]);
  const { playhead } = session;
  const total = Math.max(1, Math.floor(tempo.toSeconds(score.length)));
  const seconds = useSyncExternalStore(
    playhead.subscribe,
    () => Math.min(total, Math.floor(tempo.toSeconds(playhead.beat) + 0.01)),
    () => 0,
  );
  return (
    <>
      <Slider
        label="Position"
        hideLabel
        value={seconds}
        min={0}
        max={total}
        onChange={(at) => session.seek(tempo.toBeat(at))}
        format={clock}
        className="min-w-0 flex-1"
      />
      <span aria-hidden="true" className="text-soft tabular-nums">
        {clock(seconds)} / {clock(total)}
      </span>
    </>
  );
}
