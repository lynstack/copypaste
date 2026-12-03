// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ChannelDevice } from "#/shared/realtime";
import { AloneOnClip, DeviceList, DeviceStack, useDevicesCount } from "./device-list";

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

const show = (devices: ChannelDevice[], selfIsOwner = false) =>
  render(<DeviceList devices={devices} selfKey="me" selfIsOwner={selfIsOwner} />);

describe("DeviceList", () => {
  it("lists this device first, then the creator, with who else is typing", () => {
    show([
      device("guest", { joinedAt: now - 60_000, typing: true }),
      device("owner", { owner: true }),
      device("me", { typing: true }),
    ]);
    const list = screen.getByRole("list", { name: "On this clip now" });
    expect(within(list).getAllByRole("listitem").map(spoken)).toEqual([
      "me browserYouopened 5 minutes ago",
      "owner browserCreatoropened 5 minutes ago",
      "guest browsertyping… · opened 1 minute ago",
    ]);
  });

  it("marks this device as owner when the server said so, before its badge comes back", () => {
    show([device("me"), device("a")], true);
    expect(spoken(defined(screen.getAllByRole("listitem")[0]))).toBe(
      "me browserYouCreatoropened 5 minutes ago",
    );
  });

  it("says where device names come from behind its question mark", async () => {
    show([device("me")]);
    expect(screen.queryByText(/come from each browser/)).toBeNull();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Where device names come from" }));
    await screen.findByText(
      "Device names come from each browser. The creator is confirmed by the server.",
    );
  });

  it("names how long ago a device joined, up to days", () => {
    show([device("me"), device("a", { joinedAt: now - 3 * 86_400_000 })]);
    screen.getByText(/3 days ago/);
  });
});

describe("DeviceStack", () => {
  it("shows the first three devices' marks, hidden from screen readers, never typing", () => {
    const { container } = render(
      <DeviceStack
        devices={[
          device("a", { device: "Chrome · Android", typing: true }),
          device("b", { device: "Safari · iOS" }),
          device("c", { device: "Edge · macOS" }),
          device("d", { device: "Firefox · Linux" }),
        ]}
      />,
    );
    const stack = defined(container.firstElementChild ?? undefined);
    expect(stack.getAttribute("aria-hidden")).toBe("true");
    // Each initial is the system's, as the list's avatars show.
    expect(stack.textContent).toBe("Aim");
    expect(stack.querySelector(".animate-pulse")).toBeNull();
  });
});

describe("AloneOnClip", () => {
  it("offers the clip's QR code, to open it on another device", () => {
    render(<AloneOnClip url="https://a.test/clip#x" />);
    screen.getByText("Open this clip on another device to edit it together. It shows up here.");
    screen.getByRole("img", { name: "QR code for this clip" });
  });
});

describe("useDevicesCount", () => {
  const count = (devices: ChannelDevice[]) =>
    renderHook(() => useDevicesCount(devices)).result.current;

  it("counts the devices, says when this one is alone, and nothing before live sync tells", () => {
    expect(count([device("me"), device("a"), device("b")])).toBe("3 devices");
    expect(count([device("me")])).toBe("Only this device");
    expect(count([])).toBeNull();
  });
});
