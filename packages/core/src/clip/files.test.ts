import { describe, expect, it } from "vitest";
import {
  copyPathOf,
  type FileAdmission,
  keyChangeBlockedByFiles,
  OPAQUE_MIME,
  shownFileLiveness,
  splitByFileLimits,
  uploadPathOf,
} from "./files.ts";

it("records sealed files as bytes a browser saves and never renders", () => {
  expect(OPAQUE_MIME).toBe("application/octet-stream");
});

/** The site's limits in these cases: a clip holds 3 files, of 10 bytes each at most. */
const LIMITS = { maxFileBytes: 10, maxFiles: 3 };

const file = (name: string, size: number) => ({ name, size });
const ok = file("ok", 1);
const exact = file("exact", LIMITS.maxFileBytes);
const big = file("big", LIMITS.maxFileBytes + 1);
const empty = file("empty", 0);

type Case = {
  files: { name: string; size: number }[];
  held: number;
  limits: typeof LIMITS | null;
  split: FileAdmission<{ name: string; size: number }>;
};

const CASES: Record<string, Case> = {
  "everything that fits": {
    files: [ok, exact],
    held: 0,
    limits: LIMITS,
    split: { admitted: [ok, exact], empty: [], tooBig: [], overCount: 0 },
  },
  "an empty file, left out": {
    files: [ok, empty],
    held: 0,
    limits: LIMITS,
    split: { admitted: [ok], empty: [empty], tooBig: [], overCount: 0 },
  },
  "a file past the size limit, left out": {
    files: [big, ok],
    held: 0,
    limits: LIMITS,
    split: { admitted: [ok], empty: [], tooBig: [big], overCount: 0 },
  },
  "the last offered, past the room the clip has": {
    files: [file("a", 1), file("b", 1), file("c", 1)],
    held: 1,
    limits: LIMITS,
    split: { admitted: [file("a", 1), file("b", 1)], empty: [], tooBig: [], overCount: 1 },
  },
  "a clip held past its limit, as no room": {
    files: [ok],
    held: LIMITS.maxFiles + 2,
    limits: LIMITS,
    split: { admitted: [], empty: [], tooBig: [], overCount: 1 },
  },
  "files that don't fit, which take no room": {
    files: [empty, big, file("a", 1)],
    held: LIMITS.maxFiles - 1,
    limits: LIMITS,
    split: { admitted: [file("a", 1)], empty: [empty], tooBig: [big], overCount: 0 },
  },
  "no known limits: only empty files left out": {
    files: [big, empty, ok],
    held: 100,
    limits: null,
    split: { admitted: [big, ok], empty: [empty], tooBig: [], overCount: 0 },
  },
};

describe("splitByFileLimits", () => {
  it.each(Object.entries(CASES))("splits %s", (_, { files, held, limits, split }) => {
    expect(splitByFileLimits(files, held, limits)).toEqual(split);
  });
});

describe("uploadPathOf", () => {
  it("gives an upload a key of its own beside the file's, never the file's", () => {
    expect(uploadPathOf("clip-id/file-id")).toBe("clip-id/file-id.upload");
    expect(uploadPathOf("clip-id/file-id")).not.toBe("clip-id/file-id");
  });
});

describe("copyPathOf", () => {
  it("gives each confirmation a key of its own, neither the file's nor its upload's", () => {
    const path = "clip-id/file-id";
    expect(copyPathOf(path, "attempt-1")).toBe("clip-id/file-id.attempt-1");
    expect(copyPathOf(path, "attempt-2")).not.toBe(copyPathOf(path, "attempt-1"));
    expect([path, uploadPathOf(path)]).not.toContain(copyPathOf(path, "attempt-1"));
  });
});

describe("keyChangeBlockedByFiles", () => {
  const NOW = Date.parse("2026-01-01T00:00:00.000Z");
  const later = "2026-01-02T00:00:00.000Z";
  const earlier = "2025-12-31T00:00:00.000Z";
  const uploaded = { uploaded: true, confirm_by: earlier, expires_at: later };
  const pending = { uploaded: false, confirm_by: later, expires_at: null };

  it.each([
    ["no file, nothing under way", [], 0, false],
    ["an uploaded file", [uploaded], 0, true],
    ["an uploaded file past its expiry", [{ ...uploaded, expires_at: earlier }], 0, false],
    ["a pending upload that may still be confirmed", [pending], 0, true],
    ["a pending upload past its confirm deadline", [{ ...pending, confirm_by: earlier }], 0, false],
    ["an upload under way the rows don't hold yet", [], 1, true],
  ])("%s", (_, files, uploading, blocked) => {
    expect(keyChangeBlockedByFiles(files, { now: NOW, uploading })).toBe(blocked);
  });

  it("reads a shown file as its uploaded row", () => {
    const shown = { createdAt: earlier, expiresAt: later };
    expect(shownFileLiveness(shown)).toEqual(uploaded);
  });
});
