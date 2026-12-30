// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { Activity } from "react";
import { describe, expect, it } from "vitest";
import { announcedLines, useAnnouncement } from "./live-announcer.ts";

function Status({
  words,
  politeness,
  wordsKey,
}: {
  words: string;
  politeness?: "assertive" | "polite";
  wordsKey?: unknown;
}) {
  useAnnouncement(words, { politeness, key: wordsKey });
  return null;
}

describe("useAnnouncement", () => {
  it("reads words as they change, not those it first showed, nor the same words or none", () => {
    const { rerender } = render(<Status words="Saved" />);
    expect(announcedLines("polite")).toEqual([]);
    rerender(<Status words="" />);
    rerender(<Status words="Not saved" />);
    rerender(<Status words="Not saved" />);
    rerender(<Status words="Saved" politeness="assertive" />);
    expect(announcedLines("polite")).toEqual(["Not saved"]);
    expect(announcedLines("assertive")).toEqual(["Saved"]);
  });

  it("reads the words it first shows too, when they come with it", () => {
    function Message({ words }: { words: string }) {
      useAnnouncement(words, { onMount: true });
      return null;
    }
    const { rerender } = render(<Message words="Couldn't save." />);
    rerender(<Message words="Couldn't save." />);
    rerender(<Message words="Still couldn't save." />);
    expect(announcedLines("polite")).toEqual(["Couldn't save.", "Still couldn't save."]);
  });

  it("reads equal words again under a new key", () => {
    const { rerender } = render(<Status words="" wordsKey={0} />);
    rerender(<Status words="Phone opened this clip." wordsKey={1} />);
    rerender(<Status words="Phone opened this clip." wordsKey={2} />);
    expect(announcedLines("polite")).toEqual([
      "Phone opened this clip.",
      "Phone opened this clip.",
    ]);
  });

  it("reads nothing again when its page is hidden and shown again, as Activity does", () => {
    const page = (mode: "hidden" | "visible", words: string) => (
      <Activity mode={mode}>
        <Status words={words} />
      </Activity>
    );
    const { rerender } = render(page("visible", ""));
    rerender(page("visible", "Saved"));
    rerender(page("hidden", "Saved"));
    rerender(page("visible", "Saved"));
    expect(announcedLines("polite")).toEqual(["Saved"]);
  });
});
