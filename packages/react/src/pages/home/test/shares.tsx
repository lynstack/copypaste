import { render, screen } from "@testing-library/react";
import { beforeEach, vi } from "vitest";
import { fakeIndexedDb } from "../../../../test/fake-indexed-db";
import { runShareWorker, type SharedFields, sharePost } from "../../../../test/share-worker-double";
import { CreateClipForm } from "../ui/create-clip-form";

/**
 * This browser's storage for the tests of a file, fresh before each, with what another app shares
 * kept in it as the share worker keeps it (`share`).
 */
export function sharesInBrowser() {
  const browser = { fake: fakeIndexedDb() };
  beforeEach(() => {
    browser.fake = fakeIndexedDb();
    vi.stubGlobal("indexedDB", browser.fake.factory);
  });
  return {
    get fake() {
      return browser.fake;
    },
    share: async (fields: SharedFields) => {
      await runShareWorker(browser.fake)(sharePost(fields));
    },
  };
}

/** The form, once the tab knows the test site's limits: its hint shows them. */
export async function renderForm() {
  const shown = render(<CreateClipForm />);
  await screen.findByText(/Paste or drop files to attach them/);
  return shown;
}

export const field = () => screen.getByPlaceholderText<HTMLTextAreaElement>(/paste text/i);
export const createButton = () => screen.getByRole("button", { name: "Create clip" });
export const attached = () =>
  [...(screen.queryByRole("list", { name: "Attached files" })?.querySelectorAll("li") ?? [])].map(
    (chip) => chip.querySelector(".truncate")?.textContent,
  );
export const offered = () => screen.queryAllByRole("button", { name: "Add to clip" });
/** The line at the top of the paste box saying it holds a share. */
export const filledMark = () => screen.queryByText("Nothing is sent until you create the clip");
