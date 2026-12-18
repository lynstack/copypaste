// What a page says of a file sent straight to another device on the clip.

export const transfer = {
  /** The files card's column and its button, then the card that asks which device to send to. */
  sendDirectly: "Send directly",
  pickTitle: "Send to which device?",
  notUploaded: (size: string) => `${size} · not uploaded anywhere`,
  tooLargeTitle: (name: string) => `${name} is too large to attach`,
  tooLargeBody: (size: string, maxFile: string) =>
    `${size} · attachments take ${maxFile} at most. Send it straight to a device open on this clip?`,
  moreFiles: (count: number) => `and ${count} more`,
  sendInvite: "Send invite",
  aloneTitle: "No other device has this clip open",
  aloneBody: "Scan the code or open the clip's link on the device to send to. It shows up here.",
  /** The files card's column of what was sent directly, while it holds none. */
  emptyHint:
    "Send a large file straight to another device open on this clip: no server in between, no size limit.",
  aloneHint:
    "No other device has this clip open. Press Send directly for a code that opens it on the other device.",
  /** Why sending directly waits, where the page offers it. */
  blocked: {
    notSaved: "Sending directly starts once the clip is saved.",
    offline: "Sending directly waits for live sync to connect.",
  },
  clearHistory: "Clear history",
  historyNote:
    "Only this device keeps this history: names and sizes, never the files. It goes with the clip.",
  historyTo: (device: string) => `to ${device}`,
  historyFrom: (device: string) => `from ${device}`,
  outcomeSent: "Sent",
  outcomeSaved: "Saved",
  outcomeNotSent: "Not sent",
  outcomeNotSaved: "Not saved",
  listTitle: "Sent directly",
  /** On each other device's row in the Devices list. */
  send: "Send file",
  sendTo: (device: string) => `Send file to ${device}`,
  noStunHint:
    "Sending a file only works when both devices are on the same network: this site has no STUN server.",
  noWebRtc: "This browser can't connect straight to another device (WebRTC).",
  /** After saying a file was too large to attach: why it isn't offered to send directly. */
  notDirect: {
    noWebRtc: "Nor can it be sent directly: this browser can't connect straight to another device.",
    burnAfterRead:
      "Nor can it be sent directly: a clip that burns after reading doesn't offer sending directly.",
    offline: "Nor can it be sent directly while live sync isn't connected.",
  },
  /** The invite, on the device asked. */
  inviteTitle: "Take this file directly?",
  from: "From",
  decline: "Decline",
  accept: "Take it",
  /** Both devices compare one code before anything else goes between them. */
  compareTitle: "Compare the code with the other device",
  otherDevice: "Other device:",
  whichCode: "Which code does the other device show?",
  pickHint:
    "Only once you pick the right code does the other device learn your IP address, and the file starts.",
  noneMatch: "None of these",
  codeHint:
    "The sender must pick exactly this code. Press Same, and only then does the other device learn your IP address.",
  same: "Same",
  different: "Different",
  youConfirmed: "You confirmed. Waiting for the other device…",
  senderPicked: "The sender picked this code.",
  /** Why it ended, where the person must read it. */
  mismatchTitle: "The codes didn't match, so it was canceled",
  mismatchBody:
    "Nothing was sent. Someone may be in between the two devices. Check the clip's link and try again; if the codes differ again, don't send over this network.",
  noRouteTitle: "These two devices can't connect directly",
  noRouteBody: (maxFile: string) =>
    `One of the networks blocks direct connections, as mobile data or office Wi-Fi often do. Put both devices on the same Wi-Fi, or attach the file if it's under ${maxFile}.`,
  sameNetworkTitle: "Both devices must be on the same network",
  sameNetworkBody:
    "This site connects two devices directly only on one network (the same Wi-Fi or local network). Put both on the same Wi-Fi and try again.",
  unsupportedTitle: "This browser can't take files directly",
  unsupportedBody:
    "Taking a file directly writes it straight to your Downloads folder, which this browser can't do here (a private window of Firefox, say). Open the clip in a normal window, or another browser, to take it.",
  close: "Close",
  retry: "Try again",
  cancel: "Cancel",
  hide: "Hide",
  /** A transfer's row among the clip's files. */
  inviting: (device: string) => `Inviting ${device}…`,
  comparing: (device: string) => `Comparing the code with ${device}…`,
  sending: (device: string) => `Sending to ${device} · keep this tab open`,
  receiving: (device: string) => `Receiving from ${device} · saving to Downloads`,
  reconnecting: "Connection lost, reconnecting…",
  reconnectingDetail: (seconds: number) =>
    `It goes on where it stopped once it reconnects, within ${seconds} seconds.`,
  held: (device: string) => `Paused · ${device} left the clip`,
  heldDetail: (device: string, seconds: number) =>
    `It goes on once ${device} opens the clip again; canceled if it doesn't within ${seconds} seconds.`,
  sent: (device: string, size: string) => `Sent to ${device} · ${size}`,
  saved: (size: string) => `Saved to Downloads · ${size}`,
  declined: (device: string) => `${device} didn't take it`,
  unsupported: (device: string) => `${device} can't take it: its browser doesn't support it`,
  lost: (device: string) => `Couldn't reconnect to ${device} · not fully sent`,
  lostHere: "Lost the sender · the partial file was dropped",
  canceledThere: (device: string) => `${device} stopped it`,
  canceledBySender: "The sender stopped it · the partial file was dropped",
  canceled: "Canceled",
  failed: "Couldn't send it",
  failedHere: "Couldn't save it · the partial file was dropped",
  mismatch: "The codes didn't match · canceled",
  noRoute: "No direct connection · canceled",
};
