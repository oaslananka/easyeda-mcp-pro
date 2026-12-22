import { z } from 'zod';
import type { ContextComponent, NativeComponent } from '../pcb-layout/placement-context.js';
import {
  buildPlanModel,
  describePlan,
  isPlanIssue,
  searchPlacement,
  type MeasuredConstraint,
  type PlanConstraint,
  type PlanModel,
  type PlanReport,
  type PlanSettings,
  type PlanSolution,
} from '../pcb-layout/placement-plan.js';
import {
  derivePlacementRules,
  mergeConstraints,
  netWeight,
} from '../pcb-layout/placement-rules.js';
import {
  readComponentPoses,
  readPlacementContext,
  type PlacementContextInput,
  type PlacementContextOutput,
} from './L1_pcb_placement_context.js';
import { type ToolRegistry } from './registry.js';
import type { ToolContext } from './types.js';

export const PLACEMENT_PLAN_TOOL = 'easyeda_pcb_plan_placement';

/** easyeda_pcb_place_batch takes at most this many placements per call. */
const BATCH_SIZE = 64;
const DEFAULT_BUDGET_MS = 45_000;
const POSITION_TOLERANCE_MIL = 0.001;

/** Seeds, iterations per movable part and the cap on iterations per seed. */
const EFFORT = {
  quick: { seeds: 2, perPart: 1500, cap: 60_000 },
  standard: { seeds: 4, perPart: 5000, cap: 120_000 },
  thorough: { seeds: 8, perPart: 15_000, cap: 240_000 },
} as const;

const designator = z.string().trim().min(1).max(64);
const padNumber = z.string().trim().min(1).max(32);

const constraintInput = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('edge'),
      ref: designator.describe('Designator of the component to put on a board edge.'),
      edge: z.enum(['left', 'right', 'top', 'bottom', 'any']).default('any'),
    })
    .strict(),
  z
    .object({
      type: z.literal('near'),
      ref: designator.describe('Designator of the component to bring close.'),
      refPad: padNumber
        .optional()
        .describe('Pad of ref to measure from; its body centre if omitted.'),
      to: designator.describe('Designator of the component it should be close to.'),
      toPad: padNumber.optional().describe('Pad of to to measure to; its body centre if omitted.'),
      weight: z.number().min(1).max(10).default(5),
    })
    .strict(),
  z
    .object({
      type: z.literal('apart'),
      ref: designator,
      from: designator,
      minMm: z.number().min(0.1).max(500).describe('Smallest gap between the two bodies.'),
    })
    .strict(),
  z.object({ type: z.literal('center'), ref: designator }).strict(),
]);

const planInput = z
  .object({
    projectId: z.string().trim().min(1).describe('EasyEDA project UUID of the focused PCB.'),
    expectedPcbUuid: z
      .string()
      .trim()
      .min(1)
      .describe('Focused PCB document UUID; every read is refused on any other focused document.'),
    constraints: z
      .array(constraintInput)
      .max(200)
      .default([])
      .describe('What the layout must respect, by designator: edge, near, apart or center.'),
    keep: z
      .array(designator)
      .max(200)
      .default([])
      .describe('Designators to leave exactly where they are.'),
    deriveRules: z
      .boolean()
      .default(true)
      .describe('Add layout habits read from designator prefixes and net names; each is reported.'),
    start: z
      .enum(['auto', 'scratch', 'current'])
      .default('auto')
      .describe(
        'scratch ignores current positions; current adjusts them; auto picks by the board.',
      ),
    effort: z
      .enum(['quick', 'standard', 'thorough'])
      .default('standard')
      .describe('How many seeds run and for how long: 2, 4 or 8 seeds.'),
    seed: z
      .number()
      .int()
      .min(1)
      .max(1_000_000)
      .default(1)
      .describe('First seed of the search; the same seed repeats the same plan.'),
    rotate: z.boolean().default(true).describe('Allow quarter-turn rotations.'),
    gridMm: z.number().min(0.05).max(5).default(0.25).describe('Grid the origins snap to.'),
    clearanceMm: z.number().min(0).max(10).default(0.3).describe('Gap kept between bodies.'),
    edgeMarginMm: z.number().min(0).max(20).default(0.5).describe('Gap kept to the board edge.'),
    maxComponents: z
      .number()
      .int()
      .min(1)
      .max(150)
      .default(60)
      .describe('Refuse boards with more components instead of planning a part of them.'),
  })
  .strict();

type PlanToolInput = z.infer<typeof planInput>;

const boundsSchema = z.object({
  min_x: z.number(),
  min_y: z.number(),
  max_x: z.number(),
  max_y: z.number(),
});

