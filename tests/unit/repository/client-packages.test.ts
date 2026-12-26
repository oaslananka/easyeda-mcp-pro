import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8');
const json = (path: string) => JSON.parse(read(path));

const ORIGIN = 'https://easyeda-mcp-pro.oaslananka.dev';
const MCP_URL = `${ORIGIN}/mcp`;

const toolSources = (directory: string): string =>
  readdirSync(resolve(repoRoot, directory))
    .map((entry) => `${directory}/${entry}`)
    .map((path) =>
      statSync(resolve(repoRoot, path)).isDirectory() ? toolSources(path) : read(path),
    )
    .join('\n');

const pngSize = (path: string) => {
  const png = readFileSync(resolve(repoRoot, path));
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

describe('ChatGPT plugin package', () => {
  const root = 'integrations/chatgpt-plugin';

  it('points at the Hosted MCP server and signs in with a client metadata document', () => {
    const mcp = json(`${root}/mcp.json`);
    expect(mcp.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
    expect(mcp.mcpServers.easyeda.type).toBe('streamable-http');
    expect(mcp.mcpServers.easyeda.url).toBe(MCP_URL);
    expect(mcp.mcpServers.easyeda.extensions['com.openai'].auth).toEqual({
      type: 'oauth',
      authorizationUrl: `${ORIGIN}/api/auth/oauth2/authorize`,
      tokenUrl: `${ORIGIN}/api/auth/oauth2/token`,
      client: { mode: 'cimd' },
    });
  });

  it('stays within the published listing limits', () => {
    const plugin = json(`${root}/plugin.json`);
    expect(plugin.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    const listing = plugin.extensions['com.openai'].interface;
    expect(listing.displayName.length).toBeLessThanOrEqual(30);
    // Guidelines: do not append "MCP" or "Plugin" to a product name.
    expect(listing.displayName).not.toMatch(/\b(MCP|Plugin)\b/);
    expect(listing.shortDescription.length).toBeLessThanOrEqual(30);
    expect(listing.longDescription.length).toBeLessThanOrEqual(4000);
    expect(listing.longDescription).toContain('not affiliated');
    // Guidelines: a listing does not advertise prices, plans or trials.
    expect(JSON.stringify(listing)).not.toMatch(
      /\b(free|trial|price|pricing|subscription|upgrade)\b/i,
    );
    expect(listing.defaultPrompt).toHaveLength(3);
    for (const prompt of listing.defaultPrompt) expect(prompt.length).toBeLessThanOrEqual(128);
    for (const key of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
      expect(listing[key], key).toMatch(/^https:\/\//);
    }
    for (const key of ['logo', 'composerIcon']) {
      const [width, height] = pngSize(`${root}/${listing[key]}`);
      expect(width, key).toBe(height);
    }
  });

  it('declares five positive and three negative cases that name real tools', () => {
    const review = json(`${root}/plugin.json`).extensions['com.openai'].review;
    expect(review.test_cases.positive).toHaveLength(5);
    expect(review.test_cases.negative).toHaveLength(3);
    const sources = toolSources('src/tools') + toolSources('src/server');
    for (const testCase of review.test_cases.positive) {
      for (const tool of testCase.tools_triggered.split(', ')) {
        expect(sources, tool).toContain(`'${tool}'`);
      }
    }
  });
});

describe('Antigravity plugin package', () => {
  const root = 'integrations/antigravity-plugin';

  it('connects to the Hosted MCP server', () => {
    expect(json(`${root}/mcp_config.json`)).toEqual({
      mcpServers: { easyeda: { serverUrl: MCP_URL } },
    });
  });

  it('has the manifest fields the Antigravity schema and marketplace ask for', () => {
    const plugin = json(`${root}/plugin.json`);
    expect(plugin.name).toMatch(/^[a-z0-9-]+$/);
    expect(plugin.description.length).toBeGreaterThanOrEqual(120);
    expect(plugin.description.length).toBeLessThanOrEqual(160);
    expect(plugin.suggestedPrompts).toHaveLength(3);
    const [width, height] = pngSize(`${root}/${plugin.logo}`);
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(128);
  });
});

describe('Claude plugin bundle', () => {
  const root = 'integrations/claude-plugin';
  const skills = [
    'component-search',
    'design-validation',
    'easyeda-professional-layout',
    'easyeda-workflow',
  ];
  const files = (directory: string): string[] =>
    readdirSync(resolve(repoRoot, directory))
      .flatMap((entry) => {
        const path = `${directory}/${entry}`;
        return statSync(resolve(repoRoot, path)).isDirectory() ? files(path) : [path];
      })
      .sort();
  const text = (path: string) => read(path).replace(/\r\n/g, '\n');

  it('references the same Hosted URL as the connector and runs nothing locally', () => {
    expect(json(`${root}/.mcp.json`)).toEqual({
      mcpServers: { 'oaslananka-easyeda': { type: 'http', url: MCP_URL } },
    });
  });

  it('names its maker next to the EasyEDA brand, as the directory policy asks', () => {
    const plugin = json(`${root}/.claude-plugin/plugin.json`);
    expect(plugin.displayName).toBe('Unofficial EasyEDA MCP Pro by oaslananka');
    expect(read(`${root}/README.md`)).toMatch(/^# Unofficial EasyEDA MCP Pro by oaslananka\r?\n/);
  });

  it('tells nobody to set up a server that the plugin does not declare', () => {
    // The directory refuses text that sends people to a second, undeclared MCP server.
    for (const path of files(root).filter((file) => !file.endsWith('.png'))) {
      expect(read(path), path).not.toMatch(
        /Local MCP|getting-started|server setup|mcp add|\bnpx\b/i,
      );
    }
  });

  it('has the manifest, README, licence and icon the directory checks', () => {
    const plugin = json(`${root}/.claude-plugin/plugin.json`);
    expect(plugin.name).toBe('easyeda-mcp-pro');
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(plugin.license).toBe('AGPL-3.0-only');
    expect(plugin.description).toContain('EasyEDA');
    expect(plugin.author.name).toBe('oaslananka');
    expect(read(`${root}/README.md`).split(/\s+/).length).toBeGreaterThan(40);
    const [width, height] = pngSize(`${root}/.claude-plugin/icon.png`);
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(512);
  });

  // The directory refuses manifest fields that Claude Code does not read, apart
  // from its own listing fields.
  it('uses only manifest fields the directory accepts', () => {
    expect(Object.keys(json(`${root}/.claude-plugin/plugin.json`)).sort()).toEqual([
      '$schema',
      'author',
      'description',
      'displayName',
      'homepage',
      'keywords',
      'license',
      'name',
      'privacyPolicyUrl',
      'repository',
      'version',
    ]);
  });

  it('ships unchanged copies of the canonical skills', () => {
    expect(readdirSync(resolve(repoRoot, `${root}/skills`)).sort()).toEqual(skills);
    for (const skill of skills) {
      const canonical = files(`skills/${skill}`);
      const copied = files(`${root}/skills/${skill}`);
      expect(copied).toEqual(canonical.map((path) => `${root}/${path}`));
      for (const path of canonical) expect(text(`${root}/${path}`), path).toBe(text(path));
    }
  });
});

describe('project icon', () => {
  it('is the same file in every app package and in the EasyEDA extension', () => {
    const logo = readFileSync(resolve(repoRoot, 'docs/public/logo-512.png'));
    for (const copy of [
      'easyeda-bridge-extension/images/logo.png',
      'integrations/chatgpt-plugin/assets/logo.png',
      'integrations/chatgpt-plugin/assets/icon.png',
      'integrations/antigravity-plugin/logo.png',
      'integrations/claude-plugin/.claude-plugin/icon.png',
    ]) {
      expect(readFileSync(resolve(repoRoot, copy)).equals(logo), copy).toBe(true);
    }
  });

  it('is published with the MCP Registry entry', () => {
    expect(json('server.json').icons).toEqual([
      {
        src: 'https://oaslananka.github.io/easyeda-mcp-pro/logo-512.png',
        mimeType: 'image/png',
        sizes: ['512x512'],
      },
    ]);
  });
});

describe('MCP Registry entry', () => {
  it('lists the Hosted server as a remote next to the npm package', () => {
    const server = json('server.json');
    expect(server.remotes).toEqual([{ type: 'streamable-http', url: MCP_URL }]);
    expect(server.packages[0].identifier).toBe('easyeda-mcp-pro');
  });
});

describe('client support guide', () => {
  it('states which AI apps can sign in and which cannot yet', () => {
    const guide = read('docs/guide/cloud-ai-connectors.md');
    for (const app of ['Claude', 'ChatGPT', 'Codex', 'Antigravity', 'VS Code', 'Cursor']) {
      expect(guide, app).toContain(`| ${app}`);
    }
    expect(guide).toMatch(/\| Gemini CLI[^\n]*Not yet/);
    expect(guide).toMatch(/\| Gemini app[^\n]*Limited trial/);
    for (const app of ['Cursor', 'Grok']) {
      expect(guide, app).toMatch(new RegExp(`\\| ${app}[^\\n]*Unverified`));
    }
    expect(guide).toContain('Dynamic Client Registration');
  });
});
