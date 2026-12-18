// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { ChannelDevice } from "#/shared/realtime";
import { SendDirectButton } from "./send-direct-button";
import { TransferHistoryList } from "./transfer-history-list";
import { TransferPicker } from "./transfer-picker";
import type { HistoryItem } from "../../model/transfer/transfer-history";

const MB = 1024 * 1024;
const device = (key: string): ChannelDevice => ({
  key,
  device: `${key} browser`,
  joinedAt: 0,
  typing: false,
  owner: false,
});
const film = new File([new Uint8Array(3 * MB)], "film.mp4");

function picker(devices: ChannelDevice[], files = [film], tooLarge = false) {
  const onPicked = vi.fn<(key: string | null) => void>();
  render(
    <TransferPicker
      picking={{ files, tooLarge }}
      devices={devices}
      url="https://example.com/clip#name"
      onPicked={onPicked}
    />,
  );
  return onPicked;
}

describe("TransferPicker", () => {
  it("sends to the device chosen, the first one chosen already, focusing its title", async () => {
    const onPicked = picker([device("a"), device("b")]);
    expect(document.activeElement?.textContent).toBe("film.mp4");
    expect(screen.getByRole("dialog").textContent).toContain("3 MB · not uploaded anywhere");
    expect(screen.getByRole("dialog").textContent).not.toContain("more");
    expect(screen.getByRole("radio", { name: "a browser" })).toHaveProperty("checked", true);
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    await userEvent.click(screen.getByRole("radio", { name: "b browser" }));
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(onPicked.mock.calls).toEqual([["a"], ["b"]]);
  });

  it("says a file is too large to attach, and how many others go with it", () => {
    picker([device("a")], [film, film, film], true);
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("film.mp4 is too large to attach");
    expect(dialog.textContent).toContain("and 2 more");
    expect(screen.getByRole("button", { name: "Send directly" })).toHaveProperty("disabled", false);
  });

  it("shows how to open the clip elsewhere while alone on it, sending nowhere", async () => {
    const onPicked = picker([]);
    expect(screen.getByRole("dialog").textContent).toContain("No other device has this clip open");
    expect(screen.getByRole("img", { name: /QR code/ }).getAttribute("role")).toBe("img");
    expect(screen.getByRole("button", { name: "Send invite" })).toHaveProperty("disabled", true);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onPicked.mock.calls).toEqual([[null], [null]]);
  });

  it("cancels on Escape alone, while shown, and gives focus back once it closes", async () => {
    const before = document.createElement("button");
    document.body.append(before);
    onTestFinished(() => before.remove());
    before.focus();
    const onPicked = vi.fn();
    const props = { picking: { files: [film], tooLarge: false }, devices: [], url: "u", onPicked };
    const { unmount } = render(<TransferPicker {...props} />);
    expect(screen.getByRole("heading", { name: "film.mp4" }).tabIndex).toBe(-1);
    await userEvent.keyboard("a");
    expect(onPicked).not.toHaveBeenCalled();
    unmount();
    expect(document.activeElement).toBe(before);
    await userEvent.keyboard("{Escape}");
    expect(onPicked).not.toHaveBeenCalled();
  });

  it("shows nothing with no file to send", () => {
    picker([device("a")], []);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("chooses the first device again once the one chosen left", async () => {
    const onPicked = vi.fn<(key: string | null) => void>();
    const props = { picking: { files: [film], tooLarge: false }, url: "u", onPicked };
    const { rerender } = render(<TransferPicker {...props} devices={[device("a"), device("b")]} />);
    await userEvent.click(screen.getByRole("radio", { name: "b browser" }));
    rerender(<TransferPicker {...props} devices={[device("a")]} />);
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
    expect(onPicked.mock.calls).toEqual([["a"]]);
  });
});

describe("SendDirectButton", () => {
  it("asks which device to send the files picked to", async () => {
    const pick = vi.fn();
    render(<SendDirectButton direct={{ pick, offered: true }} />);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("No file input");
    const opened = vi.spyOn(input, "click");
    await userEvent.click(screen.getByRole("button", { name: "Send directly" }));
    expect(opened).toHaveBeenCalledOnce();
    await userEvent.upload(input, [film]);
    expect(pick).toHaveBeenCalledWith([film], false);
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { files: [] } });
    expect(pick).toHaveBeenCalledOnce();
  });

  it("is disabled while sending directly isn't offered", () => {
    render(<SendDirectButton direct={{ pick: vi.fn(), offered: false }} />);
    expect(screen.getByRole("button", { name: "Send directly" })).toHaveProperty("disabled", true);
  });
});

describe("TransferHistoryList", () => {
  const item = (extra: Partial<HistoryItem>): HistoryItem => ({
    id: "t",
    role: "sending",
    name: "film.mp4",
    size: 3 * MB,
    peer: "Safari · iPhone",
    at: Date.UTC(2026, 0, 1, 10, 32),
    outcome: "done",
    ...extra,
  });

  it("lists what ended in the order given, and whether it went at this end", () => {
    render(
      <TransferHistoryList
        items={[
          item({ id: "3", role: "receiving", name: "notes.txt", outcome: "failed", peer: "" }),
          item({ id: "2", role: "receiving", name: "photo.heic" }),
          item({ id: "1", outcome: "lost" }),
        ]}
      />,
    );
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toContain("notes.txtfrom Unknown device · ");
    expect(rows[0]).toContain("Not saved");
    expect(rows[1]).toContain("photo.heicfrom Safari · iPhone · 3 MB");
    expect(rows[1]).toContain("Saved");
    expect(rows[2]).toContain("film.mp4to Safari · iPhone");
    expect(rows[2]).toContain("Not sent");
    // The time of day alone, not the date.
    expect(rows[2]).toMatch(/\d{2}:\d{2}/);
    expect(rows[2]).not.toContain("2026");
  });

  it("says a file sent went, and shows nothing with no history", () => {
    const { rerender } = render(<TransferHistoryList items={[item({})]} />);
    expect(screen.getByRole("listitem").textContent).toMatch(/Sent$/);
    rerender(<TransferHistoryList items={[]} />);
    expect(screen.queryByRole("list")).toBeNull();
  });
});
