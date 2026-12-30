"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { scoreChanges } from "@/lib/library/changes";
import { type Audience, uploadFiles, type UploadOutcome } from "@/lib/library/upload";

export interface UploadItem {
  key: number;
  file: File;
  /** Null while it is being read and sent. */
  outcome: UploadOutcome | null;
}

/** More than this are counted instead of listed. Those that failed are listed all the same. */
const MOST_LISTED = 12;

export interface Uploads {
  items: UploadItem[];
  running: boolean;
  total: number;
  done: number;
  added: number;
  /** These took the place of an older version. */
  updated: number;
  existing: number;
  /** Of all that did not fail. */
  public: number;
}

const NONE: Uploads = {
  items: [],
  running: false,
  total: 0,
  done: 0,
  added: 0,
  updated: 0,
  existing: 0,
  public: 0,
};

/** Sends chosen or dropped files to the server, one group after the other. */
export function useUploads() {
  const [uploads, setUploads] = useState(NONE);
  const nextKey = useRef(0);
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);
  const stopper = useRef(new AbortController());

  const addFiles = useCallback((files: File[], audience: Audience) => {
    const added = files.map((file): UploadItem => ({
      key: nextKey.current++,
      file,
      outcome: null,
    }));
    const keys = new Map(added.map(({ file, key }) => [file, key]));
    const listed = files.length <= MOST_LISTED;
    waiting.current++;
    setUploads((now) => ({
      ...now,
      running: true,
      total: now.total + files.length,
      // A new try replaces what failed before; pieces that were added stay listed.
      items: [...(listed ? added : []), ...now.items.filter((item) => item.outcome?.ok !== false)],
    }));
    const { signal } = stopper.current;
    const onOutcome = (file: File, outcome: UploadOutcome) =>
      setUploads((now) => {
        const key = keys.get(file)!;
        const item = { key, file, outcome };
        return {
          ...now,
          done: now.done + 1,
          added: now.added + Number(outcome.ok && !outcome.existing && !outcome.updated),
          updated: now.updated + Number(outcome.ok && outcome.updated),
          existing: now.existing + Number(outcome.ok && outcome.existing),
          public: now.public + Number(outcome.ok && outcome.public),
          items: listed
            ? now.items.map((known) => (known.key === key ? item : known))
            : outcome.ok
              ? now.items
              : [...now.items, item],
        };
      });
    queue.current = queue.current.then(async () => {
      // Reading a score keeps the page busy, so let the first row appear.
      await new Promise((resolve) => setTimeout(resolve, 20));
      await uploadFiles(files, { audience, signal, onOutcome });
      waiting.current--;
      if (!waiting.current) setUploads((now) => ({ ...now, running: false }));
      scoreChanges.report();
    });
  }, []);

  const stop = useCallback(() => {
    stopper.current.abort();
    stopper.current = new AbortController();
  }, []);

  /** Forgets the results that have been seen. */
  const clear = useCallback(() => setUploads((now) => (now.running ? now : NONE)), []);

  const { running } = uploads;
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  return { uploads, addFiles, stop, clear };
}