const planOutput = z.object({
  project_id: z.string(),
  pcb_uuid: z.string(),
  success: z.boolean(),
  status: z.enum([
    'ok',
    'target_unverified',
    'too_many_components',
    'read_failed',
    'changed_during_read',
    'unsupported_outline',
    'no_movable_components',
    'invalid_constraint',
    'no_feasible_plan',
    'budget_exceeded',
  ]),
  failed_step: z
    .enum(['target', 'components', 'bounds', 'pads', 'outline', 'constraints', 'search', 'recheck'])
    .optional(),
  error: z.string().optional(),
  unit: z.literal('mil').optional(),
  axes: z
    .object({ x: z.literal('right'), y: z.literal('up'), rotation: z.literal('counter-clockwise') })
    .optional(),
  board: z.object({ bounds: boundsSchema, width_mm: z.number(), height_mm: z.number() }).optional(),
  settings: z
    .object({
      start: z.enum(['scratch', 'current']),
      effort: z.enum(['quick', 'standard', 'thorough']),
      seed: z.number().int(),
      seeds: z.number().int(),
      iterations_per_seed: z.number().int(),
      rotate: z.boolean(),
      grid_mm: z.number(),
      clearance_mm: z.number(),
      edge_margin_mm: z.number(),
      derive_rules: z.boolean(),
    })
    .optional(),
  placements: z
    .array(
      z.object({
        primitive_id: z.string(),
        designator: z.string(),
        x: z.number(),
        y: z.number(),
        rotation: z.number(),
        moved: z.boolean(),
        bounds: boundsSchema,
      }),
    )
    .optional(),
  kept: z
    .array(
      z.object({
        primitive_id: z.string(),
        designator: z.string(),
        reason: z.enum(['locked', 'not_top_side', 'requested']),
      }),
    )
    .optional(),
  constraints: z
    .array(
      z.object({
        type: z.enum(['edge', 'near', 'apart', 'center']),
        source: z.enum(['user', 'derived']),
        rule: z.string(),
        ref: z.string(),
        ref_pad: z.string().optional(),
        to: z.string().optional(),
        to_pad: z.string().optional(),
        from: z.string().optional(),
        edge: z.enum(['left', 'right', 'top', 'bottom', 'any']).optional(),
        min_mm: z.number().optional(),
        weight: z.number().optional(),
        distance_mm: z.number().optional(),
        edge_reached: z.enum(['left', 'right', 'top', 'bottom']).optional(),
        gap_mm: z.number().optional(),
        facing_out: z.boolean().optional(),
        offset_mm: z.number().optional(),
        satisfied: z.boolean().optional(),
      }),
    )
    .optional(),
  conflicts: z
    .object({
      overlaps: z.array(z.tuple([z.string(), z.string()])),
      outside: z.array(z.string()),
      too_close: z.array(z.tuple([z.string(), z.string()])),
    })
    .optional(),
  metrics: z
    .object({
      movable_count: z.number().int().nonnegative(),
      moved_count: z.number().int().nonnegative(),
      estimated_ratline_before_mm: z.number().nonnegative(),
      estimated_ratline_after_mm: z.number().nonnegative(),
      best_seed: z.number().int(),
      seed_costs: z.array(z.number()),
    })
    .optional(),
  batches: z
    .array(
      z
        .array(
          z.object({
            primitiveId: z.string(),
            x: z.number(),
            y: z.number(),
            rotation: z.number(),
          }),
        )
        .max(BATCH_SIZE),
    )
    .optional(),
});

type PlanToolOutput = z.infer<typeof planOutput>;
type Status = PlanToolOutput['status'];
type Step = NonNullable<PlanToolOutput['failed_step']>;
type OkContext = PlacementContextOutput & { components: ContextComponent[] };
type PlanResult = Omit<PlanToolOutput, 'project_id' | 'pcb_uuid'>;

interface Refusal {
  refused: true;
  status: Status;
  step: Step;
  message: string;
  conflicts?: PlanToolOutput['conflicts'];
}

function refuse(status: Status, step: Step, message: string): Refusal {
  return { refused: true, status, step, message };
}

function isRefusal(value: object): value is Refusal {
  return 'refused' in value;
}

function contextInput(input: PlanToolInput): PlacementContextInput {
  return {
    projectId: input.projectId,
    expectedPcbUuid: input.expectedPcbUuid,
    includeRatlines: false,
    maxComponents: input.maxComponents,
  };
}

function requested(input: PlanToolInput): PlanConstraint[] {
  return input.constraints.map((constraint) => ({
    ...constraint,
    source: 'user',
    rule: 'requested',
  }));
}

