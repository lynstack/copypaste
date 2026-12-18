// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AttachButton } from "./attach-button";

const picker = () =>
  defined(document.querySelector<HTMLInputElement>('input[type="file"]') ?? undefined);

describe("AttachButton", () => {
  it("opens the browser's file picker, its label shown", async () => {
    render(<AttachButton disabled={false} onPick={() => {}} />);
    const opened = vi.spyOn(picker(), "click");
    const button = screen.getByRole("button", { name: "Attach files" });
    expect(button.textContent).toBe("Attach files");
    await userEvent.click(button);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("hands over the files picked, and takes the same file again after", async () => {
    const onPick = vi.fn();
    render(<AttachButton disabled={false} onPick={onPick} />);
    const [photo, notes] = [new File(["a"], "photo.png"), new File(["b"], "notes.txt")];
    await userEvent.upload(picker(), [photo, notes]);
    expect(onPick.mock.calls).toEqual([[[photo, notes]]]);
    // Emptied, so picking the same file fires a change again.
    expect(picker().value).toBe("");
    await userEvent.upload(picker(), photo);
    expect(onPick).toHaveBeenLastCalledWith([photo]);
  });

  it("opens nothing while the clip holds as many files as it may", async () => {
    render(<AttachButton disabled onPick={() => {}} />);
    const opened = vi.spyOn(picker(), "click");
    await userEvent.click(screen.getByRole("button", { name: "Attach files" }));
    expect(opened).not.toHaveBeenCalled();
  });
});
