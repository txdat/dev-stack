// Which repository paths hold config, so a Type: config change touches nothing but config and docs
// (../rules/plan-verification.md). An allowlist: a path it does not name blocks, and a config file
// it misses takes its code Type. Config written in code, such as vite.config.ts, build.gradle.kts,
// or a Makefile, is code; so are lockfiles, since a dependency change takes its code Type. It imports
// nothing.

/**
 * Config extensions: data formats; .NET, Apple, and Terraform project and settings files; systemd
 * units; localization resources. A trailing .dist, .example, .sample, or .template counts too.
 */
const CONFIG_EXT =
  /\.(json|jsonc|json5|ya?ml|toml|ini|cfg|conf|cnf|env|properties|xml|plist|xcconfig|entitlements|tf|tfvars|hcl|csproj|fsproj|vbproj|props|targets|sln|config|resx|runsettings|service|timer|socket|po|strings|xliff|xlf|arb|dockerfile)(\.(dist|example|sample|template))?$/i;

/** Extensions of code, which never make a container file's variant name. */
const CODE_EXT =
  "ts|tsx|js|jsx|mjs|cjs|py|rb|sh|bash|go|rs|java|kt|kts|php|pl|lua|swift|cs|c|cc|cpp|h";

/** The stages an env file names, such as `.env.production` or `.env.test.local`. */
const ENV_STAGE =
  "(dev|development|prod|production|local|test|testing|stage|staging|ci|e2e|qa|preview|example|sample|template|dist|defaults)";

/** Lockfiles in a config format: a dependency change takes its code Type. */
const LOCKFILE =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.ya?ml|packages\.lock\.json|composer\.lock|deno\.lock|bun\.lock|flake\.lock)$/i;

/** Config files known by name: container, Git, tool rc and ignore files, version pins, and servers. */
const CONFIG_NAME = new RegExp(
  [
    `(Dockerfile|Containerfile)(\\.(?!(${CODE_EXT})$)[A-Za-z0-9_-]+)?`,
    `\\.env(\\.${ENV_STAGE}(\\.local)?)?`,
    "\\.(editorconfig|gitignore|gitattributes|gitmodules|mailmap|dockerignore|htaccess|flake8|clang-format|clang-tidy|clangd|tool-versions)",
    "\\.(npm|prettier|eslint|stylelint|markdownlint)ignore",
    "\\.(npm|yarn|nvm|prettier|eslint|babel|stylelint|swc|browserslist|markdownlint|pylint|coverage|sdkman)rc",
    "\\.[a-z]+-version",
    "rust-toolchain|CODEOWNERS|Procfile|Caddyfile",
  ]
    .map((alt) => `^(${alt})$`)
    .join("|"),
);

/** Docs a config change may carry with it, such as a README line naming the new setting. */
const DOCS_EXT = /\.(md|mdx|markdown|rst|adoc)$/i;

/** Whether a repository path is a config file by its extension or name. */
export const configPath = (path: string): boolean =>
  !LOCKFILE.test(path) &&
  (CONFIG_EXT.test(path) || CONFIG_NAME.test(path.slice(path.lastIndexOf("/") + 1)));

/** Whether a Type: config change may touch a path: a config file or docs. */
export const configChangePath = (path: string): boolean => configPath(path) || DOCS_EXT.test(path);
