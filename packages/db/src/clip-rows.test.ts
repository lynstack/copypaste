import { describe, expect, it } from "vitest";
import { uploadedFiles, type ClipFileRow } from "./clip-rows.ts";

describe("uploadedFiles", () => {
  const file = (id: string, created_at: string, uploaded = true) =>
    ({
      id,
      created_at,
      uploaded,
      expires_at: uploaded ? "2026-01-08T00:00:00Z" : null,
    }) as ClipFileRow;

  it("keeps only confirmed uploads, oldest first", () => {
    const clip_files = [
      file("b", "2026-01-01T00:02:00Z"),
      file("pending", "2026-01-01T00:00:30Z", false),
      file("a", "2026-01-01T00:01:00Z"),
    ];
    expect(uploadedFiles({ clip_files }).map((f) => f.id)).toEqual(["a", "b"]);
  });
});
