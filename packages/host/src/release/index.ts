// The private packages have no version of their own: they ship as `@lynstack/copypaste`, whose
// version (one for every published package, `.changeset/config.json`) names the release. Read
// by path, as the package that builds this one in can't also be its dependency.
import published from "../../../copypaste/package.json" with { type: "json" };

/**
 * `@lynstack/copypaste`'s version, such as `0.1.0`, which `/api/version` names: the release this
 * code shipped in, or, on code not yet released, the last release before it.
 */
export const RELEASE = published.version;

/** The git tag of `RELEASE`, such as `v0.1.0`: the footer shows it. */
export const RELEASE_TAG = `v${RELEASE}`;
