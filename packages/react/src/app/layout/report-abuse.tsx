"use client";

import { CopyIcon } from "@lynstack/gom-react/icons/copy";
import { FlagIcon } from "@lynstack/gom-react/icons/flag";
import { MailIcon } from "@lynstack/gom-react/icons/mail";
import { useMessages } from "#/shared/i18n";
import { buttonVariants, CopyButton, Popover, Sheet, useSheet } from "#/shared/ui";

/**
 * How to report, `email` to copy, and a mail to it with the subject filled in. The mail names no
 * clip: the page's address can hold a secret link's key, which only the person may choose to send.
 */
function ReportAbuseBody({ email }: { email: string }) {
  const t = useMessages().site.reportAbuse;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">{t.how}</p>
      <div className="flex items-stretch gap-2">
        <span className="flex min-h-9 min-w-0 flex-1 items-center rounded-md border border-border px-3 font-mono text-[0.8125rem] wrap-anywhere pointer-coarse:min-h-11">
          {email}
        </span>
        <CopyButton label={t.copy} value={email} icon={CopyIcon} />
      </div>
      <a
        href={`mailto:${email}?subject=${encodeURIComponent(t.subject)}`}
        className={buttonVariants({ className: "w-full justify-center" })}
      >
        <MailIcon />
        {t.openMail}
      </a>
    </div>
  );
}

const TRIGGER_CLASS = buttonVariants({
  variant: "ghost",
  size: "xs",
  className: "aria-expanded:bg-accent aria-expanded:text-foreground",
});

/**
 * The footer's Report abuse, for a site that names `email`: from `sm`, a popover over the button;
 * below, a sheet, as the header's field opens.
 */
export function ReportAbuse({ email }: { email: string }) {
  const m = useMessages();
  const t = m.site.reportAbuse;
  const sheet = useSheet();
  const trigger = (
    <>
      <FlagIcon className="size-3.5" />
      {t.button}
    </>
  );
  return (
    <>
      <div className="max-sm:hidden">
        <Popover
          side="top"
          align="end"
          label={t.title}
          trigger={trigger}
          triggerClassName={TRIGGER_CLASS}
          className="w-85 p-3"
        >
          <p className="mb-3 font-semibold">{t.title}</p>
          <ReportAbuseBody email={email} />
        </Popover>
      </div>
      <div className="sm:hidden">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={sheet.open}
          onClick={() => sheet.setOpen(true)}
          className={TRIGGER_CLASS}
        >
          {trigger}
        </button>
        <Sheet value={sheet} title={t.title} closeLabel={m.common.close}>
          <div className="text-sm">
            <ReportAbuseBody email={email} />
          </div>
        </Sheet>
      </div>
    </>
  );
}
