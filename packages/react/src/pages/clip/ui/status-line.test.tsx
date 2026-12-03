// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClipNameMarks } from "./status-line";

describe("ClipNameMarks", () => {
  it.each([
    [false, false, []],
    [true, false, ["Encrypted"]],
    [false, true, ["Burn after read"]],
    [true, true, ["Encrypted", "Burn after read"]],
  ])("with encrypted %j and burn after read %j, marks %j", (encrypted, burnOn, names) => {
    render(<ClipNameMarks encrypted={encrypted} burnOn={burnOn} />);
    expect(screen.queryAllByRole("img").map((mark) => mark.getAttribute("aria-label"))).toEqual(
      names,
    );
  });
});
