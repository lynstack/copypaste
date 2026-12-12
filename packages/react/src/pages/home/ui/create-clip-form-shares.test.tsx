// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { defined } from "@copypaste/vitest-config";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRouter } from "#/shared/navigation";
import { waitingShares } from "#/shared/share-target";
import { CreateClipForm } from "./create-clip-form";
import { resetCreates } from "../../../../test/create-double";
import {
  attached,
  createButton,
  field,
  filledMark,
  offered,
  renderForm,
  sharesInBrowser,
} from "../test/shares";

vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../../test/navigation-double")).navigationDouble(importOriginal),
);
vi.mock("#/shared/api", async (importOriginal) =>
  (await import("../../../../test/create-double")).createDouble(importOriginal),
);

const browser = sharesInBrowser();
const cards = () => screen.queryByRole("list", { name: "Shared from another app" });
/** Text shown on the page, not what the live announcer reads out. */
const OUTSIDE_ANNOUNCER = { ignore: "script, style, [aria-live] *" };

afterEach(() => {
  resetCreates();
  window.history.replaceState(null, "", "/");
});

describe("CreateClipForm with several shares waiting", () => {
  it("offers each on a card, filling none, then adds each when asked, saying so", async () => {
    const user = userEvent.setup();
    await browser.share({ text: "first" });
    await browser.share({ text: "second" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    expect(field().value).toBe("");
    expect(filledMark()).toBeNull();
    expect(announcedLines("polite")).toEqual([]);
    await user.click(defined(offered()[0]));
    expect(document.activeElement).toBe(defined(offered()[0]));
    expect(announcedLines("polite")).toEqual(["Added. Choose the clip's options, then create it."]);
    await user.click(defined(offered()[0]));
    expect(document.activeElement).toBe(createButton());
    expect(field().value).toBe("first\nsecond");
    expect(filledMark()).toBeNull();
    expect(useRouter().prefetch).toHaveBeenCalledWith("/clip");
  });

  it("moves focus to the share before the last one added", async () => {
    const user = userEvent.setup();
    await browser.share({ text: "first" });
    await browser.share({ text: "second" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    await user.click(defined(offered()[1]));
    expect(field().value).toBe("second");
    expect(document.activeElement).toBe(defined(offered()[0]));
  });

  it("adds a share of files alone, leaving the text there as it was", async () => {
    const user = userEvent.setup();
    await browser.share({ files: [new File(["x"], "a.png"), new File(["y"], "b.pdf")] });
    await browser.share({ text: "other" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    const card = defined(cards()?.querySelector("li") ?? undefined);
    expect(card.textContent).toContain("2 files: a.png, b.pdf");
    expect(card.textContent).toContain("No text");
    await user.type(field(), "mine");
    await user.click(defined(offered()[0]));
    expect(field().value).toBe("mine");
    expect(attached()).toEqual(["a.png", "b.pdf"]);
  });

  it("attaches only the files of a share of files alone beside text over the limit", async () => {
    const user = userEvent.setup();
    await browser.share({ files: [new File(["x"], "a.png")] });
    await browser.share({ text: "other" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    const tooLong = "z".repeat(TEST_SITE_LIMITS.maxTextBytes + 1);
    // Typed rather than pasted, which would attach it as a file.
    fireEvent.change(field(), { target: { value: tooLong } });
    await user.click(defined(offered()[0]));
    expect(attached()).toEqual(["a.png"]);
    expect(field().value).toBe(tooLong);
  });

  it("names no files of a share of text alone", async () => {
    await browser.share({ text: "only words" });
    await browser.share({ text: "more words" });
    await renderForm();
    await screen.findByText("only words");
    expect(cards()?.textContent).not.toMatch(/file/);
  });

  it("deletes a share discarded, moving focus to the next share's Add", async () => {
    const user = userEvent.setup();
    await browser.share({ text: "first" });
    await browser.share({ text: "second" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    await user.click(defined(screen.getAllByRole("button", { name: "Discard" })[0]));
    expect(document.activeElement).toBe(defined(offered()[0]));
    expect(screen.queryByText("first")).toBeNull();
    await waitFor(async () =>
      expect((await waitingShares()).map((s) => s.text)).toEqual(["second"]),
    );
    expect(field().value).toBe("");
  });

  it("offers a share discarded again on a page shown again when it couldn't be deleted", async () => {
    const user = userEvent.setup();
    await browser.share({ text: "stays" });
    await browser.share({ text: "other" });
    const first = await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    browser.fake.env.failNext = true;
    await user.click(defined(screen.getAllByRole("button", { name: "Discard" })[0]));
    await waitFor(() => expect(browser.fake.env.failNext).toBe(false));
    first.unmount();
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
  });

  it("says on its card why a share can't go whole, until another is acted on", async () => {
    const user = userEvent.setup();
    const tooBig = new File([new Uint8Array(TEST_SITE_LIMITS.maxFileBytes + 1)], "video.mp4");
    await browser.share({ text: "caption", files: [tooBig] });
    await browser.share({ text: "fits" });
    await browser.share({ text: "unwanted" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(3));
    await user.click(defined(offered()[0]));
    const why = screen.getByRole("alert");
    expect(defined(cards()?.querySelector("li") ?? undefined).contains(why)).toBe(true);
    expect(why.textContent).toMatch(/^Nothing was added\. .*video\.mp4/);
    await user.click(defined(screen.getAllByRole("button", { name: "Discard" })[2]));
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(defined(offered()[0]));
    screen.getByRole("alert");
    await user.click(defined(offered()[1]));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field().value).toBe("fits");
  });

  it("tells each share's buttons apart by what the share holds", async () => {
    await browser.share({ text: "words", files: [new File(["x"], "a.png")] });
    await browser.share({ text: "other" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    for (const name of ["Add to clip", "Discard"]) {
      const button = defined(screen.getAllByRole("button", { name })[0]);
      const ids = (button.getAttribute("aria-describedby") ?? "").split(" ");
      const said = ids.map((id) => document.getElementById(id)?.textContent).join(" ");
      expect(said).toMatch(/words.*a\.png/);
    }
  });

  it("attaches shared text as a file when it won't fit beside the text there", async () => {
    const user = userEvent.setup();
    await browser.share({ text: "y".repeat(TEST_SITE_LIMITS.maxTextBytes - 2) });
    await browser.share({ text: "other" });
    await renderForm();
    await waitFor(() => expect(offered()).toHaveLength(2));
    await user.type(field(), "abc");
    await user.click(defined(offered()[0]));
    expect(field().value).toBe("abc");
    expect(attached()).toHaveLength(1);
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContainEqual(
      expect.stringMatching(/over 8 KB, so it was attached as/),
    );
  });
});

describe("CreateClipForm told a share didn't arrive", () => {
  it.each([
    ["failed", "What you shared didn't arrive. Share it again."],
    ["too_large", "What you shared is over 128 MB. Attach it on this page instead."],
  ])("says why (%s), once, until dismissed", async (error, words) => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", `/?share_error=${error}&lang=vi`);
    await renderForm();
    await screen.findByText(words, OUTSIDE_ANNOUNCER);
    expect(announcedLines("assertive")).toEqual([words]);
    expect(window.location.search).toBe("?lang=vi");
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(words, OUTSIDE_ANNOUNCER)).toBeNull();
  });

  it("says why under StrictMode, whose effects run twice", async () => {
    window.history.replaceState(null, "", "/?share_error=failed");
    render(
      <StrictMode>
        <CreateClipForm />
      </StrictMode>,
    );
    await screen.findByText("What you shared didn't arrive. Share it again.", OUTSIDE_ANNOUNCER);
  });

  it("says nothing of a value it doesn't know, taking it off the address too", async () => {
    window.history.replaceState(null, "", "/?share_error=other");
    await renderForm();
    expect(window.location.search).toBe("");
    expect(screen.queryByText(/What you shared/, OUTSIDE_ANNOUNCER)).toBeNull();
  });

  it("opens no storage when no share ever reached the browser", async () => {
    await renderForm();
    expect(browser.fake.dbs.size).toBe(0);
    expect(cards()).toBeNull();
  });
});
