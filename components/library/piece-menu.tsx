"use client";

import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { TextField } from "@/components/ui/controls";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { Menu, type MenuItem } from "@/components/ui/popover";
import { useToast } from "@/components/ui/toast";
import type { Account } from "@/lib/account/types";
import { send } from "@/lib/library/api";
import type { BrowseItem } from "@/lib/library/browse";
import { libraryChanges, scoreChanges } from "@/lib/library/changes";
import { deletePiece, renamePiece } from "@/lib/library/store";

/** Whether the score itself is this user's to change: their own upload, or for an admin a public one. */
export const canChange = ({ catalogue }: BrowseItem, account: Account | null) =>
  Boolean(account && catalogue && (!catalogue.public || account.admin));

/** Everything that can be done with a piece besides opening it. */
export function PieceMenu({
  item,
  account,
  onAbout,
  className = "",
}: {
  item: BrowseItem;
  account: Account | null;
  onAbout?: () => void;
  className?: string;
}) {
  const { title, composer, entry, catalogue } = item;
  const toast = useToast();
  const [shown, setShown] = useState<"rename" | "delete" | null>(null);
  const [names, setNames] = useState({ title: "", composer: "" });
  const close = () => setShown(null);
  /** The piece itself is not theirs to delete, so it stays for the next time. */
  const stays = Boolean(account || item.starter || catalogue);

  const report = (error: unknown) => toast({ message: (error as Error).message });
  // The piece and its button are gone, so give keyboard users a place to carry on from.
  const leave = () => document.getElementById("library")?.focus({ preventScroll: true });

  /** Music a guest added goes, of anything else only what they did with it. */
  const forget = async (message: string) => {
    try {
      const undo = await deletePiece(entry!.id);
      if (!undo) return;
      leave();
      toast({ message, action: { label: "Undo", onSelect: () => void undo().catch(report) } });
    } catch (error) {
      report(error);
    }
  };

  const publish = async (on: boolean) => {
    try {
      await send("PATCH", `/api/scores/${catalogue!.id}`, { public: on });
      scoreChanges.report();
      toast({
        message: on ? `Everyone can see ${title} now` : `Only you can see ${title} now`,
        action: { label: "Undo", onSelect: () => void publish(!on) },
      });
    } catch (error) {
      report(error);
    }
  };

  const deleteScore = async () => {
    try {
      await send("DELETE", `/api/scores/${catalogue!.id}`);
      close();
      leave();
      scoreChanges.report();
      libraryChanges.report();
      toast({ message: `Deleted ${title}` });
    } catch (error) {
      report(error);
    }
  };

  const rename: MenuItem = {
    label: "Rename",
    icon: "pencil",
    onSelect: () => {
      setNames({ title, composer });
      setShown("rename");
    },
  };
  const items: MenuItem[] = [
    ...(onAbout ? [{ label: "About", icon: "info" as const, onSelect: onAbout }] : []),
    ...(!account && entry ? [rename] : []),
    ...(canChange(item, account) ? [rename] : []),
    ...(account?.admin && catalogue
      ? [
          {
            label: catalogue.public ? "Make private" : "Make public",
            icon: catalogue.public ? ("lock" as const) : ("people" as const),
            onSelect: () => void publish(!catalogue.public),
          },
        ]
      : []),
    ...(entry
      ? [
          stays
            ? {
                label: "Clear progress",
                icon: "restart" as const,
                onSelect: () => void forget(`Cleared your progress in ${title}`),
              }
            : {
                label: "Delete",
                icon: "trash" as const,
                onSelect: () => void forget(`Deleted ${title}`),
              },
        ]
      : []),
    ...(canChange(item, account)
      ? [{ label: "Delete", icon: "trash" as const, onSelect: () => setShown("delete") }]
      : []),
  ];

  if (!items.length) return null;
  return (
    <>
      <Menu
        label={`Actions for ${title}`}
        trigger={(props) => (
          <IconButton
            {...props}
            icon="more"
            label={`More actions for ${title}`}
            size="small"
            className={className}
          />
        )}
        items={items}
      />
      <Dialog open={shown === "rename"} onClose={close} title="Rename piece">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            renamePiece(catalogue && account ? catalogue.id : entry!.id, names).then(close, report);
          }}
        >
          <div className="space-y-4">
            <TextField
              label="Title"
              required
              value={names.title}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setNames({ ...names, title: event.target.value })}
            />
            <TextField
              label="Composer"
              value={names.composer}
              onChange={(event) => setNames({ ...names, composer: event.target.value })}
            />
          </div>
          <DialogActions>
            <Button variant="quiet" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save
            </Button>
          </DialogActions>
        </form>
      </Dialog>
      <Dialog open={shown === "delete"} onClose={close} title={`Delete ${title}?`}>
        <p>
          {catalogue?.public
            ? "The score goes for everyone, with the progress people made in it. This cannot be undone."
            : "The score and your progress in it go for good. This cannot be undone."}
        </p>
        <DialogActions>
          <Button variant="quiet" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void deleteScore()}>
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
