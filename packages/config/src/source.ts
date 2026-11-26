/** What a source holds now: its value (undefined when unset), and what names it in an error. */
export type Reading = {
  value: string | undefined;
  /** A variable's name; null when the config file sets the value, and the setting names it. */
  label: string | null;
  /** Whether the build wrote it in (`atBuild`): the variable changed after it is not read. */
  writtenAtBuild?: boolean;
};

/** Where a setting's value comes from, read each time the setting is: never at import. */
export type Source = { read: () => Reading };

// Where a source reads the environment; in a browser there is none.
const environment = (): Readonly<Record<string, string | undefined>> =>
  typeof process === "undefined" ? {} : process.env;

/**
 * The environment variable `name`. `as` turns a set value into the setting's form (a host into
 * a URL); an unset or empty one stays as it is.
 */
export function env(name: string, as?: (value: string) => string): Source {
  return {
    read: () => {
      const value = environment()[name];
      return { value: value && as ? as(value) : value, label: name };
    },
  };
}

/** A setting the host's config names no source of: always unset. */
export const UNSET: Source = { read: () => ({ value: undefined, label: null }) };

/** A value the config file sets itself. */
export const fixed = (value: string): Source => ({ read: () => ({ value, label: null }) });

/** The first of `sources` that is set (not empty), else the first, unset. */
export function firstSet(first: Source, ...rest: Source[]): Source {
  return {
    read: () => {
      const head = first.read();
      return [head, ...rest.map((source) => source.read())].find(({ value }) => value) ?? head;
    },
  };
}
