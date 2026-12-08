// Which repository paths hold config, so a Type: config change touches nothing else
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

/** Config files known by name: container, Git, tool rc and ignore files, version pins, and servers. */
const CONFIG_NAME = new RegExp(
  [
    "(Dockerfile|Containerfile)(\\..+)?",
    "\\.env(\\..+)?",
    "\\.(editorconfig|gitignore|gitattributes|gitmodules|mailmap|dockerignore|htaccess|flake8|clang-format|clang-tidy|clangd|tool-versions)",
    "\\.(npm|prettier|eslint|stylelint|markdownlint)ignore",
    "\\.(npm|yarn|nvm|prettier|eslint|babel|stylelint|swc|browserslist|markdownlint|pylint|coverage|sdkman)rc",
    "\\.[a-z]+-version",
    "rust-toolchain|CODEOWNERS|Procfile|Caddyfile",
  ]
    .map((alt) => `^(${alt})$`)
    .join("|"),
);

/** Whether a repository path is a config file by its extension or name. */
export const configPath = (path: string): boolean =>
  CONFIG_EXT.test(path) || CONFIG_NAME.test(path.slice(path.lastIndexOf("/") + 1));
