import { ApiError } from "@copypaste/client/api";
import { describe, expect, it } from "vitest";
import { MESSAGES, say, ShownError, verbatim } from "#/shared/i18n";
import { errorMessage } from "./error-message";

describe("errorMessage", () => {
  it("shows a failure's own words, and generic ones for anything else", () => {
    expect(say(errorMessage(new ShownError(verbatim("Couldn't save."))), "en")).toBe(
      "Couldn't save.",
    );
    expect(say(errorMessage(new Error("TypeError: x is undefined")), "en")).toBe(
      "Something went wrong",
    );
    expect(say(errorMessage("boom"), "vi")).toBe("Đã xảy ra lỗi");
  });

  it("words a refusal from its code in the page's language, not from the server's English", () => {
    const err = new ApiError(404, "refused", { code: "notFound" });
    expect(say(errorMessage(err), "vi")).toBe(MESSAGES.vi.api.refusals.notFound);
  });

  it.each([
    ["a server error", new ApiError(500, "refused"), MESSAGES.en.api.serverError],
    ["a refusal without a code", new ApiError(400, "refused"), MESSAGES.en.api.failed(400)],
    ["no answer", new ApiError(0, "offline"), MESSAGES.en.api.offline],
    ["no answer in time", new ApiError(408, "timedOut"), MESSAGES.en.api.timedOut],
    ["an answer it can't read", new ApiError(200, "unreadable"), MESSAGES.en.api.unreadable],
    ["an expired upload link", new ApiError(403, "storage"), MESSAGES.en.api.uploadLinkExpired],
    ["storage's error", new ApiError(500, "storage"), MESSAGES.en.api.storageRefused(500)],
  ])("words %s", (_, err, words) => {
    expect(say(errorMessage(err), "en")).toBe(words);
  });
});
