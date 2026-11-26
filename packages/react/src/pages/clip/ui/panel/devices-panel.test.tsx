// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import type { ChannelDevice } from "#/shared/realtime";
import { DevicesButton } from "./devices-panel";

const now = Date.now();
const device = (key: string, extra: Partial<ChannelDevice> = {}): ChannelDevice => ({
  key,
  device: `${key} browser`,
  joinedAt: now - 5 * 60_000,
  typing: false,
  owner: false,
  ...extra,
});

/** The words a screen reader reads, without decorative avatars. */
function spoken(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll("[aria-hidden]")) hidden.remove();
  return copy.textContent ?? "";
}

function open(devices: ChannelDevice[], selfIsOwner = false) {
  render(
    <>
      <DevicesButton
        devices={devices}
        selfKey="me"
        selfIsOwner={selfIsOwner}
        focusWhenGone={createRef()}
      />
      <button type="button">After</button>
    </>,
  );
  const user = userEvent.setup();
  return { user, toggle: () => user.click(screen.getByRole("button", { name: /3 devices/ })) };
}

describe("DevicesButton", () => {
  const devices = [
    device("guest", { joinedAt: now - 60_000, typing: true }),
    device("owner", { owner: true }),
    device("me", { typing: true }),
  ];

  it("lists this device first, then the creator, with who else is typing", async () => {
    const { toggle } = open(devices);
    await toggle();
    const items = screen.getAllByRole("listitem");
    expect(items.map(spoken)).toEqual([
      "me browserThis deviceJoined 5 minutes ago",
      "owner browserCreatorJoined 5 minutes ago",
      "guest browserJoined 1 minute ago · Typing…",
    ]);
  });

  it("shows on its button an avatar for each other device, up to three", () => {
    const button = (list: ChannelDevice[]) => {
      cleanup();
      open(list);
      return screen.getByRole("button", { name: new RegExp(`${list.length} devices`) });
    };
    const avatars = (el: HTMLElement) => el.querySelectorAll("[aria-hidden] > span:first-child");
    expect(avatars(button([device("me"), device("a"), device("b")]))).toHaveLength(2);
    const many = ["a", "b", "c", "d"].map((k) => device(k));
    expect(avatars(button([device("me"), ...many]))).toHaveLength(3);
  });

  it("marks this device as owner when the server said so, before its badge comes back", async () => {
    const { toggle } = open([device("me"), device("a"), device("b")], true);
    await toggle();
    within(defined(screen.getAllByRole("listitem")[0])).getByText("Creator");
  });

  it("closes with Escape and puts focus back on the button", async () => {
    const { user, toggle } = open(devices);
    await toggle();
    const button = screen.getByRole("button", { name: /3 devices/ });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() =>
      expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true),
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("list")).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it("closes when focus moves on with Tab", async () => {
    const { user, toggle } = open(devices);
    await toggle();
    // Ark moves focus into the panel a tick after it opens; Tab from there leaves it.
    await waitFor(() =>
      expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true),
    );
    await user.tab();
    await waitFor(() => expect(screen.queryByRole("list")).toBeNull());
  });

  it("gives focus to the editor when it disappears while focused", async () => {
    const editor = createRef<HTMLTextAreaElement>();
    const ui = (shown: boolean) => (
      <>
        <textarea ref={editor} aria-label="Editor" />
        {shown && (
          <DevicesButton
            devices={devices}
            selfKey="me"
            selfIsOwner={false}
            focusWhenGone={editor}
          />
        )}
      </>
    );
    const { rerender } = render(ui(true));
    screen.getByRole("button", { name: /3 devices/ }).focus();
    rerender(ui(false));
    expect(document.activeElement).toBe(editor.current);
  });

  it("names how long ago a device joined, up to days", async () => {
    const { toggle } = open([
      device("me"),
      device("a", { joinedAt: now - 3 * 86_400_000 }),
      device("b"),
    ]);
    await toggle();
    screen.getByText(/3 days ago/);
  });
});
