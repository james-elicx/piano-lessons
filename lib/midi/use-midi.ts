"use client";

import { useEffect, useSyncExternalStore } from "react";
import { MidiInput } from "./midi-input";
import type { MidiState } from "./types";

/** One connection for the whole app: moving between pages must not drop the piano. */
export const midiInput = new MidiInput();

const getState = () => midiInput.state;

export interface Midi extends MidiState {
  connect: () => Promise<void>;
  disconnect: () => void;
  select: (id: string) => void;
}

/** Connection state for the screen. For the notes themselves, subscribe to `midiInput`. */
export function useMidi(): Midi {
  const state = useSyncExternalStore(midiInput.subscribe, getState, getState);
  useEffect(() => {
    void midiInput.autoConnect();
  }, []);
  const { connect, disconnect, select } = midiInput;
  return { ...state, connect, disconnect, select };
}
