import { REMEMBERED_KEY_DAYS } from "#/shared/config";
import { plural, size } from "./format";

export const clip = {
  /** The title of every clip page's document, which names no clip. */
  title: "Clip",
  editor: {
    dropFiles: "Drop files to attach",
    copyLink: "Copy link",
    filesDownloadableFor: "Files downloadable for",
    /** The same, short, in a phone's row of chips. */
    filesDownloadableShort: "Files for",
    /** In the text's footer, where the save's state shows once it is typed. */
    notSavedYet: "Not saved yet · type to create it",
    shortName:
      "Short names are easy to guess. Anyone who tries {name} can read this clip, unless you turn on Secret link.",
    burned: "This clip has been opened and deleted. Copy what you need before leaving this page.",
    endedTextKept: (why: string) => `${why} Your text is still here.`,
    saveAsNew: "Save as a new clip",
    removeFilesToEncrypt: "Remove attached files to change encryption",
    delete: "Delete clip",
    confirmDelete: "Confirm delete",
    /** Asked before a clip is deleted, above Confirm delete. */
    deleteConfirm: "Delete this clip from the server? Every device loses it.",
    /** Beside the short name's warning: opens the encryption row, where Secret link is. */
    turnOnSecretLink: "Turn on Secret link",
  },
  save: {
    copyMine: "Copy my changes",
    notSavedTooLarge: "Not saved: the text is too large",
    saved: "Saved",
    notSaved: "Not saved",
    notSavedRetry: "Not saved · Retry",
    editing: "Editing…",
    saving: "Saving…",
  },
  lockedDraft: {
    body: "This page closed before some of your changes were saved. They're encrypted with an earlier passphrase: enter it to see them.",
    unlock: "Show my changes",
    discard: "Discard",
    confirmDiscard: "Discard for good",
  },
  screens: {
    loadFailed: "Couldn't load this clip",
    createNew: "Create a new clip",
    renderFailed: "Something went wrong showing this clip",
    renderFailedTextKept: "Your text is still here. Copy it before you try again.",
    renderFailedHint: "Try again, or reload the page.",
    copyMyText: "Copy my text",
  },
  sealed: {
    title: "This clip will self-destruct",
    body: "It can be opened exactly once. After you reveal it, it is deleted from the server and nobody, including you, can open it again.",
    reveal: "Reveal clip",
    keyChanged: "Its encryption was changed on another device, so it wasn't opened.",
  },
  locked: {
    title: "This clip is encrypted",
    body: "Enter the passphrase to decrypt it in your browser.",
    burnedKeepOpen: "This clip has already been deleted from the server, so don't close this page.",
    unlock: "Unlock",
    cantDerive: "This browser can't decrypt clips. Open the link in an up-to-date browser.",
  },
  linkKey: {
    missing: {
      title: "This clip opens only with its full link",
      body: "It's encrypted with a key its full link carries after the name. Ask whoever sent it for the whole link.",
    },
    wrong: {
      title: "This link's key doesn't open this clip",
      body: "The clip was encrypted again after this link was made, or the link was changed. Ask whoever sent it for its current link.",
    },
  },
  status: {
    encrypted: "Encrypted",
    burnAfterRead: "Burn after read",
    deletedFromServer: "Deleted from server",
    liveSyncFull: "Live sync full",
    liveSyncOff: "Live sync off",
    /** Why live sync is down, short, in a phone's row of chips: its panel says it in full. */
    liveSyncShort: { full: "Sync full", offline: "Sync off", unavailable: "No live sync" },
    /** Live sync joining, before it runs. */
    connecting: "Connecting…",
    /** Live sync running, with the devices on the clip: opens their list. */
    live: (devices: number) => (devices > 1 ? `Live · ${devices} devices` : "Live"),
    /** The same, short, in a phone's row of chips. */
    liveShort: (devices: number) => (devices > 1 ? `Live · ${devices}` : "Live"),
    liveSyncFullHint: (devices: number) =>
      `${plural(devices, "device")} ${devices === 1 ? "is" : "are"} already syncing. Edits still save; this page catches up when you come back to it.`,
    liveSyncOffHint:
      "Edits still save. Reconnecting; this page catches up when you come back to it.",
    /** A change of the tab's that can't reach the server yet, by its kind (`TabWrite`). */
    retrying: {
      burn: "The server hasn't confirmed the burn after read change yet. Trying again.",
      expiry: "The server hasn't confirmed the expiry change yet. Trying again.",
      encryption: "The server hasn't confirmed the encryption change yet. Trying again.",
      delete: "The server hasn't confirmed the deletion yet. Trying again.",
      reveal: "The server hasn't opened the clip yet. Trying again.",
    },
    liveSyncUnavailableHint:
      "Live sync isn't set up on this server. Edits still save; this page catches up when you come back to it.",
  },
  panel: {
    title: "Clip settings",
    /** The button that opens them on a phone, its visible words within `title`. */
    open: "Settings",
    encryption: "Encryption",
    expiry: "Expiry",
    devices: "Devices",
  },
  expiry: {
    expiresIn: "Expires in",
    soon: "soon",
    soonAnnouncement: "This clip expires in under a minute.",
    /** The panel row's summary: `{remaining}` is the countdown, `{at}` the time it expires. */
    summary: "{remaining} left · at {at}",
    addTime: "Add time",
    /** The time a clip that expires is deleted at: `time` from `formatExpiry`. */
    deletedAt: (time: string) => `deleted at ${time}`,
    /** The time a lifetime picked now would end at. */
    endsAt: (time: string) => `at ${time}`,
    orSetTimer: "Or delete after",
    resetTimer: "Start over, from now",
    keepingNoLongerOffered:
      "This site no longer offers keeping clips while in use, so once you pick a lifetime it can't be kept again.",
    keepWhileUsed: "Keep while in use",
    keptWhileUsedMore: "When a clip kept while in use is deleted",
    keptWhileUsedHint: (days: number) =>
      `Deleted after ${plural(days, "day")} without being opened or edited`,
    onlyCreatorChanges: "Only the creator can change how long it lasts",
    /** Opens the lifetimes to pick, at the top of the expiry's card; `done` closes them. */
    change: "Change",
    done: "Done",
  },
  encryption: {
    off: "Off",
    passphraseChoice: "Whoever opens it types a passphrase you send separately.",
    encryptShort: "Encrypt",
    remove: "Remove encryption",
    removeShort: "Remove",
    /** Beside Remove encryption, before its confirm. */
    removeHint: "Turned off, the server stores this clip as plaintext.",
    removeConfirm: "Remove encryption? The server will store this clip as plain text.",
    passphrase: "Passphrase",
    earlierPassphrase: "Earlier passphrase",
    wrong: "Wrong passphrase. Try again.",
    secretLink: "Secret link",
    secretLinkChoice: "The key travels in the link: whoever has the full link opens it.",
    secretLinkConfirm:
      "Encrypt with a key the clip's link carries? Only its new link opens it: links shared before no longer do.",
    secretLinkShort: "Turn on",
    opensWith: "Opens with",
    setPassphrase: "Set",
    changePassphrase: "Change",
    changePassphraseHint: "The old passphrase will no longer open this clip.",
    changePassphraseHintWithLink:
      "The old passphrase will no longer open this clip, nor will links shared before: it gets a new secret link.",
    removePassphrase: "Remove",
    removePassphraseConfirm:
      "Remove the passphrase? Only a new secret link will open this clip: links shared before stop working.",
    addSecretLink: "Turn on",
    addSecretLinkConfirm:
      "Turn on a secret link? Its full link will open this clip too, beside the passphrase.",
    revokeSecretLink: "Revoke",
    revokeSecretLinkConfirm:
      "Revoke the secret link? Links shared before stop working; the passphrase still opens this clip.",
    revokeNeedsPassphrase: "Enter the passphrase, so it still opens this clip.",
    linksRenewed:
      "Turning encryption on or off, changing or removing the passphrase, or revoking the secret link gives each read-only and write-only link a new one: those shared before stop working.",
  },
  remember: {
    label: "Remember on this device",
    hint: `Opens without its passphrase or full link for up to ${REMEMBERED_KEY_DAYS} days. Anyone using this browser can too.`,
    more: "More about remembering the key",
    details: `The key stays in this browser for up to ${REMEMBERED_KEY_DAYS} days, and stops opening the clip sooner if the passphrase or secret link it came from is removed or changed. Turn this off to forget it now.`,
    on: "Key remembered",
    off: "Key not remembered",
    cantRemember:
      "Couldn't remember the key in this browser. You'll need the passphrase or full link again after a reload.",
    cantForget: "Couldn't forget the key in this browser. Try again.",
  },
  devices: {
    count: (n: number) => `${n} devices`,
    onlyThisDevice: "Only this device",
    title: "On this clip now",
    unknown: "Unknown device",
    you: "You",
    owner: "Creator",
    justNow: "just now",
    joined: (ago: string) => `opened ${ago}`,
    typing: "typing…",
    othersTyping: (names: string[]) =>
      names.length === 1
        ? `${names[0]} is typing…`
        : names.length === 2
          ? `${names[0]} and ${names[1]} are typing…`
          : `${names.length} devices are typing…`,
    arrived: (name: string) => `${name} opened this clip.`,
    departed: (name: string) => `${name} left this clip.`,
    footnote: "Device names come from each browser. The creator is confirmed by the server.",
    namesFrom: "Where device names come from",
    alone: "Open this clip on another device to edit it together. It shows up here.",
  },
  share: {
    title: "Share this clip",
    toApp: "Share to an app…",
  },
  qr: {
    title: "Scan to open on another device",
    alt: "QR code for this clip",
  },
  loading: "Loading clip",
  invalidName: {
    title: "Not a clip",
    heading: "That isn't a valid clip name",
    body: "Clip names use lowercase letters, numbers and dashes, like {example}.",
  },
  incompleteLink: {
    title: "Link incomplete",
    heading: "This link is incomplete",
    body: "Part of the key at its end is missing, so it can't open the clip. Copy the whole link again, or ask whoever sent it to send it again.",
  },
  newerLink: {
    title: "Link not supported",
    heading: "This link needs a newer version of the site",
    body: "A newer version of CopyPaste made it. Ask the site's owner to update, or ask whoever sent it for a plain link.",
  },
  text: {
    tooLarge: (maxBytes: number) =>
      `Your text is over ${size(maxBytes)}, so it isn't being saved. Shorten it, or move it into a file.`,
    moving: "Moving text to a file…",
    placeholder: "Type or paste here. Screenshots and very long text are attached as files.",
    label: "Clip content",
    characters: (count: string, n: number) => `${count} ${n === 1 ? "character" : "characters"}`,
    copy: "Copy text",
    openLink: (site: string) => `Open ${site}`,
    view: "Text view",
    formatted: "Formatted",
    raw: "Raw text",
  },
  files: {
    title: "Files",
    /** The name a file is saved under when its own name can't be read. */
    unnamed: "download",
    attach: "Attach files",
    dropHint: (files: number, eachLimit: string) =>
      `Drop or paste files to attach · up to ${plural(files, "file")}, ${eachLimit} each`,
    uploads: "Uploads",
    uploadFailed: (why: string) => `Upload failed: ${why}`,
    uploading: (name: string) => `Uploading ${name}`,
    waiting: "Waiting…",
    downloadFailed: "Download failed. Try again.",
    undecryptable: "(undecryptable file)",
    decrypting: "Decrypting…",
    hide: "Hide",
    preview: "Preview",
    download: "Download",
    remove: "Remove",
    confirmRemove: "Confirm",
    truncated: (shown: string) => `Showing the first ${shown}. Download the file to see all of it.`,
    /** Before the time left, a countdown: "Deletes in 6d 23h". */
    deletesIn: "Deletes in",
    deletedAfter: (days: number) => `Deleted automatically after ${plural(days, "day")}`,
  },
  unsaved: {
    encryptionChanged: "Encryption changed on another device, so your last changes weren't saved.",
    createdElsewhere: "Another device created this clip first, so your text wasn't added to it.",
    filesCreatedElsewhere:
      "Another device created this clip first, so your text and files weren't added to it.",
    tooLarge: (maxBytes: number) =>
      `Your text is over ${size(maxBytes)}, so your last changes weren't saved.`,
    gone: "This clip expired or was deleted, so your last changes weren't saved.",
    refused: (why: string) => `${why} Your last changes weren't saved.`,
    failed: "Your last changes couldn't be saved.",
    samePart:
      "Another device changed the same part of the text first, so these changes of yours weren't added.",
    newerFirst: "Newer changes were saved first, so your last changes weren't saved.",
    changedWhileSaving:
      "Another device changed the text while yours was saving, so your latest changes weren't added.",
    burnOn: "Burn after read was turned on, so your last changes weren't saved.",
    pageClosed: "This page closed before your last changes were saved.",
  },
  notice: {
    fileExpired: (days: number) =>
      `A file was deleted automatically, ${plural(days, "day")} after it was attached.`,
    samePartKept:
      "Another device changed the same part of the text first, so some of your edits there weren't kept.",
    burnNotOn: "Another device created this clip first, so burn after read isn't on.",
    filesCreatedElsewhere: "Another device created this clip first, so the files weren't attached.",
    filesNoClip: "Couldn't create the clip, so the files weren't attached. Try again.",
    attachedKeptEdits: (name: string) =>
      `Your text was attached as ${name}. Edits made since are still here.`,
    removedUnstorable: (count: number) =>
      `${count === 1 ? "An invisible character" : `${count} invisible characters`} that can't be saved ${count === 1 ? "was" : "were"} removed. The text you see is unchanged.`,
    encryptionOff: "The creator turned off encryption for this clip.",
    linkRenewed:
      "This clip has a new secret link, in the address bar: links shared before no longer open it. Copy the link to share it again.",
    encryptionMadeAgain:
      "This clip was deleted and created again on another device, so its encryption wasn't changed.",
    attachWhileEncrypting: "Wait until encryption is on, then attach the file again.",
    copyNeedsUnlock:
      "A key remembered on this device can't encrypt a copy. Turn off remembering, reload, and unlock with the passphrase or full link, then copy again.",
  },
  ended: {
    expired: "This clip has expired.",
    opened: "Someone opened this clip, so it was deleted.",
    deleted: "This clip was deleted.",
    goneOrDeleted: "This clip expired or was deleted.",
    youDeleted: "You deleted this clip.",
    deletedElsewhere: "This clip was deleted on another device.",
    linkGone: "No clip is at this link: it expired, was deleted or was never saved.",
  },
};
