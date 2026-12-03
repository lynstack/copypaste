"use client";

import { useEffect, useState } from "react";
import * as Y from "yjs";
import type { HeldLink } from "#/entities/clip";
import { api } from "#/shared/api";
import { pagePath, pageTitle } from "#/shared/config";
import { textOf } from "#/shared/crdt";
import { MarkdownEditor, type TextSource } from "#/shared/editor";
import { useMessages } from "#/shared/i18n";
import { Link } from "#/shared/navigation";
import {
  AlertIcon,
  Badge,
  Button,
  buttonVariants,
  cardVariants,
  CopyButton,
  CopyIcon,
  EyeIcon,
  StatusScreen,
  UnlinkIcon,
} from "#/shared/ui";
import { ClipSkeleton } from "./clip-skeleton";
import { editorText } from "./clip-text-field";
import { FileRow } from "./files/file-row";
import type { FileUrlOf } from "../model/files/file-bytes";
import { readerLinkOf, useReaderClip } from "../model/reader/use-reader-clip";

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
function SharedText({ doc }: { doc: Y.Doc }) {
  const m = useMessages();
  const text = useTextOf(doc);
  const [source] = useState(() => textSourceOf(doc));
  return (
    <div className={cardVariants()}>
      <div className="flex items-center justify-end gap-2 border-b border-border px-2 py-1.5">
        <CopyButton
          label={m.clip.text.copy}
          value={text}
          icon={<CopyIcon />}
          variant="ghost"
          size="xs"
        />
      </div>
      <MarkdownEditor
        text={source}
        formatted
        readOnly
        label={m.links.view.textLabel}
        placeholder=""
        className={editorText({ view: "formatted" })}
      />
    </div>
  );
}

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
 * devices type, and its files to download; or why the link shows none.
 */
export function ReaderView({ secret, encrypted }: HeldLink) {
  const m = useMessages();
  const { view, retry } = useReaderClip(secret, encrypted);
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
          <EyeIcon />
          {m.links.view.viewOnly}
        </Badge>
      </header>
      <p className="text-sm text-muted-foreground">{m.links.view.about}</p>
      <p className="text-sm text-muted-foreground" role="status">
        {view.live === "live"
          ? m.links.view.live
          : view.live === "connecting"
            ? ""
            : m.links.view.notLive}
      </p>
      <SharedText key={view.doc.guid} doc={view.doc} />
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
                onDelete={() => {}}
              />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
