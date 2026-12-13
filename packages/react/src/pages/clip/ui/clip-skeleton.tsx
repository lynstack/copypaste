"use client";

import { CLIP_NAME_IN_LOCATION } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import { cardVariants, CONTROL_HEIGHT, skeletonVariants } from "#/shared/ui";
import {
  BOTTOM_BAR,
  CLIP_CONTENT,
  CLIP_HEADER,
  CLIP_HEADER_ACTIONS,
  CLIP_HEADER_BODY,
  CLIP_HEADER_LINE,
  CLIP_NAME,
  CLIP_NAME_TEXT,
  EDITOR_HEIGHT,
  TEXT_FOOTER,
  workspace,
} from "./layout";

// Each placeholder takes the height of the control that replaces it.

/** A large button's height, as the bottom bar's (`buttonVariants`' `size: "lg"`). */
const BAR_BUTTON = "min-h-12";
const SMALL_BUTTON = CONTROL_HEIGHT.xs;
const BUTTON = CONTROL_HEIGHT.default;
const CHIP = CONTROL_HEIGHT.chip;

/**
 * The panel's rows a saved clip shows most often: encryption, burn, read-only links, write-only
 * links, devices.
 */
const PANEL_ROWS = ["encryption", "burn", "readLink", "writeLink", "devices"] as const;

const URL_NAME_ID = "clip-name-from-url";

// Inert on the client, as React never runs scripts it renders.
const SHOW_URL_NAME = `{const n=${CLIP_NAME_IN_LOCATION};if(n!==null)document.getElementById(${JSON.stringify(URL_NAME_ID)}).dataset.name=n}`;

/**
 * The name in the static page, before the app's code knows it: an inline script reads it from
 * the URL into an attribute CSS shows, cut short as the page's is, before the first paint.
 * React's own children stay untouched, so hydration matches.
 */
function NameFromUrl() {
  return (
    <>
      <h1
        id={URL_NAME_ID}
        suppressHydrationWarning
        className={`group ${CLIP_NAME} ${CLIP_NAME_TEXT} data-name:before:text-muted-foreground data-name:before:content-['#'] data-name:after:content-[attr(data-name)]`}
      >
        {/* Narrower on phones. */}
        <span
          className={skeletonVariants({
            className: "block h-7 w-40 group-data-name:hidden sm:w-56",
          })}
        />
      </h1>
      <script
        type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: SHOW_URL_NAME }}
      />
    </>
  );
}

/**
 * Placeholder in the clip page's layout (the header's band with the name and a status pill and,
 * from `lg`, the expiry and sharing; the text's card, from `lg` the panel, below it the bottom
 * bar), so content drops in without a layout shift.
 */
export function ClipSkeleton({ slug }: { slug?: string }) {
  const m = useMessages();
  return (
    <main className={workspace({ bottomBar: true })} aria-busy="true" aria-label={m.clip.loading}>
      <header className={CLIP_HEADER}>
        <div className={CLIP_HEADER_BODY}>
          <div className={CLIP_HEADER_LINE}>
            {slug ? (
              <h1 className={`${CLIP_NAME} ${CLIP_NAME_TEXT}`}>
                <span className="text-muted-foreground">#</span>
                {slug}
              </h1>
            ) : (
              <NameFromUrl />
            )}
            {/* Live sync's status: at the line's end on phones, after the name from `lg`. */}
            <div
              className={skeletonVariants({
                shape: "pill",
                className: `ml-auto w-24 shrink-0 lg:ml-0 ${CHIP}`,
              })}
            />
          </div>
          {/* From `lg`: the expiry, then Copy link, the QR code and the share sheet. */}
          <div className={`${CLIP_HEADER_ACTIONS} max-lg:hidden`}>
            <div className={skeletonVariants({ className: `w-24 ${BUTTON}` })} />
            <div className={skeletonVariants({ className: `w-32 ${BUTTON}` })} />
            <div className={skeletonVariants({ className: `w-9 ${BUTTON}` })} />
          </div>
        </div>
      </header>
      <div className={CLIP_CONTENT}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
          <div className={cardVariants({ className: "flex flex-col" })}>
            <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
              <div className={skeletonVariants({ className: `w-40 ${SMALL_BUTTON}` })} />
              {/* Copy text, then Attach: icons alone on phones. */}
              <div
                className={skeletonVariants({ className: `ml-auto w-11 sm:w-24 ${SMALL_BUTTON}` })}
              />
              <div className={skeletonVariants({ className: `w-11 sm:w-28 ${SMALL_BUTTON}` })} />
            </div>
            <div className={`${EDITOR_HEIGHT} p-4`}>
              <div className={skeletonVariants({ className: "h-4 w-2/3" })} />
            </div>
            <div className={TEXT_FOOTER}>
              <div className={skeletonVariants({ className: "h-4 w-24" })} />
              {/* How to attach files, on a clip that holds none. */}
              <div className={skeletonVariants({ className: "ml-auto h-3 w-64 max-sm:hidden" })} />
            </div>
          </div>
          {/* The panel's heading, then a line per row. */}
          <div className="flex flex-col gap-3 max-lg:hidden">
            <div className={skeletonVariants({ className: "h-3 w-24" })} />
            <div className={cardVariants({ className: "flex flex-col" })}>
              {PANEL_ROWS.map((row) => (
                <div
                  key={row}
                  className="flex items-center gap-3 border-t border-border px-3 py-2.5 first:border-t-0"
                >
                  <div className={skeletonVariants({ className: "size-7 shrink-0" })} />
                  <div className={skeletonVariants({ className: "h-4 w-28" })} />
                  <div className={skeletonVariants({ className: "ml-auto h-4 w-10" })} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {/* Copy link, Share, and the panel's button with the expiry. */}
      <div className={BOTTOM_BAR}>
        <div className={skeletonVariants({ className: `flex-1 ${BAR_BUTTON}` })} />
        <div className={skeletonVariants({ className: `w-12 ${BAR_BUTTON}` })} />
        <div className={skeletonVariants({ className: `w-24 ${BAR_BUTTON}` })} />
      </div>
    </main>
  );
}
