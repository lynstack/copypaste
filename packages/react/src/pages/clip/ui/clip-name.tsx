"use client";

import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { useEffect, useState } from "react";
import { useMessages } from "#/shared/i18n";
import { CopyButton, Popover } from "#/shared/ui";
import { CLIP_NAME, CLIP_NAME_TEXT } from "./layout";

/**
 * Whether `element`'s text is cut short (its ellipsis shows), followed as its width changes; false
 * where the browser can't tell (no `ResizeObserver`, as in tests).
 */
function useCutShort(element: HTMLElement | null): boolean {
  const [cut, setCut] = useState(false);
  useEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => setCut(element.scrollWidth > element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return cut;
}

/**
 * The clip's name, the page's heading, on one line, so what follows it never moves: cut short with
 * an ellipsis when too long, and then a button that shows it whole, to read or copy. Hovered, it
 * shows whole as its title too.
 */
export function ClipName({ slug }: { slug: string }) {
  const t = useMessages().clip.editor;
  const [text, setText] = useState<HTMLElement | null>(null);
  const cut = useCutShort(text);
  const name = (
    <span ref={setText} className={CLIP_NAME_TEXT}>
      <span className="text-muted-foreground">#</span>
      {slug}
    </span>
  );
  return (
    <h1 className={CLIP_NAME} title={`#${slug}`}>
      {cut ? (
        <Popover
          label={t.clipName}
          trigger={name}
          triggerClassName="flex max-w-full min-w-0 cursor-pointer text-left"
          className="flex w-80 flex-col items-start gap-2 p-3 text-base font-normal tracking-normal"
        >
          <code className="font-mono text-sm break-all">#{slug}</code>
          <CopyButton
            label={t.copyName}
            value={slug}
            icon={CopyIcon}
            variant="secondary"
            size="sm"
          />
        </Popover>
      ) : (
        name
      )}
    </h1>
  );
}
