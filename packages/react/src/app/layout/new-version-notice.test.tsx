// @vitest-environment jsdom
import { announcedLines } from "@copypaste/ui/live-announcer";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider, MESSAGES } from "#/shared/i18n";
import { VERSION_CHECK_MS } from "./new-version";
import { NewVersionNotice } from "./new-version-notice";
import { appVersionResponse } from "../../../test/app-version-response";

const fetchMock = vi.fn(() => Promise.resolve(appVersionResponse("dpl_new")));
const reload = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { ...window.location, reload });
});

afterEach(() => {
  cleanup();
  fetchMock.mockClear();
  reload.mockClear();
});

const renderNotice = (version: string | null) =>
  render(
    <LocaleProvider locale="en">
      <NewVersionNotice version={version} />
    </LocaleProvider>,
  );

const AVAILABLE = MESSAGES.en.site.newVersion.available;
/** The notice's words where the page shows them; null: not shown. */
const shownWords = () => screen.queryByText(AVAILABLE, { selector: "p" });

const deployed = () => act(() => vi.advanceTimersByTimeAsync(VERSION_CHECK_MS));

describe("NewVersionNotice", () => {
  it("says nothing until the site is deployed again", async () => {
    renderNotice("dpl_old");
    expect(shownWords()).toBeNull();
    await deployed();
    expect(shownWords()).toBeInstanceOf(HTMLParagraphElement);
    // Read wherever focus is, a modal sheet open over the page or not.
    expect(announcedLines("polite")).toEqual([AVAILABLE]);
  });

  it("reloads only when asked", async () => {
    renderNotice("dpl_old");
    await deployed();
    expect(reload).not.toHaveBeenCalled();
    act(() => screen.getByRole("button", { name: "Reload" }).click());
    expect(reload).toHaveBeenCalledOnce();
  });

  it("goes away when dismissed", async () => {
    renderNotice("dpl_old");
    await deployed();
    act(() => screen.getByRole("button", { name: "Dismiss" }).click());
    expect(shownWords()).toBeNull();
  });

  it("never asks when the page has no deployment name", async () => {
    renderNotice(null);
    await deployed();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(shownWords()).toBeNull();
    expect(announcedLines("polite")).toEqual([]);
  });
});
