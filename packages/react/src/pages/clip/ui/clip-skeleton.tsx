"use client";

import { CLIP_NAME_IN_LOCATION } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import { cardVariants, CONTROL_HEIGHT, skeletonVariants } from "#/shared/ui";
import { BOTTOM_BAR, CLIP_NAME, STATUS_LINE, TEXT_FOOTER, workspace } from "./layout";

// Each placeholder takes the height of the control that replaces it.
const BUTTON = CONTROL_HEIGHT.default;
const SMALL_BUTTON = CONTROL_HEIGHT.xs;

const URL_NAME_ID = "clip-name-from-url";

// Inert on the client, as React never runs scripts it renders.
const SHOW_URL_NAME = `{const n=${CLIP_NAME_IN_LOCATION};if(n!==null)document.getElementById(${JSON.stringify(URL_NAME_ID)}).dataset.name=n}`;

/**
 * The name in the static page, before the app's code knows it: an inline script reads it from
 * the URL into an attribute CSS shows, so a name that wraps takes its lines before the first
 * paint. React's own children stay untouched, so hydration matches.
 */
function NameFromUrl() {
  return (
    <>
      <h1
        id={URL_NAME_ID}
        suppressHydrationWarning
        className={`group ${CLIP_NAME} data-name:before:text-muted-foreground data-name:before:content-['#'] data-name:after:content-[attr(data-name)]`}
      >
        {/* Narrow on phones, so it shares a row with the panel's button as the name does. */}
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
 * Placeholder in the clip page's layout (top bar, status line, the text's card, the panel from
 * `lg`, a phone's bottom bar), so content drops in without a layout shift.
 */
export function ClipSkeleton({ slug }: { slug?: string }) {
  const m = useMessages();
  return (
    <main className={workspace({ bottomBar: true })} aria-busy="true" aria-label={m.clip.loading}>
      <div className="flex flex-wrap items-center gap-2">
        {slug ? (
          <h1 className={CLIP_NAME}>
            <span className="text-muted-foreground">#</span>
            {slug}
          </h1>
        ) : (
          <NameFromUrl />
        )}
        <div className="flex gap-2 max-sm:hidden">
          <div className={skeletonVariants({ className: `w-28 ${BUTTON}` })} />
          <div className={skeletonVariants({ className: `w-20 ${BUTTON}` })} />
        </div>
        <div className={skeletonVariants({ className: `w-28 lg:hidden ${BUTTON}` })} />
      </div>
      <div className={STATUS_LINE}>
        <div className={skeletonVariants({ shape: "pill", className: "h-[1.625rem] w-36" })} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div className={cardVariants({ className: "flex flex-col" })}>
          <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
            <div className={skeletonVariants({ className: `w-40 ${SMALL_BUTTON}` })} />
            <div
              className={skeletonVariants({ className: `ml-auto w-11 sm:w-24 ${SMALL_BUTTON}` })}
            />
          </div>
          <div className="min-h-[45vh] p-4">
            <div className={skeletonVariants({ className: "h-4 w-2/3" })} />
          </div>
          <div className={TEXT_FOOTER}>
            <div className={skeletonVariants({ className: "h-4 w-24" })} />
          </div>
          <div className="border-t border-border p-3">
            <div className={skeletonVariants({ className: `w-full ${BUTTON}` })} />
            {/* The files' hint: a line of 16 px each, two on phones, where it wraps. */}
            <div className="mt-2 flex flex-col gap-1 py-0.5">
              <div className={skeletonVariants({ className: "h-3 w-3/4" })} />
              <div className={skeletonVariants({ className: "h-3 w-1/2 sm:hidden" })} />
            </div>
          </div>
        </div>
        <div className={cardVariants({ className: "flex flex-col gap-3 p-4 max-lg:hidden" })}>
          <div className={skeletonVariants({ className: "h-5 w-24" })} />
          <div className={skeletonVariants({ className: `w-full ${BUTTON}` })} />
          <div className={skeletonVariants({ className: `w-full ${BUTTON}` })} />
          <div className={skeletonVariants({ className: `w-full ${BUTTON}` })} />
        </div>
      </div>
      <div className={BOTTOM_BAR}>
        <div className={skeletonVariants({ className: `flex-1 ${BUTTON}` })} />
        <div className={skeletonVariants({ className: `flex-1 ${BUTTON}` })} />
      </div>
    </main>
  );
}