/** Adjust a board that is already laid out; start over when parts still wait outside it. */
function resolveStart(
  input: PlanToolInput,
  components: readonly ContextComponent[],
): 'scratch' | 'current' {
  if (input.start !== 'auto') return input.start;
  const keep = new Set(input.keep);
  const waiting = components.some(
    (component) =>
      !component.locked &&
      component.side === 'top' &&
      !keep.has(component.designator ?? '') &&
      component.inside_outline !== true,
  );
  return waiting ? 'scratch' : 'current';
}

function buildModel(input: PlanToolInput, context: OkContext): PlanModel | Refusal {
  const { outline, components } = context;
  if (outline?.status !== 'verified' || outline.shape !== 'rectangle' || !outline.bounds) {
    return refuse(
      'unsupported_outline',
      'outline',
      'Planning needs a verified rectangular board outline.',
    );
  }
  const derived = input.deriveRules ? derivePlacementRules(components) : [];
  const effort = EFFORT[input.effort];
  const settings: PlanSettings = {
    gridMm: input.gridMm,
    clearanceMm: input.clearanceMm,
    edgeMarginMm: input.edgeMarginMm,
    rotate: input.rotate,
    start: resolveStart(input, components),
    seed: input.seed,
    seeds: effort.seeds,
    iterations: 0,
  };
  const model = buildPlanModel({
    components,
    board: outline.bounds,
    constraints: mergeConstraints(derived, requested(input)),
    keep: input.keep,
    netWeight,
    settings,
  });
  if (isPlanIssue(model)) {
    return refuse('invalid_constraint', 'constraints', `${model.issue}: ${model.detail}`);
  }
  if (model.movable.length === 0) {
    return refuse(
      'no_movable_components',
      'components',
      'Every component is locked, kept or not on the top side.',
    );
  }
  settings.iterations = Math.min(effort.perPart * model.movable.length, effort.cap);
  return model;
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Runs the search in slices so the bridge connection keeps being served while it works. */
async function search(model: PlanModel, budgetMs: number): Promise<PlanSolution | Refusal> {
  const started = Date.now();
  const slices = searchPlacement(model);
  let step = slices.next();
  while (step.done !== true) {
    if (Date.now() - started >= budgetMs) {
      return refuse(
        'budget_exceeded',
        'search',
        'The search did not finish in time; lower effort or the number of components.',
      );
    }
    await nextTurn();
    step = slices.next();
  }
  return step.value;
}

function samePose(before: ContextComponent, after: NativeComponent | undefined): boolean {
  return (
    after !== undefined &&
    Math.abs(after.x - before.x) <= POSITION_TOLERANCE_MIL &&
    Math.abs(after.y - before.y) <= POSITION_TOLERANCE_MIL &&
    ((after.rotation % 360) + 360) % 360 === before.rotation &&
    after.locked === before.locked
  );
}

/** A plan is only worth returning for the board it was computed from. */
async function unchanged(
  ctx: ToolContext,
  input: PlanToolInput,
  context: OkContext,
): Promise<boolean> {
  const poses = await readComponentPoses(ctx, contextInput(input));
  const byId = new Map((poses ?? []).map((pose) => [pose.primitiveId, pose]));
  return (
    poses?.length === context.components.length &&
    context.components.every((component) => samePose(component, byId.get(component.primitive_id)))
  );
}

function constraintOutput(
  constraint: MeasuredConstraint,
): NonNullable<PlanToolOutput['constraints']>[number] {
  const { type, source, rule, ref } = constraint;
  const measured = {
    distance_mm: constraint.distance_mm,
    edge_reached: constraint.edge_reached,
    gap_mm: constraint.gap_mm,
    facing_out: constraint.facing_out,
    offset_mm: constraint.offset_mm,
    satisfied: constraint.satisfied,
  };
  const base = { type, source, rule, ref, ...measured };
  if (constraint.type === 'near') {
    const { refPad, to, toPad, weight } = constraint;
    return { ...base, ref_pad: refPad, to, to_pad: toPad, weight };
  }
  if (constraint.type === 'apart')
    return { ...base, from: constraint.from, min_mm: constraint.minMm };
  return constraint.type === 'edge' ? { ...base, edge: constraint.edge } : base;
}

function batches(report: PlanReport): NonNullable<PlanToolOutput['batches']> {
  const moves = report.parts
    .filter((part) => part.moved)
    .map((part) => ({
      primitiveId: part.primitive_id,
      x: part.x,
      y: part.y,
      rotation: part.rotation,
    }));
  const chunks: NonNullable<PlanToolOutput['batches']> = [];
  for (let start = 0; start < moves.length; start += BATCH_SIZE) {
    chunks.push(moves.slice(start, start + BATCH_SIZE));
  }
  return chunks;
}

function planBody(
  input: PlanToolInput,
  model: PlanModel,
  report: PlanReport,
): Partial<PlanToolOutput> {
  const { board, settings } = model;
  const placed = report.parts.filter((part) => part.kept === undefined);
  return {
    unit: 'mil',
    axes: { x: 'right', y: 'up', rotation: 'counter-clockwise' },
    board: {
      bounds: board,
      width_mm: Math.round((board.max_x - board.min_x) * 25.4) / 1000,
      height_mm: Math.round((board.max_y - board.min_y) * 25.4) / 1000,
    },
    settings: {
      start: settings.start,
      effort: input.effort,
      seed: settings.seed,
      seeds: settings.seeds,
      iterations_per_seed: settings.iterations,
      rotate: settings.rotate,
      grid_mm: settings.gridMm,
      clearance_mm: settings.clearanceMm,
      edge_margin_mm: settings.edgeMarginMm,
      derive_rules: input.deriveRules,
    },
    placements: placed.map(({ primitive_id, designator: name, x, y, rotation, moved, bounds }) => ({
      primitive_id,
      designator: name,
      x,
      y,
      rotation,
      moved,
      bounds,
    })),
    kept: report.parts.flatMap((part) =>
      part.kept
        ? [{ primitive_id: part.primitive_id, designator: part.designator, reason: part.kept }]
        : [],
    ),
    constraints: report.constraints.map(constraintOutput),
    metrics: {
      movable_count: placed.length,
      moved_count: placed.filter((part) => part.moved).length,
      estimated_ratline_before_mm: report.ratline_before_mm,
      estimated_ratline_after_mm: report.ratline_after_mm,
      best_seed: report.seed,
      seed_costs: report.seed_costs,
    },
    batches: batches(report),
  };
}

async function plan(
  ctx: ToolContext,
  input: PlanToolInput,
  budgetMs: number,
): Promise<PlanResult | Refusal> {
  const context = await readPlacementContext(ctx, contextInput(input));
  if (!context.success) {
    return {
      success: false,
      status: context.status,
      ...(context.failed_step ? { failed_step: context.failed_step } : {}),
      error: context.error,
    };
  }
  const read = context as OkContext;
  const model = buildModel(input, read);
  if (isRefusal(model)) return model;
  const solution = await search(model, budgetMs);
  if (isRefusal(solution)) return solution;
  const report = describePlan(model, solution);
  if (!report.feasible) {
    return {
      ...refuse(
        'no_feasible_plan',
        'search',
        'No layout was found that fits the board without overlaps and keeps every requested ' +
          'separation; relax constraints, clearance or margin, or raise effort.',
      ),
      conflicts: {
        overlaps: report.overlaps,
        outside: report.outside,
        too_close: report.too_close,
      },
    };
  }
  if (!(await unchanged(ctx, input, read))) {
    return refuse(
      'changed_during_read',
      'recheck',
      'The PCB changed or lost focus while the plan was computed.',
    );
  }
  return { success: true, status: 'ok', ...planBody(input, model, report) };
}

async function planPlacement(
  ctx: ToolContext,
  input: PlanToolInput,
  budgetMs: number,
): Promise<PlanToolOutput> {
  const base = { project_id: input.projectId, pcb_uuid: input.expectedPcbUuid };
  const result = await plan(ctx, input, budgetMs);
  if (!isRefusal(result)) return { ...base, ...result };
  return {
    ...base,
    success: false,
    status: result.status,
    failed_step: result.step,
    error: result.message,
    ...(result.conflicts ? { conflicts: result.conflicts } : {}),
  };
}

export interface PlacementPlanOptions {
  /** Wall-clock limit for the search; exceeding it returns no plan. */
  budgetMs?: number;
}

export function registerPcbPlacementPlanTools(
  registry: ToolRegistry,
  options: PlacementPlanOptions = {},
): void {
  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS;
  registry.register({
    name: PLACEMENT_PLAN_TOOL,
    title: 'Plan component placement from constraints',
    description:
      'Plan positions and quarter-turn rotations for the focused PCB components: a seeded, ' +
      'repeatable search over its placement context honouring edge, near, apart and center ' +
      'constraints plus optional derived layout rules. Needs a verified rectangular outline. ' +
      'Read-only; apply the batches with easyeda_pcb_place_batch.',
    profile: 'pro',
    evidence: ['runtime-probe', 'pro-api-types'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'board',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: planInput,
    outputSchema: planOutput,
    handler: async (ctx: ToolContext, params: unknown) =>
      planPlacement(ctx, planInput.parse(params), budgetMs),
  });
}
