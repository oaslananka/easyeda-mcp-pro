import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');

const readText = (path: string): string => {
  const absolutePath = resolve(repoRoot, path);
  return existsSync(absolutePath) ? readFileSync(absolutePath, 'utf8').replace(/\r\n/g, '\n') : '';
};

const governance = (): { branchProtection: { requiredChecks: string[] } } =>
  JSON.parse(readText('config/repository-governance.json')) as {
    branchProtection: { requiredChecks: string[] };
  };

const queueRuleBlock = (mergify: string, name: string): string => {
  const start = mergify.indexOf(`  - name: ${name}\n`);
  expect(start, `queue rule ${name} must exist`).toBeGreaterThanOrEqual(0);
  const next = mergify.indexOf('\n  - name: ', start + 1);
  const end = next === -1 ? mergify.indexOf('\npull_request_rules:', start) : next;
  return mergify.slice(start, end === -1 ? undefined : end);
};

describe('Mergify repository policy', () => {
  it('uses a serial, single-PR merge queue with squash merges', () => {
    const mergify = readText('.mergify.yml');

    expect(mergify).toContain('merge_queue:');
    expect(mergify).toContain('mode: serial');
    expect(mergify).toContain('max_parallel_checks: 1');
    expect(mergify).toContain('status_comments: outcomes');
    expect(mergify).toContain('queue_controls_comment: true');
    expect(mergify).toContain('queue_rules:');
    expect(mergify).not.toMatch(/^\s+batch_size: (?!1$)/m);
    expect(mergify).not.toMatch(/^\s+merge_method: (?!squash$)/m);
    expect(mergify).not.toMatch(/^\s+max_checks_retries:\s*[1-9]/m);
    expect(mergify).not.toMatch(/^\s+autoqueue:/m);
    expect(mergify).not.toMatch(/^\s+allow_inplace_checks:/m);
  });

  it('queues every dependency-bot PR by author only once all required checks pass', () => {
    const mergify = readText('.mergify.yml');
    const { requiredChecks } = governance().branchProtection;

    for (const [rule, author] of [
      ['renovate-dependencies', 'author = renovate[bot]'],
      ['dependabot-dependencies', 'author = dependabot[bot]'],
    ] as const) {
      const block = queueRuleBlock(mergify, rule);
      expect(block).toContain(author);
      expect(block).toContain('merge_conditions:');
      expect(block).toContain('queue_conditions:');
      expect(block).toContain('base = main');
      expect(block).toContain('-draft');
      expect(block).toContain("'#review-threads-unresolved = 0'");
      for (const check of requiredChecks) {
        expect(block.split(`check-success = ${check}`)).toHaveLength(3);
      }
      expect(block).not.toMatch(/label\s*[!=]?=/);
      expect(block).not.toMatch(/files\s*~=/);
    }

    expect(mergify).toContain('pull_request_rules:');
    expect(mergify).toContain('name: renovate-dependencies');
    expect(mergify).toContain('name: dependabot-dependencies');
  });

  it('keeps maintainer pull requests command-only behind the same required checks', () => {
    const mergify = readText('.mergify.yml');
    const block = queueRuleBlock(mergify, 'maintainer');
    const { requiredChecks } = governance().branchProtection;

    expect(block).toContain('author != renovate[bot]');
    expect(block).toContain('author != dependabot[bot]');
    for (const check of requiredChecks) {
      expect(block.split(`check-success = ${check}`)).toHaveLength(3);
    }
    expect(mergify).toContain('commands_restrictions:');
    expect(mergify).toContain('sender-permission >= write');
  });

  it('keeps Mergify merge protections out of the required-check path', () => {
    const mergify = readText('.mergify.yml');

    expect(mergify).not.toContain('merge_protections_settings:');
    expect(mergify).not.toMatch(/^merge_protections:/m);
    expect(governance().branchProtection.requiredChecks).not.toContain('Mergify Merge Protections');
  });

  it('treats the Mergify configuration as critical automation', () => {
    const policy = JSON.parse(readText('config/repository-governance.json')) as {
      criticalPaths: Record<string, string[]>;
    };
    const codeowners = readText('.github/CODEOWNERS');

    expect(Object.values(policy.criticalPaths).flat()).toContain('/.mergify.yml');
    expect(codeowners).toContain('/.mergify.yml @oaslananka');
  });
});
