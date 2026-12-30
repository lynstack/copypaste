"use client";

import { ChevronDownIcon } from "@lynstack/gom-react/icons/chevron-down";
import { ClockIcon } from "@lynstack/gom-react/icons/clock";
import { EyeIcon } from "@lynstack/gom-react/icons/eye";
import { FileIcon } from "@lynstack/gom-react/icons/file";
import { FlameIcon } from "@lynstack/gom-react/icons/flame";
import { LockIcon } from "@lynstack/gom-react/icons/lock";
import { RenewIcon } from "@lynstack/gom-react/icons/renew";
import type { ReactNode } from "react";
import { OpenClipByName } from "#/entities/clip";
import { siteName } from "#/shared/config";
import { useMessages } from "#/shared/i18n";
import { CreateClipForm } from "./create-clip-form";
import { HomeStructuredData } from "./structured-data";
import { useHostOffers, type HostOffer } from "../model/host-offers";

/**
 * The features, in the catalogs' order, each with its icon and, for one only some sites offer,
 * what it takes: it comes last, so one shown later moves none before it.
 */
const FEATURES: { icon: ReactNode; needs?: HostOffer }[] = [
  { icon: <LockIcon /> },
  { icon: <FlameIcon /> },
  { icon: <ClockIcon /> },
  { icon: <EyeIcon /> },
  { icon: <RenewIcon />, needs: "liveSync" },
  { icon: <FileIcon />, needs: "files" },
];

const SECTION_TITLE = "text-xl font-semibold tracking-tight sm:text-2xl";

/**
 * A question that opens by its height and closes the same way, where the browser can animate to
 * a height of `auto` (`interpolate-size`, `::details-content`); elsewhere it opens at once. Its
 * answer stays in the page closed, for search engines. Still where the person asked for less
 * motion.
 */
const FAQ_ITEM =
  "group [interpolate-size:allow-keywords] [&::details-content]:[block-size:0] [&::details-content]:overflow-clip motion-safe:[&::details-content]:[transition:block-size_200ms_ease-out,content-visibility_200ms_allow-discrete] open:[&::details-content]:[block-size:auto]";

/**
 * The home page, the one page search engines index: what the site is, the paste box first, then
 * how it works, its features and common questions, all in the server's render. Each speaks only
 * of what this site does: files and live sync once it says it offers them.
 */
export function HomePage() {
  const m = useMessages();
  const t = m.home;
  const offers = useHostOffers();
  const features = t.features.items.filter((_, i) => {
    const needs = FEATURES[i]?.needs;
    return needs === undefined || offers[needs];
  });
  return (
    <main className="page-width flex flex-col gap-14 py-6 sm:gap-16 sm:py-12">
      {/* Rendered here, not in the metadata, so it follows a switch of language. */}
      <title>{m.site.title(siteName(), offers.files)}</title>
      <HomeStructuredData />
      <section className="mx-auto flex w-full max-w-3xl flex-col gap-4 sm:gap-5">
        <div className="flex flex-col gap-2 sm:gap-3 sm:text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-4xl">
            {t.headline}
          </h1>
          <p className="text-pretty text-muted-foreground sm:text-lg">{t.intro(offers.files)}</p>
        </div>
        <CreateClipForm />
        <OpenClipByName layout="row" />
      </section>

      <section
        aria-labelledby="how-it-works"
        className="mx-auto flex w-full max-w-5xl flex-col gap-5"
      >
        <h2 id="how-it-works" className={SECTION_TITLE}>
          {t.steps.title}
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {t.steps.items.map((step, i) => (
            <li key={step.title} className="flex gap-3">
              <span
                aria-hidden
                className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
              >
                {i + 1}
              </span>
              <div>
                <h3 className="font-medium">{step.title}</h3>
                <p className="mt-0.5 text-sm text-pretty text-muted-foreground">
                  {step.body(offers)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="features" className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 id="features" className={SECTION_TITLE}>
            {t.features.title}
          </h2>
          <p className="text-muted-foreground">{t.features.intro}</p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <li
              key={feature.title}
              className="flex gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-col"
            >
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary [&>svg]:size-4.5"
              >
                {FEATURES[t.features.items.indexOf(feature)]?.icon}
              </span>
              <div>
                <h3 className="font-semibold">{feature.title}</h3>
                <p className="mt-1 text-sm text-pretty text-muted-foreground">{feature.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="faq" className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        <h2 id="faq" className={SECTION_TITLE}>
          {t.faq.title}
        </h2>
        <div className="divide-y divide-border border-y border-border">
          {t.faq.items.map((item) => (
            <details key={item.question} className={FAQ_ITEM}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-4 font-medium pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                <h3>{item.question}</h3>
                <span
                  aria-hidden
                  className="text-muted-foreground transition-transform group-open:rotate-180"
                >
                  <ChevronDownIcon />
                </span>
              </summary>
              <p className="pb-4 text-sm text-pretty text-muted-foreground">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
