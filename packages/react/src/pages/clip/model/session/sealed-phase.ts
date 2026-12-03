import type { ClipSealed } from "#/shared/api";
import type { Phase } from "./clip-state.types";

/** The phase showing the sealed clip `clip`, offered for its reveal. */
export const sealedPhase = (clip: ClipSealed): Phase => ({ kind: "sealed", clip });
