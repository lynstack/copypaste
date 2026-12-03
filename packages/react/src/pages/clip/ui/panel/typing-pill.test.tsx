// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import type { ChannelDevice } from "#/shared/realtime";
import { TypingPill } from "./typing-pill";

const device = (key: string, extra: Partial<ChannelDevice> = {}): ChannelDevice => ({
  key,
  device: `Chrome · ${key}`,
  joinedAt: 0,
  typing: false,
  owner: false,
  ...extra,
});
const me = device("me");

function renderLine(devices: ChannelDevice[]) {
  const ui = (list: ChannelDevice[]) => (
    <LocaleProvider locale="en">
      <TypingPill devices={list} selfKey="me" />
    </LocaleProvider>
  );
  const view = render(ui(devices));
  return { update: (list: ChannelDevice[]) => view.rerender(ui(list)) };
}

/** What screen readers were read, a line each (`useAnnouncement`). */
const announced = () => announcedLines("polite");

describe("TypingPill", () => {
  it("names the other devices typing, never this one", () => {
    const { update } = renderLine([{ ...me, typing: true }, device("Android", { typing: true })]);
    screen.getByText("Chrome · Android is typing…");
    update([me, device("Android", { typing: true }), device("iPhone", { typing: true })]);
    screen.getByText("Chrome · Android and Chrome · iPhone are typing…");
    update([me, ...["a", "b", "c"].map((k) => device(k, { typing: true }))]);
    screen.getByText("3 devices are typing…");
  });

  it("shows nothing while no other device types, however many are here", () => {
    const { update } = renderLine([{ ...me, typing: true }]);
    expect(screen.queryByText(/typing/)).toBeNull();
    update([me, device("Android")]);
    expect(screen.queryByText(/typing/)).toBeNull();
    update([me, device("Android", { typing: true })]);
    screen.getByText("Chrome · Android is typing…");
  });

  it("tells screen readers who opened or left the clip, but not who was here when it joined", () => {
    const { update } = renderLine([]);
    update([me, device("Android")]);
    expect(announced()).toEqual([]);
    update([me, device("Android"), device("iPhone")]);
    expect(announced()).toEqual(["Chrome · iPhone opened this clip."]);
    update([me, device("iPhone", { typing: true })]);
    expect(announced()).toEqual([
      "Chrome · iPhone opened this clip.",
      "Chrome · Android left this clip.",
    ]);
  });

  it("announces the same words again as new words, as for two tabs with one name", () => {
    const tab = (key: string) => device(key, { device: "Chrome · macOS" });
    const { update } = renderLine([me, device("Android")]);
    update([me, device("Android"), tab("tab-1")]);
    update([me, device("Android"), tab("tab-1"), tab("tab-2")]);
    expect(announced()).toEqual([
      "Chrome · macOS opened this clip.",
      "Chrome · macOS opened this clip.",
    ]);
  });

  it("starts over after losing the channel, so a rejoin doesn't announce everyone again", () => {
    const { update } = renderLine([me, device("Android")]);
    update([]);
    update([me, device("Android"), device("iPhone")]);
    expect(announced()).toEqual([]);
  });

  it("names a device that gives no name as an unknown one, typing or opening the clip", () => {
    const { update } = renderLine([me, device("Android")]);
    update([me, device("Android"), device("nameless", { device: "", typing: true })]);
    screen.getByText("Unknown device is typing…");
    expect(announced()).toEqual(["Unknown device opened this clip."]);
  });

  it("doesn't announce typing", () => {
    const { update } = renderLine([me, device("Android")]);
    update([me, device("Android", { typing: true })]);
    expect(announced()).toEqual([]);
  });
});
