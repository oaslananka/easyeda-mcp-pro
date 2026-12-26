/** What the billing service says about one account. The numbers are managed there, never here. */
export interface AccountPlan {
  tier: 'free' | 'pro';
  /** Different projects per UTC month. */
  projectLimit: number;
  /** For display only: the tier already includes renewals and grace periods. */
  expiresAt: string | null;
  cancelled: boolean;
  /** Limit after an upgrade; null while no upgrade can be bought. */
  upgradeLimit: number | null;
}

export interface BillingSettings {
  url: string;
  token: string;
}

type BillingOperation = 'entitlement' | 'checkout' | 'portal';

interface CachedPlan {
  plan: AccountPlan | undefined;
  refreshAfter: number;
  /** When the service last answered. */
  confirmedAt: number;
}

const FRESH_MS = 60_000;
/** A purchase or cancellation can take a few seconds to reach the billing service. */
const CONFIRMING_FRESH_MS = 5_000;
const CONFIRMING_MS = 10 * 60_000;
const RETRY_MS = 15_000;
/** Keep the last answer this long while the billing service cannot be reached. */
const STALE_MS = 72 * 3_600_000;
const TIMEOUT_MS = 4_000;
const PAGE_TIMEOUT_MS = 12_000;
const MAX_REMEMBERED_ACCOUNTS = 5_000;

/** Billing is on only when both values are set, which a self-hosted installation never does. */
export function parseBillingSettings(
  env: Record<string, string | undefined>,
): BillingSettings | undefined {
  const url = (env.BILLING_SERVICE_URL ?? '').trim().replace(/\/+$/, '');
  const token = (env.BILLING_SERVICE_TOKEN ?? '').trim();
  if (!url || !token) return undefined;
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  if (parsed?.protocol !== 'https:' || parsed.username || parsed.password || parsed.search) {
    throw new Error('Hosted Cloud requires BILLING_SERVICE_URL to be a plain HTTPS address.');
  }
  return { url, token };
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** A limit of zero means the product is not set up yet, so no plan applies. */
function parsePlan(body: Record<string, unknown>): AccountPlan | undefined {
  if (body.tier !== 'free' && body.tier !== 'pro') throw new Error('Unexpected billing answer');
  if (body.limit === 0) return undefined;
  const projectLimit = positiveInteger(body.limit);
  if (projectLimit === null) throw new Error('Unexpected billing answer');
  return {
    tier: body.tier,
    projectLimit,
    expiresAt: typeof body.expires_at === 'string' ? body.expires_at : null,
    cancelled: body.cancelled === true,
    upgradeLimit: body.tier === 'free' ? positiveInteger(body.upgrade_limit) : null,
  };
}

/** Only the payment provider's own pages may be opened from a billing answer. */
function paymentPageUrl(value: unknown): string {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : undefined;
  const trustedHost = url?.hostname === 'polar.sh' || url?.hostname.endsWith('.polar.sh');
  if (url?.protocol !== 'https:' || !trustedHost || url.username || url.password) {
    throw new Error('Unexpected payment page address');
  }
  return url.href;
}

function rememberBounded<T>(entries: Map<string, T>, userId: string, value: T): void {
  entries.delete(userId);
  entries.set(userId, value);
  if (entries.size <= MAX_REMEMBERED_ACCOUNTS) return;
  const oldest = entries.keys().next().value;
  if (oldest !== undefined) entries.delete(oldest);
}

/** Client for the billing service. A service that cannot be reached never blocks an account. */
export class AccountPlans {
  private readonly cache = new Map<string, CachedPlan>();
  private readonly paymentPageOpenedAt = new Map<string, number>();

  constructor(
    private readonly settings: BillingSettings,
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  /** Undefined means that no plan, and therefore no limit, applies. */
  async current(userId: string): Promise<AccountPlan | undefined> {
    const cached = this.cache.get(userId);
    if (cached && this.now() < cached.refreshAfter) return cached.plan;
    try {
      const plan = parsePlan(await this.call('entitlement', userId, TIMEOUT_MS));
      const fresh = this.confirming(userId) ? CONFIRMING_FRESH_MS : FRESH_MS;
      this.remember(userId, plan, fresh, this.now());
      return plan;
    } catch {
      process.stderr.write('[Cloud billing] No usable answer; keeping the last known plan.\n');
      const usable = cached && this.now() - cached.confirmedAt < STALE_MS ? cached : undefined;
      this.remember(userId, usable?.plan, RETRY_MS, usable?.confirmedAt ?? 0);
      return usable?.plan;
    }
  }

  /** True for some minutes after a payment page was opened, while its result may still arrive. */
  confirming(userId: string): boolean {
    const openedAt = this.paymentPageOpenedAt.get(userId);
    if (openedAt === undefined) return false;
    if (this.now() - openedAt < CONFIRMING_MS) return true;
    this.paymentPageOpenedAt.delete(userId);
    return false;
  }

  /** Address of the payment provider's page where this account buys or manages a plan. */
  async paymentPage(kind: 'checkout' | 'portal', userId: string): Promise<string> {
    const url = paymentPageUrl((await this.call(kind, userId, PAGE_TIMEOUT_MS)).url);
    rememberBounded(this.paymentPageOpenedAt, userId, this.now());
    // Ask again on return, but keep the answer in case the service is down by then.
    const cached = this.cache.get(userId);
    if (cached) cached.refreshAfter = 0;
    return url;
  }

  private async call(
    operation: BillingOperation,
    userId: string,
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    const { url, token } = this.settings;
    const response = await this.request(`${url}/v1/products/easyeda-mcp-pro/${operation}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      // The buyer picks a plan on the payment page, which shows the prices.
      body: JSON.stringify({
        user_id: userId,
        ...(operation === 'checkout' ? { all_plans: true } : {}),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Billing service answered ${response.status}`);
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object') throw new Error('Unexpected billing answer');
    return body as Record<string, unknown>;
  }

  private remember(
    userId: string,
    plan: AccountPlan | undefined,
    freshMs: number,
    confirmedAt: number,
  ): void {
    rememberBounded(this.cache, userId, {
      plan,
      refreshAfter: this.now() + freshMs,
      confirmedAt,
    });
  }
}
