// @vitest-environment jsdom
import { NO_FILES } from "@copypaste/core/limits";
import { TEST_SITE_LIMITS } from "@copypaste/protocol/cases";
import { defined } from "@copypaste/vitest-config";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type * as SharedApi from "#/shared/api";
import { RESEND_BASE_MS, takeClip } from "#/shared/api";
import type * as SharedCrypto from "#/shared/crypto";
import { tabKeys } from "#/shared/crypto";
import { requestNewClip } from "#/shared/lib";
import { useRouter } from "#/shared/navigation";
import { buttonVariants } from "#/shared/ui";
import { CreateClipForm } from "./create-clip-form";
import {
  beforeAnswers,
  CREATED_AT,
  createdClip,
  resetCreates,
  sentCreates,
} from "../../../../test/create-double";

const saved = () => sentCreates.map(({ body }) => body);
const savedTo = () => sentCreates.map(({ slug }) => slug);
const keys = () => sentCreates.map(({ idempotencyKey }) => idempotencyKey);
const RETRYING = "The server hasn't created the clip yet. Trying again…";
const derivedWith: number[] = [];
/** The passphrase each slot key was derived from. */
const derivedFrom: string[] = [];

vi.mock("#/shared/navigation", async (importOriginal) =>
  (await import("../../../../test/navigation-double")).navigationDouble(importOriginal),
);
vi.mock("#/shared/crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof SharedCrypto>();
  return {
    ...actual,
    // PBKDF2 at its real count is slow by design: the slot's key is made at one, and the count
    // asked for told.
    passphraseSlotKeys: async (passphrase: string, salt: string, iterations: number) => {
      derivedWith.push(iterations);
      derivedFrom.push(passphrase);
      return actual.passphraseSlotKeys(passphrase, salt, 1);
    },
    encryptText: async (_key: CryptoKey, text: string) => `enc:${text}`,
  };
});
vi.mock("#/shared/api", async (importOriginal) =>
  (await import("../../../../test/create-double")).createDouble(importOriginal),
);

afterEach(() => {
  resetCreates();
  derivedWith.length = 0;
  derivedFrom.length = 0;
});

/** Opens the encryption's panel and waits until it holds focus, ready for keys. */
async function openEncryption(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /^Encryption/ }));
  const panel = await screen.findByRole("dialog", { name: "Encryption" });
  await waitFor(() => expect(panel.contains(document.activeElement)).toBe(true));
  return panel;
}

/** Chooses a passphrase in the encryption's panel and types `passphrase`. */
async function typePassphrase(user: ReturnType<typeof userEvent.setup>, passphrase: string) {
  await openEncryption(user);
  await user.click(screen.getByText("Passphrase", { selector: "[data-part=item-text]" }));
  await user.type(screen.getByPlaceholderText("Passphrase"), passphrase);
}

/** Picks the lifetime named `choice` from the lifetime chip's menu. */
async function chooseLifetime(user: ReturnType<typeof userEvent.setup>, choice: string) {
  await user.click(screen.getByRole("button", { name: /^(Expires in|Kept while)/ }));
  await user.click(await screen.findByRole("menuitemradio", { name: choice }));
}

/** The form, once the tab knows the test site's limits: its hint shows them. */
async function renderForm() {
  render(<CreateClipForm />);
  await screen.findByText(/Paste or drop files to attach them/);
}

