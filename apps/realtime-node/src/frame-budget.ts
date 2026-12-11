import { FRAME_BUDGET } from "@copypaste/protocol/wire";

/** What one connection may still send of `FRAME_BUDGET`. */
export type FrameBudget = {
  /** Takes a frame of `bytes` from the budget; false, taking nothing, when it has no room. */
  take: (bytes: number) => boolean;
};

/**
 * A new connection's budget: full, and filled again as time passes on `now` (ms). A clock that
 * goes back fills nothing.
 */
export function createFrameBudget(now: () => number = Date.now): FrameBudget {
  let frames: number = FRAME_BUDGET.frames.burst;
  let bytes: number = FRAME_BUDGET.bytes.burst;
  let filledAt = now();
  return {
    take(size) {
      const at = now();
      const seconds = Math.max(0, at - filledAt) / 1000;
      filledAt = at;
      frames = Math.min(
        FRAME_BUDGET.frames.burst,
        frames + seconds * FRAME_BUDGET.frames.perSecond,
      );
      bytes = Math.min(FRAME_BUDGET.bytes.burst, bytes + seconds * FRAME_BUDGET.bytes.perSecond);
      if (frames < 1 || bytes < size) return false;
      frames -= 1;
      bytes -= size;
      return true;
    },
  };
}
