"use client";

import { useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Select } from "@/components/ui/controls";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { droppedFiles } from "@/lib/library/dropped";
import type { Audience } from "@/lib/library/upload";
import type { UploadItem, Uploads } from "./use-uploads";

const count = (n: number, one = "file", many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** Where music comes in: first a place to drop or choose files, then what became of them. */
export function AddMusicDialog({
  open,
  uploads,
  chosen,
  admin,
  dragging,
  onFiles,
  onUpload,
  onStop,
  onClose,
}: {
  open: boolean;
  uploads: Uploads;
  /** Files an admin has yet to say something about. Everyone else's are sent right away. */
  chosen: File[];
  admin: boolean;
  /** Files are being dragged over the page. */
  dragging: boolean;
  onFiles: (files: File[]) => void;
  onUpload: (audience: Audience) => void;
  onStop: () => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  const { items, total, running } = uploads;
  const added = items.filter((item) => item.outcome?.ok).length;
  return (
    <Dialog open={open} onClose={onClose} title="Add sheet music">
      {/* No `accept`: a greyed-out PDF explains nothing, choosing one does. */}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      {dragging || (total === 0 && chosen.length === 0) ? (
        <button
          type="button"
          onClick={choose}
          data-over={dragging}
          className="flex w-full flex-col items-center rounded-control border border-dashed border-faint bg-room px-4 py-9 text-center hover:border-ink data-[over=true]:border-ink data-[over=true]:bg-raised"
        >
          <Icon name="upload" size={24} className="mb-3 text-soft" />
          <span className="font-medium pointer-coarse:hidden">
            {dragging ? "Drop to add" : "Drop files here, or click to choose"}
          </span>
          <span className="hidden font-medium pointer-coarse:inline">Choose files</span>
          <span className="mt-1 text-[13px] text-soft">
            {admin ? "MusicXML or MIDI" : "MusicXML or MIDI. Only you can see what you add."}
          </span>
        </button>
      ) : chosen.length > 0 ? (
        <ChooseAudience files={chosen} onUpload={onUpload} />
      ) : (
        <>
          {total > items.length && <Tally uploads={uploads} />}
          <ul aria-live="polite" className="max-h-[50dvh] space-y-2 overflow-auto empty:hidden">
            {items.map((item) => (
              <UploadResult key={item.key} item={item} main={added === 1} />
            ))}
          </ul>
          <DialogActions>
            {running && total > items.length ? (
              <Button variant="quiet" onClick={onStop}>
                Stop
              </Button>
            ) : (
              <Button variant="quiet" onClick={choose}>
                {items.length > 0 && items.every((item) => item.outcome?.ok === false)
                  ? "Choose another file"
                  : "Add more files"}
              </Button>
            )}
            <Button onClick={onClose}>{running ? "Close" : "Done"}</Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}

const AUDIENCES: { value: Audience; label: string }[] = [
  { value: "open", label: "Everyone, if the licence is open" },
  { value: "me", label: "Only me" },
  { value: "everyone", label: "Everyone" },
];
const EXPLAINED: Record<Audience, string> = {
  open: "Public: scores from MuseScore whose licence is confirmed as open. Private: everything else.",
  me: "You can make single scores public later, from the menu on each.",
  everyone:
    "All of these become public, whatever their licence, also those you uploaded before. Only choose this for music that is free to share.",
};

/** For an admin: nothing becomes public without this window. */
function ChooseAudience({
  files,
  onUpload,
}: {
  files: File[];
  onUpload: (audience: Audience) => void;
}) {
  const [audience, setAudience] = useState<Audience>("open");
  return (
    <>
      <p className="mb-4 truncate font-medium">
        {files.length === 1 ? files[0].name : count(files.length)}
      </p>
      <p className="mb-1.5 font-medium">Who can see {files.length === 1 ? "it" : "them"}</p>
      <Select
        label="Who can see them"
        value={audience}
        options={AUDIENCES}
        onChange={setAudience}
        className="w-full"
      />
      <p className="mt-2 text-[13px] text-soft">{EXPLAINED[audience]}</p>
      <DialogActions>
        <Button variant="primary" onClick={() => onUpload(audience)}>
          Upload
        </Button>
      </DialogActions>
    </>
  );
}

/** For more files than anyone wants to read about one by one. */
function Tally({ uploads }: { uploads: Uploads }) {
  const { total, done, added, updated, existing, running, items } = uploads;
  const failed = items.filter((item) => item.outcome?.ok === false).length;
  const facts = [
    `${added.toLocaleString("en")} added`,
    updated && `${updated.toLocaleString("en")} updated`,
    existing && `${existing.toLocaleString("en")} already there`,
    uploads.public && `${uploads.public.toLocaleString("en")} public`,
    failed && `${failed.toLocaleString("en")} failed`,
  ].filter(Boolean);
  return (
    <div className="mb-3">
      <p className="mb-2 font-medium tabular-nums">
        {running
          ? `Uploading, ${done.toLocaleString("en")} of ${total.toLocaleString("en")}`
          : done < total
            ? `Stopped after ${count(done)}. Add the same files again to carry on.`
            : `${count(done)} done`}
      </p>
      <progress
        aria-label="Files uploaded"
        max={total}
        value={done}
        className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-line [&::-moz-progress-bar]:bg-ink [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-ink"
      />
      <p className="mt-2 text-soft tabular-nums">{facts.join(", ")}</p>
      {running && (
        <p className="mt-1 text-[13px] text-soft">You can close this window. Keep the page open.</p>
      )}
    </div>
  );
}

const ROW = "flex items-start gap-3 rounded-control bg-raised p-3";

/** `main`: the only new piece, so opening it is the obvious next thing to do. */
function UploadResult({ item, main }: { item: UploadItem; main: boolean }) {
  const { file, outcome } = item;
  if (!outcome) {
    return (
      <li className={ROW}>
        <span className="size-5 shrink-0 animate-spin rounded-full border-2 border-faint border-t-ink" />
        <span className="min-w-0 truncate">Reading {file.name}</span>
      </li>
    );
  }
  if (!outcome.ok) {
    return (
      <li className={ROW}>
        <Icon name="warning" size={20} className="text-wrong" />
        <div className="min-w-0">
          <p className="font-medium">{outcome.message}</p>
          {outcome.hint && <p className="mt-0.5 text-soft">{outcome.hint}</p>}
          <p className="mt-1.5 truncate text-[13px] text-soft">{file.name}</p>
        </div>
      </li>
    );
  }
  const { id, title, existing, updated, warnings } = outcome;
  return (
    <li className="rounded-control bg-raised p-3">
      <div className="flex items-center gap-3">
        <Icon name="check" size={20} className="text-good" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{title}</p>
          <p className="text-[13px] text-soft">
            {existing ? "Already in your pieces" : updated ? "Updated to this version" : "Added"}
            {outcome.public ? ", everyone can see it" : ""}
          </p>
        </div>
        <ButtonLink href={`/practice/${id}`} variant={main ? "primary" : "secondary"}>
          {existing || updated ? "Open" : "Start learning"}
        </ButtonLink>
      </div>
      {!existing && warnings.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-[13px] text-soft">
          {warnings.map((warning) => (
            <li key={warning.code + warning.message}>{warning.message}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/**
 * Accepts files dropped anywhere, so a near miss never makes the browser open the file instead.
 * True while files are dragged over the page.
 */
export function usePageDrop(onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = "copy";
      setOver(true);
    };
    // Leaving the window has no related target; moving between elements does.
    const onLeave = (event: DragEvent) => event.relatedTarget === null && setOver(false);
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setOver(false);
      void droppedFiles(event.dataTransfer!).then(onFiles);
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [onFiles]);

  return over;
}

/** Shown while files are dragged over the page and the window for adding music is closed. */
export function DropHint() {
  return (
    <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-card border border-dashed border-ink bg-room/90">
      <p className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
        <Icon name="upload" size={22} />
        Drop to add sheet music
      </p>
    </div>
  );
}
