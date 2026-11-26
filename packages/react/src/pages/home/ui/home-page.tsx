"use client";

import { useMessages } from "#/shared/i18n";
import { CreateClipForm } from "./create-clip-form";
import { OpenClipForm } from "./open-clip-form";

export function HomePage() {
  const m = useMessages();
  const t = m.home;
  return (
    <main className="page-width py-10 sm:py-16">
      {/* Rendered here, not in the metadata, so it follows a switch of language. */}
      <title>{m.site.title}</title>
      <section className="mx-auto max-w-2xl text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
          {t.headline}
        </h1>
        <p className="mt-4 text-pretty text-muted-foreground sm:text-lg">{t.intro}</p>
      </section>

      <section className="mx-auto mt-10 max-w-2xl">
        <CreateClipForm />
        <div className="mt-4">
          <OpenClipForm />
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="mx-auto mt-14 max-w-2xl">
        <h2 id="how-it-works" className="text-sm font-medium text-muted-foreground">
          {t.steps.title}
        </h2>
        <ol className="mt-3 grid gap-4 sm:grid-cols-3">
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
                <p className="mt-0.5 text-sm text-pretty text-muted-foreground">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
