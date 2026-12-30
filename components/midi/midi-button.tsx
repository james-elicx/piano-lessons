"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Popover } from "@/components/ui/popover";
import type { MidiStatus } from "@/lib/midi/types";
import { midiInput, useMidi, type Midi } from "@/lib/midi/use-midi";

const LABEL: Record<Exclude<MidiStatus, "connected">, string> = {
  idle: "Connect piano",
  requesting: "Connecting…",
  unsupported: "No piano support",
  denied: "Piano access blocked",
  "no-device": "No piano found",
  error: "Piano not responding",
};

/**
 * Connection state of the MIDI piano, with device choice and help. Used on every page. `compact` leaves
 * out the words on a phone.
 */
export function MidiButton({ compact = false }: { compact?: boolean }) {
  const midi = useMidi();
  const connected = midi.status === "connected";
  const label =
    midi.status === "connected" ? (midi.activeName ?? "Piano connected") : LABEL[midi.status];

  return (
    <Popover
      label="Piano connection"
      align="end"
      className="w-80 p-4"
      trigger={(props) => (
        <Button
          {...props}
          className={`max-w-[min(17rem,55vw)] min-w-0 shrink! ${compact ? "max-md:w-9 max-md:px-0 max-md:pointer-coarse:w-11" : ""}`}
          onClick={() => midi.status === "idle" && void midi.connect()}
        >
          {connected ? (
            <KeyLight />
          ) : (
            <Icon name="piano" size={18} className={compact ? "md:-ml-0.5" : "-ml-0.5"} />
          )}
          <span className={`truncate ${compact ? "max-md:sr-only" : ""}`} aria-live="polite">
            {label}
          </span>
        </Button>
      )}
    >
      <Details midi={midi} />
    </Popover>
  );
}

/**
 * A dot that lights while any key is down, so one press on the piano proves the connection.
 * Drawn outside React: notes must not cause renders.
 */
function KeyLight() {
  const dot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const held = new Set<number>();
    const stop = midiInput.onNote((note) => {
      if (note.type === "on") held.add(note.midi);
      else held.delete(note.midi);
      if (dot.current) dot.current.dataset.down = String(held.size > 0);
    });
    return stop;
  }, []);
  return (
    <span className="grid size-4.5 shrink-0 place-items-center">
      <span
        ref={dot}
        data-testid="key-light"
        className="size-2.5 rounded-full bg-good outline-0 outline-good/35 transition-[scale,outline-width] duration-150 data-[down=true]:scale-125 data-[down=true]:outline-[5px] data-[down=true]:duration-0"
      />
    </span>
  );
}

function Details({ midi }: { midi: Midi }) {
  switch (midi.status) {
    case "idle":
      return (
        <Help title="Connect your piano">
          <p>
            Plug it in with a USB cable and switch it on. The browser asks once for permission to
            listen to it.
          </p>
          <Button variant="primary" onClick={() => void midi.connect()}>
            Connect
          </Button>
        </Help>
      );
    case "requesting":
      return (
        <Help title="Connecting…">
          <p>If the browser asks to use MIDI devices, choose Allow.</p>
        </Help>
      );
    case "unsupported":
      return (
        <Help title="This browser cannot hear a piano">
          <p>
            Open this page in Chrome or Edge on a computer. You can still look around and add sheet
            music here.
          </p>
        </Help>
      );
    case "denied":
      return (
        <Help title="The browser is blocking the piano">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Select the icon to the left of the address bar.</li>
            <li>Allow MIDI devices for this page.</li>
            <li>Come back here and try again.</li>
          </ol>
          <RetryButton midi={midi} />
        </Help>
      );
    case "no-device":
      return (
        <Help
          title={midi.devices.length ? "The piano you chose is not connected" : "No piano found"}
        >
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Check that the piano is switched on.</li>
            <li>Check the USB cable at both ends. Some cables only charge and carry no data.</li>
            <li>Close other music apps, such as GarageBand, that may be using it.</li>
          </ul>
          <p>It connects by itself as soon as it appears.</p>
          <DeviceChoice midi={midi} />
          <RetryButton midi={midi} />
        </Help>
      );
    case "error":
      return (
        <Help title="The piano is not responding">
          <p>
            Close other music apps that may be using it, switch the piano off and on, then try
            again.
          </p>
          <DeviceChoice midi={midi} />
          <RetryButton midi={midi} />
        </Help>
      );
    case "connected":
      return (
        <Help title={midi.activeName ?? "Piano connected"}>
          <p>Connected. Press any key and the green dot lights up.</p>
          <DeviceChoice midi={midi} />
          <Button onClick={() => midi.disconnect()}>Disconnect</Button>
        </Help>
      );
  }
}

function Help({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-3 text-soft">
      <h2 className="text-base leading-snug font-semibold text-ink">{title}</h2>
      {children}
    </div>
  );
}

const RetryButton = ({ midi }: { midi: Midi }) => (
  <Button variant="primary" onClick={() => void midi.connect()}>
    Try again
  </Button>
);

/** Only shown when there is something to choose. */
function DeviceChoice({ midi }: { midi: Midi }) {
  const chosenIsMissing =
    midi.selected !== "all" && !midi.devices.some((device) => device.id === midi.selected);
  if (midi.devices.length < 2 && !chosenIsMissing) return null;
  const options = [{ id: "all", name: "Any connected piano" }, ...midi.devices];
  return (
    <fieldset>
      <legend className="mb-1 font-medium text-ink">Listen to</legend>
      {options.map((option) => (
        <label
          key={option.id}
          className="-mx-2 flex min-h-9 cursor-pointer items-center gap-2.5 rounded-control px-2 pointer-coarse:min-h-11 text-ink hover:bg-raised"
        >
          <input
            type="radio"
            name="midi-device"
            checked={midi.selected === option.id}
            onChange={() => midi.select(option.id)}
            className="size-4 shrink-0 accent-ink"
          />
          <span className="min-w-0 truncate">{option.name}</span>
        </label>
      ))}
    </fieldset>
  );
}
