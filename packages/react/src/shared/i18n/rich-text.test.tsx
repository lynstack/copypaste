// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { richText } from "./rich-text";

describe("richText", () => {
  it("puts each element where the words name it, and leaves unknown names as written", () => {
    const { container } = render(
      <p>{richText("Try {name} or {other}.", { name: <code>/a</code> })}</p>,
    );
    expect(container.innerHTML).toBe("<p>Try <code>/a</code> or {other}.</p>");
  });
});