describe("CreateClipForm", () => {
  it("creates the clip with the text typed before the page's scripts ran", async () => {
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(<CreateClipForm />);
    screen.getByLabelText<HTMLTextAreaElement>("Text to share").value = "typed early";
    render(<CreateClipForm />, { container, hydrate: true });
    await screen.findByText(/Paste or drop files to attach them/);
    await userEvent.setup().click(screen.getByRole("button", { name: "Create clip" }));
    await waitFor(() => expect(saved()).toMatchObject([{ content: "typed early" }]));
  });

  it("asks before the page is left while it holds words not yet in a clip", async () => {
    const user = userEvent.setup();
    await renderForm();
    const leave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(leave()).toBe(true);
    await user.type(screen.getByPlaceholderText(/paste text/i), "draft");
    expect(leave()).toBe(false);
    await user.clear(screen.getByPlaceholderText(/paste text/i));
    expect(leave()).toBe(true);
  });

  it("asks before the page is left while it holds only files not yet in a clip", async () => {
    const user = userEvent.setup();
    await renderForm();
    const leave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    fireEvent.paste(screen.getByPlaceholderText(/paste text/i), {
      clipboardData: { files: [new File(["x"], "a.png", { type: "image/png" })], types: ["Files"] },
    });
    await screen.findByRole("button", { name: "Remove a.png" });
    expect(leave()).toBe(false);
    await user.click(screen.getByRole("button", { name: "Remove a.png" }));
    expect(leave()).toBe(true);
  });

  it("names a pasted screenshot, keeping the name of a file dropped", async () => {
    await renderForm();
    const field = screen.getByPlaceholderText(/paste text/i);
    const shot = () => new File(["x"], "image.png", { type: "image/png" });
    fireEvent.paste(field, { clipboardData: { files: [shot()], types: ["Files"] } });
    await screen.findByRole("button", { name: /^Remove screenshot-.*\.png$/ });
    const form = defined(field.closest("form") ?? undefined, "the form");
    fireEvent.drop(form, { dataTransfer: { files: [shot()], types: ["Files"] } });
    await screen.findByRole("button", { name: "Remove image.png" });
  });

  it("moves focus to the next attachment, then to Create, when one is removed", async () => {
    const user = userEvent.setup();
    await renderForm();
    const text = screen.getByPlaceholderText(/paste text/i);
    const png = (name: string) => new File(["x"], name, { type: "image/png" });
    fireEvent.paste(text, {
      clipboardData: { files: [png("a.png"), png("b.png")], types: ["Files"] },
    });

    await user.click(await screen.findByRole("button", { name: "Remove a.png" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove b.png" }));
    await user.click(screen.getByRole("button", { name: "Remove b.png" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Create clip" }));
  });

  it("encrypts a new clip in a passphrase slot at the current iteration count", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await typePassphrase(user, "s3cret");
    await user.click(screen.getByRole("button", { name: "Create clip" }));

    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(derivedWith).toEqual([600_000]);
    expect(saved()[0]).toMatchObject({
      content: "enc:secret",
      encrypted: true,
      keySlots: [expect.objectContaining({ kind: "passphrase", kdfIterations: 600_000 })],
      keyProof: expect.stringMatching(/^[\w-]{43}$/),
    });
  });

  it("encrypts a new clip under the passphrase it generated, shown to be copied first", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await openEncryption(user);
    await user.click(screen.getByText("Passphrase", { selector: "[data-part=item-text]" }));
    const field = screen.getByPlaceholderText<HTMLInputElement>("Passphrase");
    const advice = () => document.getElementById(field.getAttribute("aria-describedby") ?? "");
    expect(advice()?.textContent).toBe("Use 15 characters or more.");

    await user.click(screen.getByRole("button", { name: "Generate one" }));
    const generated = field.value;
    expect(generated).toMatch(/^[0-9a-hjkmnp-tv-z]{4}(-[0-9a-hjkmnp-tv-z]{4}){4}$/);
    expect(field.type).toBe("text");
    expect(advice()?.textContent).toBe("Copy it now: it isn't shown again.");

    // The panel closes over the field and opens again: the passphrase is still shown, to copy.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Encryption" })).toBeNull());
    await openEncryption(user);
    const again = screen.getByPlaceholderText<HTMLInputElement>("Passphrase");
    expect(again.value).toBe(generated);
    expect(again.type).toBe("text");
    screen.getByRole("button", { name: "Copy" });
    expect(document.getElementById(again.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "Copy it now: it isn't shown again.",
    );

    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(derivedFrom).toEqual([generated]);
    expect(saved()[0]).toMatchObject({ content: "enc:secret", encrypted: true });
  });

  it("encrypts a new clip as a secret link, whose secret only the link it opens carries", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await openEncryption(user);
    await user.click(screen.getByText("Secret link", { selector: "[data-part=item-text]" }));
    // One way to open it: no passphrase beside the link's key.
    expect(screen.queryByPlaceholderText("Passphrase")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Create clip" }));

    await waitFor(() => expect(useRouter().push).toHaveBeenCalledTimes(1));
    const slug = savedTo()[0] ?? "";
    const held = tabKeys().held(slug);
    const secret = held?.opener.kind === "link" ? held.opener.secret : null;
    expect(secret).toMatch(/^[\w-]{22}$/);
    expect(useRouter().push).toHaveBeenCalledExactlyOnceWith(`/clip#${slug}.k1${secret}`);
    expect(saved()[0]).toMatchObject({
      encrypted: true,
      keySlots: [expect.objectContaining({ kind: "link" })],
    });
    expect(JSON.stringify(saved())).not.toContain(String(secret));
    expect(derivedWith).toEqual([]);
  });

  it("hands the new clip's key to its page in this tab, so it opens without the passphrase", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await typePassphrase(user, "s3cret");
    await user.click(screen.getByRole("button", { name: "Create clip" }));

    await waitFor(() => expect(tabKeys().held(savedTo()[0] ?? "")).not.toBeNull());
    expect(tabKeys().held(savedTo()[0] ?? "")).toMatchObject({
      keyId: saved()[0]?.keyId,
      proof: saved()[0]?.keyProof,
      // The slots made for the name it took.
      slots: saved()[0]?.keySlots,
      createdAt: CREATED_AT,
    });
  });

  it("hands the created clip to its page, so it opens without asking the server again", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "hi");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await waitFor(() => expect(useRouter().push).toHaveBeenCalledTimes(1));
    const sent = defined(sentCreates[0]);
    // Its link, and a prefetch of the one page every clip shares: no request names the clip.
    expect(useRouter().push).toHaveBeenCalledExactlyOnceWith(`/clip#${sent.slug}`);
    expect(new Set(vi.mocked(useRouter().prefetch).mock.calls.flat())).toEqual(new Set(["/clip"]));
    expect(await takeClip(sent.slug).res).toEqual({ clip: createdClip(sent.slug, sent.body) });
  });

  it("sends the same create again while its answer is lost, saying so, so it is made once", async () => {
    // The waits between sends, and jsdom's frames with them, which the options panel's focus
    // runs on: so the faked clock advances as time passes.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const { ApiError } = await vi.importActual<typeof SharedApi>("#/shared/api");
    beforeAnswers.push(() => {
      throw new ApiError(408, "timedOut");
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await typePassphrase(user, "s3cret");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await screen.findByText(RETRYING);

    await act(() => vi.advanceTimersByTimeAsync(2 * RESEND_BASE_MS));
    await waitFor(() => expect(saved()).toHaveLength(2));
    expect(savedTo()[1]).toBe(savedTo()[0]);
    expect(saved()[1]).toEqual(saved()[0]);
    expect(keys()[1]).toBe(keys()[0]);
    expect(derivedWith).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText(RETRYING)).toBeNull());
  });

  it("starts fresh once a clip is created, since the page is kept for coming back to", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await typePassphrase(user, "s3cret");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await waitFor(() => expect(saved()).toHaveLength(1));

    const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Create clip" });
    expect(button.disabled).toBe(false);
    expect(screen.getByPlaceholderText<HTMLTextAreaElement>(/paste text/i).value).toBe("");
    screen.getByRole("button", { name: "Expires in 2 hours" });
    screen.getByRole("button", { name: "Encryption" });
  });

  it("takes no files or words while a clip is being created, which would vanish once it is", async () => {
    const user = userEvent.setup();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    beforeAnswers.push(() => held);
    await renderForm();
    const field = screen.getByPlaceholderText<HTMLTextAreaElement>(/paste text/i);
    await user.type(field, "secret");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await screen.findByRole("button", { name: /Creating/ });

    const file = () => new File(["x"], "a.png", { type: "image/png" });
    fireEvent.paste(field, { clipboardData: { files: [file()], types: ["Files"] } });
    const form = field.closest("form");
    if (!form) throw new Error("No form");
    fireEvent.dragOver(form, { dataTransfer: { files: [file()], types: ["Files"] } });
    expect(form.className.split(" ")).not.toContain("border-primary");
    fireEvent.drop(form, { dataTransfer: { files: [file()], types: ["Files"] } });
    expect(screen.queryByRole("button", { name: "Remove a.png" })).toBeNull();
    expect(field.readOnly).toBe(true);

    answer();
    await screen.findByRole("button", { name: "Create clip" });
    expect(field.readOnly).toBe(false);
  });

  it("keeps focus on Create while the clip is created, which a second press doesn't send again", async () => {
    const user = userEvent.setup();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    beforeAnswers.push(() => held);
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    const creating = await screen.findByRole("button", { name: /Creating/ });
    expect(document.activeElement).toBe(creating);
    expect(creating.getAttribute("aria-disabled")).toBe("true");
    await user.click(creating);
    expect(saved()).toHaveLength(1);
    answer();
    await screen.findByRole("button", { name: "Create clip" });
  });

  it("lets no file be removed nor option changed while a clip is being created with them", async () => {
    const user = userEvent.setup();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    beforeAnswers.push(() => held);
    await renderForm();
    const field = screen.getByPlaceholderText<HTMLTextAreaElement>(/paste text/i);
    const file = new File(["x"], "secret.png", { type: "image/png" });
    fireEvent.paste(field, { clipboardData: { files: [file], types: ["Files"] } });
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await screen.findByRole("button", { name: /Creating/ });

    await user.click(screen.getByRole("button", { name: "Remove secret.png" }));
    await user.click(screen.getByRole("button", { name: "Encryption" }));
    await user.click(screen.getByRole("button", { name: "Burn after read" }));
    screen.getByRole("button", { name: "Remove secret.png" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Burn after read" }).getAttribute("aria-pressed"),
    ).toBe("false");

    answer();
    await screen.findByRole("button", { name: "Create clip" });
  });

  it("names what each chip chose, and marks it on once chosen", async () => {
    const user = userEvent.setup();
    await renderForm();
    const lifetime = screen.getByRole("button", { name: "Expires in 2 hours" });
    const burn = screen.getByRole("button", { name: "Burn after read" });
    const encryption = screen.getByRole("button", { name: "Encryption" });
    const on = buttonVariants({ variant: "active", size: "md", className: "min-w-0" });
    const marked = () => [lifetime, burn, encryption].map((chip) => chip.className === on);
    expect(marked()).toEqual([false, false, false]);
    expect(burn.getAttribute("aria-pressed")).toBe("false");

    await user.click(burn);
    expect(burn.getAttribute("aria-pressed")).toBe("true");
    await typePassphrase(user, "s3cret");
    await user.keyboard("{Escape}");
    await chooseLifetime(user, "after 3 days unused");
    screen.getByRole("button", { name: "Kept while in use" });
    screen.getByRole("button", { name: "Encryption: Passphrase" });
    expect(marked()).toEqual([true, true, true]);
  });

  it("creates no clip from a passphrase chosen but not typed, and says what to do", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await typePassphrase(user, "s3cret");
    await user.clear(screen.getByPlaceholderText("Passphrase"));
    // Not encrypting yet: the chip doesn't say it is.
    screen.getByRole("button", { name: "Encryption" });
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("alert").textContent).toBe(
      "Type a passphrase, or turn encryption off.",
    );
    await screen.findByRole("dialog", { name: "Encryption" });
    expect(saved()).toHaveLength(0);

    await user.type(screen.getByPlaceholderText("Passphrase"), "s3cret");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toMatchObject({ encrypted: true });
  });

  it("creates no encrypted clip from a passphrase typed under a choice since turned off", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "plain");
    await typePassphrase(user, "s3cret");
    await user.click(screen.getByText("Off", { selector: "[data-part=item-text]" }));
    screen.getByRole("button", { name: "Encryption" });
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toMatchObject({ content: "plain", encrypted: false });
  });

  it.each([
    ["in 30 minutes", "Expires in 30 minutes"],
    ["in 2 days", "Expires in 2 days"],
    ["after 3 days unused", "Kept while in use"],
  ])("names the lifetime chosen as %s on its chip", async (choice, name) => {
    const user = userEvent.setup();
    await renderForm();
    await chooseLifetime(user, choice);
    screen.getByRole("button", { name });
  });

  it.each([
    ["plain", "", "a\uFFFDb"],
    ["encrypted", "s3cret", "enc:a\uFFFDb"],
  ])(
    "creates a %s clip with each character no clip can store shown as U+FFFD",
    async (_kind, passphrase, content) => {
      const user = userEvent.setup();
      await renderForm();
      fireEvent.change(screen.getByPlaceholderText(/paste text/i), {
        target: { value: "a\u0000b" },
      });
      if (passphrase) await typePassphrase(user, passphrase);
      await user.click(screen.getByRole("button", { name: "Create clip" }));
      await waitFor(() => expect(saved()).toHaveLength(1));
      expect(saved()[0]?.content).toBe(content);
    },
  );

  it("creates a clip before the limits came, asking for no lifetime: the site's default", async () => {
    const user = userEvent.setup();
    render(<CreateClipForm />);
    expect(screen.queryByText(/Paste or drop files to attach them/)).toBeNull();
    await user.type(screen.getByPlaceholderText(/paste text/i), "hi");
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).not.toHaveProperty("ttlMinutes");
  });

  it("goes back to the site's default once the site stops offering the lifetime chosen", async () => {
    const user = userEvent.setup();
    await renderForm();
    await chooseLifetime(user, "in 2 days");
    screen.getByRole("button", { name: "Expires in 2 days" });
    const actual = await vi.importActual<typeof SharedApi>("#/shared/api");
    const fewer = { ...TEST_SITE_LIMITS, lifetimes: [30, 120, null] };
    vi.mocked(actual.api.siteSettings).mockResolvedValue({ limits: fewer });
    await act(() => actual.siteLimits.load({ fresh: true }));
    screen.getByRole("button", { name: "Expires in 2 hours" });
  });

  it("asks for the lifetime chosen", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "hi");
    await chooseLifetime(user, "in 2 days");
    await user.click(screen.getByRole("button", { name: /Create clip/ }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toMatchObject({ ttlMinutes: 2880 });
  });

  it("keeps the encryption chosen once its panel closes, and closes it to create", async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.type(screen.getByPlaceholderText(/paste text/i), "secret");
    await typePassphrase(user, "s3cret");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    screen.getByRole("button", { name: "Encryption: Passphrase" });

    await openEncryption(user);
    await user.type(screen.getByPlaceholderText("Passphrase"), "{Enter}");
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toMatchObject({ encrypted: true });
    // Closed, so it hides neither an error nor the page someone comes back to.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("refuses text too large for a clip and offers to move it into a file", async () => {
    const user = userEvent.setup();
    await renderForm();
    const tooLarge = "a".repeat(TEST_SITE_LIMITS.maxTextBytes + 1);
    fireEvent.change(screen.getByPlaceholderText(/paste text/i), { target: { value: tooLarge } });
    screen.getByText(/over the 8 KB limit/);

    await user.click(screen.getByRole("button", { name: "Create clip" }));
    expect(screen.getByRole("alert").textContent).toMatch(/over 8 KB/);
    expect(saved()).toEqual([]);

    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContain(
      "Your text is over 8 KB. Shorten it, or move it into a file.",
    );

    await user.click(screen.getByRole("button", { name: "Move text to a file" }));
    expect(screen.getByPlaceholderText<HTMLTextAreaElement>(/paste text/i).value).toBe("");
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Remove text-.*\.txt$/);
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContainEqual(
      expect.stringMatching(/^Your text was moved into text-.*\.txt\.$/),
    );
    expect(screen.getByRole("list", { name: "Attached files" }).textContent).toMatch(
      /text-.*\.txt/,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers no file on a site that takes none, and says so of one dropped", async () => {
    const user = userEvent.setup();
    const actual = await vi.importActual<typeof SharedApi>("#/shared/api");
    const noFiles = { ...TEST_SITE_LIMITS, maxFiles: NO_FILES };
    vi.mocked(actual.api.siteSettings).mockResolvedValue({ limits: noFiles });
    render(<CreateClipForm />);
    await screen.findByText("Tip: press Ctrl/⌘ + Enter.");
    expect(screen.queryByText(/files/)).toBeNull();
    const field = screen.getByPlaceholderText<HTMLTextAreaElement>("Paste text to share…");
    const resting = defined(field.closest("form") ?? undefined, "the form").className;

    const shot = () => new File(["x"], "image.png", { type: "image/png" });
    // A drop is still claimed, so the browser never opens the file and leaves the page.
    const form = defined(field.closest("form") ?? undefined, "the form");
    const files = { files: [shot()], types: ["Files"] };
    expect(fireEvent.dragOver(form, { dataTransfer: files })).toBe(false);
    expect(form.className).toBe(resting);
    expect(fireEvent.drop(form, { dataTransfer: files })).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe("This site doesn't take files.");
    expect(screen.queryByRole("list", { name: "Attached files" })).toBeNull();

    // Text too large is pasted as text, and nothing offers to move it into a file.
    const tooLarge = "a".repeat(TEST_SITE_LIMITS.maxTextBytes + 1);
    const pasted = fireEvent.paste(field, {
      clipboardData: { files: [], types: ["text/plain"], getData: () => tooLarge },
    });
    expect(pasted).toBe(true);
    fireEvent.change(field, { target: { value: tooLarge } });
    expect(screen.queryByRole("button", { name: "Move text to a file" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Create clip" }));
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toContain(
      "Your text is over 8 KB. Shorten it.",
    );
    expect(saved()).toEqual([]);
  });

  it("says a site that takes no files takes none of one pasted", async () => {
    const actual = await vi.importActual<typeof SharedApi>("#/shared/api");
    const noFiles = { ...TEST_SITE_LIMITS, maxFiles: NO_FILES };
    vi.mocked(actual.api.siteSettings).mockResolvedValue({ limits: noFiles });
    render(<CreateClipForm />);
    const field = await screen.findByPlaceholderText("Paste text to share…");
    const files = {
      files: [new File(["x"], "image.png", { type: "image/png" })],
      types: ["Files"],
    };
    expect(fireEvent.paste(field, { clipboardData: files })).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe("This site doesn't take files.");
    expect(screen.queryByRole("list", { name: "Attached files" })).toBeNull();
  });

  it("attaches pasted text too large for a clip as a file, typed by its content", async () => {
    await renderForm();
    const field = screen.getByPlaceholderText<HTMLTextAreaElement>(/paste text/i);
    const json = JSON.stringify({ items: "x".repeat(TEST_SITE_LIMITS.maxTextBytes) });
    const event = fireEvent.paste(field, {
      clipboardData: { files: [], types: ["text/plain"], getData: () => json },
    });

    expect(event).toBe(false);
    expect(field.value).toBe("");
    expect(screen.getByRole("list", { name: "Attached files" }).textContent).toMatch(/\.json/);
    expect(screen.getAllByRole("status").map((s) => s.textContent)).toContainEqual(
      expect.stringMatching(/over 8 KB, so it was attached as/),
    );
  });

  it("pastes text that fits as text", async () => {
    await renderForm();
    const field = screen.getByPlaceholderText(/paste text/i);
    const event = fireEvent.paste(field, {
      clipboardData: { files: [], types: ["text/plain"], getData: () => "short" },
    });
    expect(event).toBe(true);
    expect(screen.queryByRole("list", { name: "Attached files" })).toBeNull();
  });
});

