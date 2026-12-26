import * as http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { EnvSchema } from '../../../src/config/env.js';
import { SERVER_VERSION } from '../../../src/config/version.js';
import type { HostedAuth } from '../../../src/cloud/hosted-auth.js';
import { RemoteGateway } from '../../../src/remote/gateway.js';
import { RemoteAuditLog } from '../../../src/remote/observability.js';
import { HostedDeviceResumeStore } from '../../../src/cloud/device-resume.js';
import { HostedUsageStore } from '../../../src/cloud/usage.js';
import { HostedSampleBoardStore, SampleEditor } from '../../../src/cloud/sample-editor.js';
import { REMOTE_RELAY_PROTOCOL_VERSION } from '../../../src/remote/protocol.js';
import { createHttpTransport } from '../../../src/server/transports/http.js';
import { CLOUD_CSS, CLOUD_JS } from '../../../src/cloud/portal-assets.js';

function fakeProvider(origin: string): HostedAuth {
  return {
    origin,
    options: {},
    handler: async () => new Response(null, { status: 404 }),
    getSessionUser: async (headers: Headers) =>
      headers.get('cookie') === 'session=owner-a'
        ? { id: 'owner-a', name: 'Test Owner', email: 'example@example.com' }
        : headers.get('cookie') === 'session=owner-b'
          ? { id: 'owner-b', name: 'Second Owner', email: 'other@example.com' }
          : null,
    getSessionInfo: async (headers: Headers) => {
      const owner = headers.get('cookie')?.replace('session=', '');
      if (owner !== 'owner-a' && owner !== 'owner-b') return null;
      return {
        sessionId: 's-' + owner,
        userId: owner,
        email: owner + '@example.com',
        emailVerified: true,
        createdAt: Date.now() - (owner === 'owner-b' ? 3_600_000 : 0),
      };
    },
    listClientConsents: async () => [],
    verifySignedQuery: async (query: string) =>
      [
        'client_id=valid&scope=easyeda.read&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&sig=valid',
        'client_id=valid&scope=easyeda.read+offline_access+easyeda.write+easyeda.export+easyeda.project_admin+unknown%3Csvg%3E&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&sig=valid',
        'client_id=valid&scope=__proto__&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&sig=valid',
      ].includes(query),
    getClient: async (_clientId: string, headers: Headers) =>
      headers.get('cookie') === 'session=owner-a'
        ? { name: '<script>alert(1)</script>', redirectUri: 'https://client.example/callback' }
        : null,
  } as HostedAuth;
}

async function withPortal(
  callback: (
    base: string,
    gateway: RemoteGateway,
    usage: HostedUsageStore,
    devices: HostedDeviceResumeStore,
  ) => Promise<void>,
  useResumeStore = false,
  offerSampleBoard = false,
): Promise<void> {
  const unused = createNetServer();
  await new Promise<void>((resolve) => unused.listen(0, '127.0.0.1', resolve));
  const unusedAddress = unused.address();
  if (!unusedAddress || typeof unusedAddress === 'string') throw new Error('No port');
  const port = unusedAddress.port;
  await new Promise<void>((resolve) => unused.close(() => resolve()));
  const origin = `http://127.0.0.1:${port}`;
  const config = EnvSchema.parse({
    NODE_ENV: 'test',
    TRANSPORT: 'http',
    HTTP_HOST: '127.0.0.1',
    HTTP_PORT: port,
    OAUTH_ENABLED: true,
    OAUTH_ISSUER: `${origin}/api/auth`,
    OAUTH_AUDIENCE: `${origin}/mcp`,
    OAUTH_JWKS_URI: `${origin}/api/auth/jwks`,
  });
  const database = new DatabaseSync(':memory:');
  const usage = new HostedUsageStore(database);
  const devices = new HostedDeviceResumeStore(database);
  const gateway = new RemoteGateway({
    resumeStore: useResumeStore ? devices : undefined,
    sampleBoard: offerSampleBoard
      ? new SampleEditor(new HostedSampleBoardStore(database))
      : undefined,
    audit: new RemoteAuditLog(200, (event) => {
      usage.record(event);
    }),
  });
  const transport = createHttpTransport(config, {
    gateway,
    hostedAuth: fakeProvider(origin),
    hostedUsage: usage,
  });
  const server = http.createServer(transport.app);
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  try {
    await callback(origin, gateway, usage, devices);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    database.close();
  }
}

describe('Hosted Cloud permission language', () => {
  it('says which actions still prompt instead of promising a prompt per change', () => {
    expect(CLOUD_JS).toContain('EasyEDA asks you again only before deletions');
    expect(CLOUD_JS).not.toContain('native approval');
    expect(CLOUD_JS).not.toContain('30 min');
  });
});

describe('Hosted owner tool-call usage', () => {
  it('requires the real signed-in owner and excludes other owners and blocked calls', async () => {
    await withPortal(async (base, gateway) => {
      const ownerA = { userId: 'owner-a', mode: 'hosted' as const };
      gateway.audit.record({ ...ownerA, event: 'remote.tool.requested', toolName: 'read' });
      gateway.audit.record({ ...ownerA, event: 'remote.identity.rejected', status: 'rejected' });
      gateway.audit.record({
        ...ownerA,
        event: 'remote.tool.completed',
        toolName: 'easyeda_pcb_components',
        status: 'ok',
        durationMs: 42,
        observedAt: '2026-11-15T18:00:00.000Z',
      });
      gateway.audit.record({
        ...ownerA,
        event: 'remote.tool.failed',
        toolName: 'easyeda_schematic_components',
        status: 'error',
        durationMs: 70,
        observedAt: '2026-11-15T18:00:01.000Z',
      });
      gateway.audit.record({
        userId: 'owner-b',
        mode: 'hosted',
        event: 'remote.tool.completed',
        status: 'ok',
      });
      gateway.audit.record({
        userId: 'owner-a',
        mode: 'self_hosted',
        event: 'remote.tool.completed',
        status: 'ok',
      });

      const check = (cookie?: string) =>
        fetch(`${base}/cloud/api/usage`, {
          headers: cookie ? { cookie } : {},
        });
      const unauthorized = await check();
      expect(unauthorized.status).toBe(401);
      expect(unauthorized.headers.get('cache-control')).toBe('no-store');

      const a = await check('session=owner-a');
      expect(a.status).toBe(200);
      expect(a.headers.get('cache-control')).toBe('no-store');
      expect(await a.json()).toMatchObject({
        total: 2,
        succeeded: 1,
        failed: 1,
        lastCallAt: '2026-11-15T18:00:01.000Z',
        monthly: { referenceAllowance: 10_000, enforcement: false },
      });
      const b = await check('session=owner-b');
      expect(await b.json()).toMatchObject({
        total: 1,
        succeeded: 1,
        failed: 0,
        lastCallAt: expect.any(String),
        monthly: { referenceAllowance: 10_000, enforcement: false },
      });

      const dashboard = await fetch(`${base}/cloud`, { headers: { cookie: 'session=owner-a' } });
      const dashboardHtml = await dashboard.text();
      expect(dashboardHtml).toContain('id="usage-total"');
      expect(dashboardHtml).toContain('id="monthly-meter"');
      expect(dashboardHtml).toContain('>Home</a>');
      expect(dashboardHtml).toContain('>Connect editor</a>');
      expect(dashboardHtml).toContain('https://pro.easyeda.com/editor');
      expect(dashboardHtml).toContain('data-workspace-view="usage-title"');
      expect(dashboardHtml).toContain('No billing or enforced limit');
    });
  });
});

describe('Hosted Cloud workspace navigation', () => {
  it('lists the workspace destinations with Home first', async () => {
    await withPortal(async (base) => {
      const response = await fetch(`${base}/cloud`, { headers: { cookie: 'session=owner-a' } });
      const html = await response.text();
      const nav = html.slice(
        html.indexOf('aria-label="Workspace navigation"'),
        html.indexOf('</nav>'),
      );
      expect([...nav.matchAll(/href="#([a-z-]+)"/g)].map((match) => match[1])).toEqual([
        'extensions-title',
        'guided-choice',
        'clients-title',
        'usage-title',
        'usage-title', // the monthly usage card
        'account-title',
      ]);
      for (const label of ['Home', 'Add to AI app', 'Connected AI apps', 'Usage'])
        expect(nav).toContain(label);
      expect(nav).not.toContain('Overview');
      expect(nav).toContain('id="sign-out"');
      expect(nav).toContain('id="account-name"');
      expect(html).toMatch(/data-workspace-view="extensions-title"[^>]*id="start"/);
      expect(html).toContain('id="nav-connect-device"');
      expect(html).toContain('>Connect editor</a>');
      expect(html).toContain('href="#cloud-root"');
      expect(html).toContain('id="cloud-root" tabindex="-1"');
      const signedOut = await fetch(`${base}/cloud`);
      expect(await signedOut.text()).not.toContain('aria-label="Workspace navigation"');
    });
  });

  it('never wraps the sidebar unevenly and keeps account controls on small screens', () => {
    expect(CLOUD_CSS).not.toMatch(/\.workspace-nav\{[^}]*flex-wrap:wrap/);
    expect(CLOUD_CSS).not.toContain('.workspace-nav-footer{display:none}');
    expect(CLOUD_CSS).toContain('.nav-usage,.nav-security{display:none}');
  });

  function workspaceAt(hash: string, owner = false) {
    const elements = new Map<string, any>();
    const element = (id: string) => {
      if (!elements.has(id))
        elements.set(id, {
          dataset: {} as Record<string, string>,
          hidden: false,
          open: false,
          textContent: '',
          classList: { add() {}, remove() {} },
          addEventListener() {},
          setAttribute() {},
          removeAttribute() {},
          focus() {},
          scrollIntoView() {},
          replaceChildren() {},
        });
      return elements.get(id);
    };
    element('cloud-root').dataset.page = 'account';
    const views = [
      'extensions-title',
      'guided-choice',
      'clients-title',
      'usage-title',
      'account-title',
      ...(owner ? ['admin-title'] : []),
    ].map((id) => ({ hidden: false, getAttribute: () => id }));
    runInNewContext(CLOUD_JS, {
      document: {
        getElementById: element,
        querySelectorAll: (selector: string) => (selector === '[data-workspace-view]' ? views : []),
        createElement: () => element('created'),
        addEventListener() {},
        removeEventListener() {},
      },
      window: {
        location: { search: '', hash, origin: 'https://example.test' },
        history: { pushState() {} },
        addEventListener() {},
        removeEventListener() {},
      },
      fetch: () => new Promise(() => {}),
      setInterval: () => 1,
      clearInterval() {},
      navigator: {},
    });
    return {
      visible: views.filter((view) => !view.hidden).map((view) => view.getAttribute()),
      element,
    };
  }

  it('opens Home for the empty, legacy and unknown destinations', () => {
    for (const hash of ['', '#start', '#admin-title', '#pair-title'])
      expect(workspaceAt(hash).visible, hash).toEqual(['extensions-title']);
    expect(workspaceAt('#usage-title').visible).toEqual(['usage-title']);
    expect(workspaceAt('#pair-title').element('pairing-setup').open).toBe(true);
    expect(workspaceAt('#admin-title', true).visible).toEqual(['admin-title']);
  });
});

describe('Hosted account deletion UX', () => {
  it('exposes deletion only in the signed-in account view with explicit typed confirmation', async () => {
    await withPortal(async (base) => {
      const signed = await fetch(base + '/cloud', {
        headers: { cookie: 'session=owner-a' },
      });
      expect(signed.status).toBe(200);
      const html = await signed.text();
      expect(html).toContain('href="#account-title"');
      expect(html).toContain('data-workspace-view="account-title"');
      expect(html).toContain('id="account-delete-details"');
      expect(html).toContain('id="account-delete-confirm"');
      expect(html).toContain(
        'id="account-delete-submit" class="btn danger" type="button" disabled',
      );
      expect(html).toContain('DELETE MY CLOUD ACCOUNT');
      expect(html).toContain('past 10 minutes');
      expect(html).toContain('does not delete your local EasyEDA designs');
      expect(html).toContain('guide/privacy-and-support.html');
      expect(html).not.toContain('this pilot');
      expect(CLOUD_JS).toContain("'X-EasyEDA-Confirm-Delete':deletePhrase");
      expect(CLOUD_JS).toContain('confirmation.value.trim() !== deletePhrase');
      expect(CLOUD_JS).toContain("window.location.assign('/sign-in')");
      const signedOut = await fetch(base + '/cloud');
      expect(await signedOut.text()).not.toContain('id="account-delete-details"');
    });
  });
});

