"use client";

import { useEffect, useState } from "react";
import { drawCover } from "@/components/sheet/draw-cover";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { Account } from "@/lib/account/types";

const KEPT_APART = "piano-lessons-kept-apart";

/** Offers to take along what was done in this browser before signing in. */
export function MovePanel({ account }: { account: Account }) {
  const toast = useToast();
  const [waiting, setWaiting] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (localStorage.getItem(KEPT_APART) === account.id) return;
    void import("@/lib/library/move")
      .then(({ waitingHere }) => waitingHere())
      // Without storage there is nothing to take along.
      .then(setWaiting, () => {});
  }, [account.id]);

  if (!waiting) return null;

  const move = async () => {
    setBusy(true);
    const { moveToAccount, waitingHere } = await import("@/lib/library/move");
    try {
      await moveToAccount(drawCover);
      toast({ message: "Your pieces and progress are in your account now" });
    } catch (error) {
      toast({ message: (error as Error).message });
    }
    setWaiting(await waitingHere().catch(() => 0));
    setBusy(false);
  };

  return (
    <section
      aria-label="Pieces in this browser"
      className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-card bg-panel p-5"
    >
      <p className="min-w-0 flex-1 basis-64">
        This browser has {waiting === 1 ? "a piece" : `${waiting} pieces`} from before you signed
        in.
      </p>
      <div className="flex gap-2">
        <Button
          variant="quiet"
          disabled={busy}
          onClick={() => {
            localStorage.setItem(KEPT_APART, account.id);
            setWaiting(0);
          }}
        >
          Leave {waiting === 1 ? "it" : "them"} here
        </Button>
        <Button variant="primary" disabled={busy} onClick={() => void move()}>
          {busy ? "Adding…" : "Add to my account"}
        </Button>
      </div>
    </section>
  );
}
