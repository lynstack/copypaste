import type { Notices } from "@copypaste/ui/notices";
import { announce } from "@copypaste/ui/testing/announcer";
import { type ComponentProps, useEffect, useState } from "react";

/**
 * The notices of one page, in the page itself, each until it is closed. gom has one place for its
 * toasts in a document, and a test's tabs share a document: there, a toast wouldn't tell whose it
 * is. `packages/ui` tests the hand-over to gom's.
 */
export function FakeNotices({
  notices,
  onShown,
  label,
  closeLabel,
}: ComponentProps<typeof Notices>) {
  const [taken, setTaken] = useState(notices);
  const [closed, setClosed] = useState<readonly number[]>([]);
  const added = notices.filter(({ id }) => !taken.some((notice) => notice.id === id));
  if (added.length > 0) setTaken([...taken, ...added]);
  useEffect(() => {
    for (const { id, tone, text } of notices) {
      if (typeof text === "string") announce(text, tone === "error" ? "assertive" : "polite");
      onShown(id);
    }
  }, [notices, onShown]);
  return (
    <section aria-label={label}>
      {taken
        .filter(({ id }) => !closed.includes(id))
        .map(({ id, text }) => (
          <div key={id}>
            <p>{text}</p>
            <button type="button" onClick={() => setClosed([...closed, id])}>
              {closeLabel}
            </button>
          </div>
        ))}
    </section>
  );
}
