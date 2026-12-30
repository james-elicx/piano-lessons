"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { SheetSkeleton } from "@/components/sheet/sheet-skeleton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import type { BrowseItem } from "@/lib/library/browse";
import { readItem, type Playable } from "@/lib/library/read-item";
import { FavouriteButton } from "./favourite-button";
import { shortName } from "./format";

/** The engine and the sheet are only loaded for someone who listens. */
const PreviewPlayer = dynamic(() => import("./preview-player"), { ssr: false, loading: Paper });

/** Hear and see a piece before choosing it. It does not go into the library. */
export function PreviewDialog({
  item,
  onOpen,
  onFavourite,
  onClose,
}: {
  item: BrowseItem | null;
  onOpen: (item: BrowseItem) => void;
  onFavourite: (item: BrowseItem) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(item)} onClose={onClose} title={item?.title ?? ""} wide>
      {item && (
        <>
          {item.composer && <p className="-mt-3 mb-4 text-soft">{shortName(item.composer)}</p>}
          <Preview key={item.key} item={item} />
          <DialogActions>
            <div className="-ml-2 mr-auto">
              <FavouriteButton item={item} onToggle={() => onFavourite(item)} />
            </div>
            <Button variant="primary" onClick={() => onOpen(item)}>
              {item.entry ? "Open lesson" : "Start learning"}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}

function Preview({ item }: { item: BrowseItem }) {
  const [piece, setPiece] = useState<Playable | "failed" | null>(null);

  useEffect(() => {
    let current = true;
    readItem(item).then(
      (read) => current && setPiece(read),
      (error: unknown) => {
        console.error("Preview failed", error);
        if (current) setPiece("failed");
      },
    );
    return () => {
      current = false;
    };
    // The window is keyed by piece, so a favourite marked meanwhile must not start it over.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (piece === "failed")
    return (
      <p role="alert" className="py-10 text-center text-soft">
        This piece could not be played. Close this window and try again.
      </p>
    );
  return piece ? <PreviewPlayer piece={piece} /> : <Paper />;
}

/** As large as the player, so nothing moves when it arrives. */
function Paper() {
  return (
    <>
      <div className="relative h-[min(20rem,45dvh)] overflow-hidden rounded-control bg-paper text-paper-ink">
        <SheetSkeleton />
      </div>
      <div className="mt-3 h-9 pointer-coarse:h-11" />
    </>
  );
}
