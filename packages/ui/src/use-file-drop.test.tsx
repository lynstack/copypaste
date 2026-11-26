// @vitest-environment jsdom
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useFileDrop } from "./use-file-drop.ts";

function Target({ onFiles, highlight }: { onFiles: (files: File[]) => void; highlight: boolean }) {
  const { dragging, dropTarget } = useFileDrop(onFiles, highlight);
  return (
    <div data-testid="target" {...dropTarget}>
      {dragging ? "Drop here" : "Idle"}
      <span data-testid="inside" />
    </div>
  );
}

const files = (list: File[]) => ({ dataTransfer: { files: list, types: ["Files"] } });
const text = { dataTransfer: { files: [], types: ["text/plain"] } };

/** A drag leaving `target` for `to`; jsdom's drag events carry no `relatedTarget` of their own. */
function leave(target: Element, to: Element) {
  const event = createEvent.dragLeave(target);
  Object.defineProperty(event, "relatedTarget", { value: to });
  fireEvent(target, event);
}

describe("useFileDrop", () => {
  it("shows files dragged over, until they leave it or drop, and hands over the dropped", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} highlight />);
    const target = screen.getByTestId("target");
    const file = new File(["x"], "a.txt");

    fireEvent.dragOver(target, files([file]));
    expect(target.textContent).toBe("Drop here");
    leave(target, screen.getByTestId("inside"));
    expect(target.textContent).toBe("Drop here"); // still over it, on a child
    leave(target, document.body);
    expect(target.textContent).toBe("Idle");

    fireEvent.dragOver(target, files([file]));
    fireEvent.drop(target, files([file]));
    expect(onFiles).toHaveBeenCalledWith([file]);
    expect(target.textContent).toBe("Idle");
  });

  it("claims and hands over every drop of files, though not highlighting them", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} highlight={false} />);
    const target = screen.getByTestId("target");
    const file = new File(["x"], "a.txt");
    const over = createEvent.dragOver(target, files([file]));
    fireEvent(target, over);
    expect(over.defaultPrevented).toBe(true);
    expect(target.textContent).toBe("Idle");
    fireEvent.drop(target, files([file]));
    expect(onFiles).toHaveBeenCalledWith([file]);
  });

  it("leaves a drag of anything but files alone", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} highlight />);
    const target = screen.getByTestId("target");
    const over = createEvent.dragOver(target, text);
    fireEvent(target, over);
    fireEvent.drop(target, text);
    expect(over.defaultPrevented).toBe(false);
    expect(onFiles).not.toHaveBeenCalled();
  });
});
