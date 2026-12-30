"use client";

import type { ReactNode, Ref } from "react";
import { cardRecipe } from "#/shared/ui";
import type { FilesSummary } from "./files-jump";
import type { Upload } from "../../model/files/use-uploads";
import type { TransferEntry } from "../../model/transfer/tab-transfers";

/**
 * The files card under the text: the attached files (`attached`) and the files sent directly
 * (`direct`), side by side from `md`, one above the other below it, or the one alone across the
 * card; nothing with neither.
 */
export function FilesCard({
  ref,
  attached,
  direct,
}: {
  ref?: Ref<HTMLDivElement>;
  attached: ReactNode;
  direct: ReactNode;
}) {
  if (!attached && !direct) return null;
  const both = Boolean(attached) && Boolean(direct);
  return (
    <div
      ref={ref}
      className={cardRecipe({
        padding: "none",
        className: `grid ${both ? "divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0" : ""}`,
      })}
    >
      {attached}
      {direct}
    </div>
  );
}

/** The share of `parts` done, by their bytes; null with none, or none with any bytes to go. */
function shareDone(parts: readonly { done: number; total: number }[]): number | null {
  const total = parts.reduce((sum, part) => sum + part.total, 0);
  if (parts.length === 0) return null;
  return total > 0 ? parts.reduce((sum, part) => sum + part.done, 0) / total : 0;
}

/**
 * What the jump to the files card says (`FilesJump`): the files held, how far the uploads and
 * the transfers moving bytes are, and how many of either failed and still show.
 */
export function filesSummary(
  held: number,
  uploads: readonly Upload[],
  transfers: readonly TransferEntry[],
): FilesSummary {
  const going = uploads.filter((u) => u.state !== "failed");
  const moving = transfers.flatMap(({ state }) =>
    state.phase === "moving" ? [{ done: state.bytes, total: state.total }] : [],
  );
  return {
    attached: held,
    uploading: shareDone(going.map((u) => ({ done: u.loaded, total: u.size }))),
    moving: shareDone(moving),
    failed:
      uploads.filter((u) => u.state === "failed").length +
      transfers.filter((e) => e.state.phase === "ended").length,
  };
}