describe("the header's New clip", () => {
  /** The browser's motion setting, and what the paste box was asked to do. */
  function stubMotion(reduce: boolean) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduced-motion") && reduce,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const scrolled = vi.fn();
    const animated = vi.fn();
    Object.assign(HTMLElement.prototype, { scrollIntoView: scrolled, animate: animated });
    onTestFinished(() => {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
      Reflect.deleteProperty(HTMLElement.prototype, "animate");
    });
    return { scrolled, animated };
  }

  it.each([
    [false, "smooth", 1],
    [true, "auto", 0],
  ] as const)(
    "brings the caret to the paste box, motion reduced: %s",
    (reduce, behavior, outlines) => {
      const { scrolled, animated } = stubMotion(reduce);
      const goHome = vi.fn();
      render(<CreateClipForm />);
      act(() => requestNewClip(goHome));
      expect(goHome).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(screen.getByLabelText("Text to share"));
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "center", behavior });
      expect(animated).toHaveBeenCalledTimes(outlines);
    },
  );

  it("is answered by the paste box shown after it was pressed elsewhere", () => {
    stubMotion(true);
    requestNewClip(() => {});
    render(<CreateClipForm />);
    expect(document.activeElement).toBe(screen.getByLabelText("Text to share"));
  });
});

describe("the encryption's choice on a phone", () => {
  it("opens in a sheet, which keeps what is chosen once closed", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    await renderForm();
    const chip = screen.getByRole("button", { name: "Encryption" });
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    await user.click(chip);
    const sheet = await screen.findByRole("dialog", { name: "Encryption" });
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByText("Secret link", { selector: "[data-part=item-text]" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    screen.getByRole("button", { name: "Encryption: Secret link" });
  });
});