describe('Hosted Cloud sign-in errors', () => {
  it('explains a suspended account and never echoes the error parameter', async () => {
    await withPortal(async (base) => {
      const read = async (query: string) => {
        const response = await fetch(base + '/sign-in-error' + query);
        expect(response.status).toBe(200);
        return response.text();
      };
      expect(await read('?error=ACCOUNT_SUSPENDED')).toContain('This account is suspended.');
      const other = await read('?error=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
      expect(other).toContain('Sign-in could not be completed.');
      expect(other).not.toContain('<script>alert');
    });
  });
});

describe('Hosted Cloud readability', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((start) => {
      const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };

  it('keeps white button text at WCAG AA contrast', () => {
    for (const name of ['--primary', '--primary-hover']) {
      const value = [...CLOUD_CSS.matchAll(new RegExp(name + ':(#[0-9a-f]{6})', 'g'))].at(-1)![1]!;
      expect(1.05 / (luminance(value) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('has no text smaller than 12px and 24px header links', () => {
    const sizes = [...CLOUD_CSS.matchAll(/font-size:([0-9.]+)px/g)].map((match) =>
      Number(match[1]),
    );
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    expect(CLOUD_CSS).toMatch(/\.nav-link\{[^}]*min-height:24px/);
  });

  it('keeps one primary action on Editors and shows pairing first without an editor', async () => {
    expect(CLOUD_CSS).toContain('.workspace-grid[data-empty="true"] .pairing-panel{order:-1}');
    await withPortal(async (base) => {
      const response = await fetch(base + '/cloud', { headers: { cookie: 'session=owner-a' } });
      expect(await response.text()).toContain(
        '<a class="btn secondary small" id="nav-connect-device" href="#pair-title">',
      );
    });
  });
});

describe('Hosted Cloud browser icon', () => {
  it('uses the project cloud logo as an inline icon, so the ingress needs no new path', async () => {
    await withPortal(async (base) => {
      const html = await (await fetch(base + '/sign-in')).text();
      const href =
        /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,([^"]+)">/.exec(
          html,
        )?.[1];
      expect(href).toBeDefined();
      const icon = decodeURIComponent(href!);
      const logo = readFileSync('docs/public/logo.svg', 'utf8');
      const drawing = (svg: string) => [...svg.matchAll(/ d="([^"]+)"/g)].map((match) => match[1]);
      expect(drawing(icon)).toEqual(drawing(logo));
    });
  });

  it('shows the same logo as the brand mark in the header and sidebar', async () => {
    await withPortal(async (base) => {
      const html = await (await fetch(base + '/sign-in')).text();
      const favicon = /<link rel="icon" type="image\/svg\+xml" href="([^"]+)">/.exec(html)?.[1];
      const mark = /<span class="mark" aria-hidden="true"><img src="([^"]+)" alt=""/.exec(
        html,
      )?.[1];
      expect(mark).toBeDefined();
      expect(mark).toBe(favicon);
    });
  });
});

describe('Hosted account deletion freshness', () => {
  it('tells the page whether this session may delete the account now', async () => {
    await withPortal(async (base) => {
      const me = async (cookie: string) =>
        (await fetch(base + '/cloud/api/me', { headers: { cookie } })).json();
      expect(await me('session=owner-a')).toMatchObject({ canDeleteNow: true });
      expect(await me('session=owner-b')).toMatchObject({ canDeleteNow: false });
      const html = await (
        await fetch(base + '/cloud', { headers: { cookie: 'session=owner-a' } })
      ).text();
      expect(html).not.toContain('<details class="account-danger"');
      expect(html).toContain('id="account-delete-form"');
      expect(html).toMatch(/id="account-reauth-panel"[^>]*hidden/);
      expect(html).toContain('id="account-reauth"');
    });
  });
});

describe('Hosted Cloud browser recovery', () => {
  async function runWorkspace(
    fetcher: (
      url: string,
      options?: { method?: string; body?: string; headers?: Record<string, string> },
    ) => Promise<{
      ok: boolean;
      status: number;
      json(): Promise<unknown>;
    }>,
  ) {
    const redirects: string[] = [];
    const clipboardWrites: string[] = [];
    const elements = new Map<string, any>();
    const intervals = new Map<number, { delay: number; callback: () => void }>();
    const windowListeners = new Map<string, (event?: { persisted: boolean }) => void>();
    let reloads = 0;
    const documentListeners = new Map<string, () => void>();
    let nextTimerId = 0;
    let clock = Date.now();
    class WorkspaceDate extends Date {
      static override now() {
        return clock;
      }
    }
    const documentState = { hidden: false };
    function fakeElement() {
      return {
        textContent: '',
        className: '',
        dataset: {} as Record<string, string>,
        children: [] as any[],
        focused: false,
        scrolled: false,
        focus() {
          this.focused = true;
        },
        scrollIntoView() {
          this.scrolled = true;
        },
        classList: { add() {}, remove() {} },
        attributes: {} as Record<string, string>,
        setAttribute(this: { attributes: Record<string, string> }, name: string, value: string) {
          this.attributes[name] = value;
        },
        replaceChildren(this: { children: any[] }, ...nodes: any[]) {
          this.children = nodes;
        },
        appendChild(this: { children: any[] }, node: any) {
          this.children.push(node);
        },
        listeners: new Map<string, () => Promise<void> | void>(),
        addEventListener(
          this: { listeners: Map<string, () => Promise<void> | void> },
          event: string,
          callback: () => Promise<void> | void,
        ) {
          this.listeners.set(event, callback);
        },
        async dispatch(
          this: { listeners: Map<string, () => Promise<void> | void> },
          event: string,
        ) {
          await this.listeners.get(event)?.();
        },
      };
    }
    const root = fakeElement();
    root.dataset.page = 'account';
    elements.set('cloud-root', root);
    elements.set('notice', fakeElement());
    elements.set('clients', fakeElement());
    elements.set('extensions', fakeElement());
    elements.set('account-name', fakeElement());
    elements.set('pairing-hint', fakeElement());
    elements.set('pairing-code', fakeElement());
    runInNewContext(CLOUD_JS, {
      Date: WorkspaceDate,
      document: {
        get hidden() {
          return documentState.hidden;
        },
        getElementById: (id: string) => {
          if (!elements.has(id)) elements.set(id, fakeElement());
          return elements.get(id);
        },
        createElement: () => fakeElement(),
        addEventListener: (name: string, callback: () => void) => {
          documentListeners.set(name, callback);
        },
        removeEventListener: (name: string) => {
          documentListeners.delete(name);
        },
      },
      window: {
        location: {
          search: '',
          origin: 'https://easyeda-mcp-pro.oaslananka.dev',
          assign: (url: string) => redirects.push(url),
          reload: () => {
            reloads += 1;
          },
        },
        btoa: (value: string) => Buffer.from(value, 'utf8').toString('base64'),
        addEventListener: (name: string, callback: (event?: { persisted: boolean }) => void) => {
          windowListeners.set(name, callback);
        },
        removeEventListener: (name: string) => {
          windowListeners.delete(name);
        },
      },
      setInterval: (callback: () => void, delay: number) => {
        const timer = ++nextTimerId;
        intervals.set(timer, { callback, delay });
        return timer;
      },
      clearInterval: (timer: number) => {
        intervals.delete(timer);
      },
      fetch: fetcher,
      navigator: {
        clipboard: {
          writeText: async (value: string) => {
            clipboardWrites.push(value);
          },
        },
      },
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    return {
      redirects,
      clipboardWrites,
      notice: elements.get('notice') as { textContent: string },
      elements,
      async tickPairing(ms = 5000) {
        clock += ms;
        for (const timer of [...intervals.values()].filter((t) => t.delay === 1000))
          timer.callback();
        await new Promise<void>((resolve) => setImmediate(resolve));
      },
      activePairingTimers() {
        return [...intervals.values()].filter((t) => t.delay === 1000).length;
      },
      async tickUsage() {
        const tasks = [...intervals.values()].filter((timer) => timer.delay === 30000);
        for (const timer of tasks) timer.callback();
        await new Promise<void>((resolve) => setImmediate(resolve));
      },
      setHidden(hidden: boolean) {
        documentState.hidden = hidden;
      },
      async visibilityChange() {
        documentListeners.get('visibilitychange')?.();
        await new Promise<void>((resolve) => setImmediate(resolve));
      },
      async focus() {
        windowListeners.get('focus')?.();
        await new Promise<void>((resolve) => setImmediate(resolve));
      },
      leave(persisted = false) {
        windowListeners.get('pagehide')?.({ persisted });
      },
      restore(persisted: boolean) {
        windowListeners.get('pageshow')?.({ persisted });
      },
      reloadCount() {
        return reloads;
      },
      activeUsageTimers() {
        return [...intervals.values()].filter((t) => t.delay === 30000).length;
      },
    };
  }

  function accountFetcher(canDeleteNow: boolean, posted: string[]) {
    return async (url: string) => {
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      if (url === '/cloud/api/me') return ok({ user: { name: 'Owner' }, canDeleteNow });
      if (url === '/cloud/api/extensions') return ok({ sessions: [], selection: null });
      if (url === '/cloud/api/clients') return ok({ clients: [] });
      if (url === '/cloud/api/usage') return ok({ total: 0, monthly: { total: 0 } });
      posted.push(url);
      if (url === '/api/auth/delete-user')
        return { ok: false, status: 403, json: async () => ({ message: 'Sign in again.' }) };
      return ok({ success: true });
    };
  }

  it('offers a fresh sign-in instead of the delete form for an old session', async () => {
    const posted: string[] = [];
    const result = await runWorkspace(accountFetcher(false, posted));
    expect(result.elements.get('account-reauth-panel').hidden).toBe(false);
    expect(result.elements.get('account-delete-form').hidden).toBe(true);
    await result.elements.get('account-reauth').dispatch('click');
    expect(posted).toContain('/api/auth/sign-out');
    expect(result.redirects).toEqual(['/sign-in']);
  });

  it('switches to the fresh sign-in offer when the server refuses a deletion', async () => {
    const result = await runWorkspace(accountFetcher(true, []));
    expect(result.elements.get('account-reauth-panel').hidden).toBe(true);
    const confirm = result.elements.get('account-delete-confirm');
    confirm.value = 'DELETE MY CLOUD ACCOUNT';
    await confirm.dispatch('input');
    await result.elements.get('account-delete-submit').dispatch('click');
    expect(result.elements.get('account-reauth-panel').hidden).toBe(false);
    expect(result.redirects).toEqual([]);
  });

  it('only submits account deletion after typed confirmation and a real API success', async () => {
    const requests: Array<{
      url: string;
      options?: { method?: string; headers?: Record<string, string>; body?: string };
    }> = [];
    const result = await runWorkspace(async (url, options) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      if (url === '/cloud/api/usage')
        return { ok: true, status: 200, json: async () => ({ total: 0, monthly: { total: 0 } }) };
      if (url === '/api/auth/delete-user') {
        requests.push({ url, options });
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      }
      throw new Error('Unexpected Cloud request: ' + url);
    });
    const confirm = result.elements.get('account-delete-confirm');
    const button = result.elements.get('account-delete-submit');
    confirm.value = 'DELETE';
    await confirm.dispatch('input');
    expect(button.disabled).toBe(true);
    await button.dispatch('click');
    expect(requests).toHaveLength(0);
    confirm.value = 'DELETE MY CLOUD ACCOUNT';
    await confirm.dispatch('input');
    expect(button.disabled).toBe(false);
    await button.dispatch('click');
    expect(requests).toMatchObject([
      {
        url: '/api/auth/delete-user',
        options: {
          method: 'POST',
          body: '{}',
          headers: { 'X-EasyEDA-Confirm-Delete': 'DELETE MY CLOUD ACCOUNT' },
        },
      },
    ]);
    expect(result.redirects).toEqual(['/sign-in']);
    expect(result.elements.get('account-delete-status').textContent).toContain(
      'Cloud account access removed',
    );
  });

  it('does not redirect when account deletion is rejected', async () => {
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      if (url === '/cloud/api/usage')
        return { ok: true, status: 200, json: async () => ({ total: 0, monthly: { total: 0 } }) };
      if (url === '/api/auth/delete-user')
        return { ok: false, status: 403, json: async () => ({ message: 'Sign in again.' }) };
      throw new Error('Unexpected Cloud request: ' + url);
    });
    const confirm = result.elements.get('account-delete-confirm');
    const button = result.elements.get('account-delete-submit');
    confirm.value = 'DELETE MY CLOUD ACCOUNT';
    await confirm.dispatch('input');
    await button.dispatch('click');
    expect(result.redirects).toEqual([]);
    expect(button.disabled).toBe(false);
    expect(result.notice.textContent).toBe('Sign in again.');
  });

  it('rechecks device focus when returning to Cloud without waiting for polling or manual Refresh', async () => {
    let documentId = 'pcb-a';
    let selectedDocumentId = documentId;
    let deviceRequests = 0;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions') {
        deviceRequests += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              {
                sessionId: 'device',
                connected: true,
                extensionVersion: '1.17.0',
                mode: 'hosted',
                activeProject: { projectId: 'qa-project', documentId, documentType: 'pcb' },
              },
            ],
            selection: {
              sessionId: 'device',
              projectId: 'qa-project',
              documentId: selectedDocumentId,
            },
          }),
        };
      }
      if (url === '/cloud/api/clients')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'client-1', name: 'ChatGPT', scopes: ['easyeda.read'] }],
          }),
        };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw new Error('Unexpected Cloud request: ' + url);
    });
    const copy = result.elements.get('copy-first-question');
    expect(deviceRequests).toBe(1);
    expect(copy.disabled).toBe(false);
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');

    // The editor moves to another PCB while this Cloud tab is hidden.
    result.setHidden(true);
    documentId = 'pcb-b';
    await result.visibilityChange();
    await result.focus();
    expect(deviceRequests).toBe(1);
    expect(copy.disabled).toBe(false); // No background polling, status is only rechecked on return.

    result.setHidden(false);
    await result.visibilityChange();
    expect(deviceRequests).toBe(2);
    expect(copy.disabled).toBe(true);
    expect(result.elements.get('guided-kicker').textContent).toBe('EASYEDA CONNECTED');

    // Owner selects the newly focused design in the existing connected device.
    selectedDocumentId = documentId;
    await result.focus();
    expect(deviceRequests).toBe(3);
    expect(copy.disabled).toBe(false);
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');

    result.leave();
    documentId = 'pcb-c';
    await result.focus();
    await result.visibilityChange();
    expect(deviceRequests).toBe(3);
  });

  it('discards cached workspace readiness and reloads on a persisted history return', async () => {
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              {
                sessionId: 'device',
                connected: true,
                mode: 'hosted',
                extensionVersion: '1.17.0',
                activeProject: {
                  projectId: 'qa-project',
                  documentId: 'pcb-a',
                  documentType: 'pcb',
                },
              },
            ],
            selection: { sessionId: 'device', projectId: 'qa-project', documentId: 'pcb-a' },
          }),
        };
      if (url === '/cloud/api/clients')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'client-1', name: 'ChatGPT', scopes: ['easyeda.read'] }],
          }),
        };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total: 0,
            succeeded: 0,
            failed: 0,
            lastCallAt: null,
          }),
        };
      throw new Error('Unexpected Cloud request: ' + url);
    });
    const copy = result.elements.get('copy-first-question');
    expect(copy.disabled).toBe(false);
    result.restore(false);
    expect(result.reloadCount()).toBe(0);
    result.leave(true);
    result.restore(true);
    expect(copy.disabled).toBe(true);
    expect(result.reloadCount()).toBe(1);
  });

  it('ignores older device results that finish after a newer project selection or failed check', async () => {
    let deviceRequests = 0;
    let releaseOld: ((value: any) => void) | undefined;
    const online = (selectionDocumentId: string | null) => ({
      sessions: [
        {
          sessionId: 'device',
          connected: true,
          extensionVersion: '1.17.0',
          mode: 'hosted',
          activeProject: { projectId: 'qa-project', documentId: 'pcb-b', documentType: 'pcb' },
        },
      ],
      selection:
        selectionDocumentId === null
          ? null
          : { sessionId: 'device', projectId: 'qa-project', documentId: selectionDocumentId },
    });
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions') {
        deviceRequests += 1;
        if (deviceRequests === 2) {
          return await new Promise((resolve) => {
            releaseOld = resolve;
          });
        }
        return {
          ok: true,
          status: 200,
          json: async () => online(deviceRequests === 1 ? 'pcb-b' : null),
        };
      }
      if (url === '/cloud/api/clients')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'client-1', name: 'ChatGPT', scopes: ['easyeda.read'] }],
          }),
        };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw new Error('Unexpected Cloud request: ' + url);
    });
    const copy = result.elements.get('copy-first-question');
    expect(copy.disabled).toBe(false);
    await result.focus(); // The stale request stays in flight.
    expect(deviceRequests).toBe(2);
    expect(copy.disabled).toBe(true); // Never advertise readiness during re-verification.
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(deviceRequests).toBe(3);
    expect(copy.disabled).toBe(true);
    expect(result.elements.get('guided-kicker').textContent).toBe('EASYEDA CONNECTED');
    releaseOld?.({ ok: true, status: 200, json: async () => online('pcb-b') });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(copy.disabled).toBe(true);
    expect(result.elements.get('guided-kicker').textContent).toBe('EASYEDA CONNECTED');
  });

  it('does not let an older failed device request invalidate a newly verified selected design', async () => {
    let requests = 0;
    let failOld: ((reason: Error) => void) | undefined;
    const connected = {
      sessions: [
        {
          sessionId: 'device',
          connected: true,
          mode: 'hosted',
          extensionVersion: '1.17.0',
          activeProject: { projectId: 'qa', documentId: 'pcb-a', documentType: 'pcb' },
        },
      ],
      selection: { sessionId: 'device', projectId: 'qa', documentId: 'pcb-a' },
    };
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions') {
        requests += 1;
        if (requests === 2)
          return await new Promise((_resolve, reject) => {
            failOld = reject;
          });
        return { ok: true, status: 200, json: async () => connected };
      }
      if (url === '/cloud/api/clients')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'chatgpt', name: 'ChatGPT', scopes: ['easyeda.read'] }],
          }),
        };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw new Error('Unexpected request ' + url);
    });
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    await result.focus();
    expect(requests).toBe(2);
    expect(result.elements.get('copy-first-question').disabled).toBe(true);
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(requests).toBe(3);
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    failOld?.(new Error('Old HTTP 503'));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    expect(result.elements.get('guided-device-status').textContent).toBe(
      'Connected · design chosen',
    );
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');
  });

  it('shows and copies a read-only first question for the currently verified PCB or schematic, never the previous design', async () => {
    let documentType = 'pcb';
    let documentId = 'pcb-doc';
    let selection: { sessionId: string; projectId: string; documentId: string } | null = {
      sessionId: 'owner-session',
      projectId: 'owner-project',
      documentId,
    };
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              {
                sessionId: 'owner-session',
                connected: true,
                mode: 'hosted',
                extensionVersion: '1.17.0',
                activeProject: { projectId: 'owner-project', documentId, documentType },
              },
            ],
            selection,
          }),
        };
      if (url === '/cloud/api/clients')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'chatgpt', name: 'ChatGPT', scopes: ['easyeda.read'] }],
          }),
        };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total: 0,
            succeeded: 0,
            failed: 0,
            lastCallAt: null,
          }),
        };
      throw Error('Unexpected Cloud endpoint ' + url);
    });
    const prompt = () => result.elements.get('guided-first-question-text').textContent as string;
    const copy = result.elements.get('copy-first-question');

    expect(result.elements.get('guided-kicker').textContent).toBe('READY');
    expect(copy.disabled).toBe(false);
    expect(prompt()).toContain('Check the PCB');
    expect(prompt()).toContain('Do not change anything');
    expect(prompt()).not.toContain('schematic');
    await copy.dispatch('click');
    expect(result.clipboardWrites).toEqual([prompt()]);

    // Moving editor focus invalidates the prior document selection: neither a
    // PCB-specific prompt nor the copy action may carry over to the new page.
    documentType = 'schematic';
    documentId = 'schematic-doc';
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(copy.disabled).toBe(true);
    expect(prompt()).not.toContain('PCB');
    expect(prompt()).toContain('Check the design');
    await copy.dispatch('click');
    expect(result.clipboardWrites).toHaveLength(1);

    selection = { sessionId: 'owner-session', projectId: 'owner-project', documentId };
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(copy.disabled).toBe(false);
    expect(prompt()).toContain('Check the schematic');
    await copy.dispatch('click');
    expect(result.clipboardWrites).toEqual([expect.stringContaining('Check the PCB'), prompt()]);

    // A future/native document type must never be silently called schematic.
    documentType = 'panel';
    documentId = 'panel-doc';
    selection = { sessionId: 'owner-session', projectId: 'owner-project', documentId };
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(prompt()).toContain('Check the design');
    expect(prompt()).not.toContain('schematic');
    expect(prompt()).not.toContain('PCB');
    await copy.dispatch('click');
    expect(result.clipboardWrites.at(-1)).toBe(prompt());
  });

  it('does not display stale Read permission after a failed authorization refresh', async () => {
    let authorizationUnavailable = false;
    const response = async (url: string) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              {
                sessionId: 'device',
                connected: true,
                extensionVersion: '1.17.0',
                mode: 'hosted',
                activeProject: { projectId: 'pcb-1', documentId: 'board-1', documentType: 'pcb' },
              },
            ],
            selection: { sessionId: 'device', projectId: 'pcb-1', documentId: 'board-1' },
          }),
        };
      if (url === '/cloud/api/clients') {
        if (authorizationUnavailable)
          return { ok: false, status: 503, json: async () => ({ message: 'Service unavailable' }) };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'client-1', name: 'ChatGPT', scopes: ['easyeda.read'] }],
          }),
        };
      }
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total: 0,
            succeeded: 0,
            failed: 0,
            lastCallAt: null,
          }),
        };
      throw Error('Unexpected request ' + url);
    };
    const result = await runWorkspace(response);
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');
    expect(result.elements.get('copy-first-question').disabled).toBe(false);

    authorizationUnavailable = true;
    await result.elements.get('refresh-clients').dispatch('click');
    expect(result.elements.get('guided-access-status').textContent).toBe(
      'Could not check · try again',
    );
    expect(result.elements.get('copy-first-question').disabled).toBe(true);
    expect(result.elements.get('progress-ask').dataset.state).toBe('waiting');
    expect(result.elements.get('guided-kicker').textContent).not.toBe('READY');

    const primary = result.elements.get('guided-primary-action');
    expect(primary.textContent).toBe('Try again');
    // Failed retry must remain actionable and must not advertise readiness.
    await primary.dispatch('click');
    expect(primary.textContent).toBe('Try again');
    expect(primary.disabled).toBe(false);
    expect(result.elements.get('copy-first-question').disabled).toBe(true);
    authorizationUnavailable = false;
    await primary.dispatch('click');
    expect(primary.textContent).toBe('Copy first question');
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');
  });

  it('does not imply a selected design stays ready after device refresh fails', async () => {
    let deviceUnavailable = false;
    const response = async (url: string) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions') {
        if (deviceUnavailable)
          return { ok: false, status: 503, json: async () => ({ message: 'Service unavailable' }) };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              {
                sessionId: 'device',
                connected: true,
                extensionVersion: '1.17.0',
                mode: 'hosted',
                activeProject: { projectId: 'pcb-1', documentId: 'board-1', documentType: 'pcb' },
              },
            ],
            selection: { sessionId: 'device', projectId: 'pcb-1', documentId: 'board-1' },
          }),
        };
      }
      if (url === '/cloud/api/clients')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'client-1', name: 'ChatGPT', scopes: ['easyeda.read'] }],
          }),
        };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total: 0,
            succeeded: 0,
            failed: 0,
            lastCallAt: null,
          }),
        };
      throw Error('Unexpected request ' + url);
    };
    const result = await runWorkspace(response);
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');
    expect(result.elements.get('copy-first-question').disabled).toBe(false);

    deviceUnavailable = true;
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(result.elements.get('guided-device-status').textContent).toBe(
      'Could not check · try again',
    );
    expect(result.elements.get('copy-first-question').disabled).toBe(true);
    expect(result.elements.get('progress-ask').dataset.state).toBe('waiting');
    expect(result.elements.get('guided-kicker').textContent).not.toBe('READY');

    const primary = result.elements.get('guided-primary-action');
    expect(primary.textContent).toBe('Try again');
    // Failed retry must remain actionable and must not advertise readiness.
    await primary.dispatch('click');
    expect(primary.textContent).toBe('Try again');
    expect(primary.disabled).toBe(false);
    expect(result.elements.get('copy-first-question').disabled).toBe(true);
    deviceUnavailable = false;
    await primary.dispatch('click');
    expect(primary.textContent).toBe('Copy first question');
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');
  });

  it('guides new users from editor connection through design selection and a read-only first question', async () => {
    let sessions: any[] = [];
    let selection: any = null;
    let clients: any[] = [];
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'QA owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions, selection }) };
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients }) };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw Error('Unexpected request ' + url);
    });
    expect(result.elements.get('guided-device-status').textContent).toBe('Not connected');
    expect(result.elements.get('guided-title').textContent).toBe('Connect your EasyEDA');
    expect(result.elements.get('guided-kicker').textContent).toBe('WELCOME');
    expect(result.elements.get('pairing-setup').open).toBe(true);
    expect(result.elements.get('progress-design')?.dataset.state).toBe('waiting');
    const expectCurrentStep = (current: string) => {
      for (const step of ['device', 'design', 'access', 'ask']) {
        expect(result.elements.get('progress-' + step).attributes['aria-current']).toBe(
          step === current ? 'step' : 'false',
        );
      }
    };
    expectCurrentStep('device');
    const primary = result.elements.get('guided-primary-action');
    expect(primary.textContent).toBe('Connect EasyEDA');
    expect(primary.disabled).toBe(false);
    result.elements.get('pairing-setup').open = false;
    await primary.dispatch('click');
    expect(result.elements.get('pairing-setup').open).toBe(true);
    expect(result.elements.get('pairing-setup-summary').focused).toBe(true);

    expect(result.elements.get('guided-connect-link').textContent).toBe('Connect EasyEDA ↓');
    expect(result.elements.get('guided-access-status').textContent).toBe('None yet');
    expect(result.elements.get('progress-device').dataset.state).toBe('current');
    expect(result.elements.get('copy-first-question').disabled).toBe(true);

    sessions = [
      {
        sessionId: 'qa-session',
        connected: true,
        extensionVersion: '1.16.1',
        mode: 'hosted',
        activeProject: { projectId: 'qa', documentId: 'P1', documentType: 'schematic' },
      },
    ];
    // A connected device with no explicit native selection must still ask
    // for a design; do not imply that the MCP connection is ready.
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(result.elements.get('guided-title').textContent).toBe('Choose your design');
    expect(result.elements.get('guided-kicker').textContent).toBe('EASYEDA CONNECTED');
    expect(result.elements.get('guided-connect-link').textContent).toBe('Choose a design ↓');
    expect(primary.textContent).toBe('Choose your design');
    expect(result.elements.get('progress-device').dataset.state).toBe('done');
    expect(result.elements.get('progress-design').dataset.state).toBe('current');
    expectCurrentStep('design');
    await primary.dispatch('click');
    expect(result.elements.get('extensions-title').focused).toBe(true);
    expect(result.elements.get('copy-first-question').disabled).toBe(true);

    selection = { sessionId: 'qa-session', projectId: 'qa', documentId: 'P1' };
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(result.elements.get('guided-title').textContent).toBe('Add your AI app');
    expect(result.elements.get('guided-kicker').textContent).toBe('ALMOST DONE');
    expect(primary.textContent).toBe('Add your AI app');
    await primary.dispatch('click');
    expect(result.elements.get('connections-title').focused).toBe(true);
    expect(result.elements.get('guided-connect-link').textContent).toBe('Show my design ↓');
    expect(result.elements.get('guided-device-status').textContent).toBe(
      'Connected · design chosen',
    );
    expect(result.elements.get('progress-device').dataset.state).toBe('done');
    expect(result.elements.get('progress-access').dataset.state).toBe('current');
    expectCurrentStep('access');
    expect(result.elements.get('copy-first-question').disabled).toBe(true);

    await result.elements.get('client-cursor').dispatch('click');
    const cursorLink = result.elements.get('open-client').href as string;
    expect(cursorLink).toContain('cursor://anysphere.cursor-deeplink/mcp/install?');
    const cursorConfig = new URLSearchParams(cursorLink.split('?')[1]).get('config') || '';
    expect(JSON.parse(Buffer.from(cursorConfig, 'base64').toString())).toEqual({
      url: 'https://easyeda-mcp-pro.oaslananka.dev/mcp',
    });
    expect(result.elements.get('client-cursor').attributes['aria-pressed']).toBe('true');
    await result.elements.get('client-codex').dispatch('click');
    expect(result.elements.get('client-config').textContent).toBe(
      'codex mcp add easyeda-mcp-pro --url https://easyeda-mcp-pro.oaslananka.dev/mcp',
    );

    await result.elements.get('client-antigravity').dispatch('click');
    expect(result.elements.get('client-config').textContent).toBe(
      'agy mcp add --type http easyeda-mcp-pro https://easyeda-mcp-pro.oaslananka.dev/mcp',
    );
    expect(result.elements.get('copy-client-config').textContent).toBe('Copy command');

    // The Gemini app signs in as "Google"; that name must count as Gemini.
    await result.elements.get('client-gemini').dispatch('click');
    expect(result.elements.get('client-instructions-title').textContent).toBe('Add to Gemini');
    expect(result.elements.get('open-client').href).toBe(
      'https://gemini.google.com/customize/connectors?mcp_url=https%3A%2F%2Feasyeda-mcp-pro.oaslananka.dev%2Fmcp',
    );
    clients = [{ id: 'gemini-client', name: 'Google', scopes: ['easyeda.read'] }];
    await result.elements.get('refresh-clients').dispatch('click');
    expect(result.elements.get('guided-title').textContent).toBe('Ask about your design');
    expect(result.elements.get('guided-hint').textContent).toContain(
      'An app named Google is connected.',
    );

    clients = [{ id: 'qa-client', name: 'MCP Inspector', scopes: ['easyeda.read'] }];
    await result.elements.get('refresh-clients').dispatch('click');
    expect(result.elements.get('progress-access').dataset.state).toBe('current');
    expect(result.elements.get('progress-ask').dataset.state).toBe('waiting');
    expect(result.elements.get('guided-access-status').textContent).toContain('MCP Inspector');
    expect(result.elements.get('copy-first-question').disabled).toBe(true);
    await result.elements.get('client-other').dispatch('click');
    expect(result.elements.get('guided-title').textContent).toBe('Ask about your design');
    expect(result.elements.get('guided-kicker').textContent).toBe('READY');
    expect(result.elements.get('guided-connect-link').textContent).toBe('Show my design ↓');
    expect(result.elements.get('pairing-setup').open).toBe(false);
    // Returning owners can directly open setup without disturbing selection or permission.
    await result.elements.get('nav-ai-connections')?.dispatch('click');
    expect(result.elements.get('connections-title').focused).toBe(true);
    await result.elements.get('nav-connect-device').dispatch('click');
    expect(result.elements.get('pairing-setup').open).toBe(true);
    expect(result.elements.get('pairing-setup-summary').focused).toBe(true);
    expect(primary.textContent).toBe('Copy first question');
    await primary.dispatch('click');
    expect(result.clipboardWrites.at(-1)).toContain('schematic');
    await result.elements.get('refresh-clients').dispatch('click');
    expect(result.elements.get('progress-access').dataset.state).toBe('done');
    expect(result.elements.get('progress-ask').dataset.state).toBe('current');
    expectCurrentStep('ask');
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    clients = [];
    await result.elements.get('refresh-clients').dispatch('click');
    expect(result.elements.get('guided-title').textContent).toBe('Add your AI app');
    expect(result.elements.get('guided-kicker').textContent).toBe('ALMOST DONE');
    expect(result.elements.get('copy-first-question').disabled).toBe(true);

    // Returning owners who are temporarily offline need reconnect guidance,
    // not an incorrect "first connection" or "selected" confirmation.
    sessions = [{ ...sessions[0], connected: false, rememberedDevice: true }];
    selection = null;
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(result.elements.get('guided-title').textContent).toBe('Open EasyEDA');
    expect(result.elements.get('guided-kicker').textContent).toBe('RECONNECT');
    expect(result.elements.get('guided-connect-link').textContent).toBe('Show my editors ↓');
    expect(primary.textContent).toBe('Show my editors');
    expectCurrentStep('device');
    await primary.dispatch('click');
    expect(result.elements.get('extensions-title').scrolled).toBe(true);
    expect(result.elements.get('copy-first-question').disabled).toBe(true);

    // An editor connected for one session cannot return without a new code.
    sessions = [{ ...sessions[0], rememberedDevice: false }];
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(result.elements.get('guided-title').textContent).toBe('Connect EasyEDA again');
    expect(result.elements.get('guided-hint').textContent).toContain('new code');
    expect(result.elements.get('guided-hint').textContent).toContain('Remember device');
    expect(result.elements.get('guided-device-status').textContent).toBe('Not connected');
    expect(primary.textContent).toBe('Connect EasyEDA');
    expect(result.elements.get('pairing-setup').open).toBe(true);
    expectCurrentStep('device');
  });

  it('lets a new account use the sample board and says it is not their design', async () => {
    let active = false;
    let clients: any[] = [];
    let sessions: any[] = [];
    const changes: any[] = [];
    const result = await runWorkspace(async (url, options) => {
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      if (url === '/cloud/api/me') return ok({ user: { name: 'QA owner' } });
      if (url === '/cloud/api/extensions')
        return ok({ sessions, selection: null, sampleBoard: { active } });
      if (url === '/cloud/api/clients') return ok({ clients });
      if (url === '/cloud/api/usage') return ok({ total: 0, succeeded: 0, failed: 0 });
      if (url === '/cloud/api/sample-board') {
        changes.push([options?.method, options?.body]);
        active = JSON.parse(options?.body ?? '').active;
        return ok({ sampleBoard: { active } });
      }
      throw Error('Unexpected request ' + url);
    });
    const text = (id: string) => result.elements.get(id).textContent;
    const box = result.elements.get('sample-board');
    const toggle = result.elements.get('sample-board-toggle');
    expect(box.hidden).toBe(false);
    expect(toggle.textContent).toBe('Use the sample board');
    expect(changes).toEqual([]);

    await toggle.dispatch('click');
    expect(changes).toEqual([['PUT', '{"active":true}']]);
    expect(text('guided-kicker')).toBe('SAMPLE BOARD');
    expect(text('guided-device-status')).toBe('Sample board · not your design');
    expect(text('sample-board-text')).toContain('not your own design');
    expect(text('guided-title')).toBe('Add your AI app');
    // Nothing of the owner's is connected, so those steps must not look finished.
    expect(result.elements.get('progress-device').dataset.state).toBe('waiting');
    expect(result.elements.get('progress-design').dataset.state).toBe('waiting');
    expect(result.elements.get('progress-access').dataset.state).toBe('current');
    expect(result.elements.get('pairing-setup').open).toBe(false);
    expect(result.elements.get('copy-first-question').disabled).toBe(true);

    clients = [{ id: 'qa-client', name: 'MCP Inspector', scopes: ['easyeda.read'] }];
    await result.elements.get('refresh-clients').dispatch('click');
    await result.elements.get('client-other').dispatch('click');
    expect(text('guided-title')).toBe('Ask about the sample board');
    await result.elements.get('guided-primary-action').dispatch('click');
    expect(result.clipboardWrites.at(-1)).toContain('Check this board before I order it');

    // Still visible with an own editor online, so the owner can always leave it.
    sessions = [{ sessionId: 's', connected: true, extensionVersion: '1.33.0', mode: 'hosted' }];
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(box.hidden).toBe(false);
    expect(toggle.textContent).toBe('Stop using the sample board');
    await toggle.dispatch('click');
    expect(changes.at(-1)).toEqual(['PUT', '{"active":false}']);
    expect(text('guided-title')).toBe('Choose your design');
    expect(box.hidden).toBe(true);
  });

  it('hides the sample board when this Cloud does not have one', async () => {
    const result = await runWorkspace(accountFetcher(true, []));
    expect(result.elements.get('sample-board').hidden).toBe(true);
  });

  it('does not offer to follow a Custom Cloud (self-hosted relay) editor', async () => {
    const device = {
      sessionId: 'sess_custom',
      connected: true,
      extensionVersion: '1.33.0',
      mode: 'self_hosted',
      activeProject: {
        projectId: 'project-one',
        documentId: 'page-one',
        projectName: 'ESP32 sensor',
        documentType: 'schematic',
      },
    };
    let selection: unknown = null;
    const requests: unknown[] = [];
    const result = await runWorkspace(async (url, options) => {
      const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
      if (url === '/cloud/api/me') return ok({ user: { name: 'Fixture owner' } });
      if (url === '/cloud/api/extensions') return ok({ sessions: [device], selection });
      if (url === '/cloud/api/clients') return ok({ clients: [] });
      if (url === '/cloud/api/usage')
        return ok({ total: 0, succeeded: 0, failed: 0, lastCallAt: null });
      if (url === '/cloud/api/selection' && options?.method === 'PUT') {
        const intent = JSON.parse(options.body ?? '{}');
        requests.push(intent);
        selection = intent;
        return ok({ selection });
      }
      throw new Error('Unexpected request ' + url);
    });
    const primary = result.elements.get('guided-primary-action');
    expect(primary.textContent).toBe('Use my schematic · ESP32 sensor');
    await primary.dispatch('click');
    expect(requests).toEqual([
      { sessionId: 'sess_custom', projectId: 'project-one', documentId: 'page-one' },
    ]);
    const card = result.elements.get('extensions');
    expect(
      JSON.stringify(card, (key, value) => (key === 'parent' ? undefined : value)),
    ).not.toMatch(/Follow(ing)? active/);
  });

  it('selects a single named focused design from the primary action only after an explicit click', async () => {
    const device = {
      sessionId: 'sess_one',
      connected: true,
      extensionVersion: '1.24.6',
      mode: 'hosted',
      activeProject: {
        projectId: 'project-one',
        documentId: 'page-one',
        projectName: 'ESP32 sensor',
        documentType: 'schematic',
      },
    };
    let sessions = [device, { ...device, sessionId: 'sess_two' }];
    let selection: unknown = null;
    const requests: unknown[] = [];
    let finish!: () => void;
    const barrier = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const result = await runWorkspace(async (url, options) => {
      const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
      if (url === '/cloud/api/me') return ok({ user: { name: 'Fixture owner' } });
      if (url === '/cloud/api/extensions') return ok({ sessions, selection });
      if (url === '/cloud/api/clients') return ok({ clients: [] });
      if (url === '/cloud/api/usage')
        return ok({ total: 0, succeeded: 0, failed: 0, lastCallAt: null });
      if (url === '/cloud/api/selection' && options?.method === 'PUT') {
        const intent = JSON.parse(options.body ?? '{}');
        requests.push(intent);
        await barrier;
        selection = intent;
        return ok({ selection });
      }
      throw new Error('Unexpected request ' + url);
    });
    const primary = result.elements.get('guided-primary-action');
    expect(primary.textContent).toBe('Choose your design');
    await primary.dispatch('click');
    expect(requests).toEqual([]);
    sessions = [device];
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(primary.textContent).toBe('Use my schematic · ESP32 sensor');
    expect(requests).toEqual([]);
    const pending = primary.dispatch('click');
    await primary.dispatch('click');
    expect(requests).toEqual([
      {
        sessionId: 'sess_one',
        projectId: 'project-one',
        documentId: 'page-one',
        followActive: true,
      },
    ]);
    expect(primary.disabled).toBe(true);
    finish();
    await pending;
    expect(primary.textContent).toBe('Add your AI app');
    expect(primary.disabled).toBe(false);
    expect(result.elements.get('guided-device-status').textContent).toBe(
      'Connected · design chosen',
    );
  });

  it('does not tell a selected AI client it is ready when only another client has Read access', async () => {
    let consents = [{ id: 'jam', name: 'MCPJam', scopes: ['easyeda.read'] }];
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              {
                sessionId: 'sess_qa',
                connected: true,
                mode: 'hosted',
                extensionVersion: '1.16.1',
                activeProject: { projectId: 'qa', documentId: 'P1', documentType: 'schematic' },
              },
            ],
            selection: { sessionId: 'sess_qa', projectId: 'qa', documentId: 'P1' },
          }),
        };
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients: consents }) };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw Error('Unexpected request ' + url);
    });
    // Default ChatGPT must not inherit authorization from an unrelated MCPJam client.
    expect(result.elements.get('guided-hint').textContent).toContain('ChatGPT');
    expect(result.elements.get('guided-hint').textContent).toContain('not connected yet');
    expect(result.elements.get('guided-access-status').textContent).toContain('MCPJam');
    expect(result.elements.get('progress-ask').dataset.state).toBe('waiting');
    expect(result.elements.get('copy-first-question').disabled).toBe(true);

    // Choosing Other is an explicit escape hatch for custom-named clients.
    await result.elements.get('client-other').dispatch('click');
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    expect(result.elements.get('progress-ask').dataset.state).toBe('current');
    expect(result.elements.get('guided-hint').textContent).toContain('MCPJam is connected');

    // Switching to Cursor resets readiness until it has its own named consent.
    await result.elements.get('client-cursor').dispatch('click');
    expect(result.elements.get('guided-hint').textContent).toContain('Cursor');
    expect(result.elements.get('copy-first-question').disabled).toBe(true);
    consents = [
      { id: 'jam', name: 'MCPJam', scopes: ['easyeda.read'] },
      { id: 'cursor', name: 'Cursor', scopes: ['easyeda.read'] },
    ];
    await result.elements.get('refresh-clients').dispatch('click');
    expect(result.elements.get('copy-first-question').disabled).toBe(false);
    expect(result.elements.get('progress-ask').dataset.state).toBe('current');
    expect(result.elements.get('guided-hint').textContent).toContain('Cursor');
  });

  it('renders persistent owner call totals and refreshes them without reloading', async () => {
    let usage = { total: 4, succeeded: 3, failed: 1, lastCallAt: '2026-11-15T18:00:00Z' };
    let requests = 0;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me') {
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      }
      if (url === '/cloud/api/extensions') {
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      }
      if (url === '/cloud/api/clients') {
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      }
      if (url === '/cloud/api/usage') {
        requests += 1;
        return { ok: true, status: 200, json: async () => usage };
      }
      throw new Error('Unexpected test request');
    });
    expect(requests).toBe(1);
    expect(result.elements.get('usage-total').textContent).toBe('4');
    expect(result.elements.get('usage-success').textContent).toBe('3');
    expect(result.elements.get('usage-failed').textContent).toBe('1');

    usage = { total: 5, succeeded: 4, failed: 1, lastCallAt: '2026-11-15T18:05:00Z' };
    await result.elements.get('refresh-usage').dispatch('click');
    expect(requests).toBe(2);
    expect(result.elements.get('usage-total').textContent).toBe('5');
    expect(result.elements.get('usage-hint').textContent).toContain('Last request');
    expect(result.redirects).toEqual([]);
  });

  it('updates the owner counter in the foreground without polling hidden or departed pages', async () => {
    let count = 0;
    let total = 2;
    let slowNextUsage: Promise<void> | undefined;
    let resumeUsage: (() => void) | undefined;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me') {
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      }
      if (url === '/cloud/api/extensions') {
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      }
      if (url === '/cloud/api/clients') {
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      }
      if (url === '/cloud/api/usage') {
        count += 1;
        if (slowNextUsage) {
          const pause = slowNextUsage;
          slowNextUsage = undefined;
          await pause;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ total, succeeded: total, failed: 0, lastCallAt: null }),
        };
      }
      throw new Error('Unexpected test request');
    });
    expect(result.activeUsageTimers()).toBe(1);
    expect(count).toBe(1);
    total = 3;
    await result.tickUsage();
    expect(count).toBe(2);
    expect(result.elements.get('usage-total').textContent).toBe('3');

    result.setHidden(true);
    await result.tickUsage();
    expect(count).toBe(2);
    result.setHidden(false);
    total = 4;
    await result.tickUsage();
    expect(count).toBe(3);
    expect(result.elements.get('usage-total').textContent).toBe('4');

    slowNextUsage = new Promise<void>((resolve) => {
      resumeUsage = resolve;
    });
    total = 5;
    await result.tickUsage();
    expect(count).toBe(4);
    // A scheduled request in progress must not be duplicated by manual refresh.
    await result.elements.get('refresh-usage').dispatch('click');
    await result.tickUsage();
    expect(count).toBe(4);
    resumeUsage?.();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(result.elements.get('usage-total').textContent).toBe('5');

    result.leave();
    expect(result.activeUsageTimers()).toBe(0);
    total = 6;
    await result.tickUsage();
    expect(count).toBe(4);
  });

  it('refreshes live device state independently of a previously consumed code while the tab is visible', async () => {
    let online = true;
    let sessionId = 'sess_disposable';
    let deviceRequests = 0;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      if (url === '/cloud/api/extensions') {
        deviceRequests += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              {
                sessionId,
                connected: online,
                mode: 'hosted',
                extensionVersion: '1.15.6',
                activeProject: {
                  projectId: 'disposable-project',
                  documentId: 'pcb-1',
                  projectName: 'Disposable PCB',
                  documentType: 'pcb',
                },
              },
            ],
            selection: {
              sessionId: 'sess_disposable',
              projectId: 'disposable-project',
              documentId: 'pcb-1',
            },
          }),
        };
      }
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total: 0,
            succeeded: 0,
            failed: 0,
            lastCallAt: null,
          }),
        };
      throw new Error('Unexpected test request: ' + url);
    });
    const getStatus = () => result.elements.get('extensions').children[0].children[0].children[2];
    const pairing = result.elements.get('pairing-code');
    const hint = result.elements.get('pairing-hint');
    expect(deviceRequests).toBe(1);
    expect(getStatus().textContent).toBe('Connected');
    // Simulate a completed prior pairing whose success message remains on screen.
    pairing.textContent = 'Code used';
    hint.textContent = 'Check your editor connection before selecting a design.';
    online = false;
    await result.tickUsage();
    expect(deviceRequests).toBe(2);
    expect(getStatus().textContent).toBe('Not open');
    expect(getStatus().className).toContain('off');
    expect(pairing.textContent).toBe('Code used');
    expect(hint.textContent).toContain('Check your editor connection');
    expect(
      result.elements
        .get('extensions')
        .children[0].children.some((child) => child.textContent === 'Only this PCB is used'),
    ).toBe(false);

    result.setHidden(true);
    online = true;
    // A verified device resume uses a fresh relay session, not the old selection.
    sessionId = 'sess_disposable_reconnected';
    await result.tickUsage();
    expect(deviceRequests).toBe(2);
    expect(getStatus().textContent).toBe('Not open');
    result.setHidden(false);
    await result.tickUsage();
    expect(deviceRequests).toBe(3);
    expect(getStatus().textContent).toBe('Connected');
    expect(pairing.textContent).toBe('Code used');
    expect(hint.textContent).toContain('Check your editor connection');
    const card = result.elements.get('extensions').children[0];
    expect(card.children.some((child) => child.textContent === 'Use only this PCB')).toBe(true);
    expect(card.children.some((child) => child.textContent === 'Only this PCB is used')).toBe(
      false,
    );
  });

  it.each([true, false])(
    'keeps an unused pairing code across device renewal and unrelated pairing (initially connected=%s)',
    async (connected) => {
      const original = {
        deviceId: 'd1c89cc4-3054-4f42-b691-65744a4f8a3d',
        sessionId: 'old-session',
        connected,
        mode: 'hosted',
        extensionVersion: '1.24.6',
        activeProject: {
          projectId: 'design',
          documentId: 'page',
          projectName: 'Saved schematic',
          documentType: 'schematic',
        },
      };
      let sessions = [original];
      const requestId = '8be5d73b-c182-40f1-8ad5-9e8cc6f1b5c5';
      let pairingStatus = 'pending';
      const result = await runWorkspace(async (url) => {
        if (url === '/cloud/api/me')
          return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
        if (
          url === '/cloud/api/extensions' ||
          url === '/cloud/api/extensions?pairingRequestId=' + requestId
        )
          return {
            ok: true,
            status: 200,
            json: async () => ({ sessions, selection: null, pairingStatus }),
          };
        if (url === '/cloud/api/clients')
          return { ok: true, status: 200, json: async () => ({ clients: [] }) };
        if (url === '/cloud/api/usage')
          return {
            ok: true,
            status: 200,
            json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
          };
        if (url === '/cloud/api/pairing-code')
          return {
            ok: true,
            status: 200,
            json: async () => ({ code: 'EDA-1234ABCD', requestId, expiresInSeconds: 600 }),
          };
        throw new Error('Unexpected request: ' + url);
      });
      const code = result.elements.get('pairing-code');
      const copy = result.elements.get('copy-pairing');
      await result.elements.get('generate-pairing').dispatch('click');
      expect(code.textContent).toBe('EDA-1234ABCD');
      sessions = [{ ...original, sessionId: 'rotated-session', connected: true }];
      await result.tickPairing();
      expect(code.textContent).toBe('EDA-1234ABCD');
      expect(copy.hidden).toBe(false);
      expect(result.activePairingTimers()).toBe(1);
      await copy.dispatch('click');
      expect(result.clipboardWrites).toEqual(['EDA-1234ABCD']);
      expect(
        result.elements
          .get('extensions')
          .children[0].children.some((child) => child.textContent === 'Use only this schematic'),
      ).toBe(true);
      sessions = [
        ...sessions,
        {
          ...original,
          deviceId: 'c501e12a-ae8b-4d1a-9778-841eb83cf62e',
          sessionId: 'new-session',
          connected: true,
        },
      ];
      await result.tickPairing();
      // A different code was redeemed in another tab; this code is still valid.
      expect(code.textContent).toBe('EDA-1234ABCD');
      expect(copy.hidden).toBe(false);
      expect(result.activePairingTimers()).toBe(1);
      pairingStatus = 'used';
      await result.tickPairing();
      expect(code.textContent).toBe('Code used');
      expect(copy.hidden).toBe(true);
      expect(result.activePairingTimers()).toBe(0);
    },
  );

  it.each([false, true])(
    'shows offline devices with accurate reconnect guidance (remembered=%s)',
    async (rememberedDevice) => {
      const result = await runWorkspace(async (url) => {
        if (url === '/cloud/api/me')
          return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
        if (url === '/cloud/api/extensions') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              sessions: [
                {
                  sessionId: 'sess_expired',
                  connected: false,
                  rememberedDevice,
                  expiresAt: '2020-01-01T00:00:00.000Z',
                  mode: 'hosted',
                  extensionVersion: '1.16.0',
                  activeProject: {
                    projectId: 'private-project',
                    documentId: 'private-document',
                    projectName: 'Disposable PCB',
                    documentType: 'pcb',
                  },
                },
              ],
              selection: null,
            }),
          };
        }
        if (url === '/cloud/api/clients')
          return { ok: true, status: 200, json: async () => ({ clients: [] }) };
        if (url === '/cloud/api/usage')
          return {
            ok: true,
            status: 200,
            json: async () => ({
              total: 0,
              succeeded: 0,
              failed: 0,
              lastCallAt: null,
            }),
          };
        throw Error('Unexpected request: ' + url);
      });
      expect(result.elements.get('device-count').textContent).toBe('0 connected');
      // A single offline device remains directly accessible for easy revocation;
      // only two or more offline devices are grouped in Previous connections.
      const card = result.elements.get('extensions').children[0];
      expect(card.children[0].children[2].textContent).toBe(
        rememberedDevice ? 'Not open' : 'Session expired',
      );
      expect(
        card.children[0].children.some(
          (child: { className: string }) => child.className === 'connection-reference',
        ),
      ).toBe(false);
      if (!rememberedDevice) {
        expect(card.children[0].children[3].textContent).toContain(
          'Connect it again with a new code',
        );
      } else {
        expect(
          card.children[0].children
            .map((child: { textContent: string }) => child.textContent)
            .join(' '),
        ).not.toContain('Session expired');
      }
      expect(
        card.children.some(
          (item: { textContent: string }) => item.textContent === 'Only this PCB is used',
        ),
      ).toBe(false);
      expect(card.children[1].textContent).toBe('Remove access');
    },
  );

  it('distinguishes same-name connections using native-matching display references without changing routing', async () => {
    const a = {
      sessionId: 'sess_12345678-1234-4abc-8def-123490abcdef',
      deviceId: 'device-a',
      connected: true,
      mode: 'hosted',
      extensionVersion: '1.26.1',
      activeProject: {
        projectId: 'project-a',
        documentId: 'shared-page',
        projectName: 'Identical project',
        documentType: 'schematic',
      },
    };
    const b = {
      ...a,
      sessionId: 'sess_12345678-5678-4abc-8def-123411223344',
      deviceId: 'device-b',
      activeProject: { ...a.activeProject, projectId: 'project-b' },
    };
    let sessions = [a, b];
    let selection: { sessionId: string; projectId: string; documentId: string } | null = null;
    const removed: string[] = [];
    const result = await runWorkspace(async (url, options) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions, selection }) };
      if (url === '/cloud/api/selection' && options?.method === 'PUT') {
        selection = JSON.parse(options.body ?? '{}');
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      if (url === '/cloud/api/devices/device-b' && options?.method === 'DELETE') {
        removed.push(url);
        sessions = [a];
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      throw new Error('Unexpected request: ' + url);
    });
    const list = result.elements.get('extensions');
    const refs = () =>
      list.children.map(
        (card: { children: any[] }) =>
          card.children[0].children.find(
            (child: { className: string; textContent: string }) =>
              child.className === 'connection-reference',
          )?.textContent,
      );
    expect(refs()).toEqual([
      expect.stringContaining('12345678-90ABCDEF'),
      expect.stringContaining('12345678-11223344'),
    ]);
    expect(refs().join(' ')).not.toContain('sess_');
    const cardB = list.children[1];
    const choose = cardB.children.find(
      (child: { textContent: string }) => child.textContent === 'Use only this schematic',
    );
    expect(choose.attributes['aria-label']).toContain('12345678-11223344');
    await choose.dispatch('click');
    expect(selection).toEqual({
      sessionId: b.sessionId,
      projectId: 'project-b',
      documentId: 'shared-page',
    });
    sessions = [b, a];
    await result.tickUsage();
    expect(refs()[0]).toContain('12345678-11223344');
    expect(refs()[1]).toContain('12345678-90ABCDEF');
    const remove = list.children[0].children.find(
      (child: { textContent: string }) => child.textContent === 'Remove access',
    );
    expect(remove.attributes['aria-label']).toContain('12345678-11223344');
    await remove.dispatch('click');
    expect(remove.attributes['aria-label']).toContain('Confirm removal');
    expect(removed).toEqual([]);
    await remove.dispatch('click');
    expect(removed).toEqual(['/cloud/api/devices/device-b']);
    expect(refs()).toEqual([expect.stringContaining('12345678-90ABCDEF')]);
    sessions = [{ ...a, sessionId: 'sess_87654321-1234-4abc-8def-123490abcdef' }];
    await result.tickUsage();
    expect(refs()).toEqual([expect.stringContaining('87654321-90ABCDEF')]);
    expect(
      list.children[0].children.some(
        (child: { textContent: string }) => child.textContent === 'Use only this schematic',
      ),
    ).toBe(true);
  });

  it('prioritizes connected devices and keeps old pairings removable without losing expansion on refresh', async () => {
    let sessions = [
      {
        sessionId: 'live',
        connected: true,
        mode: 'hosted',
        extensionVersion: '1.15.7',
        activeProject: {
          projectId: 'pcb',
          documentId: 'doc',
          projectName: 'Current PCB',
          documentType: 'pcb',
        },
      },
      {
        sessionId: 'old-a',
        connected: false,
        mode: 'hosted',
        extensionVersion: '1.15.6',
        activeProject: { projectName: 'Previous PCB' },
      },
      {
        sessionId: 'old-b',
        connected: false,
        mode: 'hosted',
        extensionVersion: '1.15.6',
        activeProject: { projectName: 'Previous PCB' },
      },
    ];
    const removed: string[] = [];
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions, selection: null }) };
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      if (url.startsWith('/cloud/api/extensions/')) {
        const sessionId = decodeURIComponent(url.slice('/cloud/api/extensions/'.length));
        removed.push(sessionId);
        sessions = sessions.filter((s) => s.sessionId !== sessionId);
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      throw Error('Unexpected request: ' + url);
    });
    const list = result.elements.get('extensions');
    expect(result.elements.get('device-count').textContent).toBe('1 connected');
    expect(list.children).toHaveLength(2);
    expect(list.children[0].children[0].children[0].textContent).toBe('Current PCB');
    const history = list.children[1];
    expect(history.className).toBe('device-history');
    expect(history.children[0].textContent).toBe('Earlier connections (2)');
    expect(history.open).toBe(false);
    expect(history.children[2].children[1].textContent).toBe('Remove access');
    history.open = true;
    await history.dispatch('toggle');
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(list.children[1].open).toBe(true);
    const removeOld = list.children[1].children[2].children[1];
    await removeOld.dispatch('click');
    expect(removed).toEqual([]);
    expect(removeOld.textContent).toBe('Confirm removal');
    await removeOld.dispatch('click');
    expect(removed).toEqual(['old-a']);
    expect(list.children[1].children[0].textContent).toBe('Earlier connections (1)');
    expect(list.children[1].open).toBe(true);
    expect(result.elements.get('device-count').textContent).toBe('1 connected');
    expect(result.redirects).toEqual([]);
  });

  it.each([undefined, 'd1c89cc4-3054-4f42-b691-65744a4f8a3d'])(
    'requires explicit removal confirmation for device %s',
    async (deviceId) => {
      const removed: string[] = [];
      let sessions = [
        {
          sessionId: 'live',
          deviceId,
          connected: true,
          mode: 'hosted',
          extensionVersion: '1.15.7',
          activeProject: {
            projectId: 'pcb',
            documentId: 'doc',
            projectName: 'Disposable PCB',
            documentType: 'pcb',
          },
        },
      ];
      const result = await runWorkspace(async (url) => {
        if (url === '/cloud/api/me')
          return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
        if (url === '/cloud/api/extensions')
          return { ok: true, status: 200, json: async () => ({ sessions, selection: null }) };
        if (url === '/cloud/api/clients')
          return { ok: true, status: 200, json: async () => ({ clients: [] }) };
        if (url === '/cloud/api/usage')
          return {
            ok: true,
            status: 200,
            json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
          };
        if (url === (deviceId ? '/cloud/api/devices/' + deviceId : '/cloud/api/extensions/live')) {
          removed.push(deviceId ?? 'live');
          sessions = [];
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        }
        throw Error('Unexpected request: ' + url);
      });
      const list = result.elements.get('extensions');
      const activeDevice = list.children[0];
      const remove = activeDevice.children.find(
        (child: { textContent: string }) => child.textContent === 'Remove access',
      );
      expect(remove.textContent).toBe('Remove access');
      await remove.dispatch('click');
      expect(removed).toEqual([]);
      expect(remove.textContent).toBe('Confirm removal');
      const confirmation = activeDevice.children[activeDevice.children.indexOf(remove) + 1];
      expect(confirmation.hidden).toBe(false);
      expect(confirmation.children[0].textContent).toContain('disconnect');
      await confirmation.children[1].dispatch('click');
      expect(remove.textContent).toBe('Remove access');
      expect(confirmation.hidden).toBe(true);
      expect(removed).toEqual([]);
      await remove.dispatch('click');
      if (deviceId) sessions = [{ ...sessions[0]!, sessionId: 'rotated' }];
      await remove.dispatch('click');
      expect(removed).toEqual([deviceId ?? 'live']);
      expect(list.children[0].textContent).toContain('No editor connected yet');
      expect(result.notice.textContent).toBe('Editor removed.');
    },
  );

  it('shows reconnect guidance before collapsed old sessions when every device is offline', async () => {
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      if (url === '/cloud/api/extensions')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: ['old-a', 'old-b'].map((sessionId) => ({
              sessionId,
              connected: false,
              rememberedDevice: true,
              mode: 'hosted',
              extensionVersion: '1.15.6',
            })),
            selection: null,
          }),
        };
      if (url === '/cloud/api/clients')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: [{ id: 'claude', name: 'Claude', scopes: ['easyeda.read'] }],
          }),
        };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw Error('Unexpected request: ' + url);
    });
    const list = result.elements.get('extensions');
    expect(result.elements.get('device-count').textContent).toBe('0 connected');
    expect(result.elements.get('workspace-grid').dataset.empty).toBe('true');
    expect(result.elements.get('guided-device-status').textContent).toContain('Not open right now');
    expect(result.elements.get('guided-hint').textContent).toContain('do not need a new code');
    expect(result.elements.get('guided-hint').textContent).not.toContain('extension');
    expect(result.elements.get('guided-connect-link').textContent).toContain('Show my editors');
    expect(result.elements.get('guided-connect-link').href).toBe('#extensions-title');
    expect(list.children[0].textContent).toContain('EasyEDA is not open');
    expect(list.children[1].children[0].textContent).toBe('Earlier connections (2)');
    expect(list.children[1].children[2].children[1].textContent).toBe('Remove access');
    // The app that is already connected is shown first, not a fixed default.
    expect(result.elements.get('client-instructions-title').textContent).toBe('Add to Claude');
  });

  it('shows a recovery path for a blocked Cloud/Access fetch instead of redirecting to sign-in', async () => {
    const result = await runWorkspace(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(result.redirects).toEqual([]);
    expect(result.notice.textContent).toContain('Cannot reach EasyEDA Cloud');
    expect(result.notice.textContent).toContain('separate access sign-in');
  });

  it('still redirects an actually unauthenticated owner to sign-in', async () => {
    const result = await runWorkspace(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Authentication required' }),
    }));
    expect(result.redirects).toEqual(['/sign-in']);
  });

  it('keeps Refresh functional after a failed initial device request and clears the error on recovery', async () => {
    let deviceRequests = 0;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      if (url === '/cloud/api/extensions') {
        deviceRequests += 1;
        if (deviceRequests === 1) throw new TypeError('Failed to fetch');
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      }
      throw new Error('Unexpected test request');
    });
    expect(deviceRequests).toBe(1);
    expect(result.notice.textContent).toContain('Cannot reach EasyEDA Cloud');
    await result.elements.get('refresh-extensions').dispatch('click');
    expect(deviceRequests).toBe(2);
    expect(result.notice.textContent).toBe('Editors updated.');
    expect(result.redirects).toEqual([]);
  });

  it('shows which connected OAuth clients are read-only and how to request full scopes', async () => {
    const clients = [
      { id: 'read-client', name: 'Read-only agent', scopes: ['openid', 'easyeda.read'] },
      {
        id: 'full-client',
        name: 'Full-scope agent',
        scopes: ['easyeda.read', 'easyeda.write', 'easyeda.export'],
      },
    ];
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      if (url === '/cloud/api/clients')
        return { ok: true, status: 200, json: async () => ({ clients }) };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw new Error('Unexpected test request');
    });
    const cards = result.elements.get('clients').children;
    expect(cards).toHaveLength(2);
    const readInfo = cards[0].children[0].children;
    expect(readInfo[0].textContent).toBe('Read-only agent');
    expect(readInfo[1].textContent).toBe('Read and check');
    expect(readInfo[1].className).toContain('limited');
    expect(readInfo[2].textContent).toContain('cannot change your design or export files');
    expect(readInfo[2].textContent).toContain('“Check and edit”');
    expect(readInfo[2].textContent).not.toContain('easyeda.');
    const fullInfo = cards[1].children[0].children;
    expect(fullInfo[1].textContent).toBe('Read and check · Edit · Export files');
    expect(fullInfo[1].className).not.toContain('limited');
    expect(fullInfo[2].textContent).toContain('EasyEDA asks you again only before deletions');
    const readAccess = cards[0].children[1].children;
    expect(readAccess[0].textContent).toBe('Manage access');
    expect(readAccess[1].children.map((x: { textContent: string }) => x.textContent)).toEqual([
      'Read and check ✓',
      'Edit —',
      'Export files —',
      'Advanced edits —',
    ]);
    expect(readAccess[2].textContent).toContain('connect it again');
    expect(readAccess[3].textContent).toBe('Remove app');
  });

  it('requires an explicit second click before revoking client access', async () => {
    let revocations = 0;
    let authorized = true;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            total: 0,
            succeeded: 0,
            failed: 0,
            lastCallAt: null,
          }),
        };
      if (url === '/cloud/api/clients') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: authorized
              ? [{ id: 'read-client', name: 'Read-only agent', scopes: ['easyeda.read'] }]
              : [],
          }),
        };
      }
      if (url === '/api/auth/oauth2/delete-consent') {
        revocations += 1;
        authorized = false;
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      throw Error('Unexpected request: ' + url);
    });
    const button = result.elements.get('clients').children[0].children[1].children[3];
    await button.dispatch('click');
    expect(revocations).toBe(0);
    expect(button.textContent).toBe('Confirm removal');
    await button.dispatch('click');
    expect(revocations).toBe(1);
    expect(result.elements.get('clients').children[0].textContent).toBe(
      'No AI app is connected yet. Open Add to AI app to add one.',
    );
    expect(result.notice.textContent).toContain('App removed.');
  });

  it('updates OAuth client permissions when returning from consent without background polling', async () => {
    let authorized = false;
    let requests = 0;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'QA owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      if (url === '/cloud/api/clients') {
        requests += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            clients: authorized
              ? [{ id: 'oauth-qa', name: 'MCP QA client', scopes: ['easyeda.read'] }]
              : [],
          }),
        };
      }
      if (url === '/cloud/api/usage')
        return {
          ok: true,
          status: 200,
          json: async () => ({ total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
        };
      throw Error('Unexpected request ' + url);
    });
    expect(requests).toBe(1);
    expect(result.elements.get('clients').children[0].textContent).toBe(
      'No AI app is connected yet. Open Add to AI app to add one.',
    );
    result.setHidden(true);
    authorized = true; // Consent was granted in another browser tab.
    await result.visibilityChange();
    await result.tickUsage();
    expect(requests).toBe(1);

    result.setHidden(false);
    await result.visibilityChange();
    expect(requests).toBe(2);
    expect(result.elements.get('clients').children[0].children[0].children[0].textContent).toBe(
      'MCP QA client',
    );
    await result.focus();
    expect(requests).toBe(3);
    authorized = false; // Consent was revoked in another browser tab.
    await result.tickUsage();
    expect(requests).toBe(4);
    expect(result.elements.get('clients').children[0].textContent).toBe(
      'No AI app is connected yet. Open Add to AI app to add one.',
    );
    result.leave();
    await result.focus();
    await result.visibilityChange();
    expect(requests).toBe(4);
    expect(result.activeUsageTimers()).toBe(0);
  });

  it('lets a signed-in owner retry MCP client permissions without reloading the pairing page', async () => {
    let clientRequests = 0;
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me')
        return { ok: true, status: 200, json: async () => ({ user: { name: 'Fixture Owner' } }) };
      if (url === '/cloud/api/extensions')
        return { ok: true, status: 200, json: async () => ({ sessions: [], selection: null }) };
      if (url === '/cloud/api/clients') {
        clientRequests += 1;
        if (clientRequests === 1) throw new TypeError('Failed to fetch');
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      }
      throw new Error('Unexpected test request');
    });
    expect(clientRequests).toBe(1);
    await result.elements.get('refresh-clients').dispatch('click');
    expect(clientRequests).toBe(2);
    expect(result.notice.textContent).toBe('AI apps updated.');
    expect(result.redirects).toEqual([]);
  });

  it('does not erase a valid owner session when only the device-list fetch fails', async () => {
    const result = await runWorkspace(async (url) => {
      if (url === '/cloud/api/me') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ user: { name: 'Fixture Owner' } }),
        };
      }
      if (url === '/cloud/api/clients') {
        return { ok: true, status: 200, json: async () => ({ clients: [] }) };
      }
      throw new TypeError('Failed to fetch');
    });
    expect(result.redirects).toEqual([]);
    expect(result.notice.textContent).toContain('Cannot reach EasyEDA Cloud');
  });
});

