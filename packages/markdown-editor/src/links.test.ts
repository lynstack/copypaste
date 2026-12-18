import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { linkAt, openableUrl } from "./links.ts";
import { markdownSyntax } from "./markdown-syntax.ts";

/** The link address at the first `|` in `text`, which marks the caret and isn't part of it. */
function linkAtCaret(text: string) {
  const caret = text.indexOf("|");
  const doc = text.slice(0, caret) + text.slice(caret + 1);
  const state = EditorState.create({ doc, extensions: [markdownSyntax] });
  ensureSyntaxTree(state, state.doc.length, 1000);
  return linkAt(state, caret);
}

describe("openableUrl", () => {
  it("accepts web and mail addresses", () => {
    expect(openableUrl("https://a.test/x?y=1")).toBe("https://a.test/x?y=1");
    expect(openableUrl("http://a.test")).toBe("http://a.test/");
    expect(openableUrl("<https://a.test>")).toBe("https://a.test/");
    expect(openableUrl("www.a.test")).toBe("https://www.a.test/");
    expect(openableUrl("me@a.test")).toBe("mailto:me@a.test");
    expect(openableUrl("mailto:me@a.test")).toBe("mailto:me@a.test");
  });

  it("refuses scripts, other schemes, relative paths and invalid addresses", () => {
    expect(openableUrl("javascript:alert(1)")).toBeNull();
    expect(openableUrl("JavaScript:alert(1)")).toBeNull();
    expect(openableUrl("data:text/html,x")).toBeNull();
    expect(openableUrl("file:///etc/passwd")).toBeNull();
    expect(openableUrl("/other-clip")).toBeNull();
    expect(openableUrl("other-clip")).toBeNull();
    expect(openableUrl("https://")).toBeNull();
    expect(openableUrl("mailto:")).toBeNull();
    expect(openableUrl("mailto:?to=me@a.test")).toBeNull();
  });
});

describe("linkAt", () => {
  it("finds the address of a link around the caret, at either edge", () => {
    expect(linkAtCaret("see [si|te](https://a.test) now")).toBe("https://a.test/");
    expect(linkAtCaret("see |[site](https://a.test) now")).toBe("https://a.test/");
    expect(linkAtCaret("see [site](https://a.test)| now")).toBe("https://a.test/");
  });

  it("finds angle-bracket and bare links", () => {
    expect(linkAtCaret("<https://a.t|est>")).toBe("https://a.test/");
    expect(linkAtCaret("go to https://a.test/|x")).toBe("https://a.test/x");
    expect(linkAtCaret("go to www.a.t|est")).toBe("https://www.a.test/");
  });

  it("finds nothing away from a link, in a reference link, or for an unsafe address", () => {
    expect(linkAtCaret("plain |text [site](https://a.test)")).toBeNull();
    expect(linkAtCaret("[a|][b]\n\n[b]: https://a.test")).toBeNull();
    expect(linkAtCaret("[cl|ick](javascript:alert(1))")).toBeNull();
    expect(linkAtCaret("`https://a.te|st`")).toBeNull();
  });
});
