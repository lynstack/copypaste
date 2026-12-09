// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { Activity, useLayoutEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { setClientConfig } from "#/shared/config";
import { LocaleProvider } from "#/shared/i18n";
import { pushLocation } from "#/shared/navigation";
import { ClipRoute } from "./clip-route";

// The editor loads its clip from the API; here only which clip the route shows matters.
vi.mock("./clip-editor", () => ({
  ClipEditor: ({ slug }: { slug: string }) => <p data-testid="editor">{slug}</p>,
}));
// A read-only link's view loads its clip by the link; here only that the route shows it matters.
vi.mock("./reader-view", () => ({
  ReaderView: ({ secret, encrypted }: { secret: string; encrypted: boolean }) => (
    <p data-testid="shared" data-encrypted={encrypted}>
      {secret}
    </p>
  ),
}));
// A write-only link's view asks the site how to seal; here only that the route shows it matters.
vi.mock("./sender-view", () => ({
  SenderView: ({ secret, encrypted }: { secret: string; encrypted: boolean }) => (
    <p data-testid="sender" data-encrypted={encrypted}>
      {secret}
    </p>
  ),
}));

const preconnects = () =>
  [...document.head.querySelectorAll('link[rel="preconnect"]')].map((link) =>
    link.getAttribute("href"),
  );

it("starts the handshake with the host's Supabase while the page loads", () => {
  setClientConfig({
    basePath: "",
    realtimeDriver: "supabase",
    supabaseUrl: "https://x.supabase.co",
  });
  render(
    <LocaleProvider locale="en">
      <ClipRoute />
    </LocaleProvider>,
  );
  expect(preconnects()).toContain("https://x.supabase.co");
});

it("starts the handshake with the host's own realtime server, over its http(s) origin", () => {
  setClientConfig({ basePath: "", realtimeDriver: "copypaste", realtimeUrl: "wss://rt.test" });
  render(
    <LocaleProvider locale="en">
      <ClipRoute />
    </LocaleProvider>,
  );
  expect(preconnects()).toContain("https://rt.test");
});

it("starts no handshake with Supabase when the host's realtime server is another", () => {
  setClientConfig({
    basePath: "",
    realtimeDriver: "copypaste",
    realtimeUrl: "ws://realtime.test",
    supabaseUrl: "https://y.supabase.co",
  });
  render(
    <LocaleProvider locale="en">
      <ClipRoute />
    </LocaleProvider>,
  );
  expect(preconnects()).not.toContain("https://y.supabase.co");
});

it("starts no handshake when the host names a realtime server it has no driver for", () => {
  setClientConfig({ basePath: "", realtimeDriver: "nope", supabaseUrl: "https://z.supabase.co" });
  render(
    <LocaleProvider locale="en">
      <ClipRoute />
    </LocaleProvider>,
  );
  expect(preconnects()).not.toContain("https://z.supabase.co");
});

it.each([
  ["gives no Supabase", {}],
  ["gives its realtime server no URL", { realtimeDriver: "copypaste" }],
])("starts no handshake when the host %s", (_, host) => {
  setClientConfig({ basePath: "", ...host });
  const before = preconnects().length;
  render(
    <LocaleProvider locale="en">
      <ClipRoute />
    </LocaleProvider>,
  );
  expect(preconnects().length).toBe(before);
});

