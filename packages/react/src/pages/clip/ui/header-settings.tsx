"use client";

import { cva } from "@lynstack/class-recipe";
import { useEffectEvent, useLayoutEffect, useRef, type ReactNode } from "react";
import { useMessages } from "#/shared/i18n";
import {
  Badge,
  Button,
  buttonVariants,
  ChevronDownIcon,
  CONTROL_HEIGHT,
  FlameIcon,
  LockIcon,
  MoreIcon,
  Popover,
  PRESSABLE,
  Spinner,
  Switch,
  TrashIcon,
  useFocusFallback,
} from "#/shared/ui";
import { escapeBelongsToControl, useCancelOnEscape } from "./panel/cancel-on-escape";
import type { useClipPanel } from "./panel/clip-panel";
import { panelPart } from "./panel/cross-lg";
import { DELETING } from "./panel/delete-clip";
import { usePanelWork } from "./panel/panel-drafts";
import { PANEL_ROW } from "./panel/panel-rows";
import { EncryptionSettings } from "./panel/settings-controls";
import type { ClipSettings } from "./panel/use-clip-settings";

type Panel = ReturnType<typeof useClipPanel>;

/**
 * A setting's button on the header: off, an icon alone in an outline; on, a chip in its state's
 * color that names it.
 */
export const settingChip = cva({
  base: `inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border text-sm font-medium ${CONTROL_HEIGHT.default} ${PRESSABLE}`,
  variants: {
    tone: {
      off: "w-9 border-input bg-card text-foreground hover:bg-accent pointer-coarse:w-11",
      success: "border-success-border bg-success px-2.5 text-success-foreground hover:opacity-85",
      warning: "border-warning-border bg-warning px-2.5 text-warning-foreground hover:opacity-85",
    },
  },
});

/**
 * A header button that opens the setting `row` in a panel under it: open while the page's open
 * row is one of `rows` (the first opens it), closed with every other. A control that leaves the
 * panel while holding focus (a form done, a page of it left) hands focus to its first control;
 * Escape in a control that cancels on it (`useCancelOnEscape`) leaves the panel open. A button
 * that leaves the header while its panel is open (live sync down, the setting no longer this
 * tab's to change) closes it (`panel.closeLeavingPanel`), so it never opens again on its own.
 */
export function SettingPopover({
  panel,
  rows,
  label,
  triggerLabel,
  trigger,
  triggerClassName,
  className = "w-80 p-3",
  busy = false,
  children,
}: {
  panel: Panel;
  rows: readonly [string, ...string[]];
  label: string;
  triggerLabel?: string;
  trigger: ReactNode;
  triggerClassName: string;
  className?: string;
  /** Its work is in flight: it stays open until that is done. */
  busy?: boolean;
  children: ReactNode;
}) {
  const open = panel.openRow !== null && rows.includes(panel.openRow);
  const bodyRef = useRef<HTMLDivElement>(null);
  const keepsFocus = useFocusFallback(
    () => bodyRef.current?.querySelector<HTMLElement>("button, input") ?? null,
  );
  const leaving = useEffectEvent(() => {
    if (open) panel.closeLeavingPanel(bodyRef.current?.contains(document.activeElement) ?? false);
  });
  // A layout effect's cleanup runs before React takes the panel's elements away.
  useLayoutEffect(() => () => leaving(), []);
  return (
    <Popover
      label={label}
      triggerLabel={triggerLabel}
      trigger={trigger}
      triggerClassName={triggerClassName}
      align="end"
      open={open}
      onOpenChange={(next) => {
        if (!busy) panel.setOpenRow(next ? rows[0] : null);
      }}
      // Escape in a form or a confirm cancels only that, as in the sheet.
      onEscapeKeyDown={(event) => {
        if (escapeBelongsToControl(event)) event.preventDefault();
      }}
      initialFocusEl={panel.crossTarget}
    >
      <div ref={bodyRef} className={`flex flex-col gap-3 ${className}`} {...keepsFocus}>
        {children}
      </div>
    </Popover>
  );
}

