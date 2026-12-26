import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountPlans, parseBillingSettings } from '../../../src/cloud/account-plans.js';
import type { HostedAuth } from '../../../src/cloud/hosted-auth.js';
import { CLOUD_JS } from '../../../src/cloud/portal-assets.js';
import { mountHostedPortal } from '../../../src/cloud/portal.js';
import {
  HostedProjectAllowance,
  HostedProjectUsageStore,
} from '../../../src/cloud/project-usage.js';
import { detectUnknownEnvVars } from '../../../src/config/env.js';
import { RemoteGateway } from '../../../src/remote/gateway.js';
import type { RemoteIdentity } from '../../../src/remote/scope.js';

type Row = Record<string, unknown>;

const settings = { url: 'https://billing.example/sandbox', token: 'test-service-key' };
const DECEMBER = Date.parse('2026-12-20T10:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const free = (limit: number, upgrade: number | null = null) => ({
  tier: 'free',
  limit,
  expires_at: null,
  cancelled: false,
  upgrade_limit: upgrade,
});
const pro = (limit: number, cancelled = false) => ({
  tier: 'pro',
  limit,
  expires_at: '2027-01-20T10:00:00.000Z',
  cancelled,
  upgrade_limit: null,
});

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

/** A billing service whose answers the test sets. `undefined` means that it is down. */
function billing(entitlement: Row | undefined) {
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const state = {
    now: DECEMBER,
    entitlement,
    page: { url: 'https://sandbox.polar.sh/checkout/abc' } as Row | undefined,
  };
  const request = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    const body = String(url).endsWith('/entitlement') ? state.entitlement : state.page;
    return body
      ? new Response(JSON.stringify(body), { status: 200 })
      : new Response('{}', { status: 503 });
  });
  const database = new DatabaseSync(':memory:');
  cleanups.push(() => database.close());
  const clock = () => state.now;
  const plans = new AccountPlans(settings, request as unknown as typeof fetch, clock);
  const store = new HostedProjectUsageStore(database);
  const allowance = new HostedProjectAllowance(plans, store, clock);
  return { state, request, database, plans, store, allowance };
}

function editor(allowance?: HostedProjectAllowance) {
  const gateway = new RemoteGateway({ projectAllowance: allowance });
  gateway.requireExplicitProjectSelection();
  const reader: RemoteIdentity = { userId: 'owner', scopes: ['easyeda.read', 'easyeda.write'] };
  const requestApproval = vi.fn();
  const dispatch = vi.fn(async (request: Row) => ({
    protocolVersion: request.protocolVersion,
    type: 'tool_response',
    messageId: 'reply',
    requestMessageId: request.messageId,
    sessionId: request.sessionId,
    timestamp: new Date().toISOString(),
    ok: true,
    result: { items: [] },
    durationMs: 1,
  }));
  /** Links an editor that shows this project and selects it in Cloud. */
  const open = (projectId: string) => {
    const session = gateway.registerExtension({
      connectionId: `editor-${projectId}`,
      mode: 'self_hosted',
      extensionVersion: '1.0.0',
      activeProject: { projectId, documentId: 'board', documentType: 'pcb' },
      pairingCode: gateway.createPairingCode({ identity: reader }),
      dispatch: dispatch as never,
      requestApproval: requestApproval as never,
    });
    gateway.selectPairedProject(reader, session.sessionId, { projectId, documentId: 'board' });
  };
  const read = () =>
    gateway.routeToolRequest({
      identity: reader,
      toolName: 'pcb.listVias',
      riskLevel: 'read',
      input: {},
    });
  const change = () =>
    gateway.authorizeToolInvocation({
      identity: reader,
      toolName: 'easyeda_pcb_track_create',
      riskLevel: 'write',
      input: {},
    });
  return { open, read, change, dispatch, requestApproval };
}

