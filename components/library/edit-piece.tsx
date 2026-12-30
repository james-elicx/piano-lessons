"use client";

import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Segmented, TextField } from "@/components/ui/controls";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import type { Account } from "@/lib/account/types";
import type { BrowseItem } from "@/lib/library/browse";
import { GENRES, linkOf, siteOf, type UploadedPiece } from "@/lib/library/catalogue";
import { editScore } from "@/lib/library/remote";
import { renamePiece } from "@/lib/library/store";
import { type Level, LEVEL_NAMES } from "@/lib/lesson/level";
import { genreName } from "./format";

/** Somebody's own file says little about itself, so all of it can be filled in. Of others only the names. */
export const uploadOf = ({ catalogue }: BrowseItem, account: Account | null) =>
  account && catalogue?.source === "upload" ? catalogue : null;

export function EditPiece({
  item,
  account,
  open,
  onClose,
  onError,
}: {
  item: BrowseItem;
  account: Account | null;
  open: boolean;
  onClose: () => void;
  onError: (error: unknown) => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={uploadOf(item, account) ? "Edit details" : "Rename piece"}
    >
      <EditForm item={item} account={account} onClose={onClose} onError={onError} />
    </Dialog>
  );
}

/** Starts from what is known each time the window opens. */
function EditForm({
  item,
  account,
  onClose,
  onError,
}: Omit<Parameters<typeof EditPiece>[0], "open">) {
  const { catalogue, entry } = item;
  const upload = uploadOf(item, account);
  const [names, setNames] = useState({ title: item.title, composer: item.composer });
  const [details, setDetails] = useState(() => detailsOf(upload));
  const [saving, setSaving] = useState(false);
  const [wrongLink, setWrongLink] = useState(false);

  const save = async () => {
    const page = linkOf(details.page);
    const wrong = details.page.trim() !== "" && !page;
    setWrongLink(wrong);
    if (wrong) return;
    setSaving(true);
    try {
      if (upload) await editScore(upload.id, { ...names, ...details, page });
      else await renamePiece(catalogue && account ? catalogue.id : entry!.id, names);
      onClose();
    } catch (error) {
      setSaving(false);
      onError(error);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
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
        {upload && <Details of={details} wrongLink={wrongLink} onChange={setDetails} />}
      </div>
      <DialogActions>
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={saving}>
          Save
        </Button>
      </DialogActions>
    </form>
  );
}

const detailsOf = (upload: UploadedPiece | null) => ({
  arranger: upload?.arranger ?? "",
  level: upload?.level ?? (1 as Level),
  genres: upload?.genres ?? [],
  page: upload?.page ?? "",
});
type UploadDetails = ReturnType<typeof detailsOf>;

const LEVELS = LEVEL_NAMES.map((label, i) => ({ value: String(i + 1), label }));

function Details({
  of: details,
  wrongLink,
  onChange,
}: {
  of: UploadDetails;
  wrongLink: boolean;
  onChange: (details: UploadDetails) => void;
}) {
  const { arranger, level, genres, page } = details;
  const link = linkOf(page);
  return (
    <>
      <TextField
        label="Arranged by"
        value={arranger}
        onChange={(event) => onChange({ ...details, arranger: event.target.value })}
      />
      <Labelled label="Difficulty">
        <Segmented
          label="Difficulty"
          value={String(level)}
          options={LEVELS}
          onChange={(value) => onChange({ ...details, level: Number(value) as Level })}
          className="w-full *:px-1.5!"
        />
      </Labelled>
      <Labelled label="Genre">
        <div role="group" aria-label="Genre" className="flex flex-wrap gap-1.5">
          {/* Those it has already, even when they are not among the usual ones. */}
          {[...new Set([...GENRES, ...genres])].map((genre) => {
            const on = genres.includes(genre);
            return (
              <button
                key={genre}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange({
                    ...details,
                    genres: on ? genres.filter((other) => other !== genre) : [...genres, genre],
                  })
                }
                className="h-7 rounded-full border border-line px-2.5 text-[13px] text-soft hover:border-faint hover:text-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:font-medium aria-pressed:text-room pointer-coarse:h-10 pointer-coarse:px-3.5"
              >
                {genreName(genre)}
              </button>
            );
          })}
        </div>
      </Labelled>
      <div>
        <TextField
          label="Link to where it is from"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="musescore.com/user/…/scores/…"
          value={page}
          onChange={(event) => onChange({ ...details, page: event.target.value })}
        />
        {wrongLink && !link && page.trim() ? (
          <p role="alert" className="mt-1.5 text-[13px] text-wrong">
            This is not an address of a web page.
          </p>
        ) : (
          <p className="mt-1.5 text-[13px] text-soft">
            {link
              ? `Its source is shown as ${siteOf(link)}.`
              : "The site is then shown as its source."}
          </p>
        )}
      </div>
    </>
  );
}

const Labelled = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <p className="mb-1.5 font-medium">{label}</p>
    {children}
  </div>
);
