"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { MidiButton } from "@/components/midi/midi-button";
import { type SheetHandle, SheetView } from "@/components/sheet/sheet-view";
import { rangeFor } from "@/components/stage/range";
import type { KeyMark } from "@/components/stage/types";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Segmented, Slider } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import { ProgressRing } from "@/components/ui/progress";
import { useToast } from "@/components/ui/toast";
import { appAudio } from "@/lib/audio/app-audio";
import { handPositions } from "@/lib/fingering";
import {
  type Advice,
  advise,
  buildLesson,
  lessonProgress,
  type LessonStep,
  type NextAction,
  type PieceProgress,
  recordPass,
  resumeStep,
} from "@/lib/lesson";
import { type PracticeSettings, saveProgress, saveSettings } from "@/lib/library/store";
import type { StoredPiece } from "@/lib/library/types";
import { ComputerKeyboard } from "@/lib/midi/computer-keyboard";
import type { NoteInput } from "@/lib/midi/types";
import { midiInput } from "@/lib/midi/use-midi";
import type { MeasureStats, PassSummary, PracticeConfig, PracticeMode } from "@/lib/practice/types";
import { measureIndexAt, TempoMap } from "@/lib/score/time";
import type { HandSelection, Score } from "@/lib/score/types";
import { HandCues } from "./hand-cues";
import { lowerFirst, momentsIn, placeOf, pulsesPerBar, pulsesPerMinute } from "./labels";
import { LatencyDialog } from "./latency-dialog";
import { LessonPanel } from "./lesson-panel";
import { listenedSummary, ResultCard } from "./result-card";
import { PracticeSession } from "./session";
import { SettingsPopover } from "./settings-popover";
import { TimingMeter } from "./timing-meter";

const PianoStage = dynamic(() => import("@/components/stage/piano-stage"), { ssr: false });

/** Without a beat to follow, only the notes count. Marking timing in red there would mislead. */
const heatOf = (
  { expected, missed, wrong, hit, onTime }: MeasureStats,
  mode: PracticeMode,
): 0 | 1 | 2 | 3 => {
  if (!expected) return 0;
  const offBeat = mode === "tempo" ? (hit - onTime) * 0.35 : 0;
  const trouble = (missed + wrong + offBeat) / expected;
  if (trouble < 0.12) return 0;
  return trouble < 0.3 ? 1 : trouble < 0.6 ? 2 : 3;
};

