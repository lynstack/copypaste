import type { ClipSealed } from "#/shared/api";
import type { Phase } from "./clip-state.types";

/**
 * The phase showing the sealed clip `clip`, `keyAtHand` when this device keeps, this tab holds or
 * the page's link makes its key (`KeyMemory.keyAtHandFor`).
 */
export const sealedPhase = (clip: ClipSealed, keyAtHand: boolean): Phase => ({
  kind: "sealed",
  clip,
  keyAtHand,
});
