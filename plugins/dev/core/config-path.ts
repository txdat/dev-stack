// Which repository paths hold config, so a Type: config change touches nothing else
// (../rules/plan-verification.md). An allowlist: a path it does not name blocks, and a config file
// it misses takes its code Type. It imports nothing.

const CONFIG_EXT =
  /\.(json|jsonc|json5|yaml|yml|toml|ini|cfg|conf|env|properties|xml|plist|tf|tfvars|hcl)$/i;

/** Config files known by name, without a config extension. */
const CONFIG_NAME =
  /^(Dockerfile|Containerfile|\.env(\..+)?|\.editorconfig|\.gitignore|\.gitattributes|\.dockerignore|\.npmrc|\.nvmrc|\.node-version|\.python-version|\.tool-versions|CODEOWNERS)$/;

/** Whether a repository path is a config file by its extension or name. */
export const configPath = (path: string): boolean =>
  CONFIG_EXT.test(path) || CONFIG_NAME.test(path.slice(path.lastIndexOf("/") + 1));
