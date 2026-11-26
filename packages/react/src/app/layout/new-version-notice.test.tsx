// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "#/shared/i18n";
import { VERSION_CHECK_MS } from "./new-version";
import { NewVersionNotice } from "./new-version-notice";

const fetchMock = vi.fn(() => Promise.resolve(Response.json({ version: "dpl_new" })));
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

const deployed = () => act(() => vi.advanceTimersByTimeAsync(VERSION_CHECK_MS));

describe("NewVersionNotice", () => {
  it("says nothing until the site is deployed again", async () => {
    renderNotice("dpl_old");
    expect(screen.getByRole("status").textContent).toBe("");
    await deployed();
    expect(screen.getByRole("status").textContent).toContain("A new version of the site is out.");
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
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("never asks when the page has no deployment name", async () => {
    renderNotice(null);
    await deployed();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("");
  });
});
