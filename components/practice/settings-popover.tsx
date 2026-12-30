"use client";

import { Button, IconButton } from "@/components/ui/button";
import { Segmented, Slider, Switch } from "@/components/ui/controls";
import { Popover } from "@/components/ui/popover";
import type { PracticeSettings } from "@/lib/library/store";

export function SettingsPopover({
  settings,
  onChange,
  onMeasure,
}: {
  settings: PracticeSettings;
  onChange: (change: Partial<PracticeSettings>) => void;
  onMeasure: () => void;
}) {
  return (
    <Popover
      label="Practice settings"
      align="end"
      side="top"
      className="max-h-[80dvh] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto p-4"
      trigger={(props) => <IconButton icon="settings" label="Practice settings" {...props} />}
    >
      {(close) => (
        <div className="space-y-2">
          <Switch
            label="Hands on the keys"
            checked={settings.showHands}
            onChange={(showHands) => onChange({ showHands })}
          />
          <Switch
            label="Falling notes"
            checked={settings.showNotes}
            onChange={(showNotes) => onChange({ showNotes })}
          />
          <Switch
            label="Note names on the sheet"
            hint="Prints the notes larger, with a letter in each"
            checked={settings.showNames}
            onChange={(showNames) => onChange({ showNames })}
          />
          <Switch
            label="Finger numbers on the sheet"
            checked={settings.showFingering}
            onChange={(showFingering) => onChange({ showFingering })}
          />
          <div className="flex min-h-9 items-center justify-between gap-4">
            <span className="font-medium">Key names</span>
            <Segmented
              label="Key names"
              value={settings.labels}
              options={[
                { value: "none", label: "Off" },
                { value: "practice", label: "In use" },
                { value: "all", label: "All" },
              ]}
              onChange={(labels) => onChange({ labels })}
            />
          </div>
          <Slider
            label="Sheet size"
            min={0.6}
            max={1.6}
            step={0.1}
            value={settings.sheetZoom}
            format={(zoom) => `${Math.round(zoom * 100)}%`}
            onChange={(sheetZoom) => onChange({ sheetZoom })}
          />
          <hr className="my-3 border-line" />
          <Switch
            label="Play the other hand for me"
            hint="When you practise one hand"
            checked={settings.accompany}
            onChange={(accompany) => onChange({ accompany })}
          />
          <Switch
            label="Sound my piano here too"
            hint="For a keyboard without its own sound"
            checked={settings.midiSound}
            onChange={(midiSound) => onChange({ midiSound })}
          />
          <Slider
            label="Volume"
            min={0}
            max={1}
            step={0.05}
            value={settings.volume}
            format={(volume) => `${Math.round(volume * 100)}%`}
            onChange={(volume) => onChange({ volume })}
          />
          <hr className="my-3 border-line" />
          <div className="flex items-center justify-between gap-4">
            <span>
              <span className="block font-medium">Timing delay</span>
              <span className="block text-[13px] leading-tight text-soft tabular-nums">
                {settings.latencyMs} ms
              </span>
            </span>
            <Button
              onClick={() => {
                close();
                onMeasure();
              }}
            >
              Measure
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}
