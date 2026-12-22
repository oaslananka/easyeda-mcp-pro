import { z } from 'zod';
import {
  PLACEMENT_CONTEXT_TOOL,
  contextComponent,
  contextNets,
  contextRatlines,
  contextSummary,
  readBodyBounds,
  readOutline,
  readPads,
  type BoardDimensions,
  type Bounds,
  type ContextComponent,
  type ContextOutline,
  type ContextPad,
  type ContextRatlines,
  type NativeComponent,
} from '../pcb-layout/placement-context.js';
import { type ToolRegistry } from './registry.js';
import type { ToolContext } from './types.js';

const COMPONENT_PAGE = 100;
const RATLINE_PAGE = 200;
const MAX_RATLINE_PAGES = 50;

const contextInput = z.object({
  projectId: z.string().trim().min(1).describe('EasyEDA project UUID of the focused PCB.'),
  expectedPcbUuid: z
    .string()
    .trim()
    .min(1)
    .describe('Focused PCB document UUID; every read is refused on any other focused document.'),
  includeRatlines: z
    .boolean()
    .default(true)
    .describe('Also read the native ratlines (unrouted connections) with their lengths.'),
  maxComponents: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .default(300)
    .describe('Refuse boards with more components instead of returning a partial context.'),
});

type ContextInput = z.infer<typeof contextInput>;

const boundsSchema = z.object({
  min_x: z.number(),
  min_y: z.number(),
  max_x: z.number(),
  max_y: z.number(),
});

const contextOutput = z.object({
  project_id: z.string(),
  pcb_uuid: z.string(),
  success: z.boolean(),
  status: z.enum([
    'ok',
    'target_unverified',
    'too_many_components',
    'read_failed',
    'changed_during_read',
  ]),
  failed_step: z.enum(['target', 'components', 'bounds', 'pads', 'outline']).optional(),
  error: z.string().optional(),
  unit: z.literal('mil').optional(),
  axes: z
    .object({ x: z.literal('right'), y: z.literal('up'), rotation: z.literal('counter-clockwise') })
    .optional(),
  outline: z
    .object({
      status: z.enum(['verified', 'absent', 'unverified']),
      primitive_ids: z.array(z.string()),
      shape: z.enum(['rectangle', 'polygon', 'complex']).optional(),
      bounds: boundsSchema.optional(),
      width_mm: z.number().optional(),
      height_mm: z.number().optional(),
      vertices: z.array(z.tuple([z.number(), z.number()])).optional(),
    })
    .optional(),
  components: z
    .array(
      z.object({
        primitive_id: z.string(),
        designator: z.string().nullable(),
        footprint_name: z.string().nullable(),
        side: z.enum(['top', 'bottom', 'unknown']),
        x: z.number(),
        y: z.number(),
        rotation: z.number(),
        locked: z.boolean(),
        bounds: boundsSchema,
        width_mm: z.number(),
        height_mm: z.number(),
        inside_outline: z.boolean().optional(),
        pads: z.array(
          z.object({
            primitive_id: z.string(),
            number: z.string(),
            net: z.string().nullable(),
            x: z.number(),
            y: z.number(),
            through_hole: z.boolean(),
          }),
        ),
      }),
    )
    .optional(),
  nets: z
    .array(
      z.object({
        name: z.string(),
        pad_count: z.number().int().nonnegative(),
        pads: z.array(
          z.object({
            designator: z.string().nullable(),
            component_id: z.string(),
            pad: z.string(),
          }),
        ),
      }),
    )
    .optional(),
  ratlines: z
    .object({
      status: z.enum(['ok', 'unavailable']),
      total: z.number().int().nonnegative().optional(),
      total_length_mm: z.number().nonnegative().optional(),
      items: z
        .array(
          z.object({ net: z.string(), from: z.string(), to: z.string(), length_mm: z.number() }),
        )
        .optional(),
    })
    .optional(),
  summary: z
    .object({
      component_count: z.number().int().nonnegative(),
      pad_count: z.number().int().nonnegative(),
      unconnected_pad_count: z.number().int().nonnegative(),
      net_count: z.number().int().nonnegative(),
      component_area_mm2: z.number().nonnegative(),
      outline_box_area_mm2: z.number().nonnegative().optional(),
      components_inside_outline: z.number().int().nonnegative().optional(),
      ratline_total_mm: z.number().nonnegative().optional(),
    })
    .optional(),
});

type ContextOutput = z.infer<typeof contextOutput>;
type Step = NonNullable<ContextOutput['failed_step']>;

const targetSchema = z.object({
  widthMm: z.number().nonnegative().optional(),
  heightMm: z.number().nonnegative().optional(),
  hasOutline: z.boolean().optional(),
  targetDocument: z.object({ uuid: z.string(), projectUuid: z.string() }),
});

