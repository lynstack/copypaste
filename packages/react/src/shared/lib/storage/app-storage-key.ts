// Every key this app keeps in browser storage starts with it, apart from other apps on the origin.
const PREFIX = "copypaste:";

/** The storage key for `name`. */
export const appStorageKey = (name: string) => `${PREFIX}${name}`;
