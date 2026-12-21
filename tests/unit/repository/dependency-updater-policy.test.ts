import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');
const renovateConfigPath = resolve(repoRoot, '.github/renovate.json');
const releaseCiRunbookPath = resolve(repoRoot, 'docs/release-ci-runbook.md');
const readmePath = resolve(repoRoot, 'README.md');
const securityArchitecturePath = resolve(repoRoot, 'docs/security-architecture.md');

interface RenovatePackageRule {
  matchManagers?: string[];
  matchDepTypes?: string[];
  matchUpdateTypes?: string[];
  matchPackageNames?: string[];
  postUpdateOptions?: string[];
  automerge?: boolean;
  enabled?: boolean;
  schedule?: string[];
  minimumReleaseAge?: string;
  dependencyDashboardApproval?: boolean;
  groupName?: string;
}

interface RenovateConfig {
  extends?: string[];
  schedule?: string[];
  timezone?: string;
  minimumReleaseAge?: string;
  internalChecksFilter?: string;
  prConcurrentLimit?: number;
  automerge?: boolean;
  automergeType?: string;
  platformAutomerge?: boolean;
  automergeStrategy?: string;
  rebaseWhen?: string;
  dependencyDashboard?: { enabled?: boolean };
  osvVulnerabilityAlerts?: boolean;
  vulnerabilityAlerts?: { enabled?: boolean; schedule?: string[]; minimumReleaseAge?: null };
  lockFileMaintenance?: { enabled?: boolean };
  packageRules?: RenovatePackageRule[];
  'pip-compile'?: {
    managerFilePatterns: string[];
    lockFileMaintenance?: { enabled?: boolean };
  };
}

const config = (): RenovateConfig =>
  JSON.parse(readFileSync(renovateConfigPath, 'utf8')) as RenovateConfig;

