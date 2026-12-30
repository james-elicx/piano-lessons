"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { IconButton } from "./button";

/**
 * Native modal dialog. Focus starts on the first field or button inside and returns when it closes.
 * Put the buttons last, in `actions`; wrap the content in a form yourself if it needs submitting.
 */
export function Dialog({
  open,
  onClose,
  title,
  wide = false,
  children,
}: {
  open: boolean;
  /** Escape, a click outside, or your own buttons. */
  onClose: () => void;
  title: string;
  /** For sheet music. */
  wide?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = box.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={box}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => event.target === box.current && box.current.close()}
      className={`m-auto ${wide ? "w-[min(56rem,calc(100vw-2rem))]" : "w-[min(26rem,calc(100vw-2rem))]"} rounded-card border border-line bg-panel p-0 text-ink shadow-2xl shadow-black/60 backdrop:bg-black/60`}
    >
      {open && (
        <div className="relative p-5 text-sm">
          <h2 id={titleId} className="mb-4 pr-10 text-lg font-semibold tracking-tight">
            {title}
          </h2>
          {children}
          {/* Last, so that focus starts on what the dialog is about. */}
          <div className="absolute top-3.5 right-3.5">
            <IconButton icon="close" label="Close" onClick={() => box.current?.close()} />
          </div>
        </div>
      )}
    </dialog>
  );
}

/** The row of buttons at the end of a dialog. The main action goes last. */
export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex justify-end gap-2">{children}</div>;
}
