// Which repository paths count as tests, for dev-check proof and dev-worktree revert-check. It
// imports nothing, so both modules can share it.

const TEST_DIRS =
  /^(test|tests|spec|specs|__tests__|fixtures|testdata)\/|\/(test|tests|spec|specs|__tests__|fixtures|testdata)\//i;

/** Whether a repository path is a test file or fixture by its directory or name. */
export const testPath = (path: string): boolean =>
  TEST_DIRS.test(path) ||
  /_test\.|_spec\.|\.test\.|\.spec\./i.test(path) ||
  /Test\.|Spec\./.test(path);