describe("the clip shown", () => {
  const renderRoute = () =>
    render(
      <LocaleProvider locale="en">
        <ClipRoute />
      </LocaleProvider>,
    );

  it("follows the link's fragment from clip to clip, as the page moves and Back does", () => {
    setClientConfig({ basePath: "" });
    window.history.replaceState(null, "", "/clip#a-b");
    renderRoute();
    expect(screen.getByTestId("editor").textContent).toBe("a-b");
    // Named after a # as in its link: a path such as /a-b opens nothing.
    expect(document.title.startsWith("#a-b")).toBe(true);

    act(() => pushLocation("/clip#c-d"));
    expect(screen.getByTestId("editor").textContent).toBe("c-d");

    act(() => {
      window.history.replaceState(null, "", "/clip#e-f");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByTestId("editor").textContent).toBe("e-f");

    act(() => {
      window.history.replaceState(null, "", "/clip#bad_name");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(screen.getByRole("heading").textContent).toBe("That isn't a valid clip name");
  });

  it("shows a read-only link's clip by its secret, never as a clip's name, and leaves it as written", () => {
    setClientConfig({ basePath: "" });
    window.history.replaceState(null, "", "/clip#.r1AbC_-9xyzXYZ0123456789");
    renderRoute();
    expect(screen.getByTestId("shared").textContent).toBe("AbC_-9xyzXYZ0123456789");
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(window.location.hash).toBe("#.r1AbC_-9xyzXYZ0123456789");
  });

  it("shows a write-only link's holder the page to send by, opening no clip, its link as written", () => {
    setClientConfig({ basePath: "" });
    window.history.replaceState(null, "", "/clip#.w1AbC_-9xyzXYZ0123456789");
    renderRoute();
    expect(screen.getByTestId("sender").textContent).toBe("AbC_-9xyzXYZ0123456789");
    expect(screen.queryByTestId("shared")).toBeNull();
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(window.location.hash).toBe("#.w1AbC_-9xyzXYZ0123456789");
  });

  it.each([
    ["shared", "#.r1AbC_-9xyzXYZ0123456789", "false"],
    ["shared", "#.r1AbC_-9xyzXYZ0123456789.e1", "true"],
    ["sender", "#.w1AbC_-9xyzXYZ0123456789", "false"],
    ["sender", "#.w1AbC_-9xyzXYZ0123456789.e1", "true"],
  ])(
    "tells the %s page of %s whether its link says the clip is encrypted: %s",
    (view, hash, says) => {
      setClientConfig({ basePath: "" });
      window.history.replaceState(null, "", `/clip${hash}`);
      renderRoute();
      expect(screen.getByTestId(view).dataset.encrypted).toBe(says);
      expect(screen.getByTestId(view).textContent).toBe("AbC_-9xyzXYZ0123456789");
      expect(window.location.hash).toBe(hash);
    },
  );
});

describe("the address bar", () => {
  const renderRoute = () =>
    render(
      <LocaleProvider locale="en">
        <ClipRoute />
      </LocaleProvider>,
    );

  it.each([
    ["", "/clip#My-Clip", "/clip#my-clip"],
    ["", "/clip?from=qr#My%2Dclip", "/clip?from=qr#my-clip"],
    ["/paste", "/paste/Clip#my-clip", "/paste/clip#my-clip"],
    ["/paste", "/PASTE/clip#my-clip", "/paste/clip#my-clip"],
    ["", "/clip#My-Clip.k1AbC_-9xyzXYZ0123456789", "/clip#my-clip.k1AbC_-9xyzXYZ0123456789"],
  ])(
    "below %j, writes %s as the app writes the link, %s, in its place",
    (basePath, opened, link) => {
      setClientConfig({ basePath });
      window.history.replaceState(null, "", opened);
      const start = window.history.length;
      renderRoute();
      const { pathname, search, hash } = window.location;
      expect(pathname + search + hash).toBe(link);
      expect(window.history.length).toBe(start);
      expect(screen.getByTestId("editor").textContent).toBe("my-clip");
    },
  );

  it("puts the link in place of a fragment edited by hand to name another clip", () => {
    window.history.replaceState(null, "", "/clip#a-b");
    renderRoute();
    act(() => {
      window.history.replaceState(null, "", "/clip#C%2DD");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(window.location.hash).toBe("#c-d");
    expect(screen.getByTestId("editor").textContent).toBe("c-d");
  });

  it("leaves the link another move put there when the router shows the page again", () => {
    window.history.replaceState(null, "", "/clip#a-b");
    // As Next.js shows a kept page for another clip's link: rendered at the old URL, which its
    // own history call, telling no one, moves in the same commit.
    function MovesTo({ path }: { path: string }) {
      useLayoutEffect(() => window.history.pushState(null, "", path), [path]);
      return null;
    }
    const page = (mode: "visible" | "hidden", moveTo?: string) => (
      <LocaleProvider locale="en">
        <Activity mode={mode}>
          <ClipRoute />
        </Activity>
        {moveTo && <MovesTo path={moveTo} />}
      </LocaleProvider>
    );
    const { rerender } = render(page("visible"));
    rerender(page("hidden"));
    rerender(page("visible", "/clip#c-d"));
    expect(window.location.hash).toBe("#c-d");
    expect(screen.getByTestId("editor").textContent).toBe("c-d");
  });

  it.each([
    ["", "/clip#my-clip"],
    ["/paste", "/paste/clip?from=qr#my-clip"],
    ["", "/clip#my-clip.k1AbC_-9xyzXYZ0123456789"],
  ])("below %j, leaves the link %s as it is", (basePath, link) => {
    setClientConfig({ basePath });
    window.history.replaceState(null, "", link);
    const replace = vi.spyOn(window.history, "replaceState");
    renderRoute();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByTestId("editor").textContent).toBe("my-clip");
  });

  it.each(["/my-clip", "/a_b", "/clip#my-clip.", "/clip"])(
    "leaves %s, which names no clip, as it is",
    (url) => {
      window.history.replaceState(null, "", url);
      const replace = vi.spyOn(window.history, "replaceState");
      renderRoute();
      expect(replace).not.toHaveBeenCalled();
      expect(screen.getByRole("heading").textContent).toBe("That isn't a valid clip name");
    },
  );
});

describe("a URL that names no clip", () => {
  it.each([
    ["/clip#a_b", "That isn't a valid clip name", "Not a clip"],
    ["/clip#my-clip.k2abc", "This link needs a newer version of the site", "Link not supported"],
    ["/clip#my-clip.k1abc", "This link is incomplete", "Link incomplete"],
    ["/clip#.w1abc", "This link is incomplete", "Link incomplete"],
  ])("at %s says %j", (url, heading, title) => {
    window.history.replaceState(null, "", url);
    render(
      <LocaleProvider locale="en">
        <ClipRoute />
      </LocaleProvider>,
    );
    expect(screen.getByRole("heading").textContent).toBe(heading);
    expect(document.title.startsWith(title)).toBe(true);
    expect(screen.queryByTestId("editor")).toBeNull();
  });
});
