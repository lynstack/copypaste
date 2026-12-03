"use client";

import { useState } from "react";
import { isValidSlug, normalizeSlug, clipLinkPath } from "#/entities/clip";
import { prefetchClip } from "#/shared/api";
import { pagePath, SHORT_SLUG_WARNING_LENGTH } from "#/shared/config";
import { richText, useMessages } from "#/shared/i18n";
import { useRouter } from "#/shared/navigation";
import { Button, fieldText } from "#/shared/ui";

/** Goes to a clip by name; an unused name opens an empty clip to create. */
export function OpenClipForm() {
  const router = useRouter();
  const m = useMessages();
  const t = m.home.open;
  const [name, setName] = useState("");
  const slug = normalizeSlug(name);
  const valid = isValidSlug(slug);

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        prefetchClip(slug);
        router.push(pagePath(clipLinkPath(slug)));
      }}
    >
      <div className="flex items-center gap-2">
        <label htmlFor="open-clip" className="shrink-0 text-sm text-muted-foreground">
          {t.label}
        </label>
        <div
          className={`flex min-w-0 flex-1 items-center rounded-lg border border-input bg-card pl-3 ${fieldText} focus-within:border-primary`}
        >
          <span className="text-muted-foreground">#</span>
          <input
            id="open-clip"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={m.common.exampleClipName}
            aria-describedby="open-clip-hint"
            aria-invalid={name.trim() !== "" && !valid}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            className="w-full bg-transparent py-2 pr-3 pl-1 outline-none pointer-coarse:min-h-11"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={!valid}>
          {t.open}
        </Button>
      </div>
      {/* Read with the field, not on each key: a live region would talk over the typing. */}
      <p id="open-clip-hint" className="text-xs text-muted-foreground">
        {name.trim() === ""
          ? t.hint
          : !valid
            ? t.invalid
            : richText(slug.length < SHORT_SLUG_WARNING_LENGTH ? t.opensShort : t.opens, {
                name: <code>{pagePath(clipLinkPath(slug))}</code>,
              })}
      </p>
    </form>
  );
}
