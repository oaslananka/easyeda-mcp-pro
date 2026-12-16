import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8').replace(/\r\n/g, '\n');

describe('Remote Relay documentation policy', () => {
  it('publishes one canonical implementation-status page', () => {
    const status = read('docs/REMOTE_RELAY_STATUS.md');

    expect(status).toContain('# Remote Relay implementation status');
    expect(status).toContain('Canonical status source');
    expect(status).toContain('Current maturity: Experimental');
    expect(status).toContain('Hosted service deployment');
    expect(status).toContain('Live EasyEDA relay dogfood');
  });

  it('routes status claims in every remote document to the canonical page', () => {
    for (const path of [
      'docs/EXTENSION_RELAY_PROTOCOL.md',
      'docs/REMOTE_GATEWAY_DESIGN.md',
      'docs/REMOTE_MCP_MODES.md',
      'docs/REMOTE_MCP_TEST_PLAN.md',
      'docs/REMOTE_OBSERVABILITY.md',
      'docs/REMOTE_RELEASE_READINESS.md',
      'docs/REMOTE_SECURITY_MODEL.md',
      'docs/SELF_HOSTED_REMOTE_MCP.md',
    ]) {
      expect(read(path), path).toContain(
        '[Canonical Remote Relay status](./REMOTE_RELAY_STATUS.md)',
      );
    }
  });

  it('links release, compatibility, and continuity evidence to tracking issues', () => {
    const status = read('docs/REMOTE_RELAY_STATUS.md');
    for (const issue of ['#391', '#392', '#407']) {
      expect(status).toContain(
        `https://github.com/oaslananka/easyeda-mcp-pro/issues/${issue.slice(1)}`,
      );
    }
    expect(read('docs/REMOTE_SECURITY_MODEL.md')).not.toContain(
      'That integration does not exist yet',
    );
  });

  it('distinguishes released Cloud behavior from remaining live acceptance', () => {
    const status = read('docs/REMOTE_RELAY_STATUS.md');
    const modes = read('docs/REMOTE_MCP_MODES.md');
    const guide = read('docs/guide/cloud-ai-connectors.md');

    expect(status).not.toContain('not-yet-released');
    const latest = status
      .split('## Current owner-only Hosted Cloud pilot (2026-12-15 UTC, stable 1.26.4)')[1]
      ?.split('\n## ')[0];
    expect(latest).toContain('official stable **1.26.4**');
    expect(latest).toContain('real EasyEDA Pro 4.1.128');
    expect(latest).toContain('without another prompt');
    expect(latest).toContain('without renewed consent');
    expect(latest).toContain('97-byte CSV');
    expect(latest).toContain('zero connected devices');
    expect(latest).toContain('five original fixture files');
    expect(latest).toContain('public rollout remains HOLD');

    // Version-specific legacy claims must remain in the dated 1.26.2 section.
    const historical1262 = status
      .split('## Historical owner-pilot deployment (2026-12-14 UTC, stable 1.26.2)')[1]
      ?.split('\n## ')[0];
    expect(historical1262).toContain('Hosted Cloud 1.26.2');
    for (const evidence of [
      'issuecomment-7699084655',
      'issuecomment-7699570642',
      'issuecomment-7699965549',
      'issuecomment-7700366893',
      'issuecomment-7701166415',
      'issuecomment-7700767641',
      'issuecomment-7701799677',
      'issuecomment-7702365351',
      'issuecomment-7702792612',
      'issuecomment-7703230506',
      'issuecomment-7703799678',
    ]) {
      expect(historical1262).toContain(evidence);
    }
    expect(historical1262).toContain('other 32 fields and visibility');
    expect(historical1262).toContain('second cold reopen');
    expect(historical1262).toContain('byte-identical after saves');
    expect(historical1262).toContain('automatic dialog dismissal remains a UX limitation');
    expect(historical1262).toContain('not all write/export tools');
    expect(historical1262).toContain('supersedes legacy user-facing timed approval');
    expect(historical1262).toContain('same-device/same-design reconnection');
    expect(historical1262).toContain('live insufficient OAuth scope');
    expect(historical1262).toContain('authorization and transparent interruption recovery');
    expect(historical1262).toContain('1.26.2 proof is historical');
    expect(historical1262).toContain('Independent second-human acceptance');
    expect(historical1262).toContain('public rollout #850 remains HOLD');
    const prior1261 = status
      .split('## Earlier recorded owner-pilot deployment (1.26.1, 2026-12-14 UTC)')[1]
      ?.split('\n## ')[0];
    expect(prior1261).toContain('Hosted Cloud 1.26.1');
    expect(prior1261).toContain('issuecomment-7692190931');
    expect(prior1261).toContain('issuecomment-7692784633');
    expect(prior1261).toContain('other 32 fields');
    expect(prior1261).toContain('not byte-identical');
    expect(prior1261).toContain('not fresh');
    expect(prior1261).toContain('public rollout #850 remains HOLD');
    expect(read('docs/HOSTED_CLOUD_DEPLOYMENT.md')).toContain('Cloud **1.26.2**');
    const earlier = status
      .split('## Earlier recorded owner-pilot deployment (2026-11-25 UTC)')[1]
      ?.split('\n## ')[0];
    expect(earlier).toContain('Hosted Cloud 1.19.1');
    expect(earlier).toContain('issuecomment-7159351365');
    expect(earlier).toContain('issuecomment-7160975188');
    expect(earlier).toContain('1.24.4');
    expect(earlier).toContain('not deployed');
    expect(earlier).toContain('issuecomment-7241797843');
    expect(status).toContain('Hosted Cloud 1.19.0');
    expect(status).toContain('issuecomment-7148198015');
    expect(status).toContain('Earlier owner-pilot native acceptance (2026-11-21)');
    expect(status).toContain('Hosted Cloud 1.17.0');
    expect(status).toContain('issuecomment-7051285101');
    expect(status).toContain('public rollout #850 remains HOLD');
    expect(status).toContain('timed user-facing expiry is not an active rollout objective');
    expect(status).toContain('revocation preventing a');
    expect(modes).not.toContain('the GitHub\nprovider callback');
    expect(guide).not.toContain('#1057 is Draft');
    expect(guide).toContain('[Canonical Remote Relay status](../REMOTE_RELAY_STATUS.md)');
    expect(guide).toContain('MCP OAuth connected does not mean EasyEDA is connected.');
  });

  it('closes the bounded owner journey without upgrading unverified public-release gates', () => {
    const status = read('docs/REMOTE_RELAY_STATUS.md');
    const readiness = read('docs/REMOTE_RELEASE_READINESS.md');
    const milestone = status
      .split('## Owner-pilot technical acceptance: bounded milestone (16 Dec 2026)')[1]
      ?.split('\n## ')[0];
    expect(milestone).toContain('working owner-operated pilot');
    expect(milestone).toContain('synthetic identities are not outside human testers');
    expect(milestone).toContain('public rollout remains');
    expect(milestone).toContain('Experimental');
    expect(readiness).toContain('Acceptance boundaries and public launch stop rule');
    expect(readiness).toContain('owner-pilot acceptance');
    expect(readiness).toContain('Public Beta / wider rollout (NOT authorized)');
    expect(readiness).toContain('independently operated user accounts');
    expect(readiness).toContain('keep Cloud opt-in and owner-restricted');
    expect(status).toContain('Current maturity: Experimental');
  });

  it('makes the owner-pilot boundary visible before Cloud connection instructions', () => {
    const readme = read('README.md');
    expect(readme).toContain('[Cloud pilot (restricted)]');
    const setup = readme
      .split('## Use with ChatGPT, Claude, Cursor or Codex')[1]
      ?.split('\n## ')[0];
    expect(setup).toContain('owner-restricted pilot, not general availability');
    expect(setup).toContain('[Local MCP]');
    expect(setup).toContain('[Remote Relay status](docs/REMOTE_RELAY_STATUS.md)');
    expect(setup?.indexOf('owner-restricted pilot')).toBeLessThan(
      setup?.indexOf('open the guided Cloud connection') ?? -1,
    );
  });

  it('links the canonical status page from VitePress navigation', () => {
    const config = read('docs/.vitepress/config.ts');
    expect(config).toContain("{ text: 'Remote Relay Status', link: '/REMOTE_RELAY_STATUS' }");
  });
});
