# Contributing Guide

Welcome! We appreciate your contributions to `easyeda-mcp-pro`. Please review these guidelines to ensure a smooth contribution process.

---

## 1. Local Development Setup

Use Node.js **24.x or 26.x** (pinned development version **26.15.1**) and exactly **pnpm 12.30.1**. The repository fails before install/build/test when these runtimes drift.

```bash
nvm install 26.15.1
nvm use 26.15.1
npm install --global pnpm@12.30.1
node scripts/check-runtime.mjs --require-pnpm
```

### Atomic runtime upgrades

Runtime upgrades must be submitted as one focused pull request. Do not change only `packageManager`,
a workflow, or a local version file. Start with `config/runtime-policy.json`, select one exact Node.js
patch, one exact pnpm version, and the matching official Node Alpine image with both its exact tag
and digest (`node:<version>-alpine@sha256:<digest>`). This keeps builds immutable and Renovate
tracking the intended Alpine release instead of the untagged latest image. Then update every surface
reported by the parity checker:

```bash
corepack prepare pnpm@<selected-version> --activate
npm install --prefix config/container-pnpm --package-lock-only --save-exact pnpm@<selected-version>
node scripts/check-runtime-pins.mjs
pnpm install --lockfile-only
pnpm verify
```

The same pull request must reconcile `.node-version`, `.nvmrc`, package metadata, runtime constants,
Docker, GitHub Actions, and current user/contributor documentation. Commit `pnpm-lock.yaml` only when
the selected pnpm version produces a real lockfile change; never rewrite it with a different local
pnpm version. The protected Linux, Windows, and macOS jobs must all pass before merge.

### TypeScript tooling

Builds and type checks run the current native compiler through `typescript-native`.
ESLint's typed rules and the architecture-boundary check still use the legacy TypeScript
JavaScript API. Keep its compatible `typescript` dependency separate; upgrading the native
compiler does not require upgrading that API.

### pnpm store and cache expectations

CI keeps the pnpm store outside the checkout. Local contributors may do the same with their normal
user-level pnpm store, or may deliberately use a repository-local store while reproducing CI/install
behavior:

```bash
pnpm config set store-dir .pnpm-store
pnpm install --frozen-lockfile
```

The repository-local store is ignored by Git, Prettier, and hygiene scans, so it does not pollute
repository-wide checks. Never commit package-manager cache content. Remove `.pnpm-store/` when a clean
dependency reinstall is required, and restore your preferred store setting afterward if the command
was intended only for a one-off reproduction.

```bash
# Clone the repository
git clone https://github.com/oaslananka/easyeda-mcp-pro.git
cd easyeda-mcp-pro

# Install dependencies
pnpm install --frozen-lockfile

# Sync versions, compile TS, and build the extension
pnpm build
pnpm build:extension
```

### The dev hot-loop (no extension re-import)

The extension is split into a **loader** (`easyeda-bridge-extension/src/index.ts` — socket
lifecycle, rarely changes) and a **dispatcher** (`src/dispatcher.ts` — every EasyEDA API
interaction). In dev mode the server pushes a rebuilt dispatcher bundle over the bridge and the
loader swaps it in live, so you almost never re-import the `.eext`:

```bash
# One-time: build a dev extension (hot-swap compiled in) and import the .eext in EasyEDA Pro
pnpm --filter @easyeda-mcp-pro/bridge-extension build:dev

# Terminal 1 — server with hot-swap auto-push (tsx watch restarts on server changes)
pnpm dev:hotloop

# Terminal 2 — rebuild dispatcher + repackage on every extension source change
pnpm dev:extension
```

Edit `dispatcher.ts` → esbuild rebuilds in <1 s → the server pushes the new build → the next tool
call runs the new code. `easyeda_dev_hot_swap` (dev profile) gives manual push/revert/status, and
`easyeda_run_self_test` fails loudly with `method_registry_match` when the extension serves stale
dispatch logic. Re-importing the `.eext` is only needed when the **loader** itself changes.
Hot swap is refused in production (`BRIDGE_HOT_SWAP_ENABLED` guard) and marketplace builds compile
the swap path out entirely.

---

## 2. Quality Gates Checklist

Before proposing a pull request, you must ensure that all local quality checks pass. Use `pnpm verify:fast` while iterating and run the canonical `pnpm verify` contract before handoff or pull request creation. The individual commands below remain useful for focused debugging:

```bash
# Verify formatting (Prettier)
pnpm format:check

# TypeScript typechecks
pnpm typecheck
pnpm typecheck:extension

# Linting check
pnpm lint

# Unit tests
pnpm test

# Build checks
pnpm build
pnpm build:extension
pnpm verify:extension

# Renovate config validation (if you modified .github/renovate.json)
npx --yes -p renovate renovate-config-validator .github/renovate.json
```

Install and run the fast local hook described in [Local Security Tooling](docs/development/security-tooling.md). Pre-commit checks file hygiene plus GitHub Actions syntax and security; whole-repository Semgrep, Trivy, Snyk, and SonarQube analysis stays in CI or explicit maintainer commands.

---

## 3. Conventional Commits

