import type { Reading, Source } from "./source.ts";

/** The variable a bundler writes into the server's code alone: every setting read at build. */
export const BUILD_VARIABLE = "COPYPASTE_BUILD";

/**
 * The variable a bundler writes into every bundle, the browser's too: the settings read at build
 * that every page already shows, so a script file served without the site password reveals none
 * of the others.
 */
export const PUBLIC_BUILD_VARIABLE = "COPYPASTE_BUILD_PUBLIC";

/**
 * What to write in at build, as Next.js's `compiler` option takes it: `define` for every bundle,
 * `defineServer` for the server's alone, each by the expression it replaces.
 */
export type BuildDefines = {
  define: Record<string, string>;
  defineServer: Record<string, string>;
};

/** The expression a bundler replaces for `variable`. */
export const definedAs = (variable: string) => `process.env.${variable}`;

function parsed(json: string | undefined): Partial<Record<string, Reading>> {
  return json ? (JSON.parse(json) as Partial<Record<string, Reading>>) : {};
}

function written(): Partial<Record<string, Reading>> {
  // Each spelled out, so a bundler finds and replaces it; where it wrote none, `process` may throw.
  let everywhere: string | undefined;
  let server: string | undefined;
  try {
    everywhere = process.env.COPYPASTE_BUILD_PUBLIC;
  } catch {
    everywhere = undefined;
  }
  try {
    server = process.env.COPYPASTE_BUILD;
  } catch {
    server = undefined;
  }
  return { ...parsed(everywhere), ...parsed(server) };
}

/**
 * `source` as read at build: what the build wrote for `key` when it wrote the settings in, else
 * the source itself (at build, or where nothing was written: a browser, for a setting not public).
 */
export const atBuild = (key: string, source: Source): Source => ({
  read: () => {
    const reading = written()[key];
    return reading ? { ...reading, writtenAtBuild: true } : source.read();
  },
});

/**
 * What to write in for `sources`, read now: all of them into the server's code
 * (`BUILD_VARIABLE`), and those `publicKeys` names into every bundle (`PUBLIC_BUILD_VARIABLE`).
 */
export function writtenAtBuild<K extends string>(
  sources: Record<K, Source>,
  publicKeys: readonly NoInfer<K>[],
): BuildDefines {
  const readings = (Object.entries(sources) as [K, Source][]).map(
    ([key, source]) => [key, source.read()] as const,
  );
  const shown = readings.filter(([key]) => publicKeys.includes(key));
  return {
    define: { [definedAs(PUBLIC_BUILD_VARIABLE)]: JSON.stringify(Object.fromEntries(shown)) },
    defineServer: { [definedAs(BUILD_VARIABLE)]: JSON.stringify(Object.fromEntries(readings)) },
  };
}
