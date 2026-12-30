"use client";

import { useEffect, useState } from "react";
import { ToastProvider } from "@/components/ui/toast";
import {
  DEFAULT_SETTINGS,
  getReading,
  getSettings,
  type PracticeSettings,
} from "@/lib/library/store";
import { NEW_READING, type Reading } from "@/lib/reading/progress";
import { ReadScreen } from "./read-screen";

export function ReadPage() {
  const [loaded, setLoaded] = useState<{ reading: Reading; settings: PracticeSettings } | null>(
    null,
  );
  useEffect(() => {
    // Without storage it still works, and starts from the beginning each time.
    Promise.all([getReading().catch(() => NEW_READING), getSettings()]).then(
      ([reading, settings]) => setLoaded({ reading, settings }),
      () => setLoaded({ reading: NEW_READING, settings: DEFAULT_SETTINGS }),
    );
  }, []);
  if (!loaded)
    return <div className="grid h-dvh place-items-center text-soft">Setting up the piano</div>;
  return (
    <ToastProvider>
      <ReadScreen initial={loaded.reading} settings={loaded.settings} />
    </ToastProvider>
  );
}
