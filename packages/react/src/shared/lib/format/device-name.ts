const BROWSERS: [RegExp, string][] = [
  [/Edg(A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Linux/, "Linux"],
];

/** Between the browser and the system in a device's name, which other devices split it by. */
export const DEVICE_NAME_SEPARATOR = " · ";

const match = (ua: string, table: [RegExp, string][]) => table.find(([re]) => re.test(ua))?.[1];

/**
 * A short name for the device behind a user agent, e.g. "Chrome · macOS", in no language: other
 * devices show it in theirs. Empty when neither is known.
 */
export function deviceName(userAgent: string): string {
  return [match(userAgent, BROWSERS), match(userAgent, SYSTEMS)]
    .filter(Boolean)
    .join(DEVICE_NAME_SEPARATOR);
}
