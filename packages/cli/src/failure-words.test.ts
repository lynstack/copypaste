import { ApiError } from "@copypaste/client/api";
import { REFUSAL_CODES } from "@copypaste/core/refusals";
import { describe, expect, it } from "vitest";
import {
  apiFailureWords,
  NO_ANSWER_TRYING_AGAIN,
  REFUSAL_WORDS,
  tryingAgain,
} from "./failure-words.ts";

describe("REFUSAL_WORDS", () => {
  it("words every refusal as a sentence of its own", () => {
    for (const code of REFUSAL_CODES) expect(REFUSAL_WORDS[code]).toMatch(/^[A-Z].*[.]$/);
  });
});

describe("apiFailureWords", () => {
  it.each([
    [new ApiError(0, "offline"), "Couldn't reach the site. Check the connection, then try again."],
    [new ApiError(408, "timedOut"), "The site took too long to answer. Try again later."],
    [new ApiError(500, "refused"), "The site had a problem (error 500). Try again later."],
    [new ApiError(503, "refused"), "The site had a problem (error 503). Try again later."],
    [new ApiError(429, "refused"), "The site is getting too many requests. Try again later."],
    [new ApiError(400, "refused"), "The site refused this (error 400)."],
    [new ApiError(499, "refused"), "The site refused this (error 499)."],
    [
      new ApiError(200, "unreadable"),
      "The site's answer couldn't be read: it may run a newer version. Update the CLI.",
    ],
    [new ApiError(403, "storage"), "File storage refused the file (error 403). Try again."],
  ])("words %o", (err, words) => {
    expect(apiFailureWords(err)).toBe(words);
  });
});

describe("tryingAgain", () => {
  it.each([
    [new ApiError(0, "offline"), NO_ANSWER_TRYING_AGAIN],
    [new ApiError(408, "timedOut"), NO_ANSWER_TRYING_AGAIN],
    [new ApiError(200, "unreadable"), NO_ANSWER_TRYING_AGAIN],
    [new ApiError(500, "refused"), "The site had a problem (error 500). Trying again…\n"],
    [new ApiError(499, "refused"), NO_ANSWER_TRYING_AGAIN],
    [new ApiError(429, "refused"), "The site is getting too many requests. Trying again…\n"],
    [
      new ApiError(503, "refused", { code: "busy" }),
      "Someone else is changing this clip. Trying again…\n",
    ],
  ])("says why a write goes again after %o", (cause, words) => {
    expect(tryingAgain(cause)).toBe(words);
  });

  it("says the site didn't answer in its own words", () => {
    expect(NO_ANSWER_TRYING_AGAIN).toBe("The site didn't answer. Trying again…\n");
  });
});
