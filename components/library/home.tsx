"use client";

import { useCallback, useEffect, useState } from "react";
import { AccountButton } from "@/components/account/account-button";
import { MovePanel } from "@/components/account/move-panel";
import { SignInDialog } from "@/components/account/sign-in-dialog";
import { MidiButton } from "@/components/midi/midi-button";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ToastProvider } from "@/components/ui/toast";
import type { Account } from "@/lib/account/types";
import { type FirstView, rememberGuest } from "@/lib/library/first-view";
import { entriesOf } from "@/lib/library/remote";
import { getFavourites, getReading, type LibraryEntry, listPieces } from "@/lib/library/store";
import { knownNotes, readReading } from "@/lib/reading/progress";
import { AddMusicDialog, DropHint, usePageDrop } from "./add-music";
import { ReadingPanel } from "./reading-panel";
import { Shelf } from "./shelf";
import { useCameWithPage } from "./use-first-view";
import { useLibrary } from "./use-library";
import { useUploads } from "./use-uploads";

interface Props {
  account: Account | null;
  /** Null when the server could not get it. */
  first: FirstView | null;
}

export function Home(props: Props) {
  return (
    <ToastProvider>
      <Library {...props} />
    </ToastProvider>
  );
}

const NONE: LibraryEntry[] = [];

const FOR_UPLOADS = "Sheet music you add is kept in your account, where only you can see it.";

/** True once the browser has said what a guest did here before. */
function useGuestRead(account: Account | null): boolean {
  const [read, setRead] = useState(false);
  useEffect(() => {
    if (account) return;
    void Promise.all([listPieces(), getFavourites(), getReading()])
      .then(([pieces, favourites, reading]) =>
        rememberGuest(pieces.length + favourites.length + knownNotes(reading).length > 0),
      )
      // The library itself says when storage does not work.
      .catch(() => {})
      .finally(() => setRead(true));
  }, [account]);
  return read;
}

function Library({ account, first }: Props) {
  const cameWithPage = useCameWithPage();
  // What someone did themselves can have changed since the server was asked, unless this is new.
  const [mine] = useState(() => {
    if (!cameWithPage || !first?.mine) return null;
    const { pieces, favourites, reading } = first.mine;
    return { pieces: entriesOf(pieces), favourites, reading: readReading(reading) };
  });
  const { library, reload } = useLibrary(mine?.pieces ?? null);
  const guestRead = useGuestRead(account);
  const { uploads, addFiles, stop, clear } = useUploads();
  const [adding, setAdding] = useState(false);
  /** Null when closed, else what it is needed for. */
  const [signingIn, setSigningIn] = useState<{ reason?: string } | null>(null);
  const [chosen, setChosen] = useState<File[]>([]);

  const add = useCallback(() => {
    if (account) setAdding(true);
    else setSigningIn({ reason: FOR_UPLOADS });
  }, [account]);
  const receive = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      add();
      if (account?.admin) setChosen(files);
      else if (account) addFiles(files, "me");
    },
    [add, addFiles, account],
  );
  const dragging = usePageDrop(receive);

  const pieces = library.status === "ready" ? library.pieces : NONE;

  return (
    <div className="mx-auto min-h-dvh max-w-[88rem] px-5 pb-24 max-[400px]:px-4 sm:px-8 lg:px-12">
      <header className="flex h-16 items-center justify-between gap-3 max-sm:gap-2">
        <h1 className="text-lg font-semibold tracking-tight whitespace-nowrap">Piano Lessons</h1>
        <div className="flex min-w-0 items-center gap-2 max-sm:gap-1.5">
          <Button
            variant="primary"
            aria-label="Add sheet music"
            aria-haspopup="dialog"
            onClick={add}
            className="max-sm:w-9 max-sm:px-0 max-sm:pointer-coarse:w-11"
          >
            <Icon name="plus" size={18} className="sm:-ml-1" />
            <span className="max-sm:hidden tabular-nums">
              {uploads.running
                ? `Uploading ${uploads.done.toLocaleString("en")} of ${uploads.total.toLocaleString("en")}`
                : "Add sheet music"}
            </span>
          </Button>
          <MidiButton />
          <AccountButton account={account} onSignIn={() => setSigningIn({})} />
        </div>
      </header>
      {dragging && !adding && <DropHint />}
      <AddMusicDialog
        open={adding}
        uploads={uploads}
        chosen={chosen}
        admin={Boolean(account?.admin)}
        dragging={dragging}
        onFiles={receive}
        onUpload={(audience) => {
          addFiles(chosen, audience);
          setChosen([]);
        }}
        onStop={stop}
        onClose={() => {
          setAdding(false);
          setChosen([]);
          clear();
        }}
      />
      <SignInDialog
        open={signingIn !== null}
        reason={signingIn?.reason}
        onClose={() => setSigningIn(null)}
      />

      {(cameWithPage || library.status !== "loading") && (
        <main id="library" tabIndex={-1} className="mt-4 flex flex-col gap-10 outline-none!">
          {library.status === "failed" && (
            <div role="alert" className="rounded-card border border-line bg-panel p-6">
              <h2 className="text-2xl font-semibold tracking-tight">
                Your pieces could not be loaded
              </h2>
              <p className="mt-2 max-w-prose text-soft">{library.message}</p>
              <Button className="mt-5" onClick={reload}>
                Try again
              </Button>
            </div>
          )}
          {account && <MovePanel account={account} />}
          <ReadingPanel given={mine?.reading ?? null} />
          <Shelf
            entries={pieces}
            account={account}
            start={first}
            favourites={mine?.favourites ?? null}
            ready={library.status !== "loading" && (account !== null || guestRead)}
          />
        </main>
      )}
    </div>
  );
}
