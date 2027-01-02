"use client";

import { clipAddressPath } from "@copypaste/core/clip-link";
import { isValidSlug, normalizeSlug } from "@copypaste/core/slug";
import { cva } from "@lynstack/class-recipe";
import { useId, useRef, useState } from "react";
import { prefetchClip } from "#/shared/api";
import { pagePath, SHORT_SLUG_WARNING_LENGTH } from "#/shared/config";
import { richText, useMessages, type Messages } from "#/shared/i18n";
import { useTypedBeforeHydration } from "#/shared/lib";
import { useRouter } from "#/shared/navigation";
import { Button, FLOATING_PANEL, fieldText, OVERLAY_LAYER } from "#/shared/ui";

/**
 * Where the field sits: in a page's row after a question (`row`), in the site's header, where
 * its hint floats under it so it moves nothing (`header`), or on its own, its label above
 * (`stacked`, in a sheet or a popover).
 */
export type OpenClipLayout = "row" | "header" | "stacked";

/**
 * The field's placeholder, and its name where no label shows: in the header, its label is its
 * placeholder; elsewhere an example name, under a label.
 */
const FIELD_WORDS: Record<
  OpenClipLayout,
  (m: Messages) => { placeholder: string; name: string | undefined }
> = {
  row: (m) => ({ placeholder: m.common.exampleClipName, name: undefined }),
  header: (m) => ({ placeholder: m.site.openClip.label, name: m.site.openClip.label }),
  stacked: (m) => ({ placeholder: m.common.exampleClipName, name: undefined }),
};

/** The form's classes: one row with the question first, or the label over the field. */
export const openClipForm = cva({
  variants: {
    layout: {
      row: "flex flex-col items-center gap-1.5",
      // Its hint shows while the field holds focus only.
      header: "relative w-60 [&:focus-within>p]:block",
      stacked: "flex flex-col gap-1.5",
    },
  },
});

/** The hint's: a line kept for it under the row, a panel under the header's field, a line. */
export const openClipHint = cva({
  variants: {
    layout: {
      // As tall as one line even while empty, so the page under it never moves.
      row: "min-h-4 text-center text-xs text-muted-foreground",
      // Over the page, while the field holds focus (`openClipForm`).
      header: `absolute top-full left-1/2 mt-1.5 -translate-x-1/2 hidden w-72 ${OVERLAY_LAYER} ${FLOATING_PANEL}`,
      stacked: "min-h-4 text-xs text-muted-foreground",
    },
  },
});

/**
 * Goes to a clip by name; an unused name opens an empty clip to create. Says what the name typed
 * opens (or why it can't), read with the field rather than on each key. `onOpened`: after it
 * goes, e.g. to close the sheet it is in.
 */
export function OpenClipByName({
  layout,
  onOpened,
}: {
  layout: OpenClipLayout;
  onOpened?: () => void;
}) {
  const router = useRouter();
  const m = useMessages();
  const t = m.site.openClip;
  const id = useId();
  const fieldId = `${id}-name`;
  const hintId = `${id}-hint`;
  const [name, setName] = useState("");
  const fieldRef = useRef<HTMLInputElement>(null);
  useTypedBeforeHydration(fieldRef, setName);
  const slug = normalizeSlug(name);
  const valid = isValidSlug(slug);
  const typed = name.trim() !== "";
  const field = FIELD_WORDS[layout](m);
  const hint = !typed
    ? t.hint
    : !valid
      ? t.invalid
      : richText(slug.length < SHORT_SLUG_WARNING_LENGTH ? t.opensShort : t.opens, {
          name: <code>{pagePath(clipAddressPath(slug))}</code>,
        });

  return (
    <form
      className={openClipForm({ layout })}
      // Before the scripts run, a submit does nothing: a reload would lose the name.
      method="dialog"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        prefetchClip(slug);
        router.push(pagePath(clipAddressPath(slug)));
        setName("");
        onOpened?.();
      }}
    >
      {layout === "stacked" && (
        <label
          htmlFor={fieldId}
          className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          {t.label}
        </label>
      )}
      <div className="flex w-full items-center gap-2">
        {layout === "row" && (
          <label htmlFor={fieldId} className="shrink-0 text-sm text-muted-foreground">
            {t.question}
          </label>
        )}
        <div
          className={`flex min-w-0 flex-1 items-center rounded-lg border border-input bg-card pl-3 ${fieldText} focus-within:border-primary has-[[aria-invalid=true]]:border-destructive`}
        >
          <span aria-hidden className="text-muted-foreground">
            #
          </span>
          <input
            ref={fieldRef}
            id={fieldId}
            value={name}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
            placeholder={field.placeholder}
            aria-label={field.name}
            aria-describedby={hintId}
            aria-invalid={typed && !valid}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            className="w-full bg-transparent py-1.5 pr-3 pl-1 outline-none pointer-coarse:min-h-11"
          />
        </div>
        {layout !== "header" && (
          <Button type="submit" variant="secondary" disabled={!valid}>
            {t.open}
          </Button>
        )}
      </div>
      {/* Read with the field, not on each key: a live region would talk over the typing. */}
      <p id={hintId} className={openClipHint({ layout })}>
        {hint}
      </p>
    </form>
  );
}
