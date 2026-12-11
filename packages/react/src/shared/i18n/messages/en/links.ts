import { plural } from "./format";

// The words of a clip's read-only and write-only links: the clip one shows, and its panel row.
export const links = {
  view: {
    title: "Read-only clip",
    viewOnly: "View only",
    /** What its holder can do: on a site without live sync, no change shows as it is typed. */
    about: (liveSync: boolean): string =>
      liveSync
        ? "You can read and copy this clip, and see changes as they're typed. You can't change it."
        : "You can read and copy this clip. You can't change it.",
    textLabel: "Clip text",
    files: "Files",
    live: "Updates as it's typed",
    /** Why the clip isn't followed live, by what stopped it. */
    notLive: {
      offline: "Not updating live. Reconnecting; this page catches up when you come back to it.",
      unavailable:
        "Live sync isn't set up on this server. This page catches up when you come back to it.",
      /** At a limit of the realtime server's; `back`: when its day ends (`dayEndsAt`). */
      addressFull:
        "Live sync paused: too many pages on your network are syncing with this site. Close the ones you don't need. This page catches up when you come back to it.",
      addressSpent: (back: string) =>
        `Live sync paused: your network has used all this site gives one in a day. It starts again by ${back}. Until then, press Check for changes (the round arrow under the text).`,
      siteSpent: (back: string) =>
        `Live sync paused: this site has used all it has for today. It starts again by ${back}. Until then, press Check for changes (the round arrow under the text).`,
    },
    gone: {
      title: "Link no longer works",
      heading: "This link no longer works",
      body: "It was turned off, or its clip expired or was deleted. Ask whoever sent it for a new one.",
    },
    failed: {
      title: "Couldn't open clip",
      heading: "Couldn't open this clip",
      body: "Check your connection, then try again.",
      retry: "Try again",
    },
  },
  /** What a write-only link's holder sees: the page it sends into the clip by. */
  send: {
    title: "Send to a clip",
    sendOnly: "Send only",
    about:
      "What you send here goes into a clip you can't see. Whoever gave you this link reads it; no one else with the link does.",
    label: "Text to send",
    hint: "Sent as you wrote it, a paragraph of its own in the clip.",
    tooLong: "Too long to send at once. Send it in smaller parts.",
    send: "Send",
    sending: "Sending…",
    retrying: "Couldn't reach the site. Trying again…",
    notSent: {
      full: "This clip can't take more for now. Try again once it has been opened.",
      unknownKey:
        "Not sent: this link couldn't check where your text would go. Ask whoever gave it to you for a new one.",
      failed: "Couldn't send. Check your connection, then try again.",
    },
    /** A link whose clip isn't what the link was given for: nothing is sent by it. */
    unknownKey: {
      title: "Link can't be used",
      heading: "This link can't be used to send",
      body: "It couldn't check where your text would go. Part of the link may be missing: copy the whole link again, or ask whoever gave it to you for a new one.",
    },
    sentList: "Sent from this tab",
    goneUnsent:
      "It was turned off, or its clip expired or was deleted. Your text wasn't sent: copy it to keep it.",
    copyUnsent: "Copy your text",
  },
  /** Entries sent into the clip by its write-only links that wait unmerged. */
  entries: {
    full: (n: number) =>
      `${plural(n, "item")} sent into this clip ${n === 1 ? "is" : "are"} waiting: its text is full. Shorten the text to take ${n === 1 ? "it" : "them"} in, or copy and discard ${n === 1 ? "it" : "them"}.`,
    failed: (n: number) => `Couldn't take in ${plural(n, "item")} sent into this clip.`,
    copy: "Copy",
    retry: "Try again",
    discard: "Discard",
    discardConfirm: (n: number) => `Discard ${plural(n, "item")} for good?`,
    /** Said before a write-only link of an encrypted clip is turned off or replaced. */
    lostWithLink: (n: number) =>
      `${plural(n, "item")} sent into this clip ${n === 1 ? "is" : "are"} still waiting. Copy ${n === 1 ? "it" : "them"} first: once this link stops working, ${n === 1 ? "it" : "they"} can be lost.`,
  },
  panel: {
    loading: "Loading…",
    off: "Off",
    on: (links: number) => (links === 1 ? "On" : `${links} links`),
    giveAnew: "New link",
    giveAnewConfirm: "The link shared before stops working.",
    turnOff: "Turn off",
    /** Copy, on one of the links, named by its group. */
    copyShort: "Copy",
    failed: "Couldn't load this clip's links.",
    /** The words of each kind of link. */
    of: {
      read: {
        title: "Read-only links",
        numbered: (n: number) => `Read-only link ${n}`,
        full: (most: number) =>
          `A clip can have ${plural(most, "read-only link")} at once on this site. Turn one off to create another.`,
        overFull: (most: number) =>
          `A clip can have ${plural(most, "read-only link")} at once on this site, fewer than this one has. Turn some off to create another.`,
        /** What a holder can do: on a host that runs no live sync, nothing shows as typed. */
        about: (liveSync: boolean): string =>
          liveSync
            ? "Anyone with it can read this clip and see it change as it's typed. They can't change it, and it doesn't show the clip's name."
            : "Anyone with it can read this clip. They can't change it, and it doesn't show the clip's name.",
        give: "Create read-only link",
        turnOffConfirm: "Anyone with this link can no longer open the clip.",
      },
      write: {
        title: "Write-only links",
        numbered: (n: number) => `Write-only link ${n}`,
        full: (most: number) =>
          `A clip can have ${plural(most, "write-only link")} at once on this site. Turn one off to create another.`,
        overFull: (most: number) =>
          `A clip can have ${plural(most, "write-only link")} at once on this site, fewer than this one has. Turn some off to create another.`,
        about: (): string =>
          "Anyone with it can send text into this clip. They can't see the clip, its name, or what anyone else sent.",
        give: "Create write-only link",
        turnOffConfirm: "Anyone with this link can no longer send into the clip.",
      },
    },
  },
};
