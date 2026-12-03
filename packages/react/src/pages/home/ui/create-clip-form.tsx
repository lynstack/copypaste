"use client";

import { useRef, useState } from "react";
import { pastedAs, TextSize, textOverLimit } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import { offersLifetime, type Lifetime } from "#/shared/config";
import { formatSize, useLocale, useMessages, useSay, type ShownWords } from "#/shared/i18n";
import { errorMessage } from "#/shared/lib";
import {
  Button,
  cardVariants,
  fieldText,
  skeletonVariants,
  Spinner,
  useFileDrop,
} from "#/shared/ui";
import { AttachmentList } from "./attachment-list";
import { CreateOptions } from "./create-options";
import { useAttachments } from "../model/use-attachments";
import { useCreateClip } from "../model/use-create-clip";
import { useWarnBeforeLeaving } from "../model/warn-before-leaving";

/**
 * Creates a clip under a generated name, encrypted in the browser if given a passphrase, or as a
 * secret link.
 */
export function CreateClipForm() {
  const m = useMessages();
  const t = m.home.create;
  const say = useSay();
  const { locale } = useLocale();
  const [text, setText] = useState("");
  const [burn, setBurn] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [secretLink, setSecretLink] = useState(false);
  // Undefined: the site's default, which the server gives a clip asked for none.
  const [lifetime, setLifetime] = useState<Lifetime | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<ShownWords>(null);
  // Whether a create was stopped by the text's size; shown until the text fits or moves away.
  const [tooLargeShown, setTooLargeShown] = useState(false);
  const limits = useSiteLimits();
  // One the site stopped offering since it was chosen goes back to the site's default.
  const offered = lifetime === undefined || !limits || offersLifetime(limits, lifetime);
  const chosenLifetime = offered ? lifetime : undefined;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const { warmUp, create: createClip } = useCreateClip();
  const attachments = useAttachments({ listRef, fallbackRef: submitRef, onAttach: warmUp });
  // What is added while a clip is created would go once it is: the clip took what was there.
  const { dragging, dropTarget } = useFileDrop((files) => {
    if (!busy) attachments.attach(files);
  }, !busy);

  const overLimit = textOverLimit(text, limits);
  const tooLarge = overLimit !== null;
  // A passphrase alone is not worth a prompt: it is typed again in a moment.
  useWarnBeforeLeaving(text !== "" || attachments.files.length > 0);

  function moveTextToFile() {
    if (!attachments.moveTextToFile(text)) return;
    setText("");
    setTooLargeShown(false);
  }

  async function create() {
    if (busy) return;
    // Closed on every submit, so the panel hides neither an error nor the page come back to.
    setOptionsOpen(false);
    if (tooLarge) {
      setTooLargeShown(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const inputs = { text, passphrase, secretLink, burn, lifetime: chosenLifetime };
      await createClip(inputs, attachments.files, setRetrying);
      // The page is kept for coming back to, not unmounted: start the next clip fresh.
      startOver();
    } catch (err) {
      setError({ words: errorMessage(err) });
      setRetrying(false);
      setBusy(false);
    }
  }

  function startOver() {
    setText("");
    setPassphrase("");
    setSecretLink(false);
    setBurn(false);
    setLifetime(undefined);
    attachments.clear();
    setBusy(false);
  }

  return (
    <form
      className={cardVariants({
        border: dragging ? "active" : "focusable",
        className: "relative p-3",
      })}
      {...dropTarget}
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label htmlFor="new-clip" className="sr-only">
        {t.label}
      </label>
      <textarea
        id="new-clip"
        value={text}
        readOnly={busy}
        onChange={(e) => {
          setText(e.target.value);
          setTooLargeShown(false);
        }}
        onFocus={warmUp}
        onPaste={(e) => {
          if (busy) return;
          const { value, selectionStart, selectionEnd } = e.currentTarget;
          const into = { text: value, selection: [selectionStart, selectionEnd] as const };
          const paste = pastedAs(e.clipboardData, into, limits);
          if (paste.as === "text") return;
          e.preventDefault();
          if (paste.as === "files") attachments.attach(paste.files);
          else attachments.attachPastedText(paste.pasted, paste.maxTextBytes);
        }}
        placeholder={t.placeholder}
        rows={7}
        className={`w-full resize-y rounded-lg bg-transparent p-2 font-mono ${fieldText} outline-none`}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void create();
          }
        }}
      />
      <p role="status" className="sr-only">
        {overLimit === null ? "" : t.tooLarge(overLimit)}
      </p>
      {tooLarge && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 pb-2 text-sm">
          <TextSize text={text} />
          <Button variant="secondary" onClick={moveTextToFile}>
            {m.clipCommon.moveToFile}
          </Button>
        </div>
      )}
      {/* The clip is created with what these held at submit: none changes until it is. */}
      <fieldset disabled={busy} className="contents">
        <AttachmentList files={attachments.files} listRef={listRef} onRemove={attachments.remove} />
      </fieldset>
      <div className="mt-2 flex items-center gap-2 border-t border-border pt-3">
        <fieldset disabled={busy} className="contents">
          <CreateOptions
            lifetime={chosenLifetime}
            onLifetime={setLifetime}
            burn={burn}
            onBurn={setBurn}
            passphrase={passphrase}
            onPassphrase={setPassphrase}
            secretLink={secretLink}
            onSecretLink={setSecretLink}
            open={optionsOpen}
            onOpenChange={setOptionsOpen}
          />
        </fieldset>
        {/* Not disabled while creating: it keeps focus, saying so; `create` ignores a press. */}
        <Button
          ref={submitRef}
          type="submit"
          aria-disabled={busy || undefined}
          className="ml-auto min-w-30 shrink-0"
        >
          {busy && <Spinner />}
          {busy ? t.creating : t.create}
        </Button>
      </div>
      {tooLargeShown && overLimit !== null && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t.tooLarge(overLimit)}
        </p>
      )}
      {[attachments.error, error].map(
        (shown, i) =>
          shown && (
            <p key={i} role="alert" className="mt-2 text-sm text-destructive">
              {say(shown.words)}
            </p>
          ),
      )}
      {/* Always rendered: a live region added with its message may not be announced. */}
      <p role="status" className="mt-2 text-sm text-muted-foreground empty:mt-0">
        {retrying ? t.retrying : attachments.note && say(attachments.note.words)}
      </p>
      {limits ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {t.hint(limits.maxFiles, formatSize(limits.maxFileBytes, locale))}
        </p>
      ) : (
        // As tall as the hint's line, so it takes its place without moving the form.
        <p className={skeletonVariants({ className: "mt-2 h-4 w-3/4" })} />
      )}
    </form>
  );
}
