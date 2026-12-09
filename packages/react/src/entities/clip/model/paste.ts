import { takesFiles, type SiteLimits } from "@copypaste/core/limits";
import { nameScreenshot } from "#/shared/lib";
import { pasteOverflowsSite } from "./site-text";

/**
 * What a paste into a clip's text is taken as: `files` to attach, each screenshot given a name
 * of its own (`nameScreenshot`); `file`, text that would take the text over the site's
 * `maxTextBytes`, to attach as a file instead, on a site that takes files (`takesFiles`); or
 * `text`, which the field inserts as it is.
 */
export type PastedAs =
  | { as: "files"; files: File[] }
  | { as: "file"; pasted: string; maxTextBytes: number }
  | { as: "text" };

/**
 * What pasting `clipboard` over `selection` of `text` is taken as (`PastedAs`), under the site's
 * `limits` as the tab's record holds them.
 */
export function pastedAs(
  clipboard: Pick<DataTransfer, "files" | "getData">,
  { text, selection }: { text: string; selection: readonly [number, number] },
  limits: SiteLimits | null,
): PastedAs {
  const files = Array.from(clipboard.files);
  if (files.length > 0) return { as: "files", files: files.map(nameScreenshot) };
  const pasted = clipboard.getData("text/plain");
  if (limits && pasted && takesFiles(limits) && pasteOverflowsSite(text, selection, pasted, limits))
    return { as: "file", pasted, maxTextBytes: limits.maxTextBytes };
  return { as: "text" };
}
