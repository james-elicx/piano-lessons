import type { StaffNote } from "./notes";

/** 0: none. 1: how to count to it. 2: its name and its key. */
export type Help = 0 | 1 | 2;

export interface Answer {
  id: string;
  /** Right at the first key and without help. */
  clean: boolean;
  /** From seeing it to pressing it. */
  ms: number;
  /** False when it says nothing about reading: a new note shown with its name, or the same note again. */
  counts: boolean;
}

/** One go through a row of notes. Pure, like the practice engine: every time is passed in. */
export interface RoundState {
  notes: readonly StaffNote[];
  /** The note to find. `notes.length` once the round is over. */
  index: number;
  /** When it came up, in the performance.now() timebase of MIDI events. */
  shownAt: number;
  help: Help;
  /** It has never been shown before. */
  isNew: boolean;
  /** The wrong key pressed last for this note. */
  wrong: number | null;
  answers: readonly Answer[];
}

type HasMet = (id: string) => boolean;

function show(state: RoundState, index: number, hasMet: HasMet, now: number): RoundState {
  const note = state.notes[index];
  const isNew =
    note !== undefined &&
    !hasMet(note.id) &&
    !state.notes.slice(0, index).some(({ id }) => id === note.id);
  return { ...state, index, shownAt: now, isNew, help: isNew ? 2 : 0, wrong: null };
}

export const startRound = (notes: readonly StaffNote[], hasMet: HasMet, now: number) =>
  show(
    { notes, index: 0, shownAt: now, help: 0, isNew: false, wrong: null, answers: [] },
    0,
    hasMet,
    now,
  );

export const isOver = ({ notes, index }: RoundState) => index >= notes.length;

/** A key goes down. The right one moves on; each wrong one brings more help. */
export function press(state: RoundState, midi: number, hasMet: HasMet, now: number): RoundState {
  if (isOver(state)) return state;
  const note = state.notes[state.index];
  if (midi !== note.midi)
    return { ...state, wrong: midi, help: Math.min(2, state.help + 1) as Help };
  const answer: Answer = {
    id: note.id,
    clean: state.wrong === null && state.help === 0,
    ms: Math.max(0, now - state.shownAt),
    counts: !state.isNew && state.notes[state.index - 1]?.id !== note.id,
  };
  return show({ ...state, answers: [...state.answers, answer] }, state.index + 1, hasMet, now);
}

export const giveHelp = (state: RoundState): RoundState =>
  isOver(state) || state.help === 2 ? state : { ...state, help: (state.help + 1) as Help };

/** After a break the time so far says nothing. */
export const resumeRound = (state: RoundState, now: number): RoundState => ({
  ...state,
  shownAt: now,
});
