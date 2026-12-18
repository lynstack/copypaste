// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "#/shared/i18n";
import { FILE_KINDS } from "#/shared/lib";
import { FileTile } from "./file-tile";

describe("FileTile", () => {
  it("shows the file's extension, or an icon where its name has none, hidden from readers", () => {
    const { container, rerender } = render(<FileTile file={{ kind: "document", ext: "PDF" }} />);
    const tile = container.firstElementChild;
    expect(tile?.textContent).toBe("PDF");
    expect(tile?.getAttribute("aria-hidden")).toBe("true");
    rerender(<FileTile file={{ kind: "other", ext: "" }} />);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("marks its corner where a badge is given", () => {
    const { container } = render(
      <FileTile file={{ kind: "video", ext: "MP4" }} badge={{ tone: "done", icon: <b>✓</b> }} />,
    );
    expect(container.querySelector("b")?.parentElement?.className).toContain(
      "bg-success-foreground",
    );
  });
});

describe("the words of a file's kind", () => {
  // Each kind names itself where the file's name has no extension, in every language.
  it.each(Object.entries(MESSAGES))(
    "in %s, name each kind with and without an extension",
    (_, m) => {
      for (const kind of FILE_KINDS) {
        expect(m.clip.files.kinds[kind]("").length).toBeGreaterThan(0);
        expect(m.clip.files.kinds[kind]("XYZ")).toContain("XYZ");
      }
    },
  );
});
