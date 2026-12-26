import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ProjectAllowanceRefusal,
  RemoteProjectAllowance,
} from '../remote/project-allowance.js';
import type { AccountPlan, AccountPlans } from './account-plans.js';
import { utcMonth } from './usage.js';

/** What the owner sees about their plan. */
export interface HostedPlanStatus {
  tier: AccountPlan['tier'];
  used: number;
  limit: number;
  resetsAt: string;
  expiresAt: string | null;
  cancelled: boolean;
  upgradeLimit: number | null;
  /** A payment page was opened recently, so a change may still arrive. */
  confirming: boolean;
}

/**
 * The different projects each account used in the current UTC month. A project is
 * stored only as a hash bound to its account, and earlier months are removed.
 */
export class HostedProjectUsageStore {
  constructor(private readonly database: DatabaseSync) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS hosted_project_usage_monthly (
        user_id TEXT NOT NULL,
        period TEXT NOT NULL,
        project_hash TEXT NOT NULL,
        PRIMARY KEY (user_id, period, project_hash)
      )
    `);
  }

  count(userId: string, period: string): number {
    const row = this.database
      .prepare(
        'SELECT COUNT(*) AS used FROM hosted_project_usage_monthly WHERE user_id = ? AND period = ?',
      )
      .get(userId, period) as { used: number };
    return row.used;
  }

  has(userId: string, period: string, projectId: string): boolean {
    return Boolean(
      this.database
        .prepare(
          'SELECT 1 FROM hosted_project_usage_monthly WHERE user_id = ? AND period = ? AND project_hash = ?',
        )
        .get(userId, period, this.hash(userId, projectId)),
    );
  }

  /** Counts and inserts in one statement, so that two calls at once cannot share the last place. */
  add(userId: string, period: string, projectId: string, limit: number): boolean {
    const added = this.database
      .prepare(
        'INSERT INTO hosted_project_usage_monthly (user_id, period, project_hash) SELECT ?, ?, ? ' +
          'WHERE (SELECT COUNT(*) FROM hosted_project_usage_monthly WHERE user_id = ? AND period = ?) < ?',
      )
      .run(userId, period, this.hash(userId, projectId), userId, period, limit);
    if (Number(added.changes) !== 1) return false;
    this.database
      .prepare('DELETE FROM hosted_project_usage_monthly WHERE user_id = ? AND period < ?')
      .run(userId, period);
    return true;
  }

  private hash(userId: string, projectId: string): string {
    return createHash('sha256')
      .update(JSON.stringify([userId, projectId]))
      .digest('hex');
  }
}

/** Applies the plan from the billing service to the projects that AI apps work on. */
export class HostedProjectAllowance implements RemoteProjectAllowance {
  constructor(
    readonly plans: AccountPlans,
    private readonly store: HostedProjectUsageStore,
    private readonly now: () => number = Date.now,
  ) {}

  async check(userId: string, projectId: string): Promise<ProjectAllowanceRefusal | undefined> {
    const plan = await this.plans.current(userId);
    const { period, resetsAt } = utcMonth(new Date(this.now()));
    if (!plan || this.store.has(userId, period, projectId)) return undefined;
    if (this.store.count(userId, period) < plan.projectLimit) return undefined;
    return { limit: plan.projectLimit, resetsAt };
  }

  async use(userId: string, projectId: string): Promise<ProjectAllowanceRefusal | undefined> {
    const known = utcMonth(new Date(this.now()));
    if (this.store.has(userId, known.period, projectId)) return undefined;
    const plan = await this.plans.current(userId);
    // No await below: the check and the count belong together.
    const { period, resetsAt } = utcMonth(new Date(this.now()));
    if (this.store.has(userId, period, projectId)) return undefined;
    // Without a plan nothing is refused, but the month stays complete for when one applies.
    const limit = plan?.projectLimit ?? Number.MAX_SAFE_INTEGER;
    return this.store.add(userId, period, projectId, limit) ? undefined : { limit, resetsAt };
  }

  async status(userId: string): Promise<HostedPlanStatus | undefined> {
    const plan = await this.plans.current(userId);
    if (!plan) return undefined;
    const { period, resetsAt } = utcMonth(new Date(this.now()));
    return {
      tier: plan.tier,
      used: this.store.count(userId, period),
      limit: plan.projectLimit,
      resetsAt,
      expiresAt: plan.expiresAt,
      cancelled: plan.cancelled,
      upgradeLimit: plan.upgradeLimit,
      confirming: this.plans.confirming(userId),
    };
  }
}
