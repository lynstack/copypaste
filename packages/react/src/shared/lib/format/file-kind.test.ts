import { describe, expect, it } from "vitest";
import { fileKind } from "./file-kind";

describe("fileKind", () => {
  // [name, MIME type, kind, extension]
  it.each([
    ["photo.png", "image/png", "image", "PNG"],
    ["photo", "image/heic", "image", ""],
    ["clip.mp4", "video/mp4", "video", "MP4"],
    ["song.MP3", "audio/mpeg", "audio", "MP3"],
    ["report.pdf", "application/pdf", "document", "PDF"],
    ["sheet.xlsx", "application/octet-stream", "document", "XLSX"],
    ["bundle.tar.gz", "application/gzip", "archive", "GZ"],
    ["notes.txt", "text/plain", "text", "TXT"],
    ["data.json", "application/json", "text", "JSON"],
    ["readme", "text/plain", "text", ""],
    ["setup.exe", "application/octet-stream", "other", "EXE"],
    ["app.bin", "", "other", "BIN"],
    // Five letters is past what a tile holds: no extension.
    ["page.xhtml", "", "other", ""],
    ["", "", "other", ""],
  ])("takes %s (%s) for a file of kind %s, extension %s", (name, mime, kind, ext) => {
    expect(fileKind(name, mime)).toEqual({ kind, ext });
  });
});
