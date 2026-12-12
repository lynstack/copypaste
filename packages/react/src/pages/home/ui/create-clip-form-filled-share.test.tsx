// @vitest-environment jsdom
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { announcedLines } from "@copypaste/ui/live-announcer";
import { defined } from "@copypaste/vitest-config";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { takeHandedOffFiles } from "#/entities/clip";
import type * as SharedApi from "#/shared/api";
import { useRouter } from "#/shared/navigation";
import { waitingShares } from "#/shared/share-target";
import { CreateClipForm } from "./create-clip-form";
import { resetCreates, sentCreates } from "../../../../test/create-double";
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

/** Lets the shares be found and every effect they set off run, as a negative check needs. */
const effectsSettled = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)));

afterEach(() => {
  resetCreates();
});

describe("CreateClipForm opened with one share waiting", () => {
  it("fills the empty form with it, sends it only on Create, then deletes it", async () => {
    const user = userEvent.setup();
    await browser.share({
      title: "A page",
      text: "https://a.example",
      files: [new File(["x"], "a.png")],
    });
    await renderForm();
    await waitFor(() => expect(field().value).toBe("A page\nhttps://a.example"));
    expect(attached()).toEqual(["a.png"]);
    expect(filledMark()).not.toBeNull();
    screen.getByText("Shared from another app");
    expect(offered()).toEqual([]);
    expect(document.activeElement).toBe(createButton());
    expect(announcedLines("polite")).toEqual(["Added. Choose the clip's options, then create it."]);
    expect(sentCreates).toEqual([]);
    expect(await waitingShares()).toHaveLength(1);

    await user.click(createButton());
    await waitFor(() => expect(useRouter().push).toHaveBeenCalledTimes(1));
    const sent = defined(sentCreates[0]);
    expect(sent.body).toMatchObject({ content: "A page\nhttps://a.example" });
    expect(takeHandedOffFiles(sent.slug).map((f) => f.name)).toEqual(["a.png"]);
    await waitFor(async () => expect(await waitingShares()).toEqual([]));
    expect(filledMark()).toBeNull();
  });

  it("takes all of it out of the form on Discard, and deletes it", async () => {
    const user = userEvent.setup();
    await browser.share({ text: "unwanted", files: [new File(["x"], "a.png")] });
    await renderForm();
    await waitFor(() => expect(field().value).toBe("unwanted"));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(field().value).toBe("");
    expect(attached()).toEqual([]);
    expect(filledMark()).toBeNull();
    expect(document.activeElement).toBe(createButton());
    await waitFor(async () => expect(await waitingShares()).toEqual([]));
  });

  it.each([
    ["typing", async (user: ReturnType<typeof userEvent.setup>) => user.type(field(), "!")],
    [
      "removing a file",
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole("button", { name: "Remove a.png" })),
    ],
    [
      "pasting a file",
      async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(field());
        await user.paste({
          files: [new File(["y"], "b.png", { type: "image/png" })],
          types: ["Files"],
        } as unknown as DataTransfer);
      },
    ],
  ])("leaves the form the person's own after %s, Discard gone", async (_, change) => {
    const user = userEvent.setup();
    await browser.share({ text: "shared", files: [new File(["x"], "a.png")] });
    await renderForm();
    await waitFor(() => expect(filledMark()).not.toBeNull());
    await change(user);
    expect(filledMark()).toBeNull();
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    expect(await waitingShares()).toHaveLength(1);
  });

  it.each([
    ["typed in", () => fireEvent.change(field(), { target: { value: "mine" } })],
    [
      "given a file",
      () =>
        fireEvent.paste(field(), {
          clipboardData: {
            files: [new File(["x"], "b.png", { type: "image/png" })],
            types: ["Files"],
          },
        }),
    ],
  ])("keeps it on a card when the form was %s before it was found", async (_, change) => {
    await browser.share({ text: "shared" });
    render(<CreateClipForm />);
    change();
    // The card shows once the share is found; the fill would run in the effects that follow.
    await waitFor(() => expect(offered()).toHaveLength(1));
    await act(async () => {});
    expect(field().value).not.toContain("shared");
    expect(filledMark()).toBeNull();
  });

  it("fills it once the site's limits came, found before them", async () => {
    const actual = await vi.importActual<typeof SharedApi>("#/shared/api");
    let answer: (value: { limits: typeof TEST_SITE_LIMITS }) => void = () => {};
    vi.mocked(actual.api.siteSettings).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await browser.share({ text: "late limits" });
    render(<CreateClipForm />);
    // The share is found while the limits are still asked for.
    await waitFor(() => expect(screen.queryByText(/Paste or drop files/)).toBeNull());
    await effectsSettled();
    expect(field().value).toBe("");
    answer({ limits: TEST_SITE_LIMITS });
    await waitFor(() => expect(field().value).toBe("late limits"));
    expect(offered()).toEqual([]);
  });

  it("fills a share of files alone, readying the clip page", async () => {
    await browser.share({ files: [new File(["x"], "a.png"), new File(["y"], "b.png")] });
    await renderForm();
    await waitFor(() => expect(attached()).toEqual(["a.png", "b.png"]));
    expect(field().value).toBe("");
    expect(filledMark()).not.toBeNull();
    expect(useRouter().prefetch).toHaveBeenCalledExactlyOnceWith("/clip");
  });

  it("fills text too long for a clip as a file, saying so", async () => {
    await browser.share({ text: "y".repeat(TEST_SITE_LIMITS.maxTextBytes + 1) });
    await renderForm();
    await waitFor(() => expect(attached()).toHaveLength(1));
    expect(field().value).toBe("");
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContainEqual(
      expect.stringMatching(/over 8 KB, so it was attached as/),
    );
  });

  it("fills a page shown again with it until its clip is created", async () => {
    await browser.share({ text: "kept" });
    const first = await renderForm();
    await waitFor(() => expect(field().value).toBe("kept"));
    first.unmount();
    await renderForm();
    await waitFor(() => expect(field().value).toBe("kept"));
  });

  it("fills it once under StrictMode, whose effects run twice", async () => {
    await browser.share({ text: "once" });
    render(
      <StrictMode>
        <CreateClipForm />
      </StrictMode>,
    );
    await waitFor(() => expect(field().value).toBe("once"));
    expect(offered()).toEqual([]);
  });

  it("offers on a card one the form can't take whole, saying why, filling none of it", async () => {
    const user = userEvent.setup();
    const tooBig = new File([new Uint8Array(TEST_SITE_LIMITS.maxFileBytes + 1)], "video.mp4");
    await browser.share({ text: "caption", files: [new File(["x"], "a.png"), tooBig] });
    await renderForm();
    const why = await screen.findByRole("alert");
    expect(why.textContent).toMatch(/^Nothing was added\. .*video\.mp4/);
    expect(field().value).toBe("");
    expect(attached()).toEqual([]);
    expect(filledMark()).toBeNull();
    expect(offered()).toHaveLength(1);

    await user.type(field(), "other");
    await user.click(createButton());
    await waitFor(() => expect(useRouter().push).toHaveBeenCalledTimes(1));
    expect((await waitingShares()).map((s) => s.text)).toEqual(["caption"]);
  });

  it("offers it again on a page shown again when it couldn't be deleted once its clip was made", async () => {
    const user = userEvent.setup();
    await browser.share({ text: "stays" });
    const first = await renderForm();
    await waitFor(() => expect(field().value).toBe("stays"));
    browser.fake.env.failNext = true;
    await user.click(createButton());
    await waitFor(() => expect(useRouter().push).toHaveBeenCalled());
    await waitFor(() => expect(browser.fake.env.failNext).toBe(false));
    first.unmount();
    await renderForm();
    await waitFor(() => expect(field().value).toBe("stays"));
  });
});
