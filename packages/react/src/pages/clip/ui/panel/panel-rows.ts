/**
 * The clip's settings that open, by name: the sheet's rows and the header's panels, and the pages
 * of those (the share menu's QR code, a delete asked again). What the page passes to show one
 * (`showRow`).
 */
export const PANEL_ROW = {
  encryption: "encryption",
  burn: "burn",
  share: "share",
  qr: "qr",
  more: "more",
  devices: "devices",
  readLink: "readLink",
  writeLink: "writeLink",
  delete: "delete",
  expiry: "expiry",
} as const;
