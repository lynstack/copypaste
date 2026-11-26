// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import type { ChannelDevice } from "#/shared/realtime";
import { PresenceLine } from "./presence-line";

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
      <PresenceLine devices={list} selfKey="me" />
    </LocaleProvider>
  );
  const view = render(ui(devices));
  return { update: (list: ChannelDevice[]) => view.rerender(ui(list)) };
}

const announced = () => screen.getByRole("status").textContent;

describe("PresenceLine", () => {
  it("names the other devices typing, never this one", () => {
    const { update } = renderLine([{ ...me, typing: true }, device("Android", { typing: true })]);
    screen.getByText("Chrome · Android is typing…");
    update([me, device("Android", { typing: true }), device("iPhone", { typing: true })]);
    screen.getByText("Chrome · Android and Chrome · iPhone are typing…");
    update([me, ...["a", "b", "c"].map((k) => device(k, { typing: true }))]);
    screen.getByText("3 devices are typing…");
  });

  it("keeps its line while another device is here, typing or not, so the page doesn't jump", () => {
    const { container } = render(
      <LocaleProvider locale="en">
        <PresenceLine devices={[me, device("Android")]} selfKey="me" />
      </LocaleProvider>,
    );
    expect(container.querySelector("p")).not.toBeNull();
    cleanup();
    const alone = render(
      <LocaleProvider locale="en">
        <PresenceLine devices={[me]} selfKey="me" />
      </LocaleProvider>,
    );
    expect(alone.container.querySelector("p")).toBeNull();
  });

  it("tells screen readers who opened or left the clip, but not who was here when it joined", () => {
    const { update } = renderLine([]);
    update([me, device("Android")]);
    expect(announced()).toBe("");
    update([me, device("Android"), device("iPhone")]);
    expect(announced()).toBe("Chrome · iPhone opened this clip.");
    update([me, device("iPhone", { typing: true })]);
    expect(announced()).toBe("Chrome · Android left this clip.");
  });

  it("announces the same words again as new words, as for two tabs with one name", () => {
    const tab = (key: string) => device(key, { device: "Chrome · macOS" });
    const { update } = renderLine([me, device("Android")]);
    update([me, device("Android"), tab("tab-1")]);
    const first = screen.getByRole("status").firstChild;
    update([me, device("Android"), tab("tab-1"), tab("tab-2")]);
    expect(announced()).toBe("Chrome · macOS opened this clip.");
    expect(screen.getByRole("status").firstChild).not.toBe(first);
  });

  it("starts over after losing the channel, so a rejoin doesn't announce everyone again", () => {
    const { update } = renderLine([me, device("Android")]);
    update([]);
    update([me, device("Android"), device("iPhone")]);
    expect(announced()).toBe("");
  });

  it("doesn't announce typing", () => {
    const { update } = renderLine([me, device("Android")]);
    update([me, device("Android", { typing: true })]);
    expect(announced()).toBe("");
  });
});
