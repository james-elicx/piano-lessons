"use client";

import { useState } from "react";
import { MidiButton } from "@/components/midi/midi-button";
import { Button, IconButton } from "@/components/ui/button";
import { Segmented, Slider, Switch, TextField } from "@/components/ui/controls";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { Icon, ICON_NAMES } from "@/components/ui/icon";
import { Menu, Popover } from "@/components/ui/popover";
import { ProgressBar, ProgressRing } from "@/components/ui/progress";
import { ToastProvider, useToast } from "@/components/ui/toast";

export default function UiPage() {
  return (
    <ToastProvider>
      <Controls />
    </ToastProvider>
  );
}

function Controls() {
  const toast = useToast();
  const [hand, setHand] = useState<"left" | "both" | "right">("both");
  const [on, setOn] = useState(true);
  const [speed, setSpeed] = useState(60);
  const [open, setOpen] = useState(false);
  return (
    <main className="mx-auto max-w-4xl space-y-10 p-8">
      <div className="flex justify-between">
        <h1 className="text-2xl font-semibold">Shared controls</h1>
        <MidiButton />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" size="small" icon="play" shortcut="Space" tooltip="Play">
          Play
        </Button>
        <Button variant="primary">Save</Button>
        <Button icon="loop" aria-pressed={on} onClick={() => setOn(!on)}>
          Loop
        </Button>
        <Button variant="quiet">Cancel</Button>
        <Button disabled>Disabled</Button>
        <IconButton icon="restart" label="Restart" shortcut="R" />
        <IconButton icon="metronome" label="Metronome" variant="secondary" aria-pressed={on} />
        <IconButton icon="pause" label="Pause" size="small" variant="primary" />
      </div>
      <Segmented
        label="Hands"
        value={hand}
        onChange={setHand}
        options={[
          { value: "left", label: "Left", icon: "hand-left" },
          { value: "both", label: "Both", icon: "hands-both" },
          { value: "right", label: "Right", icon: "hand-right" },
        ]}
      />
      <div className="max-w-sm space-y-4">
        <Switch label="Show hands" hint="Above the keys" checked={on} onChange={setOn} />
        <Slider
          label="Speed"
          value={speed}
          min={30}
          max={120}
          step={5}
          onChange={setSpeed}
          format={(value) => `${value}%`}
        />
        <TextField label="Title" defaultValue="Ode to Joy" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Popover label="Example" trigger={(props) => <Button {...props}>Popover</Button>}>
          {(close) => <Button onClick={close}>Close</Button>}
        </Popover>
        <Menu
          label="Example menu"
          align="start"
          trigger={(props) => <IconButton {...props} icon="more" label="More" />}
          items={[
            { label: "Rename", icon: "pencil", onSelect: () => setOpen(true) },
            { label: "Delete", icon: "trash", onSelect: () => toast({ message: "Deleted" }) },
          ]}
        />
        <Button
          onClick={() =>
            toast({ message: "Deleted Ode to Joy", action: { label: "Undo", onSelect: () => {} } })
          }
        >
          Toast
        </Button>
        <Dialog open={open} onClose={() => setOpen(false)} title="Rename piece">
          <TextField label="Title" />
          <DialogActions>
            <Button variant="primary" onClick={() => setOpen(false)}>
              Save
            </Button>
          </DialogActions>
        </Dialog>
        <ProgressRing value={0.4} label="Passes">
          2/5
        </ProgressRing>
        <ProgressBar value={0.4} label="Lesson" className="w-48" />
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-4">
        {ICON_NAMES.map((name) => (
          <li key={name} className="flex flex-col items-center gap-2 text-sm text-soft">
            <Icon name={name} size={32} className="text-ink" />
            {name}
          </li>
        ))}
      </ul>
    </main>
  );
}
