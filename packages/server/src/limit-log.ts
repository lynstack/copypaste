import type { RefusalCode } from "@copypaste/core/refusals";
import type { RequestContext } from "./log-events.ts";
import type { ServerDeps } from "./server-deps.ts";

/**
 * The refusals of a limit that holds a whole address or the whole site, which its operator hears
 * of in the log: people meet them, and they come of abuse or of a limit set too low.
 */
const LOGGED_REFUSALS: ReadonlySet<RefusalCode> = new Set<RefusalCode>([
  "siteFull",
  "storageFull",
  "addressBudgetSpent",
  "addressReadsSpent",
  "siteReadsSpent",
]);

/** How often each line here is written at most, by one server: a flood floods no log. */
export const LIMIT_LOG_EVERY_MS = 60_000;

/** When `deps`' server last wrote each line, and how many it has held back since. */
const written = new WeakMap<ServerDeps, Map<string, { at: number; heldBack: number }>>();

/**
 * Counts one more `line`, and says whether to write it: the number it stands for, itself and those
 * held back since the last one written, or null while that one is less than `LIMIT_LOG_EVERY_MS`
 * old, which holds this one back.
 */
function countToWrite(deps: ServerDeps, line: string): number | null {
  const lines = written.get(deps) ?? new Map<string, { at: number; heldBack: number }>();
  written.set(deps, lines);
  const last = lines.get(line);
  const now = Date.now();
  if (last && now - last.at < LIMIT_LOG_EVERY_MS) {
    last.heldBack += 1;
    return null;
  }
  lines.set(line, { at: now, heldBack: 0 });
  return 1 + (last?.heldBack ?? 0);
}

/**
 * Logs `request`'s refusal as `code` (`limit_refused`) when it is one of `LOGGED_REFUSALS`, each
 * code at most once in `LIMIT_LOG_EVERY_MS`.
 */
export function logRefusedAtLimit(
  deps: ServerDeps,
  code: RefusalCode | undefined,
  request: RequestContext,
): void {
  if (code === undefined || !LOGGED_REFUSALS.has(code)) return;
  const refusedRequests = countToWrite(deps, code);
  if (refusedRequests !== null) deps.log("limit_refused", { request, code, refusedRequests });
}

/**
 * Logs that a request's `header`, which the host names for its clients' addresses, held none
 * (`client_address_unknown`), at most once in `LIMIT_LOG_EVERY_MS`.
 */
export function logUnknownAddress(deps: ServerDeps, header: string): void {
  if (countToWrite(deps, "client_address_unknown") !== null) {
    deps.log("client_address_unknown", { header });
  }
}
