import { LoggableError } from "@copypaste/logger/exception";
import * as v from "valibot";
import type { Reading, Source } from "./source.ts";

/**
 * How a setting's value is checked and read: a schema from its text, whose messages name no
 * setting ("must be …") and quote no value, which may be a secret: logged, they are
 * `LoggableError`s. The reader puts the setting's name before them, and says `MALFORMED` for a
 * check without a message of its own, whose valibot default quotes the value.
 */
export type Rule<T> = v.GenericSchema<string, T>;

/** A setting the config reads: where from, by which rule, and whether it must be set. */
export type Setting<T> = { source: Source; rule: Rule<T>; required: boolean };

/** A setting that must be set; an empty value counts as unset. */
export const required = <T>(source: Source, rule: Rule<T>): Setting<T> => ({
  source,
  rule,
  required: true,
});

/** A setting that may be unset or empty, both read as null. */
export const optional = <T>(source: Source, rule: Rule<T>): Setting<T | null> => ({
  source,
  rule,
  required: false,
});

/** What a check without a message of its own says of a setting's value. */
const MALFORMED = "is malformed";

/** Any text: the rule of a setting whose value is used as it is. */
export const TEXT: Rule<string> = v.string();

/** The rule of a request header's name: read in lower case as `Headers` gives it. */
export const HeaderName: Rule<string> = v.pipe(
  v.string(),
  v.regex(/^[A-Za-z0-9-]+$/, "must be a request header's name, such as x-forwarded-for"),
  v.toLowerCase(),
);

/** A size in whole MB as hosts count them (1,000,000 bytes), 1 or more, as bytes. */
export const WholeMb: Rule<number> = v.pipe(
  v.string(),
  v.regex(/^[1-9]\d*$/, "must be a whole number of MB, 1 or more"),
  v.transform((text) => Number(text) * 1_000_000),
);

/** What an error names a setting by: its source's label (a variable's name), else `key`. */
export const settingName = ({ label }: Reading, key: string): string => label ?? key;

/** The name of the variable `source` reads, or `key` for one read from none, or left out. */
export const nameOf = (source: Source | undefined, key: string): string =>
  source?.read().label ?? key;

/** One of `names`, such as a driver's or a language's: its message lists them. */
export const oneOf = <const N extends readonly string[]>(names: N): Rule<N[number]> =>
  v.pipe(v.string(), v.picklist(names, `must be one of ${names.join(", ")}`));

/** Throws for a driver whose settings the host's config leaves out (`what`: its name). */
export function noSettings(what: string): never {
  throw new LoggableError(`No ${what} settings in the app's config`);
}

type Values<S extends Record<string, Setting<unknown>>> = {
  [K in keyof S]: S[K] extends Setting<infer T> ? T : never;
};

/**
 * Each of `settings` read now, under the rule it takes; throws a `LoggableError`, naming each
 * problem once, every setting by its source's label (a variable's name) or else its key here, and
 * one the build wrote in unset as not set at build.
 */
export function readSettings<S extends Record<string, Setting<unknown>>>(settings: S): Values<S> {
  const values: Record<string, unknown> = {};
  const problems = new Set<string>();
  for (const [key, { source, rule, required: mustBeSet }] of Object.entries(settings)) {
    const reading = source.read();
    const { value, writtenAtBuild } = reading;
    const name = settingName(reading, key);
    if (!value) {
      // Set after the build, it still reads as the build wrote it: say so, not "missing".
      if (mustBeSet && writtenAtBuild) problems.add(`${name} was not set when the app was built`);
      else if (mustBeSet) problems.add(`Missing ${name}`);
      values[key] = null;
      continue;
    }
    const result = v.safeParse(rule, value, { message: MALFORMED });
    if (result.success) values[key] = result.output;
    else for (const issue of result.issues) problems.add(`${name} ${issue.message}`);
  }
  if (problems.size > 0) throw new LoggableError([...problems].join("; "));
  return values as Values<S>;
}
