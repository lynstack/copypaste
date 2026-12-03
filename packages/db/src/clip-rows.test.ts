import { describe, expect, it } from "vitest";
import { uploadedFiles, type ClipFileRow } from "./clip-rows.ts";

describe("uploadedFiles", () => {
  const file = (id: string, seq: number, uploaded = true) =>
    ({
      id,
      seq,
      created_at: "2026-01-01T00:00:00Z",
      uploaded,
      expires_at: uploaded ? "2026-01-08T00:00:00Z" : null,
    }) as ClipFileRow;

  it("keeps only confirmed uploads, in the order they were registered", () => {
    const clip_files = [file("b", 3), file("pending", 1, false), file("a", 2)];
    expect(uploadedFiles({ clip_files }).map((f) => f.id)).toEqual(["a", "b"]);
  });
});
