"use client";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useOpenItem } from "@/components/library/use-open";
import { MidiButton } from "@/components/midi/midi-button";
import { rangeFor } from "@/components/stage/range";
import type { KeyMark, PressedKey } from "@/components/stage/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { appAudio } from "@/lib/audio/app-audio";
import { type PracticeSettings, saveReading } from "@/lib/library/store";
import { ComputerKeyboard } from "@/lib/midi/computer-keyboard";
import type { NoteInput } from "@/lib/midi/types";
import { midiInput } from "@/lib/midi/use-midi";
import { Playhead } from "@/lib/practice/playhead";
import { coachText, hintFor } from "@/lib/reading/hints";
import { LEARNING_ORDER, type StaffNote } from "@/lib/reading/notes";
import { readable } from "@/lib/reading/plan";
import {
  inPlay,
  knownNotes,
  litKeys,
  type Reading,
  type RoundSource,
} from "@/lib/reading/progress";
import { isOver } from "@/lib/reading/round";
import type { Score } from "@/lib/score/types";
import { RoundCard, StartCard } from "./round-card";
import { MIDDLE_C, ReadingSession } from "./session";
import { ReadingStaff } from "./staff";
import { type TunePiece, useTunes } from "./use-tunes";

const PianoStage = dynamic(() => import("@/components/stage/piano-stage"), { ssr: false });
const NOTHING: readonly never[] = [];

/** The piano wants a piece. This one only says which keys are in play, and nobody plays it. */
const scoreOf = (notes: readonly StaffNote[]): Score => ({
  version: 1,
  title: "",
  composer: "",
  notes: notes.map(({ id, midi, name, hand }, onset) => ({
    id,
    sourceId: id,
    tiedIds: [],
    midi,
    name,
    onset,
    duration: 1,
    hand,
    finger: 3,
    velocity: 0.7,
    measure: 0,
  })),
  measures: [],
  tempos: [{ onset: 0, bpm: 60 }],
  timeSignatures: [],
  keySignatures: [],
  length: notes.length,
  warnings: [],
});

function sourceNote(source: RoundSource, pieces: TunePiece[], loading: boolean, reading: Reading) {
  if (source === "random") return "Notes you find hard come up more often.";
  if (!pieces.length)
    return loading
      ? "Looking through your pieces."
      : "Start a piece or mark one as a favourite, and its tunes turn up here.";
  if (!loading && !pieces.some(({ tunes }) => tunes.some((tune) => readable(reading, tune))))
    return "The tunes in your pieces use notes you have not learned yet, so for now these are random.";
  return "Tunes come from pieces in progress and favourites. You hear which one at the end.";
}

