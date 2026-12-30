"use client";

import { useEffect, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { ToastProvider } from "@/components/ui/toast";
import type { PieceProgress } from "@/lib/lesson";
import {
  getPiece,
  getProgress,
  getSettings,
  type PracticeSettings,
  touchPiece,
} from "@/lib/library/store";
import type { StoredPiece } from "@/lib/library/types";
import { PracticeScreen } from "./practice-screen";

type Loaded =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "failed"; message: string }
  | { status: "ready"; piece: StoredPiece; progress: PieceProgress; settings: PracticeSettings };

export function PracticePage({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });

  useEffect(() => {
    let current = true;
    Promise.all([getPiece(id), getProgress(id), getSettings()]).then(
      ([piece, progress, settings]) => {
        if (!current) return;
        setLoaded(piece ? { status: "ready", piece, progress, settings } : { status: "missing" });
        if (piece) void touchPiece(id).catch(() => {});
      },
      (error: unknown) => {
        if (current)
          setLoaded({
            status: "failed",
            message: error instanceof Error ? error.message : "This piece could not be opened.",
          });
      },
    );
    return () => {
      current = false;
    };
  }, [id]);

  if (loaded.status === "ready")
    return (
      <ToastProvider>
        <PracticeScreen
          key={loaded.piece.id}
          piece={loaded.piece}
          initialProgress={loaded.progress}
          initialSettings={loaded.settings}
        />
      </ToastProvider>
    );
  if (loaded.status === "loading")
    return <div className="grid h-dvh place-items-center text-soft">Opening your piece</div>;
  return (
    <main className="grid h-dvh place-items-center p-6">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold">
          {loaded.status === "missing" ? "This piece is not in your library" : "Could not open it"}
        </h1>
        <p className="mt-2 mb-6 text-soft">
          {loaded.status === "missing"
            ? "It may have been deleted, or added in a different browser."
            : loaded.message}
        </p>
        <ButtonLink href="/" variant="primary">
          Go to your pieces
        </ButtonLink>
      </div>
    </main>
  );
}