We use [Conventional Commits](https://www.conventionalcommits.org/) to track changes and automate version bumps. All commit messages and pull request titles must use one of the following formats:

- `fix(scope): desc` -> Triggers a **PATCH** release (e.g. `fix(bridge): resolve timeout error`)
- `feat(scope): desc` -> Triggers a **MINOR** release (e.g. `feat(schematic): add wire tool`)
- `feat!(scope): desc` or `BREAKING CHANGE:` -> Triggers a **MAJOR** release (e.g. `feat!(bridge): change JSON protocol`)
- `chore(deps): desc` -> Updates a runtime dependency (no release)
- `chore(deps-dev): desc` -> Updates a dev dependency (no release)
- `ci(deps): desc` -> Updates a GitHub Action (no release)
- `docs: desc`, `test: desc`, `ci: desc` -> Non-release updates

---

## 4. Renovate PR Review Policy

These rules apply when the hosted Renovate provider is active; `.github/renovate.json` alone does not prove account-level activation. See [Repository Governance](docs/REPOSITORY_GOVERNANCE.md#dependency-management) for the operational verification requirement.

- **DevDependency Auto-merging**: Patch/minor updates to `devDependencies` may be automatically merged by Renovate only after CI checks pass.
- **Runtime Dependencies**: Upgrades to runtime dependencies (`@modelcontextprotocol/sdk`, `zod`, `jose`, `ws`, `undici`) must be reviewed and merged manually by maintainers.
- **Major Updates**: All major version upgrades require explicit approval on the **Dependency Dashboard** or manual pull request review.

---

## 5. Release Please Lifecycle

The authoritative channel, soak, live-validation, emergency, and rollback requirements are in the [Release Policy](docs/RELEASE_POLICY.md).

1. Conventional commits merged into `main` create or update a stable **Release PR** through Release Please.
2. Do not manually edit or tag the normal stable release. Merge only after the documented evidence and soak requirements are complete.
3. Numbered `X.Y.Z-rc.N` candidates use the reviewed manual prerelease procedure; they publish to npm/GHCR `next` and never move stable tags.
4. Every release workflow re-verifies quality/security gates, builds and verifies the EasyEDA extension, creates SBOM/provenance evidence, and publishes only to the selected channel.

---

## 6. Contribution rights

Contributions are welcome through GitHub issues and pull requests without a
contributor license agreement (CLA), special permission comment, external
registration, or per-commit DCO sign-off. Current contributions are under AGPL-3.0-only.
Contributors retain their copyright and should submit only material they have
the right to contribute, identifying third-party material and its license.

---

## 7. Coding Standards

Contributions must follow the standards enforced by the repository tooling:

- **TypeScript / JavaScript:** strict TypeScript configuration, ESLint, and Prettier.
- **Markdown / YAML / JSON:** Prettier formatting where covered by repository configuration.
- **Runtime validation:** untrusted inputs should use explicit schema validation, preferably Zod schemas already used by the project.
- **Security-sensitive code:** default-deny behavior, log redaction for secrets, and explicit confirmation for write operations.
- **Error handling:** return structured errors that explain the failed operation without leaking credentials or private design data.

The required local checks are listed in [Quality Gates Checklist](#2-quality-gates-checklist). CI enforces the same general rules for pull requests and protected branches.

### Documentation lifecycle

Public documentation should describe current user, contributor, operator, security, release, or durable design contracts. Do not commit temporary implementation plans, chat transcripts, prompt logs, audit scratchpads, or agent execution notes as permanent documentation. Keep active execution details in the relevant issue or pull request, and migrate lasting decisions into existing canonical documentation (or an ADR only when no existing document is appropriate).

Machine-readable evidence belongs under `docs/evidence/` only when release, compatibility, governance, or security provenance requires it. Evidence records must be clearly distinguished from guidance and must not contain secrets, private operational data, or temporary local paths. Repository checks reject `docs/superpowers/plans/` so completed working plans cannot silently become durable public docs.

---

## 8. Testing Policy

Major new functionality must include tests unless the change is documentation-only or cannot be meaningfully tested in CI. The expected test level depends on the change:

- Tool schema or validation changes: unit tests for valid and invalid inputs.
- Bridge protocol changes: protocol/manager tests or golden fixtures.
- Supplier integrations: mocked API tests and negative-path tests for errors, credentials, and rate limits.
- CLI/setup changes: tests for generated configuration and failure messages where practical.
- Security fixes: regression tests for the fixed behavior when a public test is safe to include.

Bug fixes should add regression tests for at least 50% of fixed bugs over a six-month window. If a regression test cannot be added, the pull request should explain why.

Coverage is measured with:

```bash
pnpm test:coverage
```

The project target is at least 80% statement coverage where coverage tooling applies.

---

## 9. Branching Strategy

- Create every feature/fix branch from the latest `main`, and open every pull request directly against `main`. Do not stack a branch's pull request on top of another feature branch — a chain of sequential branch-to-branch merges can silently never reach `main` if one link in the chain is merged out of order or left unmerged.
- Keep pull requests scoped to a single unit of work (one feature, one fix, one focused refactor). Prefer several small pull requests merged in sequence over one branch that accumulates many unrelated commits before opening a pull request — small PRs are easier to review, bisect, and revert independently.

---

## 10. Pull Request Review Expectations

Pull requests must also satisfy the provider-owned checks and failure-triage policy in [Changed-code quality gates](docs/QUALITY_GATES.md).

A pull request should include:

- a concise description of the change,
- the risk level and affected area,
- local validation commands that were run,
- tests for new functionality or security-sensitive changes,
- documentation updates when behavior, configuration, or public workflows change.

The authoritative ownership and review requirements are in [Repository Governance](docs/REPOSITORY_GOVERNANCE.md). Critical security, release, remote-transport, bridge, and mutation paths require independent human review whenever an eligible reviewer exists. The current solo-maintainer enforcement limitation must be stated publicly rather than represented as independent approval. Every bot and agent finding must be resolved or explicitly dispositioned before merge, and emergency exceptions require a public rationale, rollback target, and follow-up review within two business days.
