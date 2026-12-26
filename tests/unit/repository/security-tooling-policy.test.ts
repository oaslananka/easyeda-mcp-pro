import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');

const readText = (path: string): string => {
  const absolutePath = resolve(repoRoot, path);
  return existsSync(absolutePath) ? readFileSync(absolutePath, 'utf8') : '';
};

const packageJson = JSON.parse(readText('package.json')) as {
  scripts?: Record<string, string>;
};

const SEMGREP_VERSION = '1.178.0';
const SEMGREP_IMAGE_DIGEST =
  'sha256:32e459968daabe7ab86968184a29109b9564aa00392401156f9788452b42786b';
const SNYK_VERSION = '1.1306.2';
const ACTIONLINT_VERSION = '1.7.12';
const ZIZMOR_VERSION = '1.22.0';
const TRIVY_ACTION_SHA = 'ed142fd0673e97e23eac54620cfb913e5ce36c25';

describe('repository security tooling policy', () => {
  it('keeps auto-assignment least-privilege without masking permission failures', () => {
    const workflow = readText('.github/workflows/auto-assign.yml');

    expect(workflow).toContain('permissions: {}');
    expect(workflow).toContain('assign-issue:');
    expect(workflow).toContain('issues: write');
    expect(workflow).toContain('assign-pull-request:');
    expect(workflow).toContain('pull-requests: write');
    expect(workflow).toContain(
      'github.event.pull_request.head.repo.full_name == github.repository',
    );
    expect(workflow).toContain("github.event.pull_request.user.login != 'dependabot[bot]'");
    expect(workflow).not.toContain('continue-on-error: true');
    expect(workflow).not.toContain('pull_request_target');
    expect(workflow).not.toContain('actions/checkout@');
  });

  it('requires pinned OSV vulnerability scans for both npm and hashed Python dependencies', () => {
    const workflow = readText('.github/workflows/osv-scanner.yml');
    const osvSha = 'a2b667c3c1f146327c5e3ec33cc24173895ae77e';

    expect(workflow).toContain('name: OSV Dependency Security');
    expect(workflow).toContain('  pull_request:');
    expect(workflow).toContain('  merge_group:');
    expect(workflow).toContain('  push:');
    expect(workflow).toContain('  schedule:');
    expect(workflow).toContain('  workflow_dispatch:');
    expect(workflow).toContain('security-events: write');
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('actions: read');
    expect(workflow).toContain(
      `google/osv-scanner-action/.github/workflows/osv-scanner-reusable-pr.yml@${osvSha}`,
    );
    expect(workflow).toContain(
      `google/osv-scanner-action/.github/workflows/osv-scanner-reusable.yml@${osvSha}`,
    );
    expect(workflow.match(/fail-on-vuln: true/g)).toHaveLength(2);
    expect(workflow.match(/--lockfile=pnpm-lock.yaml/g)).toHaveLength(2);
    expect(
      workflow.match(/--lockfile=requirements\.txt:\.github\/requirements\/pre-commit\.txt/g),
    ).toHaveLength(2);
    expect(workflow).not.toContain('continue-on-error: true');
    expect(workflow).not.toContain('pull_request_target');
    expect(workflow).not.toContain('IgnoredVulns');
  });

  it('keeps local hooks fast, deterministic, and focused on changed files', () => {
    const config = readText('.pre-commit-config.yaml');

    expect(config).toContain('default_install_hook_types:');
    expect(config).toContain('- pre-commit');
    expect(config).not.toContain('- pre-push');
    expect(config).toContain('id: trailing-whitespace');
    expect(config).toContain('id: end-of-file-fixer');
    expect(config).toContain('id: check-merge-conflict');
    expect(config).toContain('id: check-added-large-files');
    expect(config).toContain('id: detect-private-key');
    expect(config).toContain('id: mixed-line-ending');
    expect(config).not.toContain('repo: https://github.com/semgrep/pre-commit');
    expect(config).not.toContain('id: snyk-oss');
  });

  it('checks GitHub Actions syntax and security in pre-commit', () => {
    const config = readText('.pre-commit-config.yaml');

    expect(config).toContain('repo: https://github.com/rhysd/actionlint');
    expect(config).toContain(`rev: v${ACTIONLINT_VERSION}`);
    expect(config).toContain('id: actionlint');
    expect(config).toContain('repo: https://github.com/zizmorcore/zizmor-pre-commit');
    expect(config).toContain(`rev: v${ZIZMOR_VERSION}`);
    expect(config).toContain('id: zizmor');
    expect(config).toContain('--min-severity=medium');
  });

  it('keeps high-signal repository Semgrep rules and generated-file exclusions under version control', () => {
    const rules = readText('.semgrep.yml');
    const ignore = readText('.semgrepignore');

    expect(rules).toContain('easyeda.security.no-dynamic-code-execution');
    expect(rules).toContain('easyeda.security.no-shell-child-process');
    expect(rules).toContain('easyeda.security.no-disabled-tls-verification');
    expect(ignore).toContain('node_modules/');
    expect(ignore).toContain('tests/semgrep/');
    expect(ignore).toContain('easyeda-bridge-extension/dist/');
  });

  it('exposes version-pinned manual security commands without putting network scanners in Git hooks', () => {
    expect(packageJson.scripts?.['security:semgrep']).toBe(
      'semgrep scan --config .semgrep.yml --error --metrics=off .',
    );
    expect(packageJson.scripts?.['security:semgrep:test']).toBe(
      'node scripts/test-semgrep-rules.mjs',
    );
    expect(packageJson.scripts?.['security:snyk:oss']).toBe(
      `corepack pnpm dlx snyk@${SNYK_VERSION} test --all-projects --severity-threshold=high`,
    );
    expect(packageJson.scripts?.['security:snyk:code']).toBe(
      `corepack pnpm dlx snyk@${SNYK_VERSION} code test --severity-threshold=high`,
    );
    expect(packageJson.scripts?.['security:snyk']).toBe(
      'pnpm security:snyk:oss && pnpm security:snyk:code',
    );
    expect(packageJson.scripts?.['security:audit']).toBe('node scripts/check-dependency-audit.mjs');
    const workspace = readText('pnpm-workspace.yaml');
    expect(workspace).not.toContain('hono@4.12.34');
    const honoOverride = workspace.match(/^ {2}hono: (\d+)\.(\d+)\.(\d+)$/m);
    expect(honoOverride).not.toBeNull();
    const [, honoMajor, honoMinor, honoPatch] = honoOverride ?? [];
    expect(
      Number(honoMajor) > 4 ||
        (Number(honoMajor) === 4 &&
          (Number(honoMinor) > 13 || (Number(honoMinor) === 13 && Number(honoPatch) >= 13))),
    ).toBe(true);
    const honoVersion = workspace.match(/'@hono\/node-server': (\d+)\.(\d+)\.(\d+)/);
    expect(honoVersion).not.toBeNull();
    const [, major, minor, patch] = honoVersion ?? [];
    expect(Number(major)).toBe(2);
    expect(Number(minor) > 0 || (Number(minor) === 0 && Number(patch) >= 10)).toBe(true);
    expect(workspace).toMatch(/^minimumReleaseAge: 0$/m);
    expect(workspace).toContain('trustPolicy: no-downgrade');
    expect(workspace).toContain('trustLockfile: false');
    expect(workspace).toContain('blockExoticSubdeps: true');
    // Prevent regressions to vulnerable overrides without rejecting later patched releases.
    const bodyParserMatch = workspace.match(/^ {2}body-parser: (\d+)\.(\d+)\.(\d+)$/m);
    expect(bodyParserMatch).not.toBeNull();
    const [, bodyParserMajor, bodyParserMinor, bodyParserPatch] = bodyParserMatch ?? [];
    expect(Number(bodyParserMajor)).toBe(2);
    expect(
      Number(bodyParserMinor) > 4 ||
        (Number(bodyParserMinor) === 4 && Number(bodyParserPatch) >= 0),
    ).toBe(true);
    const fastUriMatch = workspace.match(/^ {2}fast-uri: (\d+)\.(\d+)\.(\d+)$/m);
    expect(fastUriMatch).not.toBeNull();
    const [, fastUriMajor, fastUriMinor, fastUriPatch] = fastUriMatch ?? [];
    expect(Number(fastUriMajor)).toBe(3);
    expect(
      Number(fastUriMinor) > 1 || (Number(fastUriMinor) === 1 && Number(fastUriPatch) >= 9),
    ).toBe(true);
    const lockfile = readText('pnpm-lock.yaml');
    expect(lockfile).toContain(`'@hono/node-server@${major}.${minor}.${patch}':`);
    expect(lockfile).not.toContain("'@hono/node-server@1.19.14':");
    expect(readText('.npmrc')).toBe('');
  });

  it('runs Semgrep, workflow hardening, and Trivy as separate CI concerns', () => {
    const workflow = readText('.github/workflows/static-security-analysis.yml');

    const semgrepImage = `semgrep/semgrep:${SEMGREP_VERSION}@${SEMGREP_IMAGE_DIGEST}`;
    expect(workflow.split(semgrepImage)).toHaveLength(5);
    expect(workflow).not.toContain('pip install --disable-pip-version-check semgrep');
    expect(workflow).toContain('semgrep --validate --config .semgrep.yml');
    expect(workflow).toContain(
      'semgrep test --config .tmp-semgrep-rules/security-rules.yml .tmp-semgrep-rules/security-rules.ts',
    );
    expect(workflow).toContain('semgrep scan --config .semgrep.yml');
    expect(workflow).toContain('workflow-security:');
    expect(workflow).toContain(
      'pip install --disable-pip-version-check --require-hashes -r .github/requirements/pre-commit.txt',
    );
    expect(workflow).toContain(`pre-commit run actionlint --all-files`);
    expect(workflow).toContain(`pre-commit run zizmor --all-files`);

    expect(readText('.github/requirements/pre-commit.in').trim()).toBe('pre-commit==4.7.0');
    const preCommitRequirements = readText('.github/requirements/pre-commit.txt');
    const requirementEntries = preCommitRequirements
      .split(/(?=^[a-z0-9][a-z0-9._-]*==)/gim)
      .filter((entry) => /^[a-z0-9][a-z0-9._-]*==/i.test(entry));
    expect(requirementEntries.length).toBeGreaterThanOrEqual(8);
    expect(preCommitRequirements).toContain('pre-commit==4.7.0');
    const filelockPin = preCommitRequirements.match(/^filelock==(\d+)\.(\d+)\.(\d+) \\$/m);
    expect(filelockPin, 'filelock must remain hash-locked').not.toBeNull();
    const [filelockMajor, filelockMinor, filelockPatch] = filelockPin?.slice(1).map(Number) ?? [
      0, 0, 0,
    ];
    expect(
      filelockMajor > 4 ||
        (filelockMajor === 4 && (filelockMinor > 2 || (filelockMinor === 2 && filelockPatch >= 1))),
      'filelock must remain >=4.2.1 after GHSA-v4x8-3wr5-3wq8 and related advisories',
    ).toBe(true);
    const virtualenvPin = preCommitRequirements.match(/^virtualenv==(\d+)\.(\d+)\.(\d+) \\$/m);
    expect(virtualenvPin, 'virtualenv must remain hash-locked').not.toBeNull();
    const [major, minor, patch] = virtualenvPin?.slice(1).map(Number) ?? [0, 0, 0];
    expect(
      major > 21 || (major === 21 && (minor > 14 || (minor === 14 && patch >= 13))),
      'virtualenv must remain >=21.14.13 after GHSA-cx6f-vjhg-g3cc and related advisories',
    ).toBe(true);

    for (const entry of requirementEntries) {
      expect(entry.split('\n')[0]?.replace(/\r$/, '')).toMatch(/==[^\s]+ \\$/);
      expect(entry).toContain('--hash=sha256:');
    }
    expect(workflow).toContain('container-security:');
    expect(workflow).toContain(`aquasecurity/trivy-action@${TRIVY_ACTION_SHA}`);
    expect(workflow).toContain("scan-type: 'config'");
    const trivyVersion = workflow.match(/^\s+version: 'v(\d+)\.(\d+)\.(\d+)'$/m);
    expect(trivyVersion).not.toBeNull();
    const [, trivyMajor, trivyMinor, trivyPatch] = trivyVersion ?? [];
    expect(
      Number(trivyMajor) > 0 ||
        (Number(trivyMajor) === 0 &&
          (Number(trivyMinor) > 76 || (Number(trivyMinor) === 76 && Number(trivyPatch) >= 1))),
    ).toBe(true);
    expect(workflow).toContain('docker build -t easyeda-mcp-pro:security .');
    expect(workflow).toContain("image-ref: 'easyeda-mcp-pro:security'");
    expect(workflow.match(/exit-code: '1'/g)).toHaveLength(2);
    expect(workflow).toContain("scanners: 'vuln'");
    expect(workflow).toContain('Enforce Trivy results');
    expect(workflow).toContain('github/codeql-action/upload-sarif@');
    expect(workflow).not.toContain('SEMGREP_APP_TOKEN');
    expect(workflow).not.toContain('pull_request_target');

    const allWorkflows =
      readText('.github/workflows/ci.yml') +
      readText('.github/workflows/agent-runtime-config.yml') +
      readText('.github/workflows/dependency-review.yml') +
      readText('.github/workflows/dependency-advisory-monitor.yml') +
      readText('.github/workflows/deploy-docs.yml') +
      readText('.github/workflows/golden-benchmark.yml') +
      readText('.github/workflows/release-please.yml') +
      readText('.github/workflows/publish-release.yml') +
      readText('.github/workflows/verify-published-release.yml') +
      readText('.github/workflows/scorecard.yml') +
      workflow;
    expect(allWorkflows.match(/uses: actions\/checkout@/g)).toHaveLength(
      allWorkflows.match(/persist-credentials: false/g)?.length ?? 0,
    );
    expect(readText('.github/workflows/ci.yml')).not.toContain('cache: pnpm');
    const publishWorkflow = readText('.github/workflows/publish-release.yml');
    expect(readText('.github/workflows/release-please.yml')).not.toContain('cache: pnpm');
    expect(publishWorkflow).not.toContain('cache: pnpm');
    expect(publishWorkflow).toContain('MANUAL_TAG: ${{ inputs.tag_name }}');
    expect(publishWorkflow).toContain('run: node scripts/release-channel-policy.mjs');
    expect(publishWorkflow).not.toContain('NODE_AUTH_TOKEN="$NPM_TOKEN" npm publish');
    expect(publishWorkflow).toContain('NODE_AUTH_TOKEN="$NPM_TOKEN" npm dist-tag add');
    expect(publishWorkflow).toContain('verify-published-release.mjs');
    expect(publishWorkflow).toContain('reports/published-release.json');

    const ciWorkflow = readText('.github/workflows/ci.yml');
    const releaseWorkflow = publishWorkflow;
    expect(ciWorkflow).toContain('pnpm security:audit');
    expect(releaseWorkflow).toContain('pnpm security:audit');
    expect(ciWorkflow).not.toContain('pnpm audit --audit-level low');
    expect(releaseWorkflow).not.toContain('pnpm audit --audit-level low');

    const dependencyAuditAllowlist = JSON.parse(
      readText('.github/dependency-audit-allowlist.json'),
    ) as {
      schemaVersion?: number;
      exceptions?: Array<Record<string, unknown>>;
    };
    expect(dependencyAuditAllowlist.schemaVersion).toBe(1);
    expect(dependencyAuditAllowlist.exceptions).toEqual([]);
  });

  it('limits concurrent cross-platform runners without removing supported OS coverage', () => {
    const ciWorkflow = readText('.github/workflows/ci.yml');
    expect(ciWorkflow).toContain('max-parallel: 1');
    expect(ciWorkflow).toContain('os: ubuntu-24.04');
    expect(ciWorkflow).toContain('os: windows-2025');
    expect(ciWorkflow).toContain('os: macos-26');
  });

  it('avoids running duplicate dependency audits on every manifest-only PR', () => {
    const auditMonitor = readText('.github/workflows/dependency-advisory-monitor.yml');
    const prTriggers = auditMonitor.split('  pull_request:')[1]?.split('permissions:')[0] ?? '';
    expect(prTriggers).not.toContain("'pnpm-lock.yaml'");
    expect(prTriggers).not.toContain("'package.json'");
    const ciWorkflow = readText('.github/workflows/ci.yml');
    expect(ciWorkflow).toContain('run: pnpm security:audit');
  });

  it('cancels superseded PR CI runs without cancelling main or tag validation', () => {
    const ciWorkflow = readText('.github/workflows/ci.yml');

    expect(ciWorkflow).toContain(
      'group: ci-${{ github.event.pull_request.number || github.run_id }}',
    );
    expect(ciWorkflow).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  });

  it('keeps advisory workflows scheduled or PR-scoped without duplicate main-push runs', () => {
    const dependencyReview = readText('.github/workflows/dependency-review.yml');
    const benchmarkWorkflow = readText('.github/workflows/golden-benchmark.yml');
    const scorecardWorkflow = readText('.github/workflows/scorecard.yml');

    expect(dependencyReview).toContain('pull_request:');
    expect(dependencyReview).not.toContain('workflow_dispatch:');

    for (const workflow of [benchmarkWorkflow, scorecardWorkflow]) {
      expect(workflow).toContain('schedule:');
      expect(workflow).toContain('workflow_dispatch: {}');
      expect(workflow).not.toContain('\n  push:\n');
    }
  });

  it('runs the non-live golden benchmark inside the required quality PR gate', () => {
    const ciWorkflow = readText('.github/workflows/ci.yml');
    const staticQualityJob = ciWorkflow.slice(
      ciWorkflow.indexOf('  static_quality:'),
      ciWorkflow.indexOf('  tests:'),
    );
    const qualityJob = ciWorkflow.slice(
      ciWorkflow.indexOf('  quality:'),
      ciWorkflow.indexOf('  codeql:'),
    );

    expect(staticQualityJob).toContain('Run golden eval benchmark (non-live, mocked-fixture tier)');
    expect(staticQualityJob).toContain('run: pnpm eval:golden');
    expect(qualityJob).toContain('- static_quality');

    const guide = readText('docs/benchmark-suite.md');
    expect(guide).toContain('required `quality (24)` pull-request aggregator');
  });

  it('runs a least-privilege scheduled dependency advisory monitor', () => {
    const workflow = readText('.github/workflows/dependency-advisory-monitor.yml');

    expect(workflow).toContain('name: Dependency Advisory Monitor');
    expect(workflow).toContain('schedule:');
    expect(workflow).toContain("cron: '23 5 * * *'");
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('pull_request:');
    expect(workflow).toContain('permissions:');
    expect(workflow).toContain('contents: read');
    expect(workflow).not.toContain('issues: write');
    expect(workflow).not.toContain('pull-requests: write');
    expect(workflow).not.toContain('pull_request_target');
    expect(workflow).toContain('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1');
    expect(workflow).toContain('pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1');
    expect(workflow).toContain('actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce');
    expect(workflow).toContain('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).toContain("node-version: '26.15.1'");
    expect(workflow).toContain('run: pnpm runtime:check');
    expect(workflow).toContain('package-manager-cache: false');
    expect(workflow).toContain('pnpm install --frozen-lockfile --ignore-scripts');
    expect(workflow).toContain('pnpm security:audit --');
    expect(workflow).toContain('--report-json reports/dependency-audit.json');
    expect(workflow).toContain('--summary-file "$GITHUB_STEP_SUMMARY"');
    expect(workflow).toContain('if: ${{ always() }}');
    expect(workflow).toContain('reports/dependency-audit.json');
    expect(workflow).toContain('if-no-files-found: error');
    expect(workflow).not.toContain('gh issue create');

    const guide = readText('docs/development/security-tooling.md');
    expect(guide).toContain('05:23 UTC');
    expect(guide).toContain('workflow_dispatch');
    expect(guide).toContain('dependency-audit-report');
  });

  it('gives Scorecard the read permissions needed to verify CI and repository activity', () => {
    const workflow = readText('.github/workflows/scorecard.yml');

    expect(workflow).toContain('checks: read');
    expect(workflow).toContain('pull-requests: read');
    expect(workflow).toContain('issues: read');
    expect(workflow).toContain('actions: read');
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('security-events: write');
    expect(workflow).toContain('id-token: write');
    expect(workflow).not.toContain('contents: write');
    expect(workflow).not.toContain('pull-requests: write');
    expect(workflow).not.toContain('checks: write');
  });

  it('hardens CI, release, documentation, and container dependency installation', () => {
    const ciWorkflow = readText('.github/workflows/ci.yml');
    const docsWorkflow = readText('.github/workflows/deploy-docs.yml');
    const releaseWorkflow = readText('.github/workflows/publish-release.yml');
    const benchmarkWorkflow = readText('.github/workflows/golden-benchmark.yml');
    const scorecardWorkflow = readText('.github/workflows/scorecard.yml');
    const dockerfile = readText('Dockerfile');

    expect(ciWorkflow.match(/pnpm install --frozen-lockfile --ignore-scripts/g)).toHaveLength(6);
    expect(docsWorkflow).toContain('pnpm install --frozen-lockfile --ignore-scripts');
    expect(docsWorkflow).toMatch(/group: pages\r?\n(?: *#.*\r?\n)* *cancel-in-progress: false/);
    expect(releaseWorkflow).toContain('pnpm install --frozen-lockfile --ignore-scripts');
    expect(dockerfile).toContain('RUN pnpm install --frozen-lockfile --ignore-scripts');
    expect(scorecardWorkflow).not.toContain('permissions: read-all');
    expect(releaseWorkflow).toContain('curl --fail --silent --show-error --location');
    expect(releaseWorkflow).toContain("--proto '=https' --tlsv1.2");
    expect(releaseWorkflow).toContain(
      'download_pinned_publisher_asset "$MCP_PUBLISHER_ASSET" "$MCP_PUBLISHER_ARCHIVE_URL"',
    );
    expect(releaseWorkflow).toContain(
      'download_pinned_publisher_asset "$MCP_PUBLISHER_CHECKSUMS_ASSET" "$MCP_PUBLISHER_CHECKSUMS_URL"',
    );
    expect(releaseWorkflow).toContain('GH_TOKEN: ${{ github.token }}');
    expect(releaseWorkflow).toContain('gh release download "$MCP_PUBLISHER_VERSION"');
    expect(releaseWorkflow).toContain('--repo modelcontextprotocol/registry --pattern "$asset"');
    expect(releaseWorkflow).toContain('--checksums "$MCP_PUBLISHER_CHECKSUMS_ASSET"');
    expect(releaseWorkflow).toContain(
      'node "$RELEASE_VERIFIER_ROOT/scripts/install-mcp-publisher.mjs" install',
    );
    expect(releaseWorkflow).not.toContain('tar xzf mcp-publisher_*.tar.gz mcp-publisher');

    const verifyDist = readText('easyeda-bridge-extension/scripts/verify-dist.mjs');
    expect(verifyDist).toContain('function resolvePathWithinRoot(candidate)');
    expect(verifyDist).toContain('isAbsolute(candidate)');
    expect(verifyDist).toContain("candidate.startsWith('\\\\\\\\')");
    expect(verifyDist).toContain("segment === '.' || segment === '..'");
    expect(verifyDist).toContain('pathSegments.join(sep)');
    expect(verifyDist).toContain('entryEscapesRoot');

    const syncVersions = readText('scripts/sync-versions.mjs');
    expect(syncVersions).toContain("from 'prettier'");
    expect(syncVersions).toContain('resolveConfig(prettierFile)');
    expect(syncVersions).not.toContain('resolveConfig(prettierFiles[0])');
    expect(syncVersions).not.toContain("execFileSync('npx'");

    const bridgeManager = readText('src/bridge/manager.ts');
    expect(bridgeManager).not.toContain('Math.random()');
    expect(bridgeManager).toContain('crypto.randomInt(');

    const clientDefinitions = readText('src/cli/client-definitions.ts');
    expect(clientDefinitions).not.toContain("execFile('explorer'");
    expect(clientDefinitions).not.toContain("execFile('open'");
    expect(clientDefinitions).not.toContain("execFile('xdg-open'");
    expect(clientDefinitions).toContain("'/usr/bin/xdg-open'");
    expect(clientDefinitions).toContain("'/usr/bin/open'");

    expect(verifyDist).not.toContain("execFileSync('python3'");
    expect(verifyDist).toContain('resolveTrustedPythonExecutable()');

    const e2eWaiter = readText('scripts/e2e/waiter.mjs');
    expect(e2eWaiter).toContain("from './log-sanitization.mjs'");
    expect(e2eWaiter).toContain('sanitizeLogFragment(r, 300)');
    expect(e2eWaiter).not.toContain("console.log('%s: %s', method, r.slice(0, 300));");

    expect(releaseWorkflow).toContain('gh release download v1.54.0 --repo anchore/syft');
    expect(releaseWorkflow).toContain('GH_TOKEN: ${{ github.token }}');
    expect(releaseWorkflow).toContain('--pattern syft_1.54.0_checksums.txt');
    expect(releaseWorkflow).toContain('--pattern syft_1.54.0_linux_amd64.tar.gz');
    expect(releaseWorkflow).toContain(
      'e423344e663d7d14db62e51ddd31e4a5012818ed69e78358391dc487483f839c',
    );
    expect(releaseWorkflow).toContain(
      '54a87372498168b2d033e876fd41fa4e8035b872699e525a57046e1f2f09c860',
    );
    expect(releaseWorkflow).toContain('sha256sum --check --status');
    expect(releaseWorkflow).toContain('scan dir:. --output cyclonedx-json=sbom.json');
    expect(releaseWorkflow).toContain('test -s sbom.json');
    expect(releaseWorkflow).toContain('name: Upload SBOM Artifact');
    expect(releaseWorkflow).toContain('name: Attach Build Provenance (SLSA + Sigstore)');
    expect(releaseWorkflow).not.toContain('uses: anchore/sbom-action@');
    expect(releaseWorkflow).not.toContain('npx --yes @cyclonedx/cyclonedx-npm');
    expect(benchmarkWorkflow).toContain('pnpm install --frozen-lockfile --ignore-scripts');
  });

  it('keeps the release-managed Claude plugin manifest compatible with Prettier', () => {
    const prettierConfig = JSON.parse(readText('.prettierrc')) as {
      overrides?: Array<{ files?: string; options?: { printWidth?: number } }>;
    };

    expect(prettierConfig.overrides).toContainEqual({
      files: '.claude-plugin/plugin.json',
      options: { printWidth: 60 },
    });
  });

  it('documents the local/cloud split and provides a structured pull request template', () => {
    const guide = readText('docs/development/security-tooling.md');
    const contributionGuide = readText('CONTRIBUTING.md');
    const template = readText('.github/pull_request_template.md');

    expect(guide).toContain('pre-commit install --hook-type pre-commit');
    expect(guide).toContain('actionlint');
    expect(guide).toContain('zizmor');
    expect(guide).toContain('Trivy');
    expect(guide).toContain('Snyk scans are explicit');
    expect(guide).toContain('SonarQube for IDE');
    expect(guide).toContain('Connected Mode');
    expect(contributionGuide).not.toContain('pre-push stage runs the Snyk');
    expect(template).toContain('## Summary');
    expect(template).toContain('## Risk');
    expect(template).toContain('## Validation');
    expect(template).toContain('## Security and supply chain');

    const dockerfile = readText('Dockerfile');
    expect(dockerfile).toContain('rm -rf /usr/local/lib/node_modules/npm');
    expect(dockerfile).toContain('/usr/local/lib/node_modules/corepack');
    expect(dockerfile).toContain(
      'apk add --no-cache --upgrade libcrypto3=3.5.10-r0 libssl3=3.5.10-r0',
    );
    for (const pin of ['busybox=1.38.0-r13', 'busybox-binsh=1.38.0-r13', 'ssl_client=1.38.0-r13']) {
      expect(dockerfile).toContain(pin);
    }
    expect(dockerfile).toContain('USER node');
  });
});
