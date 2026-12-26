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
      .split('## Current Hosted Cloud deployment (2026-12-24 UTC, stable 1.32.0)')[1]
      ?.split('\n## ')[0];
    // Sign-up is public by operator decision; what is still unproven must stay visible.
    expect(latest?.replace(/\s+/g, ' ')).toContain('maturity remains Experimental');
    expect(latest).toContain('historical credential exposure');
    expect(latest?.replace(/\s+/g, ' ')).toContain('was remediated on 2026-12-24');
    expect(latest?.replace(/\s+/g, ' ')).toContain('acceptance are still not evidenced');
    expect(latest).toContain('51484590975');
    expect(latest).toContain('ed619e78fe85a2aaac600ae29ae9b0a102238637');
    expect(latest).toContain(
      'sha256:a8b44e1756ff895301d0821e69e8d9d17318674d3f31afab868f0e13fc75bdbf',
    );
    expect(latest?.replace(/\s+/g, ' ')).toContain('Not exercised on this deployment');
    // Past deployments are not kept in the repository.
    expect(status).not.toMatch(/^## (Historical|Earlier)/m);
    const deployment = read('docs/HOSTED_CLOUD_DEPLOYMENT.md');
    expect(deployment).toContain('Historical credential exposure (remediated)');
    expect(deployment).toContain('Not verified during this recovery');
    expect(modes).not.toContain('the GitHub\nprovider callback');
    expect(guide).not.toContain('#1057 is Draft');
    expect(guide).toContain('[Canonical Remote Relay status](../REMOTE_RELAY_STATUS.md)');
    expect(guide).toContain('MCP OAuth connected does not mean EasyEDA is connected.');
  });

  it('makes the experimental boundary visible before Cloud connection instructions', () => {
    const readme = read('README.md');
    expect(readme).toContain('[Hosted Cloud (experimental)]');
    const setup = readme
      .split('## Use with ChatGPT, Claude, Cursor or Codex')[1]
      ?.split('\n## ')[0];
    expect(setup).toContain('open to sign-up and Experimental');
    expect(setup).toContain('[Local MCP]');
    expect(setup).toContain('[Remote Relay status](docs/REMOTE_RELAY_STATUS.md)');
    expect(setup?.indexOf('open to sign-up and Experimental')).toBeLessThan(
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
    expect(directory).toContain('**Upload a plugin ZIP**');
    expect(directory).toContain('integrations/chatgpt-plugin');
    expect(directory).toContain('**30-character**');
    expect(directory).toContain('justifications are no longer');
    expect(directory).toContain('**Core profile (89 registry tools)**');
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
    expect(terms).toContain('Experimental');
    expect(terms).toContain('no uptime');
    expect(terms).toContain('No warranty');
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
    expect(config).toContain("link: '/guide/hosted-plans'");
    expect(config).toContain("link: '/guide/hosted-support'");
  });

  it('says that only the Hosted Cloud can cost money, without publishing a price', () => {
    const pages = ['hosted-plans', 'hosted-terms', 'privacy-and-support', 'hosted-support'].map(
      (page) => read(`docs/guide/${page}.md`),
    );
    const [plans, terms, privacy, support] = pages.map((page) => page.replace(/\s+/g, ' '));
    expect(plans).toContain('Always free, no project limit');
    expect(terms).toContain('Local and self-hosted installations have no paid plans');
    expect(terms).toContain('merchant of record');
    expect(terms).toContain('does not cancel a subscription');
    expect(privacy).toContain('Card numbers never reach EasyEDA MCP Pro');
    expect(support).toContain('**Manage billing**');
    // The billing service owns prices and limits; a copy here would go stale.
    for (const page of pages) expect(page).not.toMatch(/[$€£]\s?\d|\d+\s?(USD|EUR|dollars)/i);
  });

  it('links the canonical status page from VitePress navigation', () => {
    const config = read('docs/.vitepress/config.ts');
    expect(config).toContain("{ text: 'Remote Relay Status', link: '/REMOTE_RELAY_STATUS' }");
  });
  it('documents self-service deletion without promising complete erasure or public availability', () => {
    const guide = read('docs/guide/privacy-and-support.md');
    expect(guide).toContain('open to anyone who signs in with GitHub');
    expect(guide).toContain('**Experimental**');
    expect(guide).toContain('jlcsearch.tscircuit.com');
    expect(guide).toContain('**Supplier search:** turned off in the Hosted Cloud');
    expect(guide).toContain('Deleted automatically 30 days after they are taken');
    expect(guide).toContain('**Remove app**');
    expect(guide).toContain('**Remove access**');
    expect(guide).toContain('it is not account deletion');
    expect(guide).toContain('**Account → Delete Cloud account**');
    expect(guide).toContain('within 10 minutes');
    expect(guide).toContain('DELETE MY CLOUD ACCOUNT');
    expect(guide).toContain('Other owners');
    expect(guide.replace(/\s+/g, ' ')).toContain('Retained operational logs and recovery backups');
    expect(guide).toContain('not private data-request channels');
    expect(read('docs/.vitepress/config.ts')).toContain("link: '/guide/privacy-and-support'");
    expect(read('docs/guide/official-directory-readiness.md')).toContain(
      'Privacy lifecycle acceptance',
    );
  });
});
