// pnpm's hooks for this workspace. `pnpm install` records this file's checksum in the lockfile.

module.exports = {
  hooks: {
    /**
     * A packed package keeps no devDependencies: no one who installs it needs them, and ours name
     * the workspace's private `@copypaste/*` packages, which pnpm writes in as `0.0.0` and npm
     * doesn't hold.
     */
    beforePacking(manifest) {
      const { devDependencies: _workspaceOnly, ...packed } = manifest;
      return packed;
    },
  },
};