describe('dependency updater ownership', () => {
  it('uses Renovate as the only dependency update bot and no merge queue service', () => {
    expect(existsSync(renovateConfigPath)).toBe(true);
    expect(existsSync(resolve(repoRoot, '.github/dependabot.yml'))).toBe(false);
    expect(existsSync(resolve(repoRoot, '.github/dependabot.yaml'))).toBe(false);
    expect(existsSync(resolve(repoRoot, '.mergify.yml'))).toBe(false);
  });

  it('groups non-major updates into one weekly PR after a release-age wait', () => {
    const renovate = config();
    expect(renovate.extends).toContain('group:allNonMajor');
    expect(renovate.schedule).toEqual(['* 3-6 * * 1']);
    expect(renovate.timezone).toBe('Europe/Istanbul');
    expect(renovate.minimumReleaseAge).toBe('7 days');
    expect(renovate.internalChecksFilter).toBe('strict');
    expect(renovate.prConcurrentLimit).toBeLessThanOrEqual(3);
    expect(renovate.dependencyDashboard?.enabled).toBe(true);
  });

  it('merges every update through GitHub native auto-merge behind the strict ruleset', () => {
    const renovate = config();
    expect(renovate.automerge).toBe(true);
    expect(renovate.automergeType).toBe('pr');
    expect(renovate.platformAutomerge).toBe(true);
    expect(renovate.automergeStrategy).toBe('squash');
    expect(renovate.packageRules?.some((rule) => rule.automerge === false)).toBe(false);
    expect(renovate.lockFileMaintenance?.enabled).toBe(true);
    expect(renovate['pip-compile']?.lockFileMaintenance?.enabled).toBe(true);
  });

  it('keeps bot branches current so the strict up-to-date rule never stalls', () => {
    const raw = readFileSync(renovateConfigPath, 'utf8');
    expect(config().rebaseWhen).toBe('behind-base-branch');
    expect(raw).not.toMatch(/"rebaseWhen":\s*"(conflicted|never)"/);
    expect(raw).not.toContain('recreateWhen');
  });

  it('opens security fixes immediately', () => {
    const renovate = config();
    expect(renovate.osvVulnerabilityAlerts).toBe(true);
    expect(renovate.vulnerabilityAlerts?.enabled).toBe(true);
    expect(renovate.vulnerabilityAlerts?.schedule).toEqual([]);
    expect(renovate.vulnerabilityAlerts?.minimumReleaseAge).toBeNull();
  });

  it('batches majors monthly and keeps the Node/pnpm runtime contract gated', () => {
    const rules = config().packageRules ?? [];
    const majorRule = rules.find(
      (rule) =>
        rule.matchUpdateTypes?.length === 1 &&
        rule.matchUpdateTypes[0] === 'major' &&
        !rule.matchPackageNames,
    );
    const runtimeRule = rules.find(
      (rule) => rule.matchPackageNames?.includes('node') && rule.matchPackageNames.includes('pnpm'),
    );
    const eslintRule = rules.find((rule) => rule.groupName === 'eslint toolchain');

    expect(majorRule).toMatchObject({ schedule: ['* 3-6 1 * *'], minimumReleaseAge: '14 days' });
    expect(majorRule?.dependencyDashboardApproval).toBeUndefined();
    expect(runtimeRule?.dependencyDashboardApproval).toBe(true);
    expect(eslintRule?.matchUpdateTypes).toEqual(['major']);
  });

  it('repairs pnpm lockfile peers after pnpm-workspace override patch updates', () => {
    const rule = config().packageRules?.find(
      (entry) =>
        entry.matchManagers?.includes('npm') &&
        entry.matchDepTypes?.includes('pnpm-workspace.overrides') &&
        entry.matchUpdateTypes?.includes('patch'),
    );
    expect(rule).toMatchObject({
      matchManagers: ['npm'],
      matchDepTypes: ['pnpm-workspace.overrides'],
      matchUpdateTypes: ['patch'],
      postUpdateOptions: ['pnpmDedupe'],
    });
  });

  it('documents hosted Renovate activation without hard-coding a dashboard issue number', () => {
    const runbook = readFileSync(releaseCiRunbookPath, 'utf8');

    expect(runbook).not.toContain('easyeda-mcp-pro/issues/1');
    expect(runbook).toContain('Mend Renovate App');
    expect(runbook).toContain('Interactive mode');
    expect(runbook).toContain('Dependency Dashboard');
    expect(runbook).not.toContain('Mergify');
  });

  it('does not treat checked-in Renovate configuration as proof of hosted activation', () => {
    const readme = readFileSync(readmePath, 'utf8');
    const securityArchitecture = readFileSync(securityArchitecturePath, 'utf8');

    expect(readme).not.toContain('Renovate automatically updates dependencies');
    expect(readme).toContain('Hosted Renovate is an account-level prerequisite');
    expect(securityArchitecture).toContain(
      'hosted-provider activation must be verified independently',
    );
  });

  it('keeps the security assurance evidence aligned with Renovate-only ownership', () => {
    const assuranceCase = readFileSync(
      resolve(repoRoot, 'docs/SECURITY_ASSURANCE_CASE.md'),
      'utf8',
    );

    expect(assuranceCase).toContain('.github/renovate.json');
    expect(assuranceCase).not.toContain('.github/dependabot.yml');
  });

  it('tracks hash-locked pre-commit Python dependencies via pip-compile', () => {
    const manager = config()['pip-compile'];
    expect(manager?.managerFilePatterns).toEqual([
      '/^\\.github\\/requirements\\/pre-commit\\.txt$/',
    ]);

    const lockfile = readFileSync(resolve(repoRoot, '.github/requirements/pre-commit.txt'), 'utf8');
    const input = readFileSync(resolve(repoRoot, '.github/requirements/pre-commit.in'), 'utf8');
    expect(lockfile).toContain('pip-compile --generate-hashes');
    expect(lockfile).toContain('--output-file=.github/requirements/pre-commit.txt');
    expect(lockfile).toContain('.github/requirements/pre-commit.in');
    expect(input).toContain('pre-commit==');
    expect(lockfile).toContain('--hash=sha256:');
  });
});
