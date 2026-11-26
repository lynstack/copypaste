/**
 * Only what an origin needs: nothing a CSP source list could read as a second source or directive.
 */
const BARE_ORIGIN = /^https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/;

/**
 * Whether `value` is an http(s) origin as `URL` writes it, its host plain letters, digits, dots and
 * hyphens.
 */
export const isBareOrigin = (value: string): boolean =>
  BARE_ORIGIN.test(value) && URL.canParse(value) && new URL(value).origin === value;

/** Whether `value` is a ws(s) origin with nothing more, as `isBareOrigin` takes an http(s) one. */
export const isRealtimeOrigin = (value: string): boolean =>
  /^wss?:\/\//.test(value) && isBareOrigin(value.replace(/^ws/, "http"));
