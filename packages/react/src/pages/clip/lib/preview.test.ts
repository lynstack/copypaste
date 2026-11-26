import { describe, expect, it } from "vitest";
import { previewKind } from "./preview";

describe("previewKind", () => {
  it.each([
    ["image/png", "image"],
    ["image/JPEG", "image"],
    ["image/webp", "image"],
    ["application/pdf", "pdf"],
    ["text/plain; charset=utf-8", "text"],
    ["text/html", "text"],
    ["application/json", "text"],
  ])("previews %s as %s", (mime, kind) => {
    expect(previewKind(mime)).toBe(kind);
  });

  it.each(["image/svg+xml", "application/xhtml+xml", "application/octet-stream", "", "video/mp4"])(
    "never renders %j",
    (mime) => {
      expect(previewKind(mime)).toBeNull();
    },
  );
});