describe('Hosted Cloud provider sign-in', () => {
  it('serializes provider launches and restores both buttons after a failed start', async () => {
    const redirects: string[] = [];
    const notices = { textContent: '', classList: { add() {}, remove() {} } };
    const handlers = new Map<string, () => Promise<void>>();
    const buttons = ['github', 'google'].map((provider) => ({
      dataset: { provider },
      disabled: false,
      addEventListener(_event: string, listener: () => Promise<void>) {
        handlers.set(provider, listener);
      },
    }));
    let failFirst!: (value: unknown) => void;
    const first = new Promise((resolve) => {
      failFirst = resolve;
    });
    const calls: string[] = [];
    runInNewContext(CLOUD_JS, {
      document: {
        getElementById: (id: string) =>
          id === 'cloud-root' ? { dataset: { page: 'sign-in' } } : notices,
        querySelectorAll: () => buttons,
      },
      window: {
        location: { search: '', assign: (url: string) => redirects.push(url) },
        addEventListener() {},
      },
      fetch: async (_url: string, options: { body: string }) => {
        calls.push(JSON.parse(options.body).provider);
        if (calls.length === 1) return first;
        return { ok: true, json: async () => ({ url: 'https://provider.example/sign-in' }) };
      },
    });
    const launch = handlers.get('github')!();
    await handlers.get('google')!();
    expect(calls).toEqual(['github']);
    expect(buttons.every((button) => button.disabled)).toBe(true);
    failFirst({ ok: false, status: 503, json: async () => ({ message: 'Try again' }) });
    await launch;
    expect(buttons.every((button) => !button.disabled)).toBe(true);
    await handlers.get('google')!();
    expect(calls).toEqual(['github', 'google']);
    expect(redirects).toEqual(['https://provider.example/sign-in']);
  });

  it('restores keyboard focus after a failed sign-in without stealing later focus', async () => {
    const notices = { textContent: '', classList: { add() {}, remove() {} } };
    const body = {};
    const anotherControl = {};
    let activeElement: unknown;
    let focusCalls = 0;
    let keepAnotherFocus = false;
    const handlers = new Map<string, () => Promise<void>>();
    const buttons = ['github', 'google'].map((provider) => ({
      dataset: { provider },
      disabled: false,
      focus() {
        activeElement = buttons.find((candidate) => candidate.dataset.provider === provider);
        focusCalls++;
      },
      addEventListener(_event: string, listener: () => Promise<void>) {
        handlers.set(provider, listener);
      },
    }));
    activeElement = buttons[0];
    runInNewContext(CLOUD_JS, {
      document: {
        body,
        get activeElement() {
          return activeElement;
        },
        getElementById: (id: string) =>
          id === 'cloud-root' ? { dataset: { page: 'sign-in' } } : notices,
        querySelectorAll: () => buttons,
      },
      window: { location: { search: '', assign() {} }, addEventListener() {} },
      fetch: async () => {
        // Browsers remove focus when the focused button becomes disabled.
        activeElement = keepAnotherFocus ? anotherControl : body;
        return { ok: false, status: 503, json: async () => ({ message: 'Try again' }) };
      },
    });

    await handlers.get('github')!();
    expect(buttons.every((button) => !button.disabled)).toBe(true);
    expect(activeElement).toBe(buttons[0]);
    expect(focusCalls).toBe(1);
    expect(notices.textContent).toBe('Try again');

    // An owner who intentionally moves focus while waiting must retain it.
    keepAnotherFocus = true;
    activeElement = buttons[0];
    await handlers.get('github')!();
    expect(activeElement).toBe(anotherControl);
    expect(focusCalls).toBe(1);
  });
});

