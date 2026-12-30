"use client";

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { stressScore } from "@/components/stage/dev-score";
import { rangeFor } from "@/components/stage/range";
import type { KeyMark, PianoStageProps, PressedKey } from "@/components/stage/types";
import { odeToJoy } from "@/lib/dev/fixture";
import { Playhead } from "@/lib/practice/playhead";
import { BEAT_EPSILON, groupByOnset, inHand, TempoMap } from "@/lib/score/time";
import type { HandSelection } from "@/lib/score/types";

const PianoStage = lazy(() => import("@/components/stage/piano-stage"));

const HOLD_MS = 700;

/**
 * Every option is a query parameter, so a screenshot can be repeated:
 * ?score=ode|stress&beat=4&hands=both&labels=practice&gate=1&done=1&wrong=61&held=60&play=1&wait=1&speed=1
 */
interface Options {
  score: "ode" | "stress";
  beat: number;
  hands: HandSelection;
  labels: PianoStageProps["showLabels"];
  showHands: boolean;
  showNotes: boolean;
  gate: boolean;
  done: number;
  wrong: number | null;
  held: number | null;
  play: boolean;
  /** While playing, hold at every moment for a while, as if the learner were slow. */
  wait: boolean;
  speed: number;
  from: number;
  to: number | null;
  height: number;
}

function readOptions(): Options {
  const q = new URLSearchParams(window.location.search);
  const number = (key: string, or: number) => (q.has(key) ? Number(q.get(key)) : or);
  return {
    score: q.get("score") === "stress" ? "stress" : "ode",
    beat: number("beat", 0),
    hands: (q.get("hands") as HandSelection) ?? "both",
    labels: (q.get("labels") as Options["labels"]) ?? "practice",
    showHands: q.get("showHands") !== "0",
    showNotes: q.get("showNotes") !== "0",
    gate: q.get("gate") !== "0",
    done: number("done", 0),
    wrong: q.has("wrong") ? Number(q.get("wrong")) : null,
    held: q.has("held") ? Number(q.get("held")) : null,
    play: q.get("play") === "1",
    wait: q.get("wait") === "1",
    speed: number("speed", 1),
    from: number("from", 0),
    to: q.has("to") ? Number(q.get("to")) : null,
    height: number("height", 50),
  };
}

export default function StageDevPage() {
  const [options, setOptions] = useState<Options | null>(null);
  useEffect(() => setOptions(readOptions()), []);
  return options && <Bench initial={options} />;
}

