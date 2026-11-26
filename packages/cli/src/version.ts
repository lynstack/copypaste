import packageJson from "../package.json" with { type: "json" };

/** This CLI's version, as its package says: `--version` prints it. */
export const CLI_VERSION = packageJson.version;
