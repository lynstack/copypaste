"use client";

import { cx } from "@lynstack/class-recipe";
import { useEffect, useId, useRef, useState } from "react";
import { pastedAs, TextSize, textOverLimit, useNewPassphrase } from "#/entities/clip";
import { useSiteLimits } from "#/shared/api";
import { offersLifetime, takesFiles, type Lifetime } from "#/shared/config";
import { formatSize, useLocale, useMessages, useSay, type ShownWords } from "#/shared/i18n";
import {
  answerNewClip,
  errorMessage,
  prefersStill,
  scrollToShow,
  useTypedBeforeHydration,
} from "#/shared/lib";
import {
  Button,
  cardRecipe,
  fieldText,
  skeletonRecipe,
  Spinner,
  useAnnouncement,
  useFileDrop,
} from "#/shared/ui";
import { AttachmentList } from "./attachment-list";
import { CreateOptions, type Encryption } from "./create-options";
import { SharedMark } from "./shared-mark";
import { WaitingShares } from "./waiting-shares";
import { useAttachments } from "../model/use-attachments";
import { useCreateClip } from "../model/use-create-clip";
import { useShareIntake } from "../model/use-share-intake";
import { useWarnBeforeLeaving } from "../model/warn-before-leaving";

/** Brings the paste box into view with the caret in it, and outlines it once, if motion is OK. */
function showPasteBox(form: HTMLFormElement | null, text: HTMLTextAreaElement | null) {
  if (!form || !text) return;
  scrollToShow(form, "center");
  text.focus({ preventScroll: true });
  if (prefersStill()) return;
  const ring = "color-mix(in oklab, var(--color-primary) 35%, transparent)";
  form.animate?.(
    [{ boxShadow: `0 0 0 0 ${ring}` }, { boxShadow: `0 0 0 8px ${ring}`, offset: 0.4 }, {}],
    { duration: 700, easing: "ease-out" },
  );
}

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
  const newPassphrase = useNewPassphrase(passphrase, setPassphrase);
  const [encryption, setEncryption] = useState<Encryption>("off");
  // Undefined: the site's default, which the server gives a clip asked for none.
  const [lifetime, setLifetime] = useState<Lifetime | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<ShownWords>(null);
  // Whether a create was stopped by the text's size; shown until the text fits or moves away.
  const [tooLargeShown, setTooLargeShown] = useState(false);
  const limits = useSiteLimits();
  // Unknown limits offer files: the server refuses them on a site that takes none.
  const offersFiles = limits === null || takesFiles(limits);
  // One the site stopped offering since it was chosen goes back to the site's default.
  const offered = lifetime === undefined || !limits || offersLifetime(limits, lifetime);
  const chosenLifetime = offered ? lifetime : undefined;
  const [encryptionOpen, setEncryptionOpen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const formId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  useTypedBeforeHydration(textRef, setText);
  // The header's New clip, pressed here or on the way here, brings the caret to the paste box.
  useEffect(() => answerNewClip(() => showPasteBox(formRef.current, textRef.current)), []);
  const submitRef = useRef<HTMLButtonElement>(null);
  const { warmUp, create: createClip } = useCreateClip();
  const attachments = useAttachments({ listRef, fallbackRef: submitRef, onAttach: warmUp });
  const intake = useShareIntake({
    text,
    setText,
    attachments,
    limits,
    offersFiles,
    busy,
    warmUp,
    submitRef,
  });
  // What is added while a clip is created would go once it is: the clip took what was there.
  const { dragging } = useFileDrop(
    formRef,
    (files) => {
      if (busy) return;
      attachments.attach(files);
      intake.keepFilled();
    },
    !busy && offersFiles,
  );

  useAnnouncement(intake.added > 0 ? m.home.shared.added : "", { key: intake.added });

  const overLimit = textOverLimit(text, limits);
  const tooLarge = overLimit !== null;
  // A passphrase alone is not worth a prompt: it is typed or generated again in a moment.
  useWarnBeforeLeaving(text !== "" || attachments.files.length > 0);

  function moveTextToFile() {
    if (!attachments.moveTextToFile(text)) return;
    intake.keepFilled();
    setText("");
    setTooLargeShown(false);
  }

  async function create() {
    if (busy) return;
    // Closed on every submit, so the panel hides neither an error nor the page come back to.
    setEncryptionOpen(false);
    if (tooLarge) {
      setTooLargeShown(true);
      return;
    }
    // A passphrase chosen is a choice to encrypt: never dropped for a clip made without it.
    if (encryption === "passphrase" && passphrase === "") {
      setError({ words: (m) => m.home.create.passphraseMissing });
      setEncryptionOpen(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const inputs = {
        text,
        // Typed under a choice since changed, it encrypts nothing.
        passphrase: encryption === "passphrase" ? passphrase : "",
        secretLink: encryption === "secretLink",
        burn,
        lifetime: chosenLifetime,
      };
      await createClip(inputs, attachments.files, setRetrying);
      intake.created();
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
    setEncryption("off");
    setBurn(false);
    setLifetime(undefined);
    attachments.clear();
    setBusy(false);
  }

  return (
    // What was shared sits as close to the form as the form's own parts.
    <div className="flex flex-col gap-3">
      <WaitingShares
        shares={intake.shares}
        error={intake.error}
        refused={intake.refused}
        canAdd={limits !== null && !busy}
        onAdd={intake.add}
        onDiscard={intake.discard}
        onDismissError={intake.dismissError}
        listRef={intake.listRef}
      />
      <form
        ref={formRef}
        id={formId}
        className={cardRecipe({
          padding: "sm",
          variant: "field",
          // Where a file dragged over the page would land.
          className: cx("relative", dragging && "outline-2 -outline-offset-1 outline-primary"),
        })}
        // Before the scripts run, a submit does nothing: a reload would lose the text.
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        {intake.filled && <SharedMark onDiscard={intake.discardFilled} />}
        <label htmlFor="new-clip" className="sr-only">
          {t.label}
        </label>
        <textarea
          ref={textRef}
          id="new-clip"
          value={text}
          // The browser would restore the text on Back, without the encryption chosen for it.
          autoComplete="off"
          readOnly={busy}
          onChange={(e) => {
            setText(e.target.value);
            setTooLargeShown(false);
            intake.keepFilled();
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
            intake.keepFilled();
          }}
          placeholder={t.placeholder(offersFiles)}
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
          {overLimit === null ? "" : t.tooLarge(overLimit, offersFiles)}
        </p>
        {tooLarge && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 pb-2 text-sm">
            <TextSize text={text} />
            {offersFiles && (
              <Button variant="secondary" onClick={moveTextToFile}>
                {m.clipCommon.moveToFile}
              </Button>
            )}
          </div>
        )}
        {/* The clip is created with what these held at submit: none changes until it is. */}
        <fieldset disabled={busy} className="contents">
          <AttachmentList
            files={attachments.files}
            listRef={listRef}
            onRemove={(index) => {
              attachments.remove(index);
              intake.keepFilled();
            }}
          />
        </fieldset>
        {/* On a phone, Create takes a row of its own, so the chips' longest words fit beside. */}
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <fieldset disabled={busy} className="contents">
            <CreateOptions
              lifetime={chosenLifetime}
              onLifetime={setLifetime}
              burn={burn}
              onBurn={setBurn}
              encryption={encryption}
              onEncryption={setEncryption}
              passphrase={passphrase}
              onPassphrase={setPassphrase}
              newPassphrase={newPassphrase}
              encryptionOpen={encryptionOpen}
              onEncryptionOpen={setEncryptionOpen}
              formId={formId}
            />
          </fieldset>
          <Button
            ref={submitRef}
            type="submit"
            busy={busy}
            className="min-w-30 shrink-0 max-sm:w-full sm:ml-auto"
          >
            {busy && <Spinner />}
            {busy ? t.creating : t.create}
          </Button>
        </div>
        {tooLargeShown && overLimit !== null && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {t.tooLarge(overLimit, offersFiles)}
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
            {offersFiles
              ? t.hint(limits.maxFiles, formatSize(limits.maxFileBytes, locale))
              : t.hintNoFiles}
          </p>
        ) : (
          // As tall as the hint's line, so it takes its place without moving the form.
          <p className={skeletonRecipe({ shape: "box", className: "mt-2 h-4 w-3/4" })} />
        )}
      </form>
    </div>
  );
}