function Bench({ initial }: { initial: Options }) {
  const [options, setOptions] = useState(initial);
  const set = (change: Partial<Options>) => setOptions((o) => ({ ...o, ...change }));
  const [touched, setTouched] = useState<ReadonlySet<number>>(new Set());
  const [moment, setMoment] = useState(initial.beat);
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(true);

  const score = useMemo(
    () => (options.score === "ode" ? odeToJoy().score : stressScore()),
    [options.score],
  );
  const { hands, from } = options;
  const to = options.to ?? score.length;
  const range = useMemo(() => rangeFor(score, from, to, hands), [score, from, to, hands]);
  const playhead = useRef<Playhead>(null);
  if (!playhead.current) {
    playhead.current = new Playhead();
    playhead.current.set(initial.beat, false);
  }
  const head = playhead.current;

  const groups = useMemo(
    () =>
      groupByOnset(
        score.notes.filter(
          (n) => !n.grace && inHand(n.hand, hands) && n.onset >= from && n.onset < to,
        ),
      ),
    [score, hands, from, to],
  );
  const nextIndex = groups.findIndex((g) => g.beat >= moment - BEAT_EPSILON);

  useEffect(() => {
    if (!options.play) {
      head.set(head.beat, false);
      return;
    }
    const tempo = new TempoMap(score.tempos);
    let frame = 0;
    let last = performance.now();
    let seconds = tempo.toSeconds(head.beat);
    let gate = groups.find((g) => g.beat > head.beat)?.beat ?? to;
    let heldUntil = 0;
    const tick = (now: number) => {
      if (options.wait && now < heldUntil) {
        last = now;
        frame = requestAnimationFrame(tick);
        return;
      }
      seconds += ((now - last) / 1000) * options.speed;
      last = now;
      let beat = tempo.toBeat(seconds);
      if (beat >= to) {
        beat = from;
        seconds = tempo.toSeconds(beat);
      }
      const holds = options.wait && beat >= gate && gate < to;
      if (holds) {
        beat = gate;
        seconds = tempo.toSeconds(beat);
        heldUntil = now + HOLD_MS;
      }
      gate = groups.find((g) => g.beat > beat)?.beat ?? to;
      head.set(beat, !holds);
      setMoment(groups.find((g) => g.beat >= beat)?.beat ?? to);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [options.play, options.wait, options.speed, score, groups, head, from, to]);

  const marks = useMemo(() => {
    const map = new Map<number, KeyMark>();
    const gate = groups[nextIndex];
    if (!options.gate || !gate) return map;
    for (const n of groups[nextIndex + 1]?.notes ?? [])
      map.set(n.midi, { hand: n.hand, state: "next", finger: n.finger });
    gate.notes.forEach((n, i) =>
      map.set(n.midi, {
        hand: n.hand,
        state: i < options.done ? "done" : "now",
        finger: n.finger,
      }),
    );
    return map;
  }, [groups, nextIndex, options.gate, options.done]);

  const pressed = useMemo(() => {
    const map = new Map<number, PressedKey>();
    if (options.wrong) map.set(options.wrong, "wrong-key");
    if (options.held) map.set(options.held, "right-key");
    for (const midi of touched)
      map.set(midi, marks.has(midi) ? "right-key" : options.gate ? "wrong-key" : "neutral");
    return map;
  }, [touched, marks, options.wrong, options.held, options.gate]);

  const goTo = (beat: number) => {
    set({ play: false });
    head.set(beat, false);
    setMoment(beat);
  };
  const step = (by: number) => {
    const current = nextIndex < 0 ? groups.length : nextIndex;
    const group = groups[Math.max(0, Math.min(groups.length - 1, current + by))];
    if (group) goTo(group.beat);
  };

  return (
    <main className="flex h-full flex-col" data-ready={ready || undefined}>
      <div className="flex flex-1 flex-wrap content-start items-center gap-2 overflow-auto p-3">
        <Choice on={options.play} onClick={() => set({ play: !options.play })}>
          {options.play ? "Pause" : "Play"}
        </Choice>
        <Choice on={options.wait} onClick={() => set({ wait: !options.wait })}>
          Hold at gates
        </Choice>
        <Choice onClick={() => step(-1)}>Back</Choice>
        <Choice onClick={() => step(1)}>Forward</Choice>
        {[0.25, 0.5, 1, 1.5].map((speed) => (
          <Choice key={speed} on={options.speed === speed} onClick={() => set({ speed })}>
            {speed * 100}%
          </Choice>
        ))}
        {(["ode", "stress"] as const).map((name) => (
          <Choice
            key={name}
            on={options.score === name}
            onClick={() => {
              set({ score: name, from: 0, to: null });
              goTo(0);
            }}
          >
            {name === "ode" ? "Ode to Joy" : "Stress test"}
          </Choice>
        ))}
        {(["left", "both", "right"] as const).map((hand) => (
          <Choice key={hand} on={hands === hand} onClick={() => set({ hands: hand })}>
            {hand === "both" ? "Both hands" : `${hand === "left" ? "Left" : "Right"} hand`}
          </Choice>
        ))}
        {(["none", "practice", "all"] as const).map((labels) => (
          <Choice key={labels} on={options.labels === labels} onClick={() => set({ labels })}>
            Labels: {labels}
          </Choice>
        ))}
        <Choice on={options.showHands} onClick={() => set({ showHands: !options.showHands })}>
          Hands
        </Choice>
        <Choice on={options.showNotes} onClick={() => set({ showNotes: !options.showNotes })}>
          Notes
        </Choice>
        <Choice on={options.gate} onClick={() => set({ gate: !options.gate })}>
          Marks
        </Choice>
        <Choice on={options.done > 0} onClick={() => set({ done: options.done ? 0 : 1 })}>
          One done
        </Choice>
        <Choice
          on={options.wrong !== null}
          onClick={() => set({ wrong: options.wrong === null ? 66 : null })}
        >
          Wrong key
        </Choice>
        <Choice
          on={options.to !== null}
          onClick={() => set(options.to === null ? { from: 4, to: 8 } : { from: 0, to: null })}
        >
          Bar 2 only
        </Choice>
        <Choice on={mounted} onClick={() => setMounted(!mounted)}>
          Mounted
        </Choice>
      </div>
      <div style={{ height: `${options.height}%` }}>
        {mounted && (
          <Suspense>
            <PianoStage
              score={score}
              playhead={head}
              hands={hands}
              showHands={options.showHands}
              showNotes={options.showNotes}
              showLabels={options.labels}
              range={range}
              startBeat={from}
              endBeat={to}
              marks={marks}
              pressed={pressed}
              onKeyDown={(midi) => setTouched((keys) => new Set(keys).add(midi))}
              onKeyUp={(midi) =>
                setTouched((keys) => new Set([...keys].filter((key) => key !== midi)))
              }
              onReady={() => setReady(true)}
            />
          </Suspense>
        )}
      </div>
    </main>
  );
}

function Choice({
  on,
  onClick,
  children,
}: {
  on?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`h-10 rounded-control border border-line px-3 text-sm ${on ? "bg-ink text-room" : "bg-raised"}`}
    >
      {children}
    </button>
  );
}
