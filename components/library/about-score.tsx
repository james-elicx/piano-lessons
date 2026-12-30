"use client";

import type { ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import type { BrowseItem } from "@/lib/library/browse";
import type { Account } from "@/lib/account/types";
import { CATALOGUE_SOURCES, pageOf } from "@/lib/library/catalogue";
import { LEVEL_NAMES } from "@/lib/lesson/level";
import { FavouriteButton } from "./favourite-button";
import { barCount, clock, genreName } from "./format";
import { canChange } from "./piece-menu";

const number = new Intl.NumberFormat("en");

const HOW_IT_WAS_MADE = {
  pdf: "Read from a PDF by software. If something sounds wrong, compare it with the original.",
  recording: "Made from flowkey’s recording. The fingering is this app’s own.",
  estimated:
    "The rhythm was worked out from flowkey’s sheet music and recording, so a few notes may be written at the wrong time. The fingering is this app’s own.",
};

const LICENCES = {
  cc0: "CC0",
  "public-domain": "Public domain",
  "manual-check": "Needs manual check",
};

/** Where a score from the catalogue is from, and whether it is free to publish. */
export function AboutScore({
  item,
  account,
  onOpen,
  onFavourite,
  onClose,
}: {
  item: BrowseItem | null;
  account: Account | null;
  onOpen: (item: BrowseItem) => void;
  onFavourite: (item: BrowseItem) => void;
  onClose: () => void;
}) {
  const score = item?.catalogue;
  const page = score && pageOf(score);
  const shared = score?.source === "pdmx" ? score : null;
  return (
    <Dialog open={Boolean(score)} onClose={onClose} title={item?.title ?? ""}>
      {item && score && (
        <>
          {(shared?.conflict || score.check || score.licence === "manual-check") && (
            <div className="mb-4 flex gap-3 rounded-control bg-raised p-3">
              <Icon name="warning" size={20} className="shrink-0 text-drift" />
              <div className="space-y-1.5">
                {score.licence === "manual-check" && (
                  <p>
                    The licence needs a manual check.{" "}
                    {score.source === "flowkey"
                      ? "This is flowkey’s own arrangement, from a service people pay for."
                      : "This site gives its scores away, but that may not allow another app to publish them."}
                  </p>
                )}
                {shared?.conflict && (
                  <p>
                    The licence on MuseScore is not the one inside the file. Check which applies.
                  </p>
                )}
                {score.check && (
                  <p>
                    The composer is modern or not known for sure. The music may be protected,
                    whatever the licence below says.
                  </p>
                )}
              </div>
            </div>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
            {score.composer && <Fact label="Composer">{score.composer}</Fact>}
            {shared ? (
              <>
                <Fact label="Shared by">
                  {shared.arranger}, {shared.year}
                </Fact>
                <Fact label="Views">{number.format(shared.views)}</Fact>
                <Fact label="Favourites">{number.format(shared.favourites)}</Fact>
                <Fact label="Rating">
                  {shared.ratings
                    ? `${shared.rating.toFixed(1)} of 5, ${number.format(shared.ratings)} ${shared.ratings === 1 ? "vote" : "votes"}`
                    : "No votes"}
                </Fact>
              </>
            ) : (
              score.arranger && <Fact label="Arranged by">{score.arranger}</Fact>
            )}
            {score.source !== "upload" && (
              <Fact label="Source">{CATALOGUE_SOURCES[score.source]}</Fact>
            )}
            <Fact label="Difficulty">{LEVEL_NAMES[score.level - 1]}</Fact>
            {score.hand && (
              <Fact label="Hands">
                {score.hand === "right" ? "Right hand only" : "Left hand only"}
              </Fact>
            )}
            <Fact label="Length">
              {barCount(score.bars)}, {clock(score.seconds)}
            </Fact>
            {score.genres.length > 0 && (
              <Fact label="Genre">{score.genres.map(genreName).join(", ")}</Fact>
            )}
            {score.licence && <Fact label="Licence">{LICENCES[score.licence]}</Fact>}
            {canChange(item, account) && (
              <Fact label="Who can see it">{score.public ? "Everyone" : "Only you"}</Fact>
            )}
          </dl>
          {score.source !== "upload" && (
            <p className="mt-4 text-[13px] text-soft">
              {shared ? (
                <>
                  From{" "}
                  <a
                    href="https://zenodo.org/records/15571083"
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2 hover:text-ink"
                  >
                    PDMX
                  </a>
                  , CC BY 4.0. Views, favourites and votes are from when it was collected.
                </>
              ) : (
                HOW_IT_WAS_MADE[
                  score.source !== "flowkey" ? "pdf" : score.estimated ? "estimated" : "recording"
                ]
              )}
            </p>
          )}
          <DialogActions>
            <div className="-ml-2 mr-auto">
              <FavouriteButton item={item} onToggle={() => onFavourite(item)} />
            </div>
            {page && (
              <ButtonLink href={page} target="_blank" rel="noreferrer">
                {shared ? "Open on MuseScore" : "Open original"}
              </ButtonLink>
            )}
            <Button variant="primary" onClick={() => onOpen(item)}>
              {item.entry ? "Open lesson" : "Start learning"}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-soft">{label}</dt>
      <dd className="min-w-0 break-words tabular-nums">{children}</dd>
    </>
  );
}
