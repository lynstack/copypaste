"use client";

import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { FlagIcon } from "@lynstack/gom-react/icons/flag";
import { MailIcon } from "@lynstack/gom-react/icons/mail";
import { useMessages } from "#/shared/i18n";
import { Button, buttonVariants, CopyButton, Panel } from "#/shared/ui";

/**
 * The footer's Report abuse, for a site that names `email`: over its button, or in a sheet on a
 * phone.
 */
export function ReportAbuse({ email }: { email: string }) {
  const m = useMessages();
  const t = m.site.reportAbuse;
  return (
    <Panel
      side="top"
      align="end"
      size="lg"
      title={t.title}
      description={t.how}
      closeLabel={m.common.close}
      trigger={
        <Button variant="ghost" size="xs">
          <FlagIcon className="size-3.5" />
          {t.button}
        </Button>
      }
    >
      <div className="flex items-stretch gap-2">
        <span className="flex min-h-9 min-w-0 flex-1 items-center rounded-md border border-border px-3 font-mono text-[0.8125rem] wrap-anywhere pointer-coarse:min-h-11">
          {email}
        </span>
        <CopyButton label={t.copy} value={email} icon={CopyIcon} />
      </div>
      {/* The mail names no clip: the page's address can hold a secret link's key, which only the
          person may choose to send. */}
      <a
        href={`mailto:${email}?subject=${encodeURIComponent(t.subject)}`}
        className={buttonVariants({ className: "w-full justify-center" })}
      >
        <MailIcon />
        {t.openMail}
      </a>
    </Panel>
  );
}