describe('billing settings', () => {
  it('stays off unless both values are set, and accepts only a plain HTTPS address', () => {
    const { url: BILLING_SERVICE_URL, token: BILLING_SERVICE_TOKEN } = settings;
    expect(parseBillingSettings({})).toBeUndefined();
    expect(parseBillingSettings({ BILLING_SERVICE_URL })).toBeUndefined();
    expect(parseBillingSettings({ BILLING_SERVICE_URL: ' ', BILLING_SERVICE_TOKEN })).toBe(
      undefined,
    );
    expect(
      parseBillingSettings({
        BILLING_SERVICE_URL: ` ${BILLING_SERVICE_URL}/ `,
        BILLING_SERVICE_TOKEN: ` ${BILLING_SERVICE_TOKEN}\n`,
      }),
    ).toEqual(settings);
    for (const url of [
      'http://billing.example',
      'billing.example',
      'https://user:password@billing.example',
      'https://billing.example/?key=1',
    ]) {
      expect(() =>
        parseBillingSettings({ BILLING_SERVICE_URL: url, BILLING_SERVICE_TOKEN }),
      ).toThrow(/BILLING_SERVICE_URL/);
    }
    expect(detectUnknownEnvVars({ BILLING_SERVICE_URL, BILLING_SERVICE_TOKEN })).toEqual([]);
  });
});

describe('projects per month', () => {
  it('has no limit and makes no billing call without a billing service', async () => {
    const own = editor();
    for (const project of ['one', 'two', 'three']) {
      own.open(project);
      expect((await own.read()).ok).toBe(true);
    }
  });

  it('counts a project once and refuses only one more than the limit', async () => {
    const { allowance, state } = billing(free(2, 50));
    const own = editor(allowance);
    for (const project of ['one', 'two', 'one']) {
      own.open(project);
      expect(await own.read()).toMatchObject({ ok: true });
      expect(await own.read()).toMatchObject({ ok: true });
    }
    expect(await allowance.status('owner')).toMatchObject({ used: 2, limit: 2, tier: 'free' });

    own.open('three');
    own.dispatch.mockClear();
    const refused = await own.read();
    expect(refused).toMatchObject({ ok: false, status: 403, code: 'PLAN_LIMIT_REACHED' });
    expect(own.dispatch).not.toHaveBeenCalled();
    if (refused.ok) throw new Error('Expected a refusal');
    expect(refused.message).toContain('2 different EasyEDA projects per month');
    expect(refused.message).toContain('2027-01-01');
    expect(refused.message).not.toMatch(/upgrade|pro\b|\bbuy|price|50/i);

    // A new month starts from zero and forgets the old one.
    state.now = Date.parse('2027-01-01T00:00:01.000Z');
    expect(await own.read()).toMatchObject({ ok: true });
    expect(await allowance.status('owner')).toMatchObject({ used: 1 });
  });

  it('refuses a change before anyone is asked to approve it', async () => {
    const { allowance } = billing(free(1));
    const own = editor(allowance);
    own.open('one');
    await own.read();
    own.open('two');
    expect(await own.change()).toMatchObject({ ok: false, code: 'PLAN_LIMIT_REACHED' });
    expect(own.requestApproval).not.toHaveBeenCalled();
    expect((await allowance.status('owner'))?.used).toBe(1);
  });

  it('gives the last place to only one of two calls at once', async () => {
    const { allowance } = billing(free(1));
    const answers = await Promise.all([
      allowance.use('owner', 'one'),
      allowance.use('owner', 'two'),
      allowance.use('other', 'three'),
    ]);
    expect(answers.filter(Boolean)).toEqual([{ limit: 1, resetsAt: '2027-01-01T00:00:00.000Z' }]);
    expect(answers[2]).toBeUndefined();
  });

  it('uses the Pro limit, and keeps used projects working above a lowered one', async () => {
    const { allowance, state } = billing(pro(3));
    for (const project of ['one', 'two', 'three']) {
      expect(await allowance.check('owner', project)).toBeUndefined();
      expect(await allowance.use('owner', project)).toBeUndefined();
    }
    state.entitlement = free(1, 3);
    state.now += 2 * MINUTE;
    expect(await allowance.use('owner', 'three')).toBeUndefined();
    expect(await allowance.check('owner', 'three')).toBeUndefined();
    expect(await allowance.use('owner', 'four')).toMatchObject({ limit: 1 });
    expect(await allowance.check('owner', 'four')).toMatchObject({ limit: 1 });
    expect(await allowance.status('owner')).toMatchObject({ used: 3, limit: 1 });
  });

  it('applies no plan while the product is not set up', async () => {
    const { allowance } = billing(free(0));
    for (const project of ['one', 'two', 'three'])
      expect(await allowance.use('owner', project)).toBeUndefined();
    expect(await allowance.status('owner')).toBeUndefined();
  });

  it('stores no project ID', async () => {
    const { allowance, database } = billing(free(5));
    await allowance.use('owner', 'secret-project');
    await allowance.use('other', 'secret-project');
    const rows = database.prepare('SELECT * FROM hosted_project_usage_monthly').all() as Row[];
    expect(JSON.stringify(rows)).not.toContain('secret-project');
    expect(new Set(rows.map((row) => row.project_hash)).size).toBe(2);
  });
});