export function ReadScreen({
  initial,
  settings,
}: {
  initial: Reading;
  settings: PracticeSettings;
}) {
  const toast = useToast();
  const { open } = useOpenItem();
  const { pieces, loading } = useTunes();
  const warned = useRef(false);
  const save = useEffectEvent((reading: Reading) => {
    saveReading(reading).catch((error: Error) => {
      // Once is enough: every note found would say it again.
      if (!warned.current) toast({ message: error.message });
      warned.current = true;
    });
  });
  const saver = useRef<(reading: Reading) => void>(() => {});
  useEffect(() => {
    saver.current = (reading) => save(reading);
  }, []);
  const [session] = useState(
    () =>
      new ReadingSession(
        initial,
        appAudio(),
        (reading) => saver.current(reading),
        settings.midiSound,
      ),
  );
  const [playhead] = useState(() => new Playhead());
  const view = useSyncExternalStore(session.subscribe, session.getView, session.getView);
  const { phase, reading, round, state, outcome, pressed, replay } = view;

  useEffect(() => {
    playhead.set(-10, false);
    return () => session.dispose();
  }, [playhead, session]);
  useEffect(() => session.setTunes(pieces.flatMap(({ tunes }) => tunes)), [session, pieces]);

  useEffect(() => {
    const audio = appAudio();
    audio.setVolume(settings.volume);
    const all = LEARNING_ORDER.map(({ midi }) => midi);
    void audio.load([Math.min(...all), Math.max(...all)]);
    const unlock = () => void audio.unlock();
    if (navigator.userActivation?.hasBeenActive) unlock();
    addEventListener("pointerdown", unlock, true);
    addEventListener("keydown", unlock, true);
    return () => {
      removeEventListener("pointerdown", unlock, true);
      removeEventListener("keydown", unlock, true);
    };
  }, [settings.volume]);

  const play = useCallback((note: NoteInput) => session.input(note), [session]);
  useEffect(() => {
    const keyboard = new ComputerKeyboard();
    const onVisible = () => (document.hidden ? session.releaseAll() : session.resume());
    const undo = [
      midiInput.onNote(play),
      midiInput.onLost(session.releaseAll),
      midiInput.onPedal((down) => appAudio().pedal(down)),
      keyboard.onNote(play),
      keyboard.attach(),
    ];
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      for (const stop of undo) stop();
      appAudio().pedal(false);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [session, play]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.repeat || event.metaKey || event.ctrlKey) return;
      if ((event.target as HTMLElement).closest("button, a, input, [popover], dialog")) return;
      event.preventDefault();
      session.start();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [session]);

  const playing = phase === "playing";
  const note = playing && state && !isOver(state) ? state.notes[state.index] : null;
  const hint = note && state!.help ? hintFor(note, reading, state!.help === 2) : null;

  const marks = useMemo(() => {
    const result = new Map<number, KeyMark>();
    const mark = (midi: number, hand: KeyMark["hand"], key: KeyMark["state"]) =>
      result.set(midi, { hand, state: key });
    const last = state?.notes[state.index - 1];
    if (playing && last && pressed.get(last.midi)) mark(last.midi, last.hand, "done");
    if (hint?.from) mark(hint.from.midi, hint.from.hand, "next");
    if (note && state!.help === 2) mark(note.midi, note.hand, "now");
    if (!playing) {
      const sounding = replay === null ? null : round?.notes[replay];
      if (sounding) mark(sounding.midi, sounding.hand, "now");
      else mark(MIDDLE_C, "right", "now");
    }
    return result;
  }, [playing, pressed, hint, note, state, replay, round]);
  const keys = useMemo(
    () =>
      new Map<number, PressedKey>(
        [...pressed].map(([midi, right]) => [
          midi,
          right === null ? "neutral" : right ? "right-key" : "wrong-key",
        ]),
      ),
    [pressed],
  );
  const lit = useMemo(() => litKeys(reading), [reading]);
  // The picture stays still during a round and widens between two.
  const { introduced } = reading;
  const score = useMemo(() => scoreOf(LEARNING_ORDER.slice(0, introduced)), [introduced]);
  const range = useMemo(() => {
    const extra = round?.notes ?? NOTHING;
    const all = scoreOf([...LEARNING_ORDER.slice(0, introduced), ...extra]);
    return rangeFor(all, 0, all.length, "both");
  }, [introduced, round]);

  const from = round?.kind === "tune" ? round.tune.piece : null;
  const piece = pieces.find(({ item }) => item.key === from)?.item;
  const source = {
    value: reading.source,
    note: sourceNote(reading.source, pieces, loading, reading),
    onChange: (value: RoundSource) => session.setPreferences({ source: value }),
  };
  const key = (type: "on" | "off") => (midi: number) =>
    play({
      type,
      midi,
      velocity: type === "on" ? 0.7 : 0,
      time: performance.now(),
      source: "screen",
    });

  return (
    <div className="relative grid h-dvh min-h-[600px] grid-rows-[auto_minmax(200px,42fr)_auto_minmax(280px,48fr)] overflow-hidden">
      <header className="flex items-center gap-3 px-3 py-2 sm:px-4">
        <ButtonLink href="/" variant="quiet" icon="arrow-left" aria-label="Your pieces">
          <span className="hidden text-ink sm:inline">Find the note</span>
        </ButtonLink>
        <p className="mx-auto text-sm text-soft tabular-nums">
          {knownNotes(reading).length} of {LEARNING_ORDER.length}
          <span className="max-sm:hidden">{" notes learned"}</span>
        </p>
        <Button
          variant="quiet"
          aria-label="Key names"
          aria-pressed={reading.keyNames}
          tooltip="Letters on the piano keys"
          onClick={() => session.setPreferences({ keyNames: !reading.keyNames })}
        >
          <span className="max-sm:hidden">Key names</span>
          <span className="sm:hidden">ABC</span>
        </Button>
        <MidiButton />
      </header>

      <div className="mx-3 min-h-0 overflow-hidden rounded-card bg-paper p-2 text-paper-ink sm:mx-4">
        <ReadingStaff
          notes={round?.notes ?? NOTHING}
          index={playing ? state!.index : (replay ?? round?.notes.length ?? 0)}
          answers={state?.answers ?? NOTHING}
          hint={hint}
          named={!playing || state?.help === 2}
        />
      </div>

      <div className="flex min-h-16 items-center justify-between gap-6 px-4 py-2 sm:px-6">
        <p aria-live="polite" className="text-lg text-pretty">
          {playing && state
            ? coachText(state, reading) || (
                <span className="text-soft">
                  {inPlay(reading).length > 5 && note
                    ? `Which key is it? ${note.hand === "right" ? "Right" : "Left"} hand.`
                    : "Which key is it?"}
                </span>
              )
            : ""}
        </p>
        {playing && state && (
          <p className="text-soft tabular-nums">
            {Math.min(state.index + 1, state.notes.length)} of {state.notes.length}
          </p>
        )}
      </div>

      <div className="min-h-0">
        <PianoStage
          score={score}
          playhead={playhead}
          hands="both"
          showHands={false}
          showNotes={false}
          showLabels={reading.keyNames ? "all" : "none"}
          range={range}
          startBeat={0}
          endBeat={score.length}
          marks={marks}
          pressed={keys}
          lit={lit}
          onKeyDown={key("on")}
          onKeyUp={key("off")}
        />
      </div>
      {/* Beside the notes, so both the tune on the sheet and the lit keys stay in view. */}
      {!playing && (
        <div className="absolute inset-x-3 bottom-3 z-10 flex justify-center lg:inset-x-auto lg:top-18 lg:right-8 lg:bottom-auto lg:w-[46%]">
          {phase === "done" && round && outcome ? (
            <RoundCard
              round={round}
              title={piece?.title ?? null}
              outcome={outcome}
              onNext={session.start}
              onReplay={session.replay}
              onPractise={() => piece && void open(piece)}
              {...source}
            />
          ) : (
            <StartCard
              first={Object.keys(reading.notes).length === 0}
              onStart={session.start}
              {...source}
            />
          )}
        </div>
      )}
    </div>
  );
}
