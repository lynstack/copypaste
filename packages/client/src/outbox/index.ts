// Writes sent again, the same, until the server answers them for good.
export {
  longestResendWait,
  Outbox,
  type OutboxEntry,
  RESEND_BASE_MS,
  RESEND_FOR_MS,
  RESEND_MAX_MS,
  sendUntilAnswered,
  type IdempotencyKey,
  type Resending,
} from "./outbox.ts";