describe('Hosted Cloud consent keyboard recovery', () => {
  it('restores the focused consent action after an error without stealing moved focus', async () => {
    const notices = { textContent: '', classList: { add() {}, remove() {} } };
    const body = {};
    const anotherControl = {};
    let activeElement: unknown;
    let focusCalls = 0;
    let moveFocusDuringRequest = false;
    let selectedScopes = ['easyeda.read'];
    let requestCount = 0;
    const handlers = new Map<string, () => Promise<void>>();
    const buttons = ['allow', 'deny'].map((choice) => {
      let disabled = false;
      return {
        dataset: { consent: choice },
        get disabled() {
          return disabled;
        },
        set disabled(value: boolean) {
          disabled = value;
          // Browser semantics: disabling the focused button blurs it immediately.
          if (value && activeElement === this) activeElement = body;
        },
        focus() {
          activeElement = buttons.find((candidate) => candidate.dataset.consent === choice);
          focusCalls++;
        },
        addEventListener(_event: string, listener: () => Promise<void>) {
          handlers.set(choice, listener);
        },
      };
    });
    activeElement = buttons[0];
    runInNewContext(CLOUD_JS, {
      document: {
        body,
        get activeElement() {
          return activeElement;
        },
        getElementById: (id: string) =>
          id === 'cloud-root' ? { dataset: { page: 'consent' } } : notices,
        querySelectorAll: (selector: string) =>
          selector === '[data-consent]'
            ? buttons
            : selector.endsWith(':checked')
              ? selectedScopes.map((scope) => ({ value: scope }))
              : [],
      },
      window: { location: { search: '?client_id=fixture', assign() {} } },
      fetch: async () => {
        requestCount++;
        // Native browsers blur the focused action when disabled.
        activeElement = moveFocusDuringRequest ? anotherControl : body;
        return { ok: false, status: 503, json: async () => ({ message: 'Try again' }) };
      },
    });

    await handlers.get('allow')!();
    expect(requestCount).toBe(1);
    expect(buttons.every((button) => !button.disabled)).toBe(true);
    expect(activeElement).toBe(buttons[0]);
    expect(focusCalls).toBe(1);
    expect(notices.textContent).toBe('Try again');

    moveFocusDuringRequest = true;
    activeElement = buttons[0];
    await handlers.get('allow')!();
    expect(activeElement).toBe(anotherControl);
    expect(focusCalls).toBe(1);

    // The validation-error path must also be recoverable without any POST.
    moveFocusDuringRequest = false;
    selectedScopes = [];
    activeElement = buttons[0];
    await handlers.get('allow')!();
    expect(requestCount).toBe(2);
    expect(notices.textContent).toContain('Select at least one permission');
    expect(activeElement).toBe(buttons[0]);
    expect(focusCalls).toBe(2);
    expect(buttons.every((button) => !button.disabled)).toBe(true);
  });
});

