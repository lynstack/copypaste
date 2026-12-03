import { ApiError, type ApiFailure } from "@copypaste/client/api";
import type { RefusalCode } from "@copypaste/core/refusals";
import { MESSAGES, ShownError, type Message } from "#/shared/i18n";

// Every refusal code has words in the source catalog, so in every language.
MESSAGES.en.api.refusals satisfies Record<RefusalCode, string>;

/** What to tell a person about each way a call of the API can fail. */
const API_FAILURE_WORDS: Record<ApiFailure, (err: ApiError) => Message> = {
  offline: () => (m) => m.api.offline,
  timedOut: () => (m) => m.api.timedOut,
  refused: ({ code, status }) => {
    if (code) return (m) => m.api.refusals[code];
    return status >= 500 ? (m) => m.api.serverError : (m) => m.api.failed(status);
  },
  unreadable: () => (m) => m.api.unreadable,
  // Storage responds 403 to an expired link or to a file whose size changed after it was picked.
  storage: ({ status }) =>
    status === 403 ? (m) => m.api.uploadLinkExpired : (m) => m.api.storageRefused(status),
};

/**
 * The words to show for a failure: its own when it has some, the page's words for a failed call
 * of the API (by its code, else its status), else generic ones.
 */
export function errorMessage(err: unknown): Message {
  if (err instanceof ShownError) return err.words;
  if (err instanceof ApiError) return API_FAILURE_WORDS[err.failure](err);
  return (m) => m.common.somethingWrong;
}