describe('billing service client', () => {
  it('sends the account ID and the key, and asks again after a minute', async () => {
    const { plans, request, state } = billing(free(2, 50));
    expect(await plans.current('owner')).toEqual({
      tier: 'free',
      projectLimit: 2,
      expiresAt: null,
      cancelled: false,
      upgradeLimit: 50,
    });
    await plans.current('owner');
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init] = request.mock.calls[0] ?? [];
    expect(url).toBe('https://billing.example/sandbox/v1/products/easyeda-mcp-pro/entitlement');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', body: '{"user_id":"owner"}' });
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-service-key');
    state.now += MINUTE;
    await plans.current('owner');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('never locks an account out when the service is down', async () => {
    const fresh = billing(undefined);
    expect(await fresh.plans.current('owner')).toBeUndefined();
    expect(await fresh.allowance.use('owner', 'one')).toBeUndefined();

    const { plans, state } = billing(pro(50));
    await plans.current('owner');
    state.entitlement = undefined;
    state.now += 71 * HOUR;
    expect(await plans.current('owner')).toMatchObject({ tier: 'pro', projectLimit: 50 });
    state.now += 2 * HOUR;
    expect(await plans.current('owner')).toBeUndefined();
  });

  it.each([{ tier: 'gold', limit: 5 }, { tier: 'free', limit: -1 }, { tier: 'free' }])(
    'treats the answer %o as an outage',
    async (answer) => {
      const { plans, state } = billing(free(2));
      await plans.current('owner');
      state.entitlement = answer;
      state.now += MINUTE;
      expect(await plans.current('owner')).toMatchObject({ projectLimit: 2 });
    },
  );

  it('opens only pages of the payment provider', async () => {
    const { plans, request, state } = billing(free(2, 50));
    expect(await plans.paymentPage('checkout', 'owner')).toBe(
      'https://sandbox.polar.sh/checkout/abc',
    );
    expect(request.mock.calls[0]?.[1]?.body).toBe('{"user_id":"owner","all_plans":true}');
    for (const url of [
      'https://polar.sh.example/checkout',
      'https://notpolar.sh/checkout',
      'http://polar.sh/checkout',
      'https://user@polar.sh/checkout',
      'javascript:alert(1)',
      undefined,
    ]) {
      state.page = { url };
      await expect(plans.paymentPage('portal', 'owner')).rejects.toThrow('payment page');
    }
  });

  it('asks more often for some minutes after a payment page was opened', async () => {
    const { plans, state } = billing(free(2, 50));
    await plans.current('owner');
    await plans.paymentPage('checkout', 'owner');
    expect(await plans.current('owner')).toMatchObject({ tier: 'free' });
    state.entitlement = pro(50);
    state.now += 5_000;
    expect(await plans.current('owner')).toMatchObject({ tier: 'pro' });
    expect(plans.confirming('owner')).toBe(true);
    expect(plans.confirming('other')).toBe(false);
    state.now += 10 * MINUTE;
    expect(plans.confirming('owner')).toBe(false);
  });
});

async function portal(allowance?: HostedProjectAllowance) {
  const app = express();
  const auth = {
    origin: 'http://cloud.example',
    options: {},
    getSessionUser: async (headers: Headers) =>
      headers.get('cookie') === 'session=owner' ? { id: 'owner', name: 'Owner' } : null,
  } as unknown as HostedAuth;
  app.use(express.json());
  mountHostedPortal(app, auth, new RemoteGateway(), undefined, undefined, allowance);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  cleanups.push(() => void server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const send = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
    fetch(base + path, {
      redirect: 'manual',
      method: init.method ?? 'GET',
      headers: { cookie: 'session=owner', ...init.headers },
    });
  const buy = (kind: string, headers: Record<string, string> = { origin: auth.origin }) =>
    send(`/cloud/api/billing/${kind}`, { method: 'POST', headers });
  return { send, buy };
}

describe('plan and payment routes', () => {
  it('shows the plan and opens payment pages only for the signed-in owner', async () => {
    const { allowance, state } = billing(free(2, 50));
    await allowance.use('owner', 'one');
    const { send, buy } = await portal(allowance);
    const plan = await send('/cloud/api/plan');
    expect(plan.headers.get('cache-control')).toBe('no-store');
    expect(await plan.json()).toEqual({
      plan: {
        tier: 'free',
        used: 1,
        limit: 2,
        resetsAt: '2027-01-01T00:00:00.000Z',
        expiresAt: null,
        cancelled: false,
        upgradeLimit: 50,
        confirming: false,
      },
    });
    expect(await (await buy('checkout')).json()).toEqual({
      url: 'https://sandbox.polar.sh/checkout/abc',
    });
    expect((await buy('portal')).status).toBe(200);

    expect((await send('/cloud/api/plan', { headers: { cookie: '' } })).status).toBe(401);
    expect((await buy('checkout', { origin: 'https://evil.example' })).status).toBe(403);
    expect((await buy('checkout', {})).status).toBe(403);
    expect((await buy('checkout', { origin: 'http://cloud.example', cookie: '' })).status).toBe(
      401,
    );
    state.page = undefined;
    const down = await buy('checkout');
    expect(down.status).toBe(503);
    expect(await down.json()).toMatchObject({ code: 'BILLING_UNAVAILABLE' });
  });

  it('offers nothing without a billing service', async () => {
    const { send, buy } = await portal();
    expect(await (await send('/cloud/api/plan')).json()).toEqual({ plan: null });
    expect((await buy('checkout')).status).toBe(404);
  });

  it("drops the payment provider's token from the address", async () => {
    const { send } = await portal();
    const response = await send('/cloud?customer_session_token=abc');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/cloud#usage-title');
  });
});

async function workspace(plan: Row | null, page: Row = { url: 'https://polar.sh/pay' }) {
  const elements = new Map<string, Row>();
  const listeners = new Map<string, () => Promise<void>>();
  const redirects: string[] = [];
  const posted: string[] = [];
  const timers: number[] = [];
  const element = (id: string): Row => {
    const known = elements.get(id);
    if (known) return known;
    const created: Row = {
      textContent: '',
      dataset: id === 'cloud-root' ? { page: 'account' } : {},
      hidden: id === 'plan-box',
      classList: { add() {}, remove() {} },
      setAttribute() {},
      replaceChildren() {},
      appendChild() {},
      addEventListener(event: string, run: () => Promise<void>) {
        listeners.set(`${id}:${event}`, run);
      },
    };
    elements.set(id, created);
    return created;
  };
  const answers: Record<string, unknown> = {
    '/cloud/api/me': { user: { name: 'Owner' } },
    '/cloud/api/extensions': { sessions: [], selection: null },
    '/cloud/api/clients': { clients: [] },
    '/cloud/api/plan': { plan },
    '/cloud/api/usage': {
      total: 7,
      succeeded: 7,
      failed: 0,
      monthly: {
        total: 7,
        referenceAllowance: 10_000,
        enforcement: false,
        resetsAt: '2027-01-01T00:00:00.000Z',
      },
    },
  };
  runInNewContext(CLOUD_JS, {
    document: {
      hidden: false,
      getElementById: element,
      createElement: () => element('created'),
      addEventListener() {},
      removeEventListener() {},
    },
    window: {
      location: {
        search: '',
        origin: 'https://cloud.example',
        assign: (u: string) => redirects.push(u),
      },
      addEventListener() {},
      removeEventListener() {},
    },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout: (_run: () => void, delay: number) => timers.push(delay),
    clearTimeout() {},
    fetch: async (url: string) => {
      if (url.startsWith('/cloud/api/billing/')) posted.push(url);
      const body = url.startsWith('/cloud/api/billing/') ? page : answers[url];
      return { ok: true, status: 200, json: async () => body };
    },
    navigator: {},
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const text = (id: string) => String(element(id).textContent);
  const click = (id: string) => listeners.get(`${id}:click`)?.();
  return { element, text, click, redirects, posted, timers };
}

describe('plan in the workspace', () => {
  const status = {
    tier: 'free',
    used: 2,
    limit: 2,
    resetsAt: '2027-01-01T00:00:00.000Z',
    expiresAt: null,
    cancelled: false,
    upgradeLimit: 50,
    confirming: false,
  };

  it('keeps the tool-call counter when there are no plans', async () => {
    const page = await workspace(null);
    expect(page.element('plan-box').hidden).toBe(true);
    expect(page.text('monthly-count')).toContain('reference calls');
  });

  it('shows a full free plan and opens the payment page', async () => {
    const page = await workspace(status);
    expect(page.element('plan-box').hidden).toBe(false);
    expect(page.text('plan-name')).toBe('Free');
    expect(page.text('plan-used')).toBe('2 of 2');
    expect(page.text('plan-detail')).toContain('No room for another project');
    expect(page.text('plan-detail')).toContain('50 projects a month');
    expect(page.text('monthly-count')).toBe('2 of 2 projects');
    expect(page.text('usage-monthly-reference')).toBe(' tool calls');
    expect(page.element('plan-upgrade').hidden).toBe(false);
    expect(page.element('plan-manage').hidden).toBe(true);
    expect(page.element('account-delete-plan').hidden).toBe(true);
    expect(page.timers).toEqual([]);
    await page.click('plan-upgrade');
    expect(page.posted).toEqual(['/cloud/api/billing/checkout']);
    expect(page.redirects).toEqual(['https://polar.sh/pay']);
  });

  it('shows Pro, the running confirmation and the warning before account deletion', async () => {
    const page = await workspace({
      ...status,
      tier: 'pro',
      limit: 50,
      upgradeLimit: null,
      confirming: true,
    });
    expect(page.text('plan-name')).toBe('Pro');
    expect(page.element('plan-upgrade').hidden).toBe(true);
    expect(page.element('plan-manage').hidden).toBe(false);
    expect(page.element('plan-confirming').hidden).toBe(false);
    expect(page.element('account-delete-plan').hidden).toBe(false);
    expect(page.timers).toEqual([5000]);
    await page.click('plan-manage');
    expect(page.posted).toEqual(['/cloud/api/billing/portal']);
  });

  it('says until when a cancelled plan stays active', async () => {
    const page = await workspace({
      ...status,
      tier: 'pro',
      upgradeLimit: null,
      cancelled: true,
      expiresAt: '2027-01-20T10:00:00.000Z',
    });
    expect(page.text('plan-detail')).toMatch(/cancelled and stays active until .*2027/);
    expect(page.element('account-delete-plan').hidden).toBe(true);
  });
});