describe('Hosted Cloud public agent-discovery and content negotiation', () => {
  it('serves actual public text, markdown and JSON manifests instead of an HTML catch-all', async () => {
    await withPortal(async (base) => {
      for (const path of ['/llms.txt', '/llms-full.txt', '/sitemap.md', '/AGENTS.md']) {
        const response = await fetch(base + path);
        expect(response.status, path).toBe(200);
        expect(response.headers.get('content-type'), path).toMatch(/text\/(plain|markdown)/);
        expect(await response.text(), path).toContain('EasyEDA MCP Pro');
      }
      for (const path of ['/agents.json', '/.well-known/agents.json']) {
        const response = await fetch(base + path);
        expect(response.status, path).toBe(200);
        expect(response.headers.get('content-type')).toContain('application/json');
        const payload = await response.json();
        expect(payload).toMatchObject({
          agentsJson: '0.1.0',
          info: { title: expect.stringContaining('EasyEDA MCP Pro') },
          sources: expect.any(Array),
          flows: [{ fields: { parameters: [], responses: { success: { type: 'object' } } } }],
        });
      }
      for (const path of ['/agent-permissions.json', '/.well-known/agent-permissions.json']) {
        const response = await fetch(base + path);
        expect(response.status, path).toBe(200);
        const payload = await response.json();
        expect(payload).toMatchObject({
          metadata: { schema_version: '1.0.0' },
          strict: true,
          resource_rules: expect.any(Array),
          action_guidelines: expect.any(Array),
        });
        expect(JSON.stringify(payload)).toContain('easyeda.write');
        expect(payload.resource_rules.map((rule: { selector: string }) => rule.selector)).toEqual([
          'main[data-page="sign-in"]',
          'head',
          'main[data-page="sign-in"] a, header.nav a, footer a',
        ]);
      }
      const spec = await fetch(base + '/openapi.json');
      expect(spec.status).toBe(200);
      await expect(spec.json()).resolves.toMatchObject({
        openapi: '3.1.0',
        paths: { '/.well-known/oauth-protected-resource': expect.any(Object) },
      });
      const xml = await fetch(base + '/sitemap.xml');
      expect(xml.status).toBe(200);
      expect(xml.headers.get('content-type')).toContain('xml');
      expect(xml.headers.get('x-content-type-options')).toBe('nosniff');
      const { create } = await import('xmlbuilder2');
      const document = create(await xml.text()).root();
      expect(document.node.localName).toBe('urlset');
      expect(document.node.namespaceURI).toBe('http://www.sitemaps.org/schemas/sitemap/0.9');
      const locations = Array.from(document.node.getElementsByTagName('loc')).map(
        (element) => element.textContent,
      );
      expect(locations).toEqual([base + '/']);
      const missing = await fetch(base + '/no-such-agent-file-should-be-404');
      // Unknown paths remain behind the hosted bearer-auth boundary.
      expect(missing.status).toBe(401);
    });
  });

  it('exposes canonical, structured metadata and an accurate public markdown twin', async () => {
    await withPortal(async (base) => {
      const landing = await fetch(base + '/');
      const html = await landing.text();
      for (const expected of [
        'rel="canonical"',
        'name="description"',
        'property="og:title"',
        'property="og:description"',
        'application/ld+json',
        'rel="describedby" href="/llms.txt"',
        'rel="alternate" type="text/markdown"',
      ])
        expect(html).toContain(expected);
      const jsonLdMatch = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/);
      expect(jsonLdMatch).toBeTruthy();
      expect(JSON.parse(jsonLdMatch![1])).toMatchObject({
        '@type': 'SoftwareApplication',
        headline: expect.any(String),
        description: expect.any(String),
        url: expect.stringContaining('easyeda-mcp-pro'),
        dateModified: expect.any(String),
      });
      const markdown = await fetch(base + '/', { headers: { Accept: 'text/markdown' } });
      expect(markdown.status).toBe(200);
      expect(markdown.headers.get('content-type')).toContain('text/markdown');
      expect(markdown.headers.get('link')).toContain('rel="canonical"');
      expect(markdown.headers.get('vary')).toContain('Accept');
      expect(landing.headers.get('vary')).toContain('Accept');
      const md = await markdown.text();
      expect(md).toContain('title: EasyEDA MCP Pro');
      expect(md).toContain('## Sitemap');
      const signInMarkdown = await fetch(base + '/sign-in', {
        headers: { Accept: 'text/markdown' },
      });
      expect(signInMarkdown.headers.get('content-type')).toContain('text/markdown');
      expect(await signInMarkdown.text()).toBe(md);
      const rejectedMarkdown = await fetch(base + '/', {
        headers: { Accept: 'text/html, text/markdown;q=0' },
      });
      expect(rejectedMarkdown.headers.get('content-type')).toContain('text/html');
      const invalidOAuth = await fetch(base + '/sign-in?bad=1', {
        headers: { Accept: 'text/markdown' },
      });
      expect(invalidOAuth.status).toBe(400);
      const explicitMarkdown = await fetch(base + '/index.md');
      expect(explicitMarkdown.status).toBe(200);
      expect(explicitMarkdown.headers.get('content-type')).toContain('text/markdown');
      expect(await explicitMarkdown.text()).toContain('EasyEDA MCP Pro');
      const protectedRoute = await fetch(base + '/cloud/api/me');
      expect(protectedRoute.status).toBe(401);
    });
  });
});

