import assert from "node:assert/strict";
import { test } from "node:test";
import { configChangePath, configPath } from "../plugins/dev/core/config-path.ts";

test("configPath: config files of common ecosystems count, code and lockfiles do not", () => {
  const config = [
    // Data formats and their example copies.
    "config/app.json",
    "tsconfig.json",
    ".github/workflows/ci.yml",
    "deploy/values.yaml",
    "pyproject.toml",
    "setup.cfg",
    "tox.ini",
    "src/main/resources/application.properties",
    "pom.xml",
    "phpunit.xml.dist",
    ".env.example",
    // .NET, Apple, Terraform, systemd, localization.
    "src/App/App.csproj",
    "Directory.Build.props",
    "App.sln",
    "web.config",
    "Resources/Strings.resx",
    "ios/App/Info.plist",
    "ios/Config/Release.xcconfig",
    "infra/main.tf",
    "infra/prod.tfvars",
    "deploy/app.service",
    "locales/fr.po",
    "ios/en.lproj/Localizable.strings",
    "lib/l10n/app_en.arb",
    // Known by name.
    "Dockerfile",
    "docker/Dockerfile.dev",
    "prod.Dockerfile",
    ".dockerignore",
    ".env",
    ".env.production",
    ".env.test.local",
    "docker/Dockerfile.worker",
    ".gitignore",
    ".gitmodules",
    ".editorconfig",
    ".prettierrc",
    ".eslintrc",
    ".eslintignore",
    ".babelrc",
    ".npmrc",
    ".nvmrc",
    ".yarnrc",
    ".pylintrc",
    ".coveragerc",
    ".flake8",
    ".clang-format",
    ".node-version",
    ".python-version",
    ".ruby-version",
    ".terraform-version",
    ".tool-versions",
    "rust-toolchain",
    ".github/CODEOWNERS",
    "Procfile",
    "Caddyfile",
    "public/.htaccess",
  ];
  const notConfig = [
    // Code, including config written in code.
    "src/cache.ts",
    "vite.config.ts",
    "eslint.config.js",
    "build.gradle.kts",
    "settings.gradle",
    "Package.swift",
    "CMakeLists.txt",
    "Makefile",
    "Jenkinsfile",
    "Vagrantfile",
    "Gemfile",
    "Brewfile",
    "default.nix",
    "scripts/deploy.sh",
    ".bashrc",
    ".zshrc",
    ".php-cs-fixer.php",
    // Lockfiles and plain dependency lists: a dependency change takes its code Type.
    "yarn.lock",
    "Cargo.lock",
    "poetry.lock",
    "go.mod",
    "go.sum",
    "requirements.txt",
    "package-lock.json",
    "PACKAGE-LOCK.JSON",
    "web/pnpm-lock.yaml",
    "web/pnpm-lock.YAML",
    "npm-shrinkwrap.json",
    "src/App/packages.lock.json",
    // Code named like an env or container file.
    ".env.ts",
    "config/.env.js",
    "Dockerfile.py",
    "Containerfile.sh",
    // Neither.
    "README.md",
    "docs/guide.md",
  ];
  for (const p of config) assert.ok(configPath(p), `${p} is config`);
  for (const p of notConfig) assert.ok(!configPath(p), `${p} is not config`);
});

test("configChangePath: a config change may carry docs, but not code or lockfiles", () => {
  for (const p of [
    "config/app.json",
    "Dockerfile",
    "README.md",
    "docs/setup.mdx",
    "docs/index.rst",
    "docs/guide.adoc",
  ])
    assert.ok(configChangePath(p), `${p} may change with config`);
  for (const p of ["src/cache.ts", "yarn.lock", "requirements.txt", "notes.txt", "Makefile"])
    assert.ok(!configChangePath(p), `${p} may not change with config`);
});
