// @vitest-environment jsdom
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { useFileDrop } from "./use-file-drop.ts";

function Target({ onFiles, highlight }: { onFiles: (files: File[]) => void; highlight: boolean }) {
  const target = useRef<HTMLDivElement>(null);
  const { dragging } = useFileDrop(target, onFiles, highlight);
  return (
    <div data-testid="target" ref={target}>
      {dragging ? "Drop here" : "Idle"}
      <span data-testid="inside" />
    </div>
  );
}

const files = (list: File[]) => ({ dataTransfer: { files: list, types: ["Files"] } });
const text = { dataTransfer: { files: [], types: ["text/plain"] } };

describe("useFileDrop", () => {
  it("shows files dragged over, until they leave it or drop, and hands over the dropped", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} highlight />);
    const target = screen.getByTestId("target");
    const file = new File(["x"], "a.txt");
    const second = new File(["y"], "b.txt");
    expect(target.textContent).toBe("Idle");

    fireEvent.dragEnter(target, files([file]));
    expect(target.textContent).toBe("Drop here");
    const inside = screen.getByTestId("inside");
    fireEvent.dragEnter(inside, files([file]));
    fireEvent.dragLeave(target, files([file]));
    expect(target.textContent).toBe("Drop here"); // still over it, on a child
    fireEvent.dragLeave(inside, files([file]));
    expect(target.textContent).toBe("Idle");

    fireEvent.dragOver(target, files([file]));
    fireEvent.drop(target, files([file, second]));
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([file, second]);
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

  it("takes files dropped where something inside prevented the drop, as the editor does", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} highlight />);
    const inside = screen.getByTestId("inside");
    inside.addEventListener("drop", (event) => event.preventDefault());
    const file = new File(["x"], "a.txt");
    fireEvent.drop(inside, files([file]));
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([file]);
  });

  it("hands over a folder too, and claims files dropped beside it, taking none", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} highlight />);
    const folder = new File([], "photos");
    const item = {
      kind: "file",
      getAsFile: () => folder,
      webkitGetAsEntry: () => ({ isDirectory: true, name: "photos" }),
    };
    const dragged = { dataTransfer: { files: [folder], items: [item], types: ["Files"] } };
    expect(fireEvent.drop(document.body, dragged)).toBe(false);
    expect(onFiles).not.toHaveBeenCalled();
    fireEvent.drop(screen.getByTestId("target"), dragged);
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([folder]);
  });

  it("leaves every drop to the browser when its element isn't there as it mounts", () => {
    const onFiles = vi.fn();
    function Missing() {
      useFileDrop(useRef<HTMLDivElement>(null), onFiles, true);
      return null;
    }
    render(<Missing />);
    expect(fireEvent.drop(document.body, files([new File(["x"], "a.txt")]))).toBe(true);
    expect(onFiles).not.toHaveBeenCalled();
  });
});
