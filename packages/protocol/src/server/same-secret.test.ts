import { describe, expect, it } from "vitest";
import { sameSecret } from "./same-secret.ts";

describe("sameSecret", () => {
  it("tells equal secrets from different ones of any length or encoding", () => {
    expect(sameSecret("s3cret", "s3cret")).toBe(true);
    expect(sameSecret("s3cret", "s3creT")).toBe(false);
    expect(sameSecret("s3cret", "éééééé")).toBe(false);
    expect(sameSecret("s3cret", "")).toBe(false);
  });
});
