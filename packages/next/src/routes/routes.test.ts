import { describe, expect, it } from "vitest";
import { UnknownPage } from "./unknown-page";

describe("UnknownPage", () => {
  it("answers 404 for a path that is no page of the app", () => {
    expect(() => UnknownPage()).toThrow(
      expect.objectContaining({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" }),
    );
  });
});
