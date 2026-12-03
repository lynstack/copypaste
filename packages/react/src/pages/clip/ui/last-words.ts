import { useState } from "react";

/**
 * `words`, or once they turn empty, the last that weren't: what a strip sliding closed shows
 * until it has left, so it doesn't close over nothing.
 */
export function useLastWords(words: string): string {
  const [last, setLast] = useState(words);
  if (words !== "" && words !== last) setLast(words);
  return words === "" ? last : words;
}
