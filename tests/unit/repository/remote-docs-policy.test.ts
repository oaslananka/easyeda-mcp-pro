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
      .split('## Current owner-only Hosted Cloud pilot (2026-12-23 UTC, stable 1.31.0)')[1]
      ?.split('\n## ')[0];
    expect(latest).toContain('public rollout remains HOLD');
    expect(latest).toContain('51453976837');
    expect(latest).toContain('fb3b6e52d16f83328970a755bbfb95219f099e6c');
    expect(latest).toContain(
      'sha256:34980405259bb4754edacf326a43ac093d885b5441b05d0b7d6de7f14ab342df',
    );
    expect(latest).toContain('host alias `vps`');
    expect(latest).toContain('done **by hand**');
    expect(latest?.replace(/\s+/g, ' ')).toContain('Not exercised on this deployment');
    const previous1301 = status
      .split('## Historical owner-only Hosted Cloud pilot (2026-12-16 UTC, stable 1.30.1)')[1]
      ?.split('\n## ')[0];
    expect(previous1301).toContain('49779384180');
    expect(previous1301).toContain('821830f7366d848cba8bb38e99fa9f70165602f7');
    expect(previous1301).toContain(
      'sha256:1fdb3756ede154297f0183dd26e8ee0c21abec1fed2347cfecc745d03696ceb9',
    );
    expect(previous1301).toContain('one** healthy SQLite writer');
    expect(previous1301).toContain('easyeda_health_check');
    expect(previous1301).toContain('ChatGPT');
    expect(previous1301).toContain('not** a public directory');
    expect(previous1301).toContain('remain separate native acceptance gates');
    const previous1300 = status
      .split('## Historical owner-only Hosted Cloud pilot (2026-12-16 UTC, stable 1.30.0)')[1]
      ?.split('\n## ')[0];
    expect(previous1300).toContain('49745951754');
    expect(previous1300).toContain('9580624eb1f7a44c2beb8c8a057cdaa162282bba');
    expect(previous1300).toContain(
      'sha256:00d79e68350c95c2edde42199379fe4f15e8c1638e5fe5a7b022f45b187fe27f',
    );
    expect(previous1300).toContain('Account → Delete Cloud account');
    expect(previous1300).toContain('No production account was deleted');
    expect(previous1300?.replace(/\s+/g, ' ')).toContain('are **not** immediately erased');
    const previous1291 = status
      .split('## Historical owner-only Hosted Cloud pilot (2026-12-16 UTC, stable 1.29.1)')[1]
      ?.split('\n## ')[0];
    expect(previous1291).toContain('official stable **1.29.1**');
    expect(previous1291).toContain('EasyEDA Pro 4.1.128');
    expect(previous1291).toContain('97 bytes, one entry, no file path');
    expect(previous1291?.replace(/\s+/g, ' ')).toContain('did not prompt again');
    expect(previous1291).toContain('required a new native approval');
    expect(previous1291).toContain('blocked subsequent reads');
    expect(previous1291).toContain('five disposable design files remained');
    expect(previous1291).toContain('public rollout remains HOLD');
    expect(previous1291).toContain('Live write-grant invalidation');
    expect(previous1291).toContain('remain separately unverified');
    const historical1264 = status
      .split('## Historical owner-only Hosted Cloud pilot (2026-12-15 UTC, stable 1.26.4)')[1]
      ?.split('\n## ')[0];
    expect(historical1264).toContain('official stable **1.26.4**');
    expect(historical1264).toContain('real EasyEDA Pro 4.1.128');
    expect(historical1264).toContain('without another prompt');
    expect(historical1264).toContain('without renewed consent');
    expect(historical1264).toContain('97-byte CSV');
    expect(historical1264).toContain('zero connected devices');
    expect(historical1264).toContain('five original fixture files');
    expect(historical1264).toContain('public rollout remains HOLD');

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
    expect(read('docs/evidence/hosted-cloud-deployment-history.md')).toContain('Cloud **1.26.2**');
    expect(read('docs/HOSTED_CLOUD_DEPLOYMENT.md')).toContain(
      'Open release gate: historical credential exposure',
    );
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

  it('keeps public publisher assets and remote MCP review boundaries accurate', () => {
    const png = readFileSync(resolve(repoRoot, 'docs/public/logo-512.png'));
    const directory = read('docs/guide/official-directory-readiness.md');
    const navigation = read('docs/.vitepress/config.ts');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.readUInt32BE(16)).toBe(512);
    expect(png.readUInt32BE(20)).toBe(512);
    const social = readFileSync(resolve(repoRoot, 'docs/public/og-easyeda-mcp-pro.png'));
    const logoSvg = read('docs/public/logo.svg');
    const theme = read('docs/.vitepress/theme/custom.css');
    expect(social.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(social.readUInt32BE(16)).toBe(1200);
    expect(social.readUInt32BE(20)).toBe(630);
    expect(logoSvg).toContain('blue circuit cloud logo');
    expect(logoSvg).toContain('#1350f0');
    expect(logoSvg).toContain('#6ae2eb');
    expect(logoSvg).not.toContain('#10362d');
    expect(theme).toContain('--vp-c-brand-1: #174fe6;');
    expect(theme).toContain('--vp-c-brand-1: #70d8f5;');
    expect(navigation).toContain("content: '#020b23'");
    expect(directory).toContain('supplied blue cloud-and-circuit');
    expect(directory).toContain('**Submit as “With MCP”**');
    expect(directory).toContain('does not\nreplace');
    expect(directory).toContain('**30-character**');
    expect(directory).toContain('**and a specific justification**');
    expect(directory).toContain('**Core profile (84 registry tools)**');
    expect(directory).toContain('144 tools across all profiles');
    expect(directory).toContain('**authenticated production Scan');
    expect(directory).toContain('paid personal accounts (including Pro)');
    expect(directory).toContain('Team/Enterprise');
    expect(directory).not.toContain('Claude requires a Team or Enterprise organization');

    expect(directory).toContain('**exact provider-issued token**');
    expect(directory).toContain('unauthorized unofficial third-party');
    const vendorTerms = read('docs/vendor-terms.md');
    expect(vendorTerms).toContain('pro-api-sdk guide');
    expect(vendorTerms).toContain('Apache-2.0');
    expect(vendorTerms).toContain('do not** prove');
    expect(directory).toContain('separate OpenAI listing and trademark authority');

    expect(directory).toContain('does **not**');
    expect(navigation).toContain("link: '/guide/official-directory-readiness'");
  });

  it('publishes distinct, truthful public Hosted terms and support routes', () => {
    const terms = read('docs/guide/hosted-terms.md');
    const support = read('docs/guide/hosted-support.md');
    const privacy = read('docs/guide/privacy-and-support.md');
    const config = read('docs/.vitepress/config.ts');

    expect(terms).toContain('AGPL-3.0-only');
    expect(terms).toContain('restricted');
    expect(terms).toContain('not an official');
    expect(terms).toContain('Account → Delete Cloud');
    expect(terms).toContain('retained recovery backups');
    expect(support).toContain('OAuth success alone');
    expect(support).toContain('GitHub Issues');
    expect(support).toContain('private security reporting');
    expect(support).toContain('not** a private data-subject request channel');
    expect(privacy).toContain('[Hosted Cloud terms](hosted-terms.md)');
    expect(privacy).toContain('[dedicated support guide](hosted-support.md)');
    expect(config).toContain("link: '/guide/hosted-terms'");
    expect(config).toContain("link: '/guide/hosted-support'");
  });
  it('links the canonical status page from VitePress navigation', () => {
    const config = read('docs/.vitepress/config.ts');
    expect(config).toContain("{ text: 'Remote Relay Status', link: '/REMOTE_RELAY_STATUS' }");
  });
  it('documents self-service deletion without promising complete erasure or public availability', () => {
    const guide = read('docs/guide/privacy-and-support.md');
    expect(guide).toContain('owner-restricted Experimental pilot');
    expect(guide).toContain('**Revoke access**');
    expect(guide).toContain('**Remove access**');
    expect(guide).toContain('it is not account deletion');
    expect(guide).toContain('**Account → Delete Cloud account**');
    expect(guide).toContain('within 10 minutes');
    expect(guide).toContain('DELETE MY CLOUD ACCOUNT');
    expect(guide).toContain('Other owners');
    expect(guide.replace(/\s+/g, ' ')).toContain('Retained operational logs and recovery backups');
    expect(guide).toContain('not private data-request channels');
    expect(guide).toContain('no enforced');
    expect(read('docs/.vitepress/config.ts')).toContain("link: '/guide/privacy-and-support'");
    expect(read('docs/guide/official-directory-readiness.md')).toContain(
      'Privacy lifecycle acceptance',
    );
  });
});