/** Encryption's button: how the clip opens once encrypted, else its icon alone. */
export function EncryptionButton({
  settings,
  panel,
  changes,
}: {
  settings: ClipSettings;
  panel: Panel;
  /** This tab may change the clip's encryption; else the button only says how it opens. */
  changes: boolean;
}) {
  const m = useMessages();
  const t = m.clip;
  const { held } = settings.view;
  const name = changes ? settings.encryptionSummary : t.status.encrypted;
  return (
    <SettingPopover
      panel={panel}
      rows={[PANEL_ROW.encryption]}
      label={t.panel.encryption}
      triggerLabel={`${t.panel.encryption}: ${held ? name : t.encryption.off}`}
      triggerClassName={settingChip({ tone: held ? "success" : "off" })}
      trigger={
        <>
          <LockIcon />
          {held && (
            <>
              {name}
              <ChevronDownIcon />
            </>
          )}
        </>
      }
    >
      <p className="text-sm font-semibold">{t.panel.encryption}</p>
      <EncryptionSettings settings={settings} changes={changes} />
    </SettingPopover>
  );
}

/**
 * Burn after read: for whoever may change it a button whose panel turns it on or off; for anyone
 * else, a badge while it is on.
 */
export function BurnButton({
  panel,
  changes,
  on,
  onChange,
}: {
  panel: Panel;
  changes: boolean;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const m = useMessages();
  const burn = m.clipCommon.burn;
  const t = m.clip;
  if (!changes) {
    return (
      on && (
        <Badge variant="warning">
          <FlameIcon />
          {burn.label}
        </Badge>
      )
    );
  }
  return (
    <SettingPopover
      panel={panel}
      rows={[PANEL_ROW.burn]}
      label={burn.label}
      triggerLabel={`${burn.label}: ${on ? t.panel.on : t.encryption.off}`}
      triggerClassName={settingChip({ tone: on ? "warning" : "off" })}
      trigger={
        <>
          <FlameIcon />
          {on && (
            <>
              {burn.label}
              <ChevronDownIcon />
            </>
          )}
        </>
      }
    >
      <div {...panelPart(PANEL_ROW.burn)} className="contents">
        <Switch
          checked={on}
          onCheckedChange={onChange}
          label={burn.label}
          description={burn.hint}
        />
      </div>
      {on && <p className="text-xs text-muted-foreground">{t.header.burnHasNoLinks}</p>}
    </SettingPopover>
  );
}

/** The header's "more" button: deleting the clip, asked once more in its panel before it runs. */
export function MoreButton({
  panel,
  onDelete,
}: {
  panel: Panel;
  onDelete: () => Promise<unknown>;
}) {
  const m = useMessages();
  const t = m.clip;
  const [busy, send] = usePanelWork(DELETING);
  const asking = panel.openRow === PANEL_ROW.delete;
  const cancels = useCancelOnEscape(
    asking && !busy ? () => panel.setOpenRow(PANEL_ROW.more) : undefined,
  );
  return (
    <SettingPopover
      panel={panel}
      rows={[PANEL_ROW.more, PANEL_ROW.delete]}
      label={t.header.more}
      triggerLabel={t.header.more}
      triggerClassName={buttonVariants({ variant: "ghost", size: "icon" })}
      trigger={<MoreIcon />}
      className="w-72 p-1.5"
      busy={busy}
    >
      {asking ? (
        <div className="flex flex-col gap-3 p-1.5" {...cancels}>
          <p className="text-sm font-semibold">{t.header.deleteAsk}</p>
          <p className="text-sm text-muted-foreground">{t.editor.deleteConfirm}</p>
          <div className="grid grid-cols-2 gap-2" {...panelPart(PANEL_ROW.delete)}>
            <Button
              variant="secondary"
              busy={busy}
              onClick={() => panel.setOpenRow(PANEL_ROW.more)}
            >
              {m.common.cancel}
            </Button>
            <Button
              variant="destructive"
              busy={busy}
              onClick={() =>
                send(async () => {
                  await onDelete();
                })
              }
            >
              {busy ? <Spinner /> : <TrashIcon />}
              {t.editor.delete}
            </Button>
          </div>
        </div>
      ) : (
        <div {...panelPart(PANEL_ROW.more)} className="contents">
          <Button variant="destructive-ghost" onClick={() => panel.setOpenRow(PANEL_ROW.delete)}>
            <span className="flex w-full items-center gap-2">
              <TrashIcon />
              {t.editor.delete}
              <span className="ml-auto text-xs text-muted-foreground">{t.editor.deleteFor}</span>
            </span>
          </Button>
        </div>
      )}
    </SettingPopover>
  );
}
