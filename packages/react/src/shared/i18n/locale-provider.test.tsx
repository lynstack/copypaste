// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setClientConfig } from "#/shared/config";
import {
  forgetPickedLocale,
  LocaleProvider,
  useLocale,
  useMessages,
  useSay,
} from "./locale-provider";
import { verbatim } from "./message";

afterEach(() => {
  forgetPickedLocale();
  document.cookie = "lang=; max-age=0";
  document.documentElement.lang = "";
});

function Probe() {
  const m = useMessages();
  const say = useSay();
  const { setLocale } = useLocale();
  return (
    <>
      <p>{m.common.retry}</p>
      <p>{say((words) => words.common.close)}</p>
      <p>{say(verbatim("my-clip"))}</p>
      <button type="button" onClick={() => setLocale("vi")}>
        switch
      </button>
    </>
  );
}

describe("LocaleProvider", () => {
  it("speaks the language the server rendered in", () => {
    render(
      <LocaleProvider locale="vi">
        <Probe />
      </LocaleProvider>,
    );
    screen.getByText("Thử lại");
    screen.getByText("Đóng");
  });

  it("switches every word at once, keeps the choice for the next page and marks the document", () => {
    render(
      <LocaleProvider locale="en">
        <Probe />
      </LocaleProvider>,
    );
    screen.getByText("Retry");
    act(() => screen.getByRole("button").click());
    screen.getByText("Thử lại");
    screen.getByText("Đóng");
    screen.getByText("my-clip");
    expect(document.cookie).toContain("lang=vi");
    expect(document.documentElement.lang).toBe("vi");
  });

  it("keeps the picked language over a page the server rendered in the other one", () => {
    const { rerender } = render(
      <LocaleProvider locale="en">
        <Probe />
      </LocaleProvider>,
    );
    act(() => screen.getByRole("button").click());
    // A page the router cached before the switch comes back with the server's language.
    document.documentElement.lang = "en";
    rerender(
      <LocaleProvider locale="en">
        <Probe />
      </LocaleProvider>,
    );
    screen.getByText("Thử lại");
    expect(document.documentElement.lang).toBe("vi");
  });

  it("keeps a language the link names as the reader's choice, and takes it out of the URL", () => {
    window.history.pushState(null, "", "/?lang=vi&x=1");
    render(
      <LocaleProvider locale="en">
        <Probe />
      </LocaleProvider>,
    );
    screen.getByText("Thử lại");
    expect(document.cookie).toContain("lang=vi");
    expect(window.location.search).toBe("?x=1");
    window.history.pushState(null, "", "/");
  });

  it("speaks English outside a provider", () => {
    render(<Probe />);
    screen.getByText("Retry");
  });

  it.each([
    ["", "/"],
    ["/paste", "/paste"],
  ])("keeps the choice for the app's pages alone, mounted under %j", (basePath, path) => {
    setClientConfig({ basePath });
    const written = vi.spyOn(document, "cookie", "set");
    render(
      <LocaleProvider locale="en">
        <Probe />
      </LocaleProvider>,
    );
    act(() => screen.getByRole("button").click());
    expect(written).toHaveBeenCalledExactlyOnceWith(
      `lang=vi; path=${path}; max-age=31536000; samesite=lax`,
    );
  });
});
