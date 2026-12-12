// Mutation testing (Stryker): each mutant of the code is a change its tests should fail on.
// Run on the files a change touches, `pnpm test:mutation` (tooling/mutation/mutate-changed.mts), since
// the whole of `src` takes hours. It runs in the package of the files, whose paths are its own.
const config = {
  testRunner: "vitest",
  // Named: under pnpm, Stryker's own folder doesn't see its sibling plugins.
  plugins: ["@stryker-mutator/vitest-runner"],
  coverageAnalysis: "perTest",
  reporters: ["clear-text", "progress", "html"],
  htmlReporter: { fileName: "reports/mutation/index.html" },
  tempDirName: ".stryker-tmp",
  // Each package keeps its results in `reports/` and reruns only the mutants and tests changed
  // since; `--force` reruns all.
  incremental: true,
  // Survivors are read, not counted: a change is done when each one is killed or explained.
  thresholds: { high: 100, low: 80, break: null },
  // Never copied into its sandbox: builds, reports, other checkouts.
  ignorePatterns: [
    ".next",
    "coverage",
    "reports",
    "playwright-report",
    "test-results",
    ".claude",
    ".vercel",
    ".turbo",
  ],
};

export default config;
