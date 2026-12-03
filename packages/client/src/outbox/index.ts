// Writes retried unchanged until the server responds to them for good.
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
