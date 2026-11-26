/** Refresh the token when it has less than this left (transports ask for it every minute). */
export const TOKEN_REFRESH_MARGIN_SECONDS = 5 * 60;

/**
 * Whether a grant expiring at `expiresAt` (Unix seconds) has less than the margin left at `nowMs`,
 * so a new one is asked for before a transport hands the server its token.
 */
export const grantRunsLow = ({ expiresAt }: { expiresAt: number }, nowMs = Date.now()) =>
  expiresAt - nowMs / 1000 < TOKEN_REFRESH_MARGIN_SECONDS;
