import { LanguageDescription, ParseContext } from "@codemirror/language";
import { languages } from "@codemirror/language-data";

/**
 * The language a code block names, by its name or an alias, in any case, as Obsidian matches it:
 * not by a file extension (`py` names none, `python` does); null for a name none has.
 */
export const fencedLanguage = (name: string): LanguageDescription | null =>
  LanguageDescription.matchLanguageName(languages, name, false);

/** What a code block's flair reads: its language's name, or the name as typed. */
export const languageLabel = (name: string) => fencedLanguage(name)?.name ?? name;

/**
 * The parser of a code block whose info string is `info`, which highlights its code: the
 * language's once loaded; until then one that skips the code, and parses it again once the
 * language loads. Null for a block that names no language there is.
 */
type Parser = ReturnType<typeof ParseContext.getSkippingParser>;

export function codeParser(info: string): Parser | null {
  const found = fencedLanguage(/\S*/.exec(info)?.[0] ?? "");
  if (!found) return null;
  return found.support?.language.parser ?? ParseContext.getSkippingParser(found.load());
}