const componentSchema = z.object({
  primitiveId: z.string().min(1),
  designator: z.string().default(''),
  footprintName: z.string().default(''),
  x: z.number().finite(),
  y: z.number().finite(),
  rotation: z.number().finite().default(0),
  layer: z.number().finite(),
  locked: z.boolean().default(false),
});

const componentPageSchema = z.object({
  total: z.number().int().nonnegative(),
  items: z.array(componentSchema).max(COMPONENT_PAGE),
});

const ratlinePageSchema = z.object({
  items: z.array(z.unknown()).max(RATLINE_PAGE),
  hasMore: z.boolean(),
  nextCursor: z.string().nullish(),
});

class StepError extends Error {
  constructor(
    readonly step: Step,
    readonly status: ContextOutput['status'],
    message: string,
  ) {
    super(message);
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Every bridge call names the PCB it expects, so the extension refuses a changed focus itself. */
function guard(input: ContextInput): { expectedPcbUuid: string; expectedProjectUuid: string } {
  return { expectedPcbUuid: input.expectedPcbUuid, expectedProjectUuid: input.projectId };
}

async function nativeRead(
  ctx: ToolContext,
  input: ContextInput,
  path: string,
  args: unknown[],
): Promise<unknown> {
  const reply = await ctx.bridge.call('api.call', { ...guard(input), path, args, maxDepth: 6 });
  return (reply as { result?: unknown } | null)?.result;
}

async function readTarget(ctx: ToolContext, input: ContextInput): Promise<BoardDimensions> {
  let parsed;
  try {
    parsed = targetSchema.safeParse(
      await ctx.bridge.call('board.getDimensions', { projectId: input.projectId, ...guard(input) }),
    );
  } catch (error) {
    throw new StepError('target', 'target_unverified', errorText(error));
  }
  if (
    !parsed.success ||
    parsed.data.targetDocument.uuid !== input.expectedPcbUuid ||
    parsed.data.targetDocument.projectUuid !== input.projectId
  ) {
    throw new StepError(
      'target',
      'target_unverified',
      'The focused document is not verified as the requested PCB and project.',
    );
  }
  const { widthMm, heightMm, hasOutline } = parsed.data;
  return { widthMm, heightMm, hasOutline };
}

async function readComponentPage(
  ctx: ToolContext,
  input: ContextInput,
  offset: number,
  limit: number,
): Promise<z.infer<typeof componentPageSchema>> {
  const parsed = componentPageSchema.safeParse(
    await ctx.bridge.call('pcb.listComponents', {
      projectId: input.projectId,
      limit,
      offset,
      ...guard(input),
    }),
  );
  if (!parsed.success) {
    throw new StepError('components', 'read_failed', 'Component list has an unexpected shape.');
  }
  return parsed.data;
}

/** Pages are separate native reads, so a total that moves between them is a changed board. */
async function readComponents(ctx: ToolContext, input: ContextInput): Promise<NativeComponent[]> {
  const items: NativeComponent[] = [];
  let total = 0;
  do {
    const page = await readComponentPage(ctx, input, items.length, COMPONENT_PAGE);
    if (items.length > 0 && page.total !== total) {
      throw new StepError('components', 'changed_during_read', 'Component count changed mid-read.');
    }
    total = page.total;
    if (total > input.maxComponents) {
      throw new StepError(
        'components',
        'too_many_components',
        `The PCB has ${total} components; maxComponents is ${input.maxComponents}.`,
      );
    }
    if (page.items.length === 0) break;
    items.push(...page.items);
  } while (items.length < total);
  if (items.length !== total || new Set(items.map((item) => item.primitiveId)).size !== total) {
    throw new StepError('components', 'read_failed', 'Component list is incomplete or repeated.');
  }
  return items;
}

async function readGeometry(
  ctx: ToolContext,
  input: ContextInput,
  component: NativeComponent,
): Promise<{ bounds: Bounds; pads: ContextPad[] }> {
  const label = component.designator || component.primitiveId;
  const bounds = readBodyBounds(
    await nativeRead(ctx, input, 'PCB_Primitive.getPrimitivesBBox', [[component.primitiveId]]),
  );
  if (!bounds) throw new StepError('bounds', 'read_failed', `No bounding box for ${label}.`);
  const pads = readPads(
    await nativeRead(ctx, input, 'PCB_PrimitiveComponent.getAllPinsByPrimitiveId', [
      component.primitiveId,
    ]),
    component.primitiveId,
  );
  if (!pads) throw new StepError('pads', 'read_failed', `Pads of ${label} could not be read.`);
  return { bounds, pads };
}

/** Ratlines are optional evidence (EasyEDA Pro 4.1.93 and later): a failure is reported, not fatal. */
async function readRatlines(
  ctx: ToolContext,
  input: ContextInput,
  components: ContextComponent[],
): Promise<ContextRatlines> {
  const items: unknown[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_RATLINE_PAGES; page += 1) {
    // Older runtimes may not expose this optional getter. A rejected read is unavailable,
    // while the final guarded target check still runs before returning the context.
    const reply = await nativeRead(ctx, input, 'PCB_Document.getRatlines', [
      cursor === undefined ? { limit: RATLINE_PAGE } : { limit: RATLINE_PAGE, cursor },
    ]).catch(() => undefined);
    const parsed = ratlinePageSchema.safeParse(reply);
    if (!parsed.success) return { status: 'unavailable' };
    items.push(...parsed.data.items);
    if (!parsed.data.hasMore) return contextRatlines(items, components);
    if (!parsed.data.nextCursor || seenCursors.has(parsed.data.nextCursor)) {
      return { status: 'unavailable' };
    }
    cursor = parsed.data.nextCursor;
    seenCursors.add(cursor);
  }
  return { status: 'unavailable' };
}

async function readContext(ctx: ToolContext, input: ContextInput): Promise<ContextOutput> {
  const base = { project_id: input.projectId, pcb_uuid: input.expectedPcbUuid };
  const dimensions = await readTarget(ctx, input);
  const native = await readComponents(ctx, input);

  let outline: ContextOutline;
  try {
    outline = readOutline(
      await nativeRead(ctx, input, 'PCB_PrimitivePolyline.getAll', [null, 11]),
      dimensions,
    );
  } catch (error) {
    throw new StepError('outline', 'read_failed', errorText(error));
  }

  const components: ContextComponent[] = [];
  for (const component of native) {
    const { bounds, pads } = await readGeometry(ctx, input, component);
    components.push(contextComponent(component, bounds, pads, outline));
  }
  const ratlines = input.includeRatlines ? await readRatlines(ctx, input, components) : undefined;

  // One PCB must back the whole context: same focus, same parts, same outline size at the end.
  const after = await readTarget(ctx, input);
  const recount = await readComponentPage(ctx, input, 0, 1);
  if (
    recount.total !== native.length ||
    after.widthMm !== dimensions.widthMm ||
    after.heightMm !== dimensions.heightMm
  ) {
    throw new StepError('target', 'changed_during_read', 'The PCB changed while it was read.');
  }

  const nets = contextNets(components);
  return {
    ...base,
    success: true,
    status: 'ok',
    unit: 'mil',
    axes: { x: 'right', y: 'up', rotation: 'counter-clockwise' },
    outline,
    components,
    nets,
    ...(ratlines ? { ratlines } : {}),
    summary: contextSummary(components, nets, outline, ratlines),
  };
}

async function placementContext(ctx: ToolContext, input: ContextInput): Promise<ContextOutput> {
  try {
    return await readContext(ctx, input);
  } catch (error) {
    const base = { project_id: input.projectId, pcb_uuid: input.expectedPcbUuid, success: false };
    if (error instanceof StepError) {
      return { ...base, status: error.status, failed_step: error.step, error: error.message };
    }
    // A guarded native read that throws has refused the focus or failed in EasyEDA.
    return { ...base, status: 'read_failed', error: errorText(error) };
  }
}

export type PlacementContextInput = ContextInput;
export type PlacementContextOutput = ContextOutput;

/** The same fail-closed read the tool returns, for tools that plan from it. */
export const readPlacementContext = placementContext;

/**
 * Where every component is now, behind a fresh guarded target check. Undefined when the focused
 * PCB is no longer the expected one or the list cannot be read in full.
 */
export async function readComponentPoses(
  ctx: ToolContext,
  input: PlacementContextInput,
): Promise<NativeComponent[] | undefined> {
  // A refused target or an unreadable list leaves nothing to compare with: the caller treats
  // undefined as a board that changed.
  const target = await readTarget(ctx, input).catch(() => undefined);
  if (!target) return undefined;
  return readComponents(ctx, input).catch(() => undefined);
}

export function registerPcbPlacementContextTools(registry: ToolRegistry): void {
  registry.register({
    name: PLACEMENT_CONTEXT_TOOL,
    title: 'Read the PCB placement context',
    description:
      'Read what a component placer needs from the focused PCB in one call: components with body ' +
      'box and pads (position, net), nets, board outline position and optional native ratlines. ' +
      'Native mil, Y up, counter-clockwise rotation, as the move tools write. Read-only; requires ' +
      'expectedPcbUuid; no partial context.',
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
    inputSchema: contextInput,
    outputSchema: contextOutput,
    handler: async (ctx: ToolContext, params: unknown) =>
      placementContext(ctx, contextInput.parse(params)),
  });
}
