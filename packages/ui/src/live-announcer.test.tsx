// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { Activity } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  ANNOUNCED_FOR_MS,
  announce,
  announcedLines,
  LIVE_ANNOUNCER_ATTRIBUTE,
  type Politeness,
  useAnnouncement,
} from "./live-announcer.ts";

function Status({
  words,
  politeness,
  wordsKey,
}: {
  words: string;
  politeness?: Politeness;
  wordsKey?: unknown;
}) {
  useAnnouncement(words, { politeness, key: wordsKey });
  return null;
}

describe("announce", () => {
  it("reads through one announcer in body, made again once taken out", () => {
    vi.useFakeTimers();
    announce("First", "assertive");
    const announcers = () => document.querySelectorAll(`[${LIVE_ANNOUNCER_ATTRIBUTE}]`);
    expect([...announcers()].map((el) => el.parentElement)).toEqual([document.body]);
    announce("Second", "polite");
    announce("", "polite");
    announce(null, "assertive");
    expect(announcers()).toHaveLength(1);
    expect([announcedLines("assertive"), announcedLines("polite")]).toEqual([
      ["First"],
      ["Second"],
    ]);
    act(() => vi.advanceTimersByTime(ANNOUNCED_FOR_MS));
    expect([announcedLines("assertive"), announcedLines("polite")]).toEqual([[], []]);

    announcers().forEach((el) => el.remove());
    announce("Third", "polite");
    expect(announcers()).toHaveLength(1);
    expect(announcedLines("polite")).toEqual(["Third"]);
    vi.useRealTimers();
  });
});

describe("useAnnouncement", () => {
  it("reads words as they change, not those it first showed, nor the same words or none", () => {
    const { rerender } = render(<Status words="Saved" />);
    // There before the first words, so they are read.
    expect(document.querySelector(`[${LIVE_ANNOUNCER_ATTRIBUTE}]`)).not.toBeNull();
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
