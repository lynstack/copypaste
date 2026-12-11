import { plural } from "./format";

/** The clip's status beside its name: its badges, live sync and what it says while down. */
export const status = {
  encrypted: "Encrypted",
  burnAfterRead: "Burn after read",
  deletedFromServer: "Deleted from server",
  /** The same, in a phone's header line. */
  deletedShort: "Deleted",
  liveSyncFull: "Live sync full",
  liveSyncOff: "Live sync off",
  /** Live sync stopped at a limit of the server's, until the day ends or another page closes. */
  liveSyncPaused: "Live sync paused",
  /** Why live sync is down, short, in a phone's header line: its panel says it in full. */
  liveSyncShort: {
    full: "Sync full",
    offline: "Sync off",
    paused: "Sync paused",
    unavailable: "No live sync",
  },
  /** Live sync joining, before it runs. */
  connecting: "Connecting…",
  /** Live sync running, with the devices on the clip: opens their list. */
  live: (devices: number) => (devices > 1 ? `Live · ${devices} devices` : "Live"),
  /** The same, short, in a phone's header line. */
  liveShort: (devices: number) => (devices > 1 ? `Live · ${devices}` : "Live"),
  liveSyncFullHint: (devices: number) =>
    `${plural(devices, "device")} ${devices === 1 ? "is" : "are"} already syncing. Edits still save; this page catches up when you come back to it.`,
  liveSyncOffHint: "Edits still save. Reconnecting; this page catches up when you come back to it.",
  /** The server holds as many connections of this network as it may. */
  liveSyncAddressFullHint:
    "Too many pages on your network are syncing with this site. Close the ones you don't need, then try again. Edits still save.",
  /** This network used its day of live sync; `back`: when it starts again (`dayEndsAt`). */
  liveSyncAddressSpentHint: (back: string) =>
    `Your network has used all the live sync this site gives one in a day. It starts again by ${back}. Edits still save; to see what other devices changed, press Check for changes (the round arrow under the text).`,
  /** Every visitor together used the site's day of it. */
  liveSyncSiteSpentHint: (back: string) =>
    `This site has used all its live sync for today. It starts again by ${back}. Edits still save; to see what other devices changed, press Check for changes (the round arrow under the text).`,
  /** When the day of live sync ends, on this device's clock: today, or past its midnight. */
  dayEndsAt: (time: string, tomorrow: boolean) => (tomorrow ? `${time} tomorrow` : time),
  /** A change of the tab's that can't reach the server yet, by its kind (`TabWrite`). */
  retrying: {
    burn: "The server hasn't confirmed the burn after read change yet. Trying again.",
    expiry: "The server hasn't confirmed the expiry change yet. Trying again.",
    encryption: "The server hasn't confirmed the encryption change yet. Trying again.",
    delete: "The server hasn't confirmed the deletion yet. Trying again.",
    reveal: "The server hasn't opened the clip yet. Trying again.",
  },
  liveSyncUnavailableHint:
    "This server doesn't sync live. Edits still save; changes from other devices show when you check for changes or come back to this page.",
  /** Fetches the clip again, where live sync brings no change. */
  checkForChanges: "Check for changes",
  checkingForChanges: "Checking…",
  /** Read to screen readers once a check reached the server. */
  checkedForChanges: "Checked for changes.",
  checkForChangesFailed: "Couldn't check. Check your connection, then try again.",
  /** Under the text, where live sync is off: when the server last gave this page the clip. */
  loadedAt: (time: string) => `Loaded at ${time}`,
  /** Said a few seconds after a check that found nothing new. */
  nothingNew: "Nothing new",
  /** The same failure, in the text's footer. */
  checkFailedShort: "Couldn't check",
};
