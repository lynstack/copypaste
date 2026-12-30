import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { withinTab } from "./within-tab";

// Opening the clip's settings as a person does, from the header's buttons: Ark opens a popover
// once a microtask has run, so each is pressed as a user would, never in a test's own `act`.

const pressing = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

/**
 * The header's button that opens the setting `title` ("Encryption", "Devices", "Read-only link"),
 * by the name it starts with: live sync's badge opens the devices, the share menu the links.
 */
const SETTING_TRIGGER: Record<string, string> = {
  Devices: "Live",
  // The header's More, not its "More ways to share".
  More: "More$",
  "Read-only link": "More ways to share",
  "Write-only link": "More ways to share",
};

/** The buttons in `where` that open a panel (they say whether it is open) named from `name`. */
const panelTriggers = (where: HTMLElement, name: string) =>
  withinTab(where)
    .queryAllByRole("button", { name: new RegExp(`^${name}`) })
    .filter((button) => button.hasAttribute("aria-expanded"));

/**
 * Opens the clip's setting `title` ("Encryption", "Devices", "Read-only link") on every page in
 * `where` (the whole document unless given) where it is closed, so its controls show: its header
 * button's panel and, for a link, its page of the share menu. The pages stand for tabs, so a press
 * on one leaves another's panel open, though they share one document here.
 */
export async function openPanelRows(title: string, where: HTMLElement = document.body) {
  // Pressed as a person would: Ark opens a popover once a microtask has run.
  const user = pressing();
  for (const trigger of panelTriggers(where, SETTING_TRIGGER[title] ?? title)) {
    if (trigger.getAttribute("aria-expanded") !== "true") await user.click(trigger);
  }
  if (!(title in SETTING_TRIGGER) || title === "Devices") return;
  // A link's line in the share menu leads to its page.
  for (const line of withinTab(where).queryAllByRole("button", { name: new RegExp(`^${title}`) })) {
    if (!line.hasAttribute("aria-expanded")) await user.click(line);
  }
}

/** Opens the header's share menu on every page in `where`, at its first page. */
export async function openShareMenu(where: HTMLElement = document.body) {
  const user = pressing();
  for (const trigger of panelTriggers(where, "More ways to share")) {
    if (trigger.getAttribute("aria-expanded") !== "true") await user.click(trigger);
  }
  for (const back of withinTab(where).queryAllByRole("button", { name: "Back" })) {
    await user.click(back);
  }
}

/** The share menu's line for the clip's links of `title` ("Read-only link"), the menu opened. */
export async function linkLine(title: string, where: HTMLElement = document.body) {
  await openShareMenu(where);
  return withinTab(where).getByRole("button", { name: new RegExp(`^${title}`) });
}
