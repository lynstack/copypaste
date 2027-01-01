// @vitest-environment jsdom
import { defined } from "@copypaste/vitest-config";
import { fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { FileButton } from "./file-button.tsx";

it("hands over every file picked, whatever its type, and takes the same one again after", async () => {
  const onPick = vi.fn();
  render(
    <FileButton multiple onPick={onPick}>
      Attach files
    </FileButton>,
  );
  const input = defined(
    document.querySelector<HTMLInputElement>('input[type="file"]') ?? undefined,
  );
  const opened = vi.spyOn(input, "click");
  await userEvent.click(screen.getByRole("button", { name: "Attach files" }));
  expect(opened).toHaveBeenCalledTimes(1);
  const [photo, notes] = [new File(["a"], "photo.png"), new File([], "empty.txt")];
  await userEvent.upload(input, [photo, notes]);
  expect(onPick.mock.calls).toEqual([[[photo, notes]]]);
  await userEvent.upload(input, photo);
  expect(onPick).toHaveBeenLastCalledWith([photo]);
});

it("takes the first file alone where it isn't `multiple`", () => {
  const onPick = vi.fn();
  render(<FileButton onPick={onPick}>Send</FileButton>);
  const input = defined(
    document.querySelector<HTMLInputElement>('input[type="file"]') ?? undefined,
  );
  const [first, second] = [new File(["a"], "a.txt"), new File(["b"], "b.txt")];
  fireEvent.change(input, { target: { files: [first, second] } });
  expect(onPick.mock.calls).toEqual([[[first]]]);
});
