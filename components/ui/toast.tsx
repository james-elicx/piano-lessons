"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button, IconButton } from "./button";

export interface ToastOptions {
  message: string;
  action?: { label: string; onSelect: () => void };
}

const SHOW_MS = 8000;
const ToastContext = createContext<(toast: ToastOptions) => void>(() => {});

/** `const toast = useToast(); toast({ message: "Deleted.", action: { label: "Undo", onSelect } })` */
export const useToast = () => use(ToastContext);

/** One toast at a time. It stays while the pointer or focus is on it. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastOptions & { id: number }) | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef(0);

  const close = useCallback(() => setToast(null), []);
  const hold = () => clearTimeout(timer.current);
  const start = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(close, SHOW_MS);
  }, [close]);
  const show = useCallback((next: ToastOptions) => setToast({ ...next, id: Date.now() }), []);

  useEffect(() => {
    // Re-entering the top layer keeps it above a dialog that opened in the meantime.
    box.current?.hidePopover();
    if (!toast) return;
    box.current?.showPopover();
    start();
    return hold;
  }, [toast, start]);

  return (
    <ToastContext value={show}>
      {children}
      {/* Always in the page: a live region that appears with its text is often not read out. */}
      <span role="status" className="sr-only">
        {toast?.message}
      </span>
      <div
        ref={box}
        popover="manual"
        className="fixed [&:not(:popover-open)]:hidden inset-auto bottom-6 left-1/2 m-0 flex w-max max-w-[min(38rem,calc(100vw-2rem))] -translate-x-1/2 items-center gap-3 rounded-card border border-line bg-raised py-1.5 pr-1.5 pl-4 text-sm text-ink shadow-2xl shadow-black/50 transition-[opacity,translate] duration-200 starting:translate-y-2 starting:opacity-0"
        onPointerEnter={hold}
        onPointerLeave={start}
        onFocus={hold}
        onBlur={start}
      >
        {toast && (
          <>
            <span className="min-w-0 py-1.5 break-words">{toast.message}</span>
            {toast.action && (
              <Button
                variant="secondary"
                onClick={() => {
                  toast.action!.onSelect();
                  close();
                }}
              >
                {toast.action.label}
              </Button>
            )}
            <IconButton icon="close" label="Dismiss" onClick={close} />
          </>
        )}
      </div>
    </ToastContext>
  );
}
