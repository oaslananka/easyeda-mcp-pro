import type { Express, Request, Response } from 'express';
import { create } from 'xmlbuilder2';
import { SERVER_VERSION } from '../config/version.js';

/**
 * Public *documentation* only. These responses never grant a design,
 * authenticate a user or expose any private Cloud workspace data.
 *
 * Cloudflare Access must publish only these exact read-only paths; Access
 * authentication remains required for /mcp and protected Cloud routes.
 */
export function mountHostedAgentDiscovery(
  app: Express,
  origin: string,
): (req: Request, res: Response) => void {
  const site = origin.replace(/\/+$/, '');
  const docs = 'https://oaslananka.github.io/easyeda-mcp-pro';
  const markdownDocs = 'https://raw.githubusercontent.com/oaslananka/easyeda-mcp-pro/main/docs';
  const updated = '2026-12-26';
  const title = 'EasyEDA MCP Pro';
  const summary =
    'MCP tools for inspecting and reviewing live EasyEDA Pro schematics and PCB layouts. Local MCP is account-free; optional Hosted Cloud requires OAuth, a paired editor and permissions the owner chooses.';
  const markdown = [
    '---',
    'title: EasyEDA MCP Pro',
    'description: ' + summary,
    'last_updated: ' + updated,
    '---',
    '',
    '# EasyEDA MCP Pro',
    '',
    '> ' + summary,
    '',
    '## Choose your connection',
    '',
    '- **Local MCP (default):** Runs with your EasyEDA Pro editor without a Cloud account. Start with the installation and local setup guide.',
    '- **Hosted Cloud (optional, experimental):** OAuth-protected MCP at ' +
      site +
      '/mcp. Sign in, pair your EasyEDA bridge explicitly and select the design before using tools.',
    '- **Sample board (Hosted Cloud):** Try the checks without installing anything. It is a recorded, read-only demo design with planted faults, used only after the account owner chooses it.',
    '',
    '## Start with a safe read',
    '',
    '1. Install the official EasyEDA Pro bridge extension and choose Local or Hosted Cloud deliberately.',
    '2. Open a schematic or PCB and confirm the correct design is focused.',
    '3. Ask your MCP client to check connection health and inspect the selected design without making changes.',
    '4. Choose at sign-in whether the app may only check the design or also edit it.',
    '',
    '## Security and permissions',
    '',
    'The Cloud browser session is not an MCP bearer token. Every Hosted Cloud MCP client uses OAuth authorization and explicit scopes; the EasyEDA bridge uses separate device pairing. Read, Write, Export and Admin are separate OAuth scopes. Deletions, project closing, library changes, raw API code and external actions also need approval inside EasyEDA. Never treat public discovery files as permission to change a design.',
    '',
    '## Documentation',
    '',
    '- [Getting started](' + docs + '/guide/getting-started.html)',
    '- [Local vs Hosted Cloud](' + docs + '/REMOTE_MCP_MODES.html)',
    '- [Cloud connector setup](' + docs + '/guide/cloud-ai-connectors.html)',
    '- [Free and paid use](' + docs + '/guide/hosted-plans.html)',
    '- [MCP tool reference](' + docs + '/reference/tools.html)',
    '- [Remote Relay maturity and limitations](' + docs + '/REMOTE_RELAY_STATUS.html)',
    '- [Security architecture](' + docs + '/security-architecture.html)',
    '- [GitHub repository](https://github.com/oaslananka/easyeda-mcp-pro)',
    '',
    '## Sitemap',
    '',
    'See [the readable sitemap](' + site + '/sitemap.md) and [llms.txt](' + site + '/llms.txt).',
    '',
  ].join('\n');

  const llms = [
    '# EasyEDA MCP Pro',
    '',
    '> ' + summary,
    '',
    '## Start here',
    '',
    '- [Local setup](' +
      markdownDocs +
      '/guide/getting-started.md): Account-free default installation and first schematic read.',
    '- [Cloud MCP connectors](' +
      markdownDocs +
      '/guide/cloud-ai-connectors.md): OAuth-protected optional Hosted Cloud setup.',
    '- [Local and Cloud modes](' +
      markdownDocs +
      '/REMOTE_MCP_MODES.md): Product choices, trust boundaries and limitations.',
    '',
    '## Reference and safety',
    '',
    '- [MCP tool reference](' +
      markdownDocs +
      '/reference/tools.md): Available operations, profiles and parameter guides.',
    '- [Remote maturity status](' +
      markdownDocs +
      '/REMOTE_RELAY_STATUS.md): Experimental hosted readiness; not general-public certification.',
    '- [Security architecture](' +
      markdownDocs +
      '/security-architecture.md): Scoped authorization, sensitive-action approval and revocation.',
    '- [Machine-readable public introduction](' +
      site +
      '/index.md): Markdown twin of the public site description.',
    '',
    '## Project',
    '',
    '- [Source, releases and licensing](https://github.com/oaslananka/easyeda-mcp-pro): Official project.',
    '- [Complete public overview](' +
      site +
      '/llms-full.txt): Longer readable setup and safety context.',
    '',
  ].join('\n');

  const rules = {
    metadata: {
      schema_version: '1.0.0',
      last_updated: updated + 'T00:00:00Z',
      author: title,
    },
    strict: true,
    // Rules describe browser DOM elements, not URLs. Strict mode leaves all
    // unlisted actions denied; public documentation access is not API consent.
    resource_rules: [
      { verb: 'read_content', selector: 'main[data-page="sign-in"]', allowed: true },
      { verb: 'read_metadata', selector: 'head', allowed: true },
      {
        verb: 'follow_link',
        selector: 'main[data-page="sign-in"] a, header.nav a, footer a',
        allowed: true,
      },
    ],
    action_guidelines: [
      {
        directive: 'MUST',
        description:
          'Authenticate an MCP client with the official OAuth authorization flow. A browser session, public discovery manifest or unsigned request is not authorization to call /mcp.',
      },
      {
        directive: 'MUST',
        description:
          'Honor individual easyeda.read, easyeda.write, easyeda.export and easyeda.project_admin scopes. Pair the native bridge and select the current project explicitly. Require approval inside EasyEDA for deletions and other sensitive operations.',
      },
      {
        directive: 'MUST NOT',
        description:
          'Use public documentation to infer access to another owner, device or project, or silently issue design mutations. Explicit revocation and changed selections must fail closed.',
      },
    ],
    api: [
      {
        type: 'mcp',
        endpoint: site + '/mcp',
        docs: docs + '/guide/cloud-ai-connectors.html',
        description:
          'OAuth-protected Streamable HTTP MCP; not a public unauthenticated REST API. See the authorization server and protected-resource metadata.',
      },
    ],
  };

  const openapi = {
    openapi: '3.1.0',
    info: { title: title + ' — public discovery', version: SERVER_VERSION, description: summary },
    servers: [{ url: site }],
    paths: {
      '/.well-known/oauth-protected-resource': {
        get: {
          operationId: 'getOAuthProtectedResourceMetadata',
          summary: 'Discover the official protected MCP resource and authorization server',
          responses: { '200': { description: 'Public OAuth protected-resource metadata' } },
        },
      },
      '/mcp': {
        post: {
          operationId: 'callAuthenticatedMcp',
          summary: 'OAuth-protected Streamable HTTP MCP transport (JSON-RPC, not a REST endpoint)',
          description:
            'Use a supported MCP client and its OAuth flow. Scopes and additional native approvals depend on tool risk; do not submit arbitrary JSON as a REST operation.',
          security: [{ oauth2: ['easyeda.read'] }],
          responses: {
            '200': { description: 'Authenticated MCP response or stream' },
            '401': { description: 'OAuth access token absent or invalid' },
            '403': { description: 'OAuth scope insufficient' },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        oauth2: {
          type: 'oauth2',
          flows: {
            authorizationCode: {
              authorizationUrl: site + '/api/auth/oauth2/authorize',
              tokenUrl: site + '/api/auth/oauth2/token',
              scopes: {
                'easyeda.read': 'Inspect the selected design',
                'easyeda.write': 'Request scoped native-approved changes',
                'easyeda.export': 'Request scoped native-approved file exports',
                'easyeda.project_admin': 'Request separately safeguarded high-risk operations',
              },
            },
          },
        },
      },
    },
  };

  const agents = {
    agentsJson: '0.1.0',
    info: {
      title: title + ' Cloud',
      version: SERVER_VERSION,
      description:
        'Optional OAuth-protected MCP endpoint. The public OpenAPI source describes only metadata and transport; tool operations are discovered through the authenticated MCP protocol.',
    },
    sources: [
      {
        id: 'public_discovery',
        path: site + '/openapi.json',
        description: 'Public OAuth protected-resource metadata and protected MCP transport.',
      },
    ],
    flows: [
      {
        id: 'discover_mcp',
        title: 'Discover and connect with OAuth',
        description:
          'Read public resource metadata, let the MCP client perform OAuth, then pair/select the native design explicitly. Public discovery is never authorization.',
        actions: [
          {
            id: 'fetch_resource_metadata',
            sourceId: 'public_discovery',
            operationId: 'getOAuthProtectedResourceMetadata',
          },
        ],
        fields: {
          parameters: [],
          responses: {
            success: {
              type: 'object',
              required: ['resource', 'authorization_servers'],
              properties: {
                resource: { type: 'string' },
                authorization_servers: { type: 'array', items: { type: 'string' } },
                scopes_supported: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
        links: [],
      },
    ],
  };

  const visitorGuide = [
    '# EasyEDA MCP Pro — public agent use guide',
    '',
    '## Installation',
    '',
    'Use the account-free Local MCP by default. The optional Hosted Cloud requires signed-in OAuth client authorization and deliberate device/project selection. It is experimental, not a general-public production certification.',
    '',
    '## Configuration',
    '',
    'For Hosted Cloud, configure the MCP client with the published OAuth-protected MCP endpoint and pair the editor using the signed-in workspace. For Local, follow the account-free setup guide.',
    '',
    '## Usage',
    '',
    'Prefer reads before proposing design changes. Native writes/exports require the authorized user and applicable approval. Never bypass project scopes, client grants, revocation, or high-risk confirmation.',
    '',
    '## Discovery',
    '',
    'Public site descriptions: ' + site + '/llms.txt and ' + site + '/index.md.',
    'MCP transport: ' + site + '/mcp (OAuth required).',
    'OAuth discovery: ' + site + '/.well-known/oauth-protected-resource.',
    '',
    '## Documentation and limitations',
    '',
    docs + '/guide/getting-started.html',
    docs + '/REMOTE_RELAY_STATUS.html',
    '',
  ].join('\n');

  const glossary = [
    '---',
    'title: EasyEDA MCP Pro glossary',
    'description: Key terms for Local and Hosted Cloud MCP.',
    'last_updated: ' + updated,
    '---',
    '',
    '# EasyEDA MCP Pro glossary',
    '',
    '## MCP',
    '',
    'Model Context Protocol: the client-to-tool protocol used by compatible assistants. An MCP client must authenticate separately for optional Hosted Cloud.',
    '',
    '## Local MCP',
    '',
    'The account-free default mode that connects an MCP client to your local EasyEDA Pro editor.',
    '',
    '## Hosted Cloud',
    '',
    'The optional OAuth-protected remote endpoint. Each user pairs an editor device and selects a specific design before a remote tool can access it. The public rollout maturity is Experimental.',
    '',
    '## Bridge extension',
    '',
    'A local EasyEDA Pro extension which exposes native design data to an explicitly connected MCP server. It never becomes permissionless merely because public discovery is available.',
    '',
    '## OAuth scope',
    '',
    'A client authorization boundary, for example easyeda.read, easyeda.write, easyeda.export or easyeda.project_admin. Scopes do not replace native confirmation for risky operations.',
    '',
    '## Sitemap',
    '',
    '[Public index](' + site + '/sitemap.md)',
    '',
  ].join('\n');

  const sitemapMd = [
    '# EasyEDA MCP Pro — site map',
    '',
    '## Public entry points',
    '',
    '- [Overview](' + site + '/)',
    '- [Sign in](' + site + '/sign-in)',
    '- [Public Markdown overview](' + site + '/index.md)',
    '- [Glossary](' + site + '/glossary.md)',
    '',
    '## Product documentation',
    '',
    '- [Getting started](' + docs + '/guide/getting-started.html)',
    '- [Local and Cloud](' + docs + '/REMOTE_MCP_MODES.html)',
    '- [Tool reference](' + docs + '/reference/tools.html)',
    '- [Limitations](' + docs + '/REMOTE_RELAY_STATUS.html)',
    '',
    '## Machine-readable discovery',
    '',
    '- [llms.txt](' + site + '/llms.txt)',
    '- [agents.json](' + site + '/agents.json)',
    '- [agent-permissions.json](' + site + '/agent-permissions.json)',
    '- [OpenAPI discovery description](' + site + '/openapi.json)',
    '',
  ].join('\n');

  // Build XML elements and text nodes instead of interpolating markup.
  const sitemap = create({ version: '1.0', encoding: 'UTF-8' }).ele(
    'http://www.sitemaps.org/schemas/sitemap/0.9',
    'urlset',
  );
  // XML sitemap lists canonical HTML entry points only. Sign-in and its
  // Markdown alternate are deliberately not duplicate search-index pages.
  for (const path of ['/']) {
    const entry = sitemap.ele('url');
    entry.ele('loc').txt(site + path);
    entry.ele('lastmod').txt(updated);
  }
  const sitemapBytes = Buffer.from(sitemap.end(), 'utf8');

  const text = (res: Response, value: string, contentType = 'text/plain; charset=utf-8'): void => {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.send(value);
  };
  const json = (res: Response, value: unknown): void => {
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.json(value);
  };
  const markdownTwin = (_req: Request, res: Response): void => {
    res.setHeader('Link', '<' + site + '/>; rel="canonical", </llms.txt>; rel="describedby"');
    res.vary('Accept');
    text(res, markdown, 'text/markdown; charset=utf-8');
  };

  app.get('/llms.txt', (_req, res) => {
    text(res, llms);
  });
  app.get('/llms-full.txt', (_req, res) => {
    text(res, markdown);
  });
  app.get('/sitemap.md', (_req, res) => {
    text(res, sitemapMd, 'text/markdown; charset=utf-8');
  });
  app.get('/sitemap.xml', (_req, res) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.send(sitemapBytes);
  });
  app.get('/AGENTS.md', (_req, res) => {
    text(res, visitorGuide, 'text/markdown; charset=utf-8');
  });
  app.get('/index.md', markdownTwin);
  app.get('/glossary.md', (_req, res) => {
    text(res, glossary, 'text/markdown; charset=utf-8');
  });
  app.get(['/agents.json', '/.well-known/agents.json'], (_req, res) => {
    json(res, agents);
  });
  app.get(['/agent-permissions.json', '/.well-known/agent-permissions.json'], (_req, res) => {
    json(res, rules);
  });
  app.get('/openapi.json', (_req, res) => {
    json(res, openapi);
  });
  return markdownTwin;
}

export function requestsPublicMarkdown(req: Request): boolean {
  return req.accepts(['html', 'text/markdown']) === 'text/markdown';
}