export function PracticeScreen({
  piece,
  initialProgress,
  initialSettings,
}: {
  piece: StoredPiece;
  initialProgress: PieceProgress;
  initialSettings: PracticeSettings;
}) {
  const { score, musicxml } = piece;
  const router = useRouter();
  const toast = useToast();
  const lesson = useMemo(() => buildLesson(score), [score]);
  const tempo = useMemo(() => new TempoMap(score.tempos), [score]);
  const positions = useMemo(() => handPositions(score), [score]);

  const [settings, setSettings] = useState(initialSettings);
  const [progress, setProgress] = useState(initialProgress);
  const [step, setStep] = useState<LessonStep>(() => resumeStep(lesson, initialProgress));
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const sheet = useRef<SheetHandle>(null);
  const tabbing = useRef(false);
  const ignoreKeys = useRef(false);
  const capture = useRef<((note: NoteInput) => void) | null>(null);

  const configFor = useCallback(
    (target: LessonStep): PracticeConfig => ({
      mode: target.mode,
      hands: target.hands,
      startBeat: target.startBeat,
      endBeat: target.endBeat,
      speed: target.speed,
      loop: false,
      countInPulses: countInFor(score, target.mode, target.startBeat),
    }),
    [score],
  );

  const finishPass = (summary: PassSummary, shown = true) => {
    const next = recordPass(progress, step, summary, Date.now());
    setProgress(next);
    setAdvice(advise({ summary, step, lesson, progress: next, score }));
    if (shown)
      sheet.current?.heat(
        summary.measures.map((bar) => ({ measure: bar.measure, level: heatOf(bar, summary.mode) })),
      );
    saveProgress(next, lessonProgress(lesson, next)).catch(() =>
      toast({ message: "Your progress could not be saved in this browser." }),
    );
  };

  // The session outlives renders, so it calls whatever these handlers are now.
  const handlers = {
    finishPass,
    listened: (from: number) =>
      finishPass(
        listenedSummary({ ...session.view.config, startBeat: from }, session.view.config.speed),
      ),
  };
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  const [session] = useState(
    () =>
      new PracticeSession(
        score,
        configFor(step),
        appAudio(),
        settings,
        {
          result({ note, judgement }) {
            if (note && judgement !== "wrong") sheet.current?.mark(note, judgement);
          },
          gate: (notes) => sheet.current?.setGate(notes),
          clear() {
            sheet.current?.clearMarks();
            sheet.current?.heat(null);
          },
          pass: (summary, shown) => latest.current.finishPass(summary, shown),
          listened: (from) => latest.current.listened(from),
        },
        settings.latencyMs,
      ),
  );
  const view = useSyncExternalStore(session.subscribe, session.getView, session.getView);
  const { config, status } = view;
  const active = status === "running" || status === "waiting" || status === "count-in";

  useEffect(() => session.run(), [session]);

  useEffect(() => {
    const audio = appAudio();
    const pitches = score.notes.map((note) => note.midi);
    void audio.load([Math.min(...pitches), Math.max(...pitches)]);
    const unlock = () => void audio.unlock();
    // Someone who came here by clicking a piece can start from the piano without another click.
    if (navigator.userActivation?.hasBeenActive) unlock();
    // Before anything on the page handles the event, so the very first key on screen sounds.
    addEventListener("pointerdown", unlock, true);
    addEventListener("keydown", unlock, true);
    return () => {
      removeEventListener("pointerdown", unlock, true);
      removeEventListener("keydown", unlock, true);
    };
  }, [score]);

  const sound = useSyncExternalStore(
    appAudio().subscribe,
    () => appAudio().state,
    () => appAudio().state,
  );
  // Browsers keep a page silent until its first click, and playing a MIDI piano does not count.
  const [untouched] = useState(() => navigator.userActivation?.hasBeenActive === false);
  useEffect(() => {
    if (sound.failed)
      toast({ message: "The piano sound could not be loaded. Reload the page to try again." });
  }, [sound.failed, toast]);

  useEffect(() => {
    session.setSound(settings);
    session.setLatency(settings.latencyMs);
    appAudio().setVolume(settings.volume);
  }, [session, settings]);

  const play = useCallback(
    (note: NoteInput) => {
      capture.current?.(note);
      // Keys tapped for the timing test are not practice, but keys let go must not stay down.
      if (!ignoreKeys.current || note.type === "off") session.input(note);
    },
    [session],
  );
  useEffect(() => {
    ignoreKeys.current = measuring;
  }, [measuring]);

  useEffect(() => {
    const keyboard = new ComputerKeyboard();
    const release = () => session.releaseAll();
    const onHide = () => {
      if (!document.hidden) return;
      session.pause();
      session.releaseAll();
    };
    const undo = [
      midiInput.onNote(play),
      midiInput.onLost(() => {
        session.pause();
        release();
      }),
      midiInput.onPedal((down) => appAudio().pedal(down)),
      keyboard.onNote(play),
      keyboard.attach(),
    ];
    document.addEventListener("visibilitychange", onHide);
    return () => {
      for (const stop of undo) stop();
      appAudio().pedal(false);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [session, play]);

  // Playing takes both hands, so the screen must not dim halfway through a passage.
  useEffect(() => {
    if (!active) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    navigator.wakeLock?.request("screen").then(
      (sentinel) => {
        if (over) void sentinel.release();
        else lock = sentinel;
      },
      () => {},
    );
    return () => {
      over = true;
      void lock?.release();
    };
  }, [active]);

  const configure = (change: Partial<PracticeConfig>) => {
    setAdvice(null);
    const { mode, startBeat } = { ...config, ...change };
    session.configure({ ...change, countInPulses: countInFor(score, mode, startBeat) });
  };

  const openStep = (target: LessonStep) => {
    setStep(target);
    configure(configFor(target));
    session.stop();
  };

  const updateSettings = (change: Partial<PracticeSettings>) => {
    setSettings((now) => ({ ...now, ...change }));
    saveSettings(change).catch(() => {});
  };

  const begin = () => {
    setAdvice(null);
    session.start();
  };

  const toggle = () => {
    if (status === "idle" || status === "finished") begin();
    else session.toggle();
  };

  const act = (action: NextAction) => {
    switch (action.type) {
      case "next-step": {
        const target = lesson.steps.find(({ id }) => id === action.stepId);
        if (target) openStep(target);
        return;
      }
      case "repeat":
        return begin();
      case "slower":
      case "faster":
        configure({ speed: action.speed });
        return begin();
      case "one-hand":
        return configure({ hands: action.hands });
      case "focus-bars":
        return configure({ startBeat: action.startBeat, endBeat: action.endBeat });
      case "finished":
        return router.push("/");
    }
  };

  const setMode = (mode: PracticeMode) => configure({ mode });

  const selectBars = (startMeasure: number, endMeasure: number) => {
    const last = score.measures[endMeasure];
    configure({
      startBeat: score.measures[startMeasure].onset,
      endBeat: last.onset + last.length,
    });
  };

  const moments = useMemo(
    () => momentsIn(score, config.hands, config.startBeat, config.endBeat),
    [score, config.hands, config.startBeat, config.endBeat],
  );

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || measuring) return;
    const target = event.target as HTMLElement;
    if (
      target.closest("input:not([type=radio], [type=range]), select, textarea, [popover], dialog")
    )
      return;
    // Space plays and pauses even just after clicking a button. Only someone moving through the
    // controls with Tab means the button itself.
    const onButton = tabbing.current && target.closest("button, a") !== null;
    // Likewise the arrows, except on a slider, where they always fine-tune it.
    const onControl = target.matches(tabbing.current ? "input" : "input[type=range]");
    const beats = moments.map(({ beat }) => beat);
    const actions: Record<string, (() => void) | false> = {
      " ": !onButton && toggle,
      Enter: !onButton && (advice && status === "finished" ? () => act(advice.actions[0]) : toggle),
      ArrowRight: !onControl && (() => session.step(beats, 1)),
      ArrowLeft: !onControl && (() => session.step(beats, -1)),
      r: begin,
      l: () => configureQuietly({ loop: !config.loop }),
      1: () => setMode("listen"),
      2: () => setMode("wait"),
      3: () => setMode("tempo"),
    };
    const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    // A key held down must not reach the button that was clicked last either.
    event.preventDefault();
    if (!event.repeat) action();
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") tabbing.current = true;
      onShortcut(event);
    };
    const onPointer = () => {
      tabbing.current = false;
    };
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onPointer);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pointerdown", onPointer);
    };
  }, []);

  /** Speed and loop do not interrupt a pass, so its result stays on screen. */
  const configureQuietly = (change: Partial<PracticeConfig>) => session.configure(change);

  const range = useMemo(
    () => ({
      startMeasure: measureIndexAt(score, config.startBeat),
      endMeasure: measureIndexAt(score, config.endBeat - 0.001),
    }),
    [score, config.startBeat, config.endBeat],
  );
  const keys = useMemo(
    () => rangeFor(score, config.startBeat, config.endBeat, config.hands),
    [score, config.startBeat, config.endBeat, config.hands],
  );

  const marks = useMemo(() => {
    const result = new Map<number, KeyMark>();
    if (config.mode === "listen") return result;
    const resting = status === "idle" || status === "finished";
    const due = view.gate ?? (resting && moments[0] ? { ...moments[0], done: [] } : null);
    if (!due) return result;
    if (config.mode === "wait") {
      const after = moments.find(({ beat }) => beat > due.beat + 0.001);
      for (const { midi, hand, finger } of after?.notes ?? [])
        result.set(midi, { hand, finger, state: "next" });
    }
    // In time, the falling notes say when. Lighting the key early would say "now" too soon.
    const state = config.mode === "tempo" && active ? "next" : "now";
    for (const { midi, hand, finger } of due.notes)
      result.set(midi, { hand, finger, state: due.done.includes(midi) ? "done" : state });
    return result;
  }, [config.mode, status, active, view.gate, moments]);

  const stepIndex = lesson.steps.findIndex(({ id }) => id === step.id);
  const changed =
    config.mode !== step.mode ||
    config.hands !== step.hands ||
    config.startBeat !== step.startBeat ||
    config.endBeat !== step.endBeat;
  const bars =
    range.startMeasure === range.endMeasure
      ? `Bar ${score.measures[range.startMeasure].number}`
      : `Bars ${score.measures[range.startMeasure].number}–${score.measures[range.endMeasure].number}`;
  const wrong = view.results.filter(({ judgement }) => judgement === "wrong").length;
  const missed = view.results.filter(({ judgement }) => judgement === "missed").length;

  const screenKey = (type: "on" | "off") => (midi: number) =>
    play({
      type,
      midi,
      velocity: type === "on" ? 0.7 : 0,
      time: performance.now(),
      source: "screen",
    });

  return (
    <div className="grid h-dvh min-h-[600px] grid-rows-[auto_minmax(200px,38fr)_auto_minmax(240px,52fr)_auto] overflow-hidden">
      <header className="flex items-center gap-3 px-3 py-2 sm:px-4">
        <ButtonLink href="/" variant="quiet" icon="arrow-left" aria-label="Your pieces">
          <span className="hidden max-w-64 truncate text-ink lg:inline">{score.title}</span>
        </ButtonLink>
        <div className="mx-auto flex min-w-0 items-center gap-1">
          <IconButton
            icon="chevron-left"
            label="Previous step"
            disabled={stepIndex <= 0}
            onClick={() => openStep(lesson.steps[stepIndex - 1])}
          />
          <Popover
            label="Lesson"
            align="center"
            className="w-88 max-w-[calc(100vw-1rem)]"
            trigger={(props) => (
              <Button {...props} variant="quiet" className="min-w-0 gap-2.5">
                <ProgressRing
                  value={lessonProgress(lesson, progress)}
                  label="Lesson progress"
                  size={20}
                />
                <span className="truncate text-ink">
                  {placeOf(lesson, step)}
                  <span className="text-soft">, {lowerFirst(step.title)}</span>
                </span>
              </Button>
            )}
          >
            {(close) => (
              <LessonPanel
                lesson={lesson}
                progress={progress}
                current={step}
                onChoose={(target) => {
                  openStep(target);
                  close();
                }}
              />
            )}
          </Popover>
          <IconButton
            icon="chevron-right"
            label="Next step"
            disabled={stepIndex >= lesson.steps.length - 1}
            onClick={() => openStep(lesson.steps[stepIndex + 1])}
          />
        </div>
        <MidiButton />
      </header>

      <div className="mx-3 min-h-0 overflow-hidden rounded-card bg-paper text-paper-ink sm:mx-4">
        <SheetView
          ref={sheet}
          musicxml={musicxml}
          score={score}
          playhead={session.playhead}
          hands={config.hands}
          range={range}
          zoom={settings.sheetZoom}
          showFingering={settings.showFingering}
          showNames={settings.showNames}
          onSelectRange={selectBars}
          onSeek={(beat) => {
            if (beat >= config.startBeat && beat < config.endBeat) session.seek(beat);
          }}
        />
      </div>

      <div className="flex min-h-16 items-center justify-between gap-6 px-4 py-2 sm:px-6">
        {active || status === "paused" ? (
          <>
            <HandCues
              hands={config.hands}
              positions={positions}
              playhead={session.playhead}
              endBeat={config.endBeat}
            />
            {config.mode !== "listen" && (
              <div className="flex shrink-0 items-center gap-6">
                <TimingMeter results={view.results} ownPace={config.mode === "wait"} />
                <output className="hidden w-32 text-sm text-soft tabular-nums xl:block">
                  {wrong + missed === 0
                    ? "No mistakes yet"
                    : [wrong && `${wrong} wrong`, missed && `${missed} missed`]
                        .filter(Boolean)
                        .join(", ")}
                </output>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-lg text-pretty">
              {changed
                ? `${bars}, your own choice of practice. The lesson is waiting where you left it.`
                : step.instruction}
            </p>
            {changed && <Button onClick={() => openStep(step)}>Back to the lesson</Button>}
          </>
        )}
      </div>

      <div className="relative min-h-0">
        <PianoStage
          score={score}
          playhead={session.playhead}
          hands={config.hands}
          showHands={settings.showHands}
          showNotes={settings.showNotes}
          showLabels={settings.labels}
          range={keys}
          startBeat={config.startBeat}
          endBeat={config.endBeat}
          marks={marks}
          pressed={view.pressed}
          onKeyDown={screenKey("on")}
          onKeyUp={screenKey("off")}
        />
        {view.countIn && status === "count-in" && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-[12%] text-center text-8xl font-semibold tabular-nums"
          >
            {view.countIn.pulse}
          </div>
        )}
        {untouched && !sound.running && (
          <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-soft">
            Click anywhere to turn on the sound
          </p>
        )}
        {advice && status === "finished" && (
          <div className="absolute inset-x-3 top-3 flex justify-center">
            <ResultCard advice={advice} step={step} steps={lesson.steps} onAction={act} />
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 xl:gap-x-5 border-t border-line bg-panel px-3 py-2.5 sm:px-4">
        <div className="flex items-center gap-1">
          <Button
            variant="primary"
            icon={active ? "pause" : "play"}
            shortcut="Space"
            onClick={toggle}
            className="w-28"
          >
            {active ? "Pause" : status === "paused" ? "Continue" : "Start"}
          </Button>
          <IconButton icon="restart" label="Start again" shortcut="R" onClick={begin} />
        </div>
        <Segmented<PracticeMode>
          label="How to practise"
          value={config.mode}
          options={[
            { value: "listen", label: "Listen", icon: "listen" },
            { value: "wait", label: "Wait for me", icon: "wait" },
            { value: "tempo", label: "In time", icon: "tempo" },
          ]}
          onChange={setMode}
          className="shrink-0"
        />
        <Segmented<HandSelection>
          label="Hands"
          value={config.hands}
          iconOnly
          options={[
            { value: "left", label: "Left hand", icon: "hand-left" },
            { value: "both", label: "Both hands", icon: "hands-both" },
            { value: "right", label: "Right hand", icon: "hand-right" },
          ]}
          onChange={(hands) => configure({ hands })}
          className="shrink-0"
        />
        <div className="flex min-w-52 flex-1 items-center gap-3 xl:max-w-80">
          <Slider
            label="Speed"
            hideLabel
            className="flex-1"
            min={0.25}
            max={1.5}
            step={0.05}
            value={config.speed}
            format={(speed) => `${Math.round(speed * 100)} percent`}
            onChange={(speed) => configureQuietly({ speed })}
          />
          <output className="w-16 text-sm leading-tight tabular-nums">
            <span className="block font-medium">{Math.round(config.speed * 100)}%</span>
            <span className="block text-[13px] text-soft">
              {pulsesPerMinute(score, tempo, config.startBeat, config.speed)} bpm
            </span>
          </output>
        </div>
        <div className="flex items-center gap-1">
          <IconButton
            icon="loop"
            label="Repeat these bars"
            shortcut="L"
            aria-pressed={config.loop}
            onClick={() => configureQuietly({ loop: !config.loop })}
          />
          <IconButton
            icon="metronome"
            label="Metronome"
            aria-pressed={settings.metronome}
            onClick={() => updateSettings({ metronome: !settings.metronome })}
          />
          <SettingsPopover
            settings={settings}
            onChange={updateSettings}
            onMeasure={() => {
              session.pause();
              setMeasuring(true);
            }}
          />
        </div>
      </footer>

      <LatencyDialog
        open={measuring}
        onClose={() => setMeasuring(false)}
        onMeasured={(latencyMs) => updateSettings({ latencyMs })}
        listen={(handler) => {
          capture.current = handler;
          return () => {
            capture.current = null;
          };
        }}
      />
    </div>
  );
}

/** Only playing in time needs a beat to come in on. */
const countInFor = (score: Score, mode: PracticeMode, startBeat: number) =>
  mode === "tempo" ? pulsesPerBar(score, startBeat) : 0;
