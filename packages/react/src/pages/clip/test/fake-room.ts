import type { RefusalCode, SaveClipBody } from "#/shared/api";
import { world } from "./fake-world";

/** The characters of a save's text and state, or of the clip's: near enough to its bytes here. */
const stored = (text: { content?: string; state?: string | null }) =>
  (text.content ?? "").length + (text.state ?? "").length;

/**
 * Why the server has no room for a save of the whole `body`, which `creates` the clip or writes
 * over the one `world` holds; null when it has.
 */
export function roomRefusal(body: SaveClipBody, creates: boolean): RefusalCode | null {
  if (creates) {
    // Like `create_clip`: no clip in a database as large as it may get, nor past its address's
    // day, which any new clip is.
    if (world.siteDatabaseFull) return "siteFull";
    return world.addressSpent ? "addressBudgetSpent" : null;
  }
  // Like `update_clip_at_version`, whose `clip_change_growth` counts what a save writes over the
  // stored text (here the folded updates left out), and `clip_change_written` all it writes.
  const grows =
    world.clip !== null && body.content !== undefined && stored(body) > stored(world.clip);
  const spends = (grows && world.addressSpent) || (stored(body) > 0 && world.addressRewroteItsDay);
  return spends ? "addressBudgetSpent" : null;
}
