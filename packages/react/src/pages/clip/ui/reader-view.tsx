"use client";

import { AlertIcon } from "@lynstack/gom-react/icons/alert";
import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { EyeIcon } from "@lynstack/gom-react/icons/eye";
import { UnlinkIcon } from "@lynstack/gom-react/icons/unlink";
import { useEffect, useState, type ReactNode } from "react";
import * as Y from "yjs";
import type { HeldLink } from "#/entities/clip";
import { api } from "#/shared/api";
import { pagePath, pageTitle } from "#/shared/config";
import { textOf } from "#/shared/crdt";
import { MarkdownEditor, type TextSource } from "#/shared/editor";
import { useMessages, type Messages } from "#/shared/i18n";
import { Link } from "#/shared/navigation";
import { isNotLive } from "#/shared/realtime";
import { Badge, Button, buttonVariants, cardRecipe, CopyButton, StatusScreen } from "#/shared/ui";
import { CheckForChanges } from "./check-for-changes";
import { ClipSkeleton } from "./clip-skeleton";
import { EDITOR_TEXT } from "./clip-text-field";
import { FileRow } from "./files/file-row";
import { TEXT_FOOTER } from "./layout";
import { useLiveSyncBack, useLiveSyncWords } from "./live-sync-status";
import type { FileUrlOf } from "../model/files/file-bytes";
import { readerLinkOf, useReaderClip, type ReaderLive } from "../model/reader/use-reader-clip";

/** `doc`'s text for a read-only editor: the same doc throughout, never replaced. */
function textSourceOf(doc: Y.Doc): TextSource {
  const text = textOf(doc);
  const bound = { text, undoManager: new Y.UndoManager(text) };
  return { get: () => bound, subscribe: () => () => {} };
}

/** `doc`'s text as it is now, kept as each change merges in. */
function useTextOf(doc: Y.Doc): string {
  const [text, setText] = useState(() => textOf(doc).toString());
  useEffect(() => {
    const y = textOf(doc);
    const follow = () => setText(y.toString());
    follow();
    y.observe(follow);
    return () => y.unobserve(follow);
  }, [doc]);
  return text;
}

/** The text shown, read-only, with Copy: an editor of its own for each doc. */
function SharedText({ doc, footer }: { doc: Y.Doc; footer?: ReactNode }) {
  const m = useMessages();
  const text = useTextOf(doc);
  const [source] = useState(() => textSourceOf(doc));
  return (
    <div className={cardRecipe({ padding: "none" })}>
      <div className="flex items-center justify-end gap-2 border-b border-border px-2 py-1.5">
        <CopyButton
          label={m.clip.text.copy}
          value={text}
          icon={CopyIcon}
          variant="ghost"
          size="xs"
        />
      </div>
      <MarkdownEditor
        text={source}
        mode="reading"
        readOnly
        label={m.links.view.textLabel}
        placeholder=""
        className={EDITOR_TEXT}
      />
      {footer && <div className={TEXT_FOOTER}>{footer}</div>}
    </div>
  );
}

/**
 * What the page says of how it follows the clip, in each state of its watch; `back`: when the
 * realtime server's day ends (`useLiveSyncBack`).
 */
const liveWords = ({ links }: Messages, back: string): Record<ReaderLive, string> => ({
  connecting: "",
  live: links.view.live,
  ...links.view.notLive,
  addressSpent: links.view.notLive.addressSpent(back),
  siteSpent: links.view.notLive.siteSpent(back),
});

/** Why a read-only link shows no clip, worded, and what to do next. */
function SharedEndScreen({ phase, retry }: { phase: "gone" | "failed"; retry: () => void }) {
  const m = useMessages();
  const words = m.links.view[phase];
  const icons = { gone: <UnlinkIcon />, failed: <AlertIcon /> };
  return (
    <>
      <title>{pageTitle(words.title)}</title>
      <StatusScreen
        icon={icons[phase]}
        title={words.heading}
        description={words.body}
        actions={
          phase === "failed" ? (
            <Button onClick={retry}>{m.links.view.failed.retry}</Button>
          ) : (
            <Link href={pagePath("/")} className={buttonVariants()}>
              {m.common.createClip}
            </Link>
          )
        }
      />
    </>
  );
}

/**
 * A clip as a read-only link's holder sees it: its text, read-only and copyable, changing as its
 * devices type, and its files to download; or why the link shows none. While it isn't followed
 * live it says why, and offers `CheckForChanges` under the text, as the editor does.
 */
export function ReaderView({ secret, encrypted }: HeldLink) {
  const m = useMessages();
  const { view, retry, checkForChanges } = useReaderClip(secret, encrypted);
  const toldAt = view.phase === "shown" ? view.liveAt : 0;
  const following = liveWords(m, useLiveSyncBack(toldAt));
  const liveSyncWords = useLiveSyncWords(toldAt);
  if (view.phase === "loading") return <ClipSkeleton />;
  if (view.phase !== "shown") return <SharedEndScreen phase={view.phase} retry={retry} />;
  const fileUrlOf: FileUrlOf = async (fileId) =>
    (await api.byLink.fileUrl(await readerLinkOf(secret), fileId)).url;
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <title>{pageTitle(m.links.view.title)}</title>
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{m.links.view.title}</h1>
        <Badge>
          <EyeIcon className="size-3.5" />
          {m.links.view.viewOnly}
        </Badge>
      </header>
      <p className="text-sm text-muted-foreground">
        {m.links.view.about(view.live !== "unavailable")}
      </p>
      <p className="text-sm text-muted-foreground" role="status">
        {following[view.live]}
      </p>
      <SharedText
        key={view.doc.guid}
        doc={view.doc}
        footer={
          isNotLive(view.live) && (
            <>
              <span aria-hidden className="flex-1" />
              <CheckForChanges
                check={checkForChanges}
                why={{ label: liveSyncWords[view.live].label, hint: following[view.live] }}
                loadedAt={view.loadedAt}
              />
            </>
          )
        }
      />
      {view.files.length > 0 && (
        <section aria-label={m.links.view.files}>
          <ul className="divide-y divide-border">
            {view.files.map((file) => (
              <FileRow
                key={file.id}
                fileUrlOf={fileUrlOf}
                file={file}
                expired={false}
                showsExpiry={false}
                clipKey={view.key}
                canEdit={false}
                onDelete={async () => {}}
              />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
