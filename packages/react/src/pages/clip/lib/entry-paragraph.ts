/**
 * `entry`, sent into a clip by a write-only link, as it joins the end of `text`: a paragraph of
 * its own, a blank line after what the text ends with, and nothing before it in an empty text.
 */
export function asParagraph(text: string, entry: string): string {
  if (text === "" || text.endsWith("\n\n")) return entry;
  return `${text.endsWith("\n") ? "\n" : "\n\n"}${entry}`;
}
