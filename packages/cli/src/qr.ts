import { renderUnicodeCompact } from "uqr";

/**
 * `url` as a QR code a terminal shows, two rows of modules a line, with a quiet zone around it:
 * light modules as blocks, so on a dark terminal it reads as printed; phones read either way.
 */
export const qrCode = (url: string) => `${renderUnicodeCompact(url, { border: 2 })}\n`;
