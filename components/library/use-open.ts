"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { currentAccount } from "@/lib/account/current";
import { addFile } from "@/lib/library/add-file";
import type { BrowseItem } from "@/lib/library/browse";
import { fetchFile, publicFileOf } from "@/lib/library/read-item";

/** Goes to a lesson, putting the piece in the library first. One already there keeps its progress. */
export function useOpenItem() {
  const router = useRouter();
  const toast = useToast();
  const [opening, setOpening] = useState<string | null>(null);
  const busy = useRef(false);

  const open = async (item: BrowseItem) => {
    const { key, title, composer, entry, starter, catalogue } = item;
    if (entry) {
      router.push(`/practice/${entry.id}`);
      return;
    }
    if (currentAccount()) {
      // On the server the piece has the id of its score, and is added when the lesson opens.
      setOpening(key);
      router.push(`/practice/${starter?.id ?? catalogue?.id}`);
      return;
    }
    const fileName = publicFileOf(item);
    if (busy.current || !fileName) return;
    busy.current = true;
    setOpening(key);
    // Let "Opening" paint before reading the score keeps the page busy.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const outcome = await addFile(
      { name: fileName.replace(/^.*\//, ""), arrayBuffer: () => fetchFile(fileName) },
      { kind: catalogue ? "score" : "starter", fileName },
      undefined,
      // Scores from MuseScore often carry no title, or a garbled one.
      catalogue && { title, composer },
    );
    busy.current = false;
    if (outcome.ok) {
      router.push(`/practice/${outcome.entry.id}`);
      return;
    }
    setOpening(null);
    toast({ message: `${title} did not open. ${outcome.hint ?? outcome.message}` });
  };
  return { opening, open };
}
