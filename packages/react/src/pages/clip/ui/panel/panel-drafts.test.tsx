// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useState, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import {
  draftKey,
  PanelDraftsContext,
  useDraftStore,
  usePanelDraft,
  type Place,
  type SetDraft,
} from "./panel-drafts";

/** The setter a form handed out, as work in flight holds it. */
const held: { set?: SetDraft<string> } = {};

/** A form whose field is a draft under `owner`, and which hands out its setter. */
function Field({ owner, name = "text" }: { owner: string; name?: string }) {
  const [text, setText] = usePanelDraft(draftKey(owner, name), "");
  return (
    <>
      <input
        aria-label={`${owner} ${name}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="button" onClick={() => (held.set = setText)}>
        Hold {owner} {name}
      </button>
    </>
  );
}

/** The page holding the drafts, showing a form in its place, with buttons that change both. */
function Page({ children }: { children?: ReactNode }) {
  const [place, setPlace] = useState<Place>("wide");
  const [shown, setShown] = useState(true);
  const drafts = useDraftStore(place);
  return (
    <PanelDraftsContext value={drafts}>
      <button type="button" onClick={() => setPlace("narrow")}>
        Move
      </button>
      <button type="button" onClick={() => setShown(!shown)}>
        Toggle
      </button>
      <button
        type="button"
        onClick={() => {
          setPlace("narrow");
          setShown(false);
        }}
      >
        Move closed
      </button>
      <button type="button" onClick={() => drafts.keepOnly("a")}>
        Keep a
      </button>
      <button type="button" onClick={() => drafts.keepOnly(null)}>
        Keep none
      </button>
      {/* `key`: the form unmounts from one place and mounts in the other. */}
      {shown && <div key={place}>{children ?? <Field owner="a" />}</div>}
    </PanelDraftsContext>
  );
}

const press = (name: string) => act(() => screen.getByRole("button", { name }).click());

const field = (name = "a text") => screen.getByRole<HTMLInputElement>("textbox", { name });

/** Lets a pending forget run, as it waits a microtask. */
const settle = () => act(async () => {});

describe("usePanelDraft", () => {
  it("holds its own state where no page holds drafts", async () => {
    render(<Field owner="a" />);
    await userEvent.type(field(), "typed");
    expect(field().value).toBe("typed");
  });

  it("starts afresh once its form closed within its place", async () => {
    render(<Page />);
    await userEvent.type(field(), "typed");
    press("Toggle");
    await settle();
    press("Toggle");
    expect(field().value).toBe("");
  });

  it("keeps the draft of a form that moves to the other place", async () => {
    render(<Page />);
    await userEvent.type(field(), "typed");
    press("Move");
    await settle();
    expect(field().value).toBe("typed");
  });

  it("keeps the draft of a form shown again only after the move", async () => {
    render(<Page />);
    await userEvent.type(field(), "typed");
    press("Move closed");
    await settle();
    press("Toggle");
    expect(field().value).toBe("typed");
  });

  it("keeps the draft through a remount in Strict Mode", async () => {
    render(
      <StrictMode>
        <Page />
      </StrictMode>,
    );
    await userEvent.type(field(), "typed");
    press("Move");
    await settle();
    expect(field().value).toBe("typed");
  });

  it("drops a write that comes after its form closed", async () => {
    render(<Page />);
    await userEvent.type(field(), "typed");
    press("Hold a text");
    press("Toggle");
    await settle();
    act(() => held.set?.("too late"));
    press("Toggle");
    expect(field().value).toBe("");
  });

  it("drops a write that comes after its form closed holding nothing", async () => {
    render(<Page />);
    press("Hold a text");
    press("Toggle");
    await settle();
    act(() => held.set?.("too late"));
    press("Toggle");
    expect(field().value).toBe("");
  });

  it("applies a write from a form that moved to the other place", async () => {
    render(<Page />);
    await userEvent.type(field(), "typed");
    press("Hold a text");
    press("Move");
    await settle();
    act(() => held.set?.("answered"));
    expect(field().value).toBe("answered");
  });

  it("takes an update of the latest value", async () => {
    render(<Page />);
    await userEvent.type(field(), "ab");
    press("Hold a text");
    act(() => held.set?.((latest) => `${latest}c`));
    expect(field().value).toBe("abc");
  });
});

describe("useDraftStore", () => {
  it("keeps only the drafts of the setting carried across", async () => {
    render(
      <Page>
        <Field owner="a" />
        <Field owner="b" />
      </Page>,
    );
    await userEvent.type(field(), "kept");
    await userEvent.type(field("b text"), "dropped");
    press("Move closed");
    await settle();
    press("Keep a");
    press("Toggle");
    expect(field().value).toBe("kept");
    expect(field("b text").value).toBe("");
  });

  it("drops a write in flight from a setting not carried across", async () => {
    render(<Page />);
    await userEvent.type(field(), "typed");
    press("Hold a text");
    press("Move closed");
    await settle();
    press("Keep none");
    act(() => held.set?.("too late"));
    press("Toggle");
    expect(field().value).toBe("");
  });
});
