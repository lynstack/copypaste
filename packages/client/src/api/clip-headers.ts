import {
  CLIP_CREATED_AT_HEADER,
  type ClipRef,
  IDEMPOTENCY_KEY_HEADER,
} from "@copypaste/protocol/api";
import type { IdempotencyKey } from "../outbox/outbox.ts";

/** The `Idempotency-Key` a change is sent under, the same for every copy (`sendUntilAnswered`). */
export type Named = { idempotencyKey: IdempotencyKey };

/**
 * Names the clip a change is asked for on by its `createdAt`, so one made again under the name
 * since is refused ("replaced").
 */
export const onClip = ({ createdAt }: ClipRef): HeadersInit => ({
  [CLIP_CREATED_AT_HEADER]: createdAt,
});

/** The headers naming a change to `clip` sent under a key (`Named`). */
export const naming = (clip: ClipRef, { idempotencyKey }: Named): HeadersInit => ({
  ...onClip(clip),
  [IDEMPOTENCY_KEY_HEADER]: idempotencyKey,
});
