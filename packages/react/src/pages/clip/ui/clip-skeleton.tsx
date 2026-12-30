"use client";

import { CLIP_NAME_IN_LOCATION } from "#/entities/clip";
import { useMessages } from "#/shared/i18n";
import { cardRecipe, CONTROL_HEIGHT, skeletonRecipe } from "#/shared/ui";
import {
  BOTTOM_BAR,
  CLIP_CONTENT,
  CLIP_HEADER,
  CLIP_HEADER_ACTIONS,
  CLIP_HEADER_BODY,
  CLIP_HEADER_LINE,
  CLIP_NAME,
  CLIP_NAME_TEXT,
  EDITOR_MIN_HEIGHT,
  TEXT_FOOTER,
  TEXT_TOOLBAR,
  workspace,
} from "./layout";

// Each placeholder takes the height of the control that replaces it.

/** The height of a button in the bottom bar, which its buttons fill (`BOTTOM_BAR`). */
const BAR_BUTTON = "min-h-12";
const SMALL_BUTTON = CONTROL_HEIGHT.xs;
const BUTTON = CONTROL_HEIGHT.default;
const CHIP = CONTROL_HEIGHT.chip;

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
          className={skeletonRecipe({
            shape: "box",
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
 * from `lg`, the settings, expiry and sharing; the text's card across the page, below `lg` the
 * bottom bar), so content drops in without a layout shift.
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
              className={skeletonRecipe({
                shape: "pill",
                className: `ml-auto w-24 shrink-0 lg:ml-0 ${CHIP}`,
              })}
            />
          </div>
          {/* From `lg`: encryption and burn after read, the expiry, then Copy link with its
              menu, and More. */}
          <div className={`${CLIP_HEADER_ACTIONS} max-lg:hidden`}>
            <div className={skeletonRecipe({ shape: "box", className: `w-9 ${BUTTON}` })} />
            <div className={skeletonRecipe({ shape: "box", className: `w-9 ${BUTTON}` })} />
            <div className={skeletonRecipe({ shape: "box", className: `w-24 ${BUTTON}` })} />
            <div className={skeletonRecipe({ shape: "box", className: `w-40 ${BUTTON}` })} />
            <div className={skeletonRecipe({ shape: "box", className: `w-9 ${BUTTON}` })} />
          </div>
        </div>
      </header>
      <div className={CLIP_CONTENT}>
        <div className={cardRecipe({ padding: "none", className: "flex flex-col" })}>
          <div className={TEXT_TOOLBAR}>
            {/* The switch to Source mode. */}
            <div className={skeletonRecipe({ shape: "box", className: `w-24 ${SMALL_BUTTON}` })} />
            {/* Copy text, then Attach: icons alone below `xl`. */}
            <div
              className={skeletonRecipe({
                shape: "box",
                className: `ml-auto w-11 xl:w-24 ${SMALL_BUTTON}`,
              })}
            />
            <div
              className={skeletonRecipe({
                shape: "box",
                className: `w-11 xl:w-28 ${SMALL_BUTTON}`,
              })}
            />
          </div>
          <div className={`${EDITOR_MIN_HEIGHT} p-4`}>
            <div className={skeletonRecipe({ shape: "box", className: "h-4 w-2/3" })} />
          </div>
          <div className={TEXT_FOOTER}>
            <div className={skeletonRecipe({ shape: "box", className: "h-4 w-24" })} />
            {/* How to attach files, on a clip that holds none. */}
            <div
              className={skeletonRecipe({
                shape: "box",
                className: "ml-auto h-3 w-64 max-lg:hidden",
              })}
            />
          </div>
        </div>
      </div>
      {/* Copy link, Share, and the settings' button with the expiry. */}
      <div className={BOTTOM_BAR}>
        <div className={skeletonRecipe({ shape: "box", className: `flex-1 ${BAR_BUTTON}` })} />
        <div className={skeletonRecipe({ shape: "box", className: `w-12 ${BAR_BUTTON}` })} />
        <div className={skeletonRecipe({ shape: "box", className: `w-24 ${BAR_BUTTON}` })} />
      </div>
    </main>
  );
}