describe('Hosted Cloud refined task navigation and dark visual identity', () => {
  it('marks the current section accessibly, supports section tracking and preserves the dark-first design', async () => {
    await withPortal(async (base) => {
      const response = await fetch(base + '/cloud', { headers: { cookie: 'session=owner-a' } });
      const html = await response.text();
      expect(html).toContain('aria-current="location"');
      expect(html).toContain('href="#clients-title"');
      expect(CLOUD_JS).toContain('setActiveWorkspaceSection');
      expect(CLOUD_JS).toContain('hashchange');
      expect(CLOUD_CSS).toContain('.workspace-nav a[aria-current="location"]');
      expect(CLOUD_CSS).toContain('prefers-reduced-motion:reduce');
      expect(CLOUD_CSS).toContain('color-scheme:dark;');
    });
  });
});

describe('Hosted Cloud browser portal', () => {
  it('renders discoverable GitHub and Google sign-in with strict executable asset CSP', async () => {
    await withPortal(async (base) => {
      const landing = await fetch(base + '/');
      const landingHtml = await landing.text();
      expect(landing.status).toBe(200);
      expect(landing.headers.get('content-type')).toContain('text/html');
      expect(landing.headers.get('cache-control')).toContain('no-store');
      expect(landingHtml).toContain('Let your AI app check your circuit.');
      expect(landingHtml).toContain('Continue with GitHub');
      expect(landingHtml).toContain('Continue with Google');
      const signedLanding = await fetch(base + '/', {
        headers: { cookie: 'session=owner-a' },
      });
      expect(signedLanding.status).toBe(200);
      const signedHtml = await signedLanding.text();
      expect(signedHtml).toContain('Your workspace');
      expect(signedHtml).toContain('name="color-scheme" content="dark"');
      expect(CLOUD_CSS).toContain('color-scheme:dark;');
      expect(CLOUD_CSS).toContain('--canvas:#0d1117;');
      expect(CLOUD_CSS).not.toContain('prefers-color-scheme');
      expect(signedHtml).toContain('id="refresh-clients"');
      for (const client of [
        'chatgpt',
        'claude',
        'gemini',
        'antigravity',
        'cursor',
        'codex',
        'other',
      ]) {
        expect(signedHtml).toContain('id="client-' + client + '"');
      }
      expect(signedHtml).toContain('aria-label="Connection progress"');
      expect(signedHtml).toContain('id="copy-first-question"');
      expect(signedHtml).toContain('id="guided-first-question-text"');
      expect(signedHtml).toContain('id="pair-title"');
      // Setup text must have one flexible text column: bare text/strong children
      // of a flex row shrink into separate narrow columns on a desktop card.
      expect(signedHtml.match(/class="step-copy"/g)).toHaveLength(3);
      expect(CLOUD_CSS).toContain('grid-template-columns:26px minmax(0,1fr)');
      expect(CLOUD_CSS).toContain('.setup-steps .step-copy{min-width:0');
      // A running pilot may lag GitHub latest. Download the extension for this server.
      expect(signedHtml).toContain(
        `https://github.com/oaslananka/easyeda-mcp-pro/releases/download/easyeda-mcp-pro-v${SERVER_VERSION}/easyeda-bridge-extension.eext`,
      );
      expect(signedHtml).not.toContain('/releases/latest/download/easyeda-bridge-extension.eext');

      const login = await fetch(`${base}/sign-in`);
      const html = await login.text();
      expect(login.status).toBe(200);
      expect(html).toContain('Continue with GitHub');
      expect(html).toContain('Continue with Google');
      // Public sign-up: the terms and privacy policy are readable before an account exists.
      expect(html).toContain('guide/hosted-terms.html');
      expect(html).toContain('guide/privacy-and-support.html');
      expect(html).toContain('name="color-scheme" content="dark"');
      const cssHash = createHash('sha256').update(CLOUD_CSS).digest('hex').slice(0, 12);
      const jsHash = createHash('sha256').update(CLOUD_JS).digest('hex').slice(0, 12);
      expect(html).toContain(`href="/assets/easyeda-cloud.css?v=${cssHash}"`);
      expect(html).toContain(`src="/assets/easyeda-cloud.js?v=${jsHash}"`);
      expect(login.headers.get('content-security-policy')).toContain("script-src 'self'");
      expect(login.headers.get('cache-control')).toContain('no-store');
      // Public entry-point resources cannot require the owner-only /cloud* preview gate.
      const publicCss = await fetch(base + '/assets/easyeda-cloud.css');
      expect(publicCss.status).toBe(200);
      expect(publicCss.headers.get('content-type')).toContain('text/css');
      expect(await publicCss.text()).toBe(CLOUD_CSS);
      const publicJs = await fetch(base + '/assets/easyeda-cloud.js');
      expect(publicJs.status).toBe(200);
      expect(publicJs.headers.get('content-type')).toContain('javascript');
      expect(await publicJs.text()).toContain('oauth_query');
      expect(await (await fetch(`${base}/cloud/app.js`)).text()).toContain('oauth_query');
      expect((await fetch(`${base}/cloud`, { redirect: 'manual' })).status).toBe(303);
      const noAuth = await fetch(`${base}/cloud/api/me`);
      expect(noAuth.status).toBe(401);
      const mcpWithoutBearer = await fetch(base + '/mcp');
      expect(mcpWithoutBearer.status).toBe(401);
      await expect(mcpWithoutBearer.json()).resolves.toMatchObject({ code: 'missing_auth' });
    });
  });

  it('blocks unsigned, modified or anonymous consent and never interprets client HTML', async () => {
    await withPortal(async (base) => {
      const tampered = await fetch(`${base}/consent?client_id=valid&scope=easyeda.write&sig=valid`);
      expect(tampered.status).toBe(400);
      const query =
        'client_id=valid&scope=easyeda.read&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&sig=valid';
      const anonymous = await fetch(`${base}/consent?${query}`);
      expect(anonymous.status).toBe(401);
      const signed = await fetch(`${base}/consent?${query}`, {
        headers: { cookie: 'session=owner-a' },
      });
      const html = await signed.text();
      expect(signed.status).toBe(200);
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(html).not.toContain('<script>alert(1)</script>');
      expect(html).toContain('easyeda.read');
      expect(html).toContain('It cannot change anything.');
      expect(html).not.toContain('name="access-mode"');
      expect(html).toContain('name="cloud-scope" value="easyeda.read" checked');
      expect(html).toContain('client.example');
    });
  });

  it('offers the sample board on consent only to accounts without an editor', async () => {
    await withPortal(
      async (base, gateway) => {
        const query =
          'client_id=valid&scope=easyeda.read&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&sig=valid';
        const page = async () =>
          (
            await fetch(`${base}/consent?${query}`, { headers: { cookie: 'session=owner-a' } })
          ).text();
        const offer = 'id="start-with-sample"';
        const identity = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
        expect(await page()).toContain(offer);
        gateway.chooseSampleBoard(identity, true);
        expect(await page()).not.toContain(offer);
        gateway.chooseSampleBoard(identity, false);
        gateway.registerExtension({
          connectionId: 'editor',
          mode: 'hosted',
          extensionVersion: '1.33.0',
          pairingCode: gateway.createPairingCode({ identity }),
        });
        expect(await page()).not.toContain(offer);
      },
      false,
      true,
    );
    await withPortal(async (base) => {
      const query =
        'client_id=valid&scope=easyeda.read&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&sig=valid';
      const response = await fetch(`${base}/consent?${query}`, {
        headers: { cookie: 'session=owner-a' },
      });
      expect(await response.text()).not.toContain('start-with-sample');
    });
  });

  it.each([
    [true, 'allow', ['/cloud/api/sample-board', '/api/auth/oauth2/consent']],
    [false, 'allow', ['/api/auth/oauth2/consent']],
    [true, 'deny', ['/api/auth/oauth2/consent']],
  ])('sends the consent choice (sample %s, %s)', async (checked, choice, expected) => {
    const requests: string[] = [];
    let click: (() => Promise<void>) | undefined;
    const button = {
      dataset: { consent: choice },
      disabled: false,
      focus() {},
      addEventListener: (_event: string, listener: () => Promise<void>) => {
        click = listener;
      },
    };
    const other = { textContent: '', classList: { add() {}, remove() {} } };
    runInNewContext(CLOUD_JS, {
      document: {
        body: {},
        activeElement: button,
        getElementById: (id: string) =>
          id === 'cloud-root'
            ? { dataset: { page: 'consent' } }
            : id === 'start-with-sample'
              ? { checked }
              : other,
        querySelectorAll: (selector: string) =>
          selector === '[data-consent]'
            ? [button]
            : selector.endsWith(':checked')
              ? [{ value: 'easyeda.read' }]
              : [],
      },
      window: { location: { search: '?client_id=fixture', assign() {} } },
      fetch: async (url: string) => {
        requests.push(url);
        return { ok: true, status: 200, json: async () => ({}) };
      },
    });
    await click?.();
    expect(requests).toEqual(expected);
  });

  it.each([
    ['a dropped connection once', 1, 'unreachable', 2, ''],
    ['a lasting outage', 9, 'unreachable', 2, 'Cannot reach EasyEDA Cloud'],
    ['a refusal by the server', 9, 'refused', 1, 'Consent expired.'],
  ])('repeats the consent choice after %s', async (_name, failures, kind, attempts, message) => {
    let sent = 0;
    const redirects: string[] = [];
    let click: (() => Promise<void>) | undefined;
    const button = {
      dataset: { consent: 'allow' },
      disabled: false,
      focus() {},
      addEventListener: (_event: string, listener: () => Promise<void>) => {
        click = listener;
      },
    };
    const notice = { textContent: '', classList: { add() {}, remove() {} } };
    runInNewContext(CLOUD_JS, {
      document: {
        body: {},
        activeElement: button,
        getElementById: (id: string) =>
          id === 'cloud-root' ? { dataset: { page: 'consent' } } : id === 'notice' ? notice : null,
        querySelectorAll: (selector: string) =>
          selector === '[data-consent]'
            ? [button]
            : selector.endsWith(':checked')
              ? [{ value: 'easyeda.read' }]
              : [],
      },
      window: {
        location: {
          search: '?client_id=fixture',
          assign: (url: string) => redirects.push(url),
        },
      },
      fetch: async () => {
        sent += 1;
        if (sent > failures)
          return {
            ok: true,
            status: 200,
            json: async () => ({ redirect: true, url: 'https://client.example/callback' }),
          };
        if (kind === 'unreachable') throw new TypeError('Failed to fetch');
        return { ok: false, status: 400, json: async () => ({ message: 'Consent expired.' }) };
      },
    });
    await click?.();
    expect(sent).toBe(attempts);
    if (message) {
      expect(notice.textContent).toContain(message);
      expect(redirects).toEqual([]);
      expect(button.disabled).toBe(false);
    } else {
      expect(redirects).toEqual(['https://client.example/callback']);
    }
  });

  it('changes the sample board only for the signed-in owner on this origin', async () => {
    await withPortal(
      async (base, gateway) => {
        const put = (headers: Record<string, string>, body: unknown = { active: true }) =>
          fetch(base + '/cloud/api/sample-board', {
            method: 'PUT',
            headers: { 'content-type': 'application/json', ...headers },
            body: JSON.stringify(body),
          });
        const cookie = 'session=owner-a';
        const used = (userId: string) =>
          gateway.usesSampleBoard({ userId, scopes: ['easyeda.read'] });
        expect((await put({ origin: base })).status).toBe(401);
        expect((await put({ cookie, origin: 'https://attacker.example' })).status).toBe(403);
        expect((await put({ cookie, origin: base }, { active: 'yes' })).status).toBe(400);
        expect(used('owner-a')).toBe(false);
        expect((await put({ cookie, origin: base })).status).toBe(200);
        expect([used('owner-a'), used('owner-b')]).toEqual([true, false]);
        const status = async (owner: string) =>
          (
            await fetch(base + '/cloud/api/extensions', {
              headers: { cookie: 'session=' + owner },
            })
          ).json();
        expect(await status('owner-a')).toMatchObject({
          selection: null,
          sampleBoard: { active: true },
        });
        expect(await status('owner-b')).toMatchObject({ sampleBoard: { active: false } });
      },
      false,
      true,
    );
    await withPortal(async (base) => {
      const response = await fetch(base + '/cloud/api/sample-board', {
        method: 'PUT',
        headers: { cookie: 'session=owner-a', origin: base, 'content-type': 'application/json' },
        body: '{"active":true}',
      });
      expect(response.status).toBe(404);
    });
  });

  const consentPage = async (base: string, scope: string): Promise<string> => {
    const query = new URLSearchParams({
      client_id: 'valid',
      scope,
      redirect_uri: 'https://client.example/callback',
      sig: 'valid',
    });
    const response = await fetch(`${base}/consent?${query}`, {
      headers: { cookie: 'session=owner-a' },
    });
    expect(response.status).toBe(200);
    return response.text();
  };

  it('offers two plain choices and keeps every single permission reachable', async () => {
    await withPortal(async (base) => {
      const html = await consentPage(
        base,
        'easyeda.read offline_access easyeda.write easyeda.export easyeda.project_admin unknown<svg>',
      );
      expect(html).toContain('name="access-mode" value="edit" checked');
      expect(html).toContain('name="access-mode" value="check">');
      expect(html).toContain('EasyEDA still asks you before it deletes anything.');
      for (const scope of ['easyeda.read', 'offline_access'])
        expect(html).toContain(`name="cloud-scope" value="${scope}" checked`);
      for (const scope of ['easyeda.write', 'easyeda.export', 'easyeda.project_admin'])
        expect(html).toContain(`name="cloud-scope" value="${scope}" data-edits="true" checked`);
      // A permission nobody can explain is shown by its code and never granted by default.
      expect(html).toContain('name="cloud-scope" value="unknown&lt;svg&gt;"><span>');
      expect(html).toContain('Requested as “unknown&lt;svg&gt;”');
      expect(html).not.toContain('unknown<svg>');
      expect(html).toContain('data-consent="deny"');
    });
  });

  it('treats JavaScript prototype property names as unknown OAuth scopes', async () => {
    await withPortal(async (base) => {
      const html = await consentPage(base, '__proto__');
      expect(html).toContain('Another permission');
      expect(html).toContain('name="cloud-scope" value="__proto__"><span>');
      expect(html).not.toContain('name="access-mode"');
    });
  });

  it('grants exactly what the chosen access or the single permissions say', async () => {
    const input = (value: string, edits: boolean, checked = true) => {
      const listeners: Array<() => void> = [];
      return {
        value,
        checked,
        dataset: edits ? { edits: 'true' } : {},
        addEventListener: (_event: string, listener: () => void) => listeners.push(listener),
        set(next: boolean) {
          this.checked = next;
          for (const listener of listeners) listener();
        },
      };
    };
    const scopes = [
      input('easyeda.read', false),
      input('easyeda.write', true),
      input('easyeda.export', true),
      input('unknown', false, false),
    ];
    const edit = input('edit', false);
    const check = input('check', false, false);
    const sent: Array<{ scope: string }> = [];
    let allow: (() => Promise<void>) | undefined;
    const button = {
      dataset: { consent: 'allow' },
      disabled: false,
      addEventListener: (_event: string, listener: () => Promise<void>) => {
        allow = listener;
      },
    };
    runInNewContext(CLOUD_JS, {
      document: {
        getElementById: (id: string) =>
          id === 'cloud-root'
            ? { dataset: { page: 'consent' } }
            : id === 'start-with-sample'
              ? null
              : { textContent: '', classList: { add() {}, remove() {} } },
        querySelectorAll: (selector: string) =>
          selector === '[data-consent]'
            ? [button]
            : selector.includes('access-mode')
              ? [edit, check]
              : selector.endsWith(':checked')
                ? scopes.filter((scope) => scope.checked)
                : scopes,
      },
      window: { location: { search: '?client_id=fixture', assign() {} } },
      fetch: async (_url: string, options: { body: string }) => {
        sent.push(JSON.parse(options.body));
        return { ok: true, status: 200, json: async () => ({ url: '/done' }) };
      },
    });
    await allow?.();
    check.set(true);
    await allow?.();
    scopes[1]!.set(true); // One single permission: neither of the two choices describes it.
    expect([edit.checked, check.checked]).toEqual([false, false]);
    await allow?.();
    expect(sent.map(({ scope }) => scope)).toEqual([
      'easyeda.read easyeda.write easyeda.export',
      'easyeda.read',
      'easyeda.read easyeda.write',
    ]);
  });

  it('revokes a rotated offline device by stable identity only for its authenticated owner and origin', async () => {
    await withPortal(async (base, _gateway, _usage, devices) => {
      const credential = devices.issue('owner-a', 'sess_original', '1.15.6');
      const read = await fetch(base + '/cloud/api/extensions', {
        headers: { cookie: 'session=owner-a' },
      });
      const { sessions } = await read.json();
      const deviceId = sessions[0]?.deviceId;
      expect(deviceId).toMatch(/^[0-9a-f-]{36}$/);
      const rotated = devices.redeem(credential, 'sess_rotated', '1.15.6')!;
      const revoke = (cookie: string, origin = base, id = deviceId) =>
        fetch(base + '/cloud/api/devices/' + id, { method: 'DELETE', headers: { cookie, origin } });
      expect((await revoke('')).status).toBe(401);
      expect((await revoke('session=owner-a', 'https://attacker.example')).status).toBe(403);
      expect((await revoke('session=owner-b')).status).toBe(404);
      expect((await revoke('session=owner-a', base, 'sess_rotated')).status).toBe(404);
      expect(devices.list('owner-a')).toHaveLength(1);
      expect((await revoke('session=owner-a')).status).toBe(204);
      expect((await revoke('session=owner-a')).status).toBe(404);
      expect(devices.list('owner-a')).toEqual([]);
      expect(devices.redeem(rotated.credential, 'sess_denied', '1.15.6')).toBeUndefined();
    }, true);
  });

  it('lets only the signed-in owner list, pair and revoke their extensions, with CSRF checks', async () => {
    await withPortal(async (base, gateway) => {
      const unpaired = gateway.registerExtension({
        connectionId: 'extension-1',
        mode: 'hosted',
        extensionVersion: '1.15.4',
        activeProject: {
          projectId: 'board-a',
          documentId: 'pcb-a',
          projectName: 'Example board',
          documentType: 'pcb',
        },
        dispatch: async (message) => ({
          version: message.version,
          type: 'tool_response',
          requestId: message.requestId,
          ok: true,
          result: null,
        }),
      });
      const send = async (path: string, method: string, cookie: string, site = base) =>
        fetch(`${base}${path}`, {
          method,
          headers: { cookie, origin: site, 'content-type': 'application/json' },
          body: method === 'POST' ? '{}' : undefined,
        });
      const unauth = await send('/cloud/api/pairing-code', 'POST', '');
      expect(unauth.status).toBe(401);
      const foreignOrigin = await send(
        '/cloud/api/pairing-code',
        'POST',
        'session=owner-a',
        'https://attacker.example',
      );
      expect(foreignOrigin.status).toBe(403);

      const dashboard = await fetch(base + '/cloud', {
        headers: { cookie: 'session=owner-a' },
      });
      const dashboardHtml = await dashboard.text();
      expect(dashboard.status).toBe(200);
      expect(dashboardHtml).toContain('id="copy-pairing"');
      expect(dashboardHtml).toMatch(/id="copy-pairing"[^>]*disabled hidden/);
      expect(dashboardHtml).toContain('id="pairing-hint"');
      expect(dashboardHtml).toContain('Allow interactive with external');
      expect(dashboardHtml).toContain('restart EasyEDA or reload the web page');

      const codeRes = await send('/cloud/api/pairing-code', 'POST', 'session=owner-a');
      expect(codeRes.status).toBe(200);
      const code = (await codeRes.json()) as {
        code: string;
        requestId: string;
        expiresInSeconds: number;
      };
      expect(code.code).toMatch(/^EDA-[A-Z0-9]{8}$/);
      expect(code.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(code.expiresInSeconds).toBeLessThanOrEqual(600);
      const status = async (id: string, cookie: string) =>
        fetch(base + '/cloud/api/extensions?pairingRequestId=' + id, { headers: { cookie } });
      const secondCode = (await (
        await send('/cloud/api/pairing-code', 'POST', 'session=owner-a')
      ).json()) as { code: string; requestId: string };
      expect(secondCode.requestId).not.toBe(code.requestId);
      await expect((await status(code.requestId, 'session=owner-a')).json()).resolves.toMatchObject(
        { pairingStatus: 'pending' },
      );
      await expect((await status(code.requestId, 'session=owner-b')).json()).resolves.toMatchObject(
        { pairingStatus: 'unavailable' },
      );
      expect((await status(code.requestId, '')).status).toBe(401);
      await expect((await status('invalid', 'session=owner-a')).json()).resolves.toMatchObject({
        pairingStatus: 'unavailable',
      });
      await expect(
        (await status('00000000-0000-4000-8000-000000000000', 'session=owner-a')).json(),
      ).resolves.toMatchObject({
        pairingStatus: 'unavailable',
      });

      expect(
        gateway.completePairing({
          identity: { userId: 'owner-b', scopes: ['easyeda.read'] },
          code: code.code,
          sessionId: unpaired.sessionId,
        }),
      ).toBe(false);
      expect(
        gateway.completePairing({
          identity: { userId: 'owner-a', scopes: ['easyeda.read'] },
          code: code.code,
          sessionId: unpaired.sessionId,
        }),
      ).toBe(true);

      const redeemed = await status(code.requestId, 'session=owner-a');
      expect(redeemed.headers.get('cache-control')).toBe('no-store');
      const redeemedData = await redeemed.json();
      expect(redeemedData.pairingStatus).toBe('used');
      expect(JSON.stringify(redeemedData)).not.toContain(code.code);
      await expect(
        (await status(secondCode.requestId, 'session=owner-a')).json(),
      ).resolves.toMatchObject({ pairingStatus: 'pending' });
      await expect((await status(code.requestId, 'session=owner-b')).json()).resolves.toMatchObject(
        { pairingStatus: 'unavailable' },
      );

      const owner = await fetch(`${base}/cloud/api/extensions`, {
        headers: { cookie: 'session=owner-a' },
      });
      expect(owner.status).toBe(200);
      const sessions = (await owner.json()) as { sessions: Array<{ sessionId: string }> };
      expect(sessions.sessions).toHaveLength(1);
      expect(sessions.sessions[0]?.sessionId).toBe(unpaired.sessionId);
      const putSelection = async (cookie: string, site = base) =>
        fetch(`${base}/cloud/api/selection`, {
          method: 'PUT',
          headers: { cookie, origin: site, 'content-type': 'application/json' },
          body: JSON.stringify({
            sessionId: unpaired.sessionId,
            projectId: 'board-a',
            documentId: 'pcb-a',
          }),
        });
      expect((await putSelection('session=owner-a', 'https://attacker.example')).status).toBe(403);
      expect((await putSelection('session=owner-b')).status).toBe(404);
      const selected = await putSelection('session=owner-a');
      expect(selected.status).toBe(200);
      await expect(selected.json()).resolves.toMatchObject({
        selection: { sessionId: unpaired.sessionId, projectId: 'board-a' },
      });
      const ownerAfterSelection = await fetch(`${base}/cloud/api/extensions`, {
        headers: { cookie: 'session=owner-a' },
      });
      await expect(ownerAfterSelection.json()).resolves.toMatchObject({
        selection: { projectId: 'board-a' },
      });

      const outsider = await fetch(`${base}/cloud/api/extensions`, {
        headers: { cookie: 'session=owner-b' },
      });
      expect((await outsider.json()).sessions).toEqual([]);
      expect(
        (await send(`/cloud/api/extensions/${unpaired.sessionId}`, 'DELETE', 'session=owner-b'))
          .status,
      ).toBe(404);
      expect(
        (await send(`/cloud/api/extensions/${unpaired.sessionId}`, 'DELETE', 'session=owner-a'))
          .status,
      ).toBe(204);
      expect(gateway.listPairedExtensions({ userId: 'owner-a', scopes: ['easyeda.read'] })).toEqual(
        [],
      );
      expect(
        gateway.getSelectedProject({ userId: 'owner-a', scopes: ['easyeda.read'] }),
      ).toBeUndefined();

      // Removing access must invalidate the consumed code, but a fresh code must recover pairing.
      const replacement = gateway.registerExtension({
        connectionId: 'extension-2',
        mode: 'hosted',
        extensionVersion: '1.15.4',
        activeProject: {
          projectId: 'board-b',
          documentId: 'pcb-b',
          projectName: 'Replacement board',
          documentType: 'pcb',
        },
        dispatch: async (message) => ({
          version: message.version,
          type: 'tool_response',
          requestId: message.requestId,
          ok: true,
          result: null,
        }),
      });
      expect(
        gateway.completePairing({
          identity: { userId: 'owner-a', scopes: ['easyeda.read'] },
          code: code.code,
          sessionId: replacement.sessionId,
        }),
      ).toBe(false);

      const newCodeResponse = await send('/cloud/api/pairing-code', 'POST', 'session=owner-a');
      expect(newCodeResponse.status).toBe(200);
      const newCode = (await newCodeResponse.json()) as { code: string };
      expect(newCode.code).not.toBe(code.code);
      expect(
        gateway.completePairing({
          identity: { userId: 'owner-b', scopes: ['easyeda.read'] },
          code: newCode.code,
          sessionId: replacement.sessionId,
        }),
      ).toBe(false);
      expect(
        gateway.completePairing({
          identity: { userId: 'owner-a', scopes: ['easyeda.read'] },
          code: newCode.code,
          sessionId: replacement.sessionId,
        }),
      ).toBe(true);
      const reconnected = await fetch(`${base}/cloud/api/extensions`, {
        headers: { cookie: 'session=owner-a' },
      });
      expect(reconnected.status).toBe(200);
      const recovered = (await reconnected.json()) as {
        sessions: Array<{ sessionId: string }>;
      };
      expect(recovered.sessions.map((item) => item.sessionId)).toEqual([replacement.sessionId]);
    });
  });

  it('blocks MCP dispatch even with a single paired extension until the owner selects a project', async () => {
    await withPortal(async (base, gateway) => {
      const sent: string[] = [];
      const extension = gateway.registerExtension({
        connectionId: 'single-paired-extension',
        mode: 'hosted',
        extensionVersion: '1.15.4',
        activeProject: {
          projectId: 'pcb-one',
          documentId: 'pcb-doc-one',
          projectName: 'Disposable PCB',
          documentType: 'pcb',
        },
        dispatch: async (request) => {
          sent.push(request.toolName);
          return {
            protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
            type: 'tool_response',
            messageId: 'mock_response',
            sessionId: request.sessionId,
            requestMessageId: request.messageId,
            timestamp: new Date().toISOString(),
            ok: true,
            result: { checked: true },
            durationMs: 1,
          };
        },
      });
      const identity = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const code = gateway.createPairingCode({ identity });
      expect(gateway.completePairing({ identity, sessionId: extension.sessionId, code })).toBe(
        true,
      );
      await expect(
        gateway.routeToolRequest({
          identity,
          sessionId: extension.sessionId,
          riskLevel: 'read',
          toolName: 'schematic.listComponents',
        }),
      ).resolves.toMatchObject({ ok: false, status: 409, code: 'PROJECT_INACTIVE' });
      expect(sent).toHaveLength(0);

      const select = (documentId: string) =>
        fetch(`${base}/cloud/api/selection`, {
          method: 'PUT',
          headers: { cookie: 'session=owner-a', origin: base, 'content-type': 'application/json' },
          body: JSON.stringify({
            sessionId: extension.sessionId,
            projectId: 'pcb-one',
            documentId,
          }),
        });
      // The user saw the first board, but the editor switched before the click reached Cloud.
      gateway.router.updateActiveProject(extension.sessionId, {
        projectId: 'pcb-one',
        documentId: 'pcb-doc-two',
        documentType: 'pcb',
      });
      const stale = await select('pcb-doc-one');
      expect(stale.status).toBe(404);
      expect(gateway.getSelectedProject(identity)).toBeUndefined();
      expect(sent).toHaveLength(0);
      const response = await select('pcb-doc-two');
      expect(response.status).toBe(200);
      await expect(
        gateway.routeToolRequest({
          identity,
          sessionId: extension.sessionId,
          riskLevel: 'read',
          toolName: 'schematic.listComponents',
        }),
      ).resolves.toMatchObject({ ok: true, sessionId: extension.sessionId });
      expect(sent).toEqual(['schematic.listComponents']);
    });
  });

  it('rejects expired login links, missing consent clients, and untrusted portal commands', async () => {
    await withPortal(async (base) => {
      const signed =
        'client_id=valid&scope=easyeda.read&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&sig=valid';
      const badLogin = await fetch(`${base}/sign-in?client_id=forged`);
      expect(badLogin.status).toBe(400);
      const signedLogin = await fetch(`${base}/sign-in?${signed}`);
      expect(signedLogin.status).toBe(200);

      const unknownClient = await fetch(`${base}/consent?${signed}`, {
        headers: { cookie: 'session=owner-b' },
      });
      expect(unknownClient.status).toBe(404);

      for (const path of ['/cloud/api/clients', '/cloud/api/extensions']) {
        const anonymous = await fetch(`${base}${path}`);
        expect(anonymous.status).toBe(401);
        expect(anonymous.headers.get('cache-control')).toBe('no-store');
      }
      const ownerClients = await fetch(`${base}/cloud/api/clients`, {
        headers: { cookie: 'session=owner-a' },
      });
      expect(ownerClients.status).toBe(200);
      await expect(ownerClients.json()).resolves.toEqual({ clients: [] });

      const invalidSelection = await fetch(`${base}/cloud/api/selection`, {
        method: 'PUT',
        headers: { cookie: 'session=owner-a', origin: base, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'not-a-session' }),
      });
      expect(invalidSelection.status).toBe(400);
      const missingDocument = await fetch(`${base}/cloud/api/selection`, {
        method: 'PUT',
        headers: { cookie: 'session=owner-a', origin: base, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'sess_unknown' }),
      });
      expect(missingDocument.status).toBe(400);
      await expect(missingDocument.json()).resolves.toMatchObject({ code: 'DOCUMENT_REQUIRED' });
      const unpairedSelection = await fetch(`${base}/cloud/api/selection`, {
        method: 'PUT',
        headers: { cookie: 'session=owner-a', origin: base, 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'sess_unknown',
          projectId: 'project',
          documentId: 'sheet',
        }),
      });
      expect(unpairedSelection.status).toBe(404);

      const unknownRevoke = await fetch(`${base}/cloud/api/extensions/sess_unknown`, {
        method: 'DELETE',
        headers: { cookie: 'session=owner-a', origin: base },
      });
      expect(unknownRevoke.status).toBe(404);
      const missingOrigin = await fetch(`${base}/cloud/api/extensions/sess_unknown`, {
        method: 'DELETE',
        headers: { cookie: 'session=owner-a' },
      });
      expect(missingOrigin.status).toBe(403);
    });
  });

  it('does not expose the portal in the original no-account Local HTTP mode', async () => {
    const transport = createHttpTransport(EnvSchema.parse({ TRANSPORT: 'http' }));
    const server = http.createServer(transport.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('No test port');
      const response = await fetch(`http://127.0.0.1:${addr.port}/sign-in`);
      expect(response.status).toBe(404);
      const data = await fetch(`http://127.0.0.1:${addr.port}/cloud/api/me`);
      expect(data.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
