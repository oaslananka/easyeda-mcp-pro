import { type ToolContext } from '../tools/types.js';
import { gatherLivePrimitiveBounds, incompleteLiveBoundsMessage } from './live-primitive-bounds.js';
import {
  planFunctionalLayout,
  type FunctionalComponentRole,
  type FunctionalLayoutComponent,
  type FunctionalLayoutConstraints,
  type FunctionalLayoutPlan,
} from '../layout/planner.js';
import type { PlacementConstraintRegion } from '../layout/placement.js';
import type { PrimitiveRotation } from './primitive-bounds.js';
import type { SchematicBounds, SchematicSheetGeometry } from '../schematic-engine/geometry.js';

export interface LiveFunctionalLayoutComponentInput {
  primitiveId: string;
  blockId: string;
  role: FunctionalComponentRole;
  parentId?: string;
  preferredRotation?: PrimitiveRotation;
  allowedRotations?: readonly PrimitiveRotation[];
  minimumProximity?: number;
}

export interface GatherLiveFunctionalLayoutPlanOptions {
  a3FallbackAllowed?: boolean;
  constraints?: Partial<FunctionalLayoutConstraints>;
  /** Extra caller-supplied hard keepouts, in addition to the inferred title-block region. */
  hardKeepouts?: readonly PlacementConstraintRegion[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Only the standard A4 frame below has been verified in the native editor
 * (3.2.209, #1219; 4.1.105, #850/#1223). Its dimensions are exposed as wrapped
 * title-block values (strings in V3, numbers in V4);
 * the bottom-left origin and right-bottom title block are visually verified,
 * not explicit origin metadata. Do not infer the axis from component positions:
 * out-of-page components are possible. Unrecognized frames fail closed.
 */
export function buildEngineSheetGeometry(rawSheetInfo: unknown): SchematicSheetGeometry {
  const page = record(record(rawSheetInfo).currentPage);
  const data = record(page.titleBlockData);
  const expected = {
    Symbol: 'Drawing-Symbol_A4',
    'Page Size': 'A4',
    Width: '1170',
    Height: '825',
    Border: '1',
    'Blade Width': '10',
    'Title Block Position': '3',
    'Title Block': '1',
  };
  // EasyEDA Pro 4.1.105 can expose these three measured A4 dimensions as
  // numbers instead of the strings returned by 3.2.209. Accept only the exact
  // numeric equivalents; keep all other native frame metadata strict.
  const numericDimensions = new Set(['Width', 'Height', 'Blade Width']);
  const matchesVerifiedField = ([key, expectedValue]: [string, string]): boolean => {
    const actual = record(data[key]).value;
    return (
      actual === expectedValue ||
      (numericDimensions.has(key) &&
        typeof actual === 'number' &&
        Number.isFinite(actual) &&
        actual === Number(expectedValue))
    );
  };
  if (page.showTitleBlock !== true || !Object.entries(expected).every(matchesVerifiedField)) {
    throw new Error(
      'Native sheet geometry is unverified. Placement and autofix require a verified sheet frame; no moves were planned.',
    );
  }

  const width = Number(record(data.Width).value);
  const height = Number(record(data.Height).value);
  const margin = Math.max(10, Math.round(Math.min(width, height) * 0.03));
  const bounds = { x: 0, y: 0, width, height };
  const drawableBounds = {
    x: margin,
    y: margin,
    width: width - margin * 2,
    height: height - margin * 2,
  };
  // The native title-block rectangle is not exposed. Reserve a conservative
  // envelope of the visually observed standard right-bottom A4 title block.
  const titleBlockX = Math.floor(width * 0.38);
  const titleBlockBounds = {
    x: titleBlockX,
    y: 0,
    width: width - titleBlockX,
    height: Math.ceil(height * 0.26),
  };
  return {
    bounds,
    drawableBounds,
    grid: 10,
    units: 'easyeda-coordinate',
    pageSize: 'A4',
    coordinateOrigin: { x: 0, y: 0, yAxis: 'up', source: 'derived' },
    geometrySource: 'derived',
    titleBlockBounds,
  };
}

/**
 * Reads sheet geometry, real placed-component bounds (via the #271
 * primitive-bounds engine), and a caller-supplied functional inventory from
 * the live bridge, then runs the deterministic layout planner
 * (`planFunctionalLayout`) against them.
 *
 * Components not present in `components` are treated as pre-existing,
 * unrelated occupied regions -- the planner must never place a new block on
 * top of them (acceptance criterion: existing primitives are never
 * overwritten).
 */
export async function gatherLiveFunctionalLayoutPlan(
  ctx: ToolContext,
  projectId: string,
  components: readonly LiveFunctionalLayoutComponentInput[],
  options: GatherLiveFunctionalLayoutPlanOptions = {},
): Promise<FunctionalLayoutPlan> {
  const sheetInfoResult = await ctx.bridge.call<{ projectId: string }, unknown>(
    'schematic.getSheetInfo',
    { projectId },
  );
  const sheet = buildEngineSheetGeometry(sheetInfoResult);

  const requestedIds = new Set(components.map((c) => c.primitiveId));
  const allBounds = await gatherLivePrimitiveBounds(ctx, projectId);

  const boundsById = new Map(allBounds.items.map((item) => [item.id, item.combinedBounds]));
  const unavailableIds = [
    ...allBounds.items.filter((item) => !item.combinedBounds).map((item) => item.id),
    ...components
      .filter((item) => !boundsById.has(item.primitiveId))
      .map((item) => item.primitiveId),
  ];
  if (unavailableIds.length > 0) {
    throw new Error(incompleteLiveBoundsMessage(unavailableIds));
  }

  const layoutComponents: FunctionalLayoutComponent[] = [];
  for (const input of components) {
    const bounds = boundsById.get(input.primitiveId);
    if (!bounds) throw new Error(incompleteLiveBoundsMessage([input.primitiveId]));
    const size = { width: bounds.width, height: bounds.height };
    layoutComponents.push({
      id: input.primitiveId,
      blockId: input.blockId,
      role: input.role,
      ...(input.parentId ? { parentId: input.parentId } : {}),
      renderedSize: size,
      ...(input.preferredRotation !== undefined
        ? { preferredRotation: input.preferredRotation }
        : {}),
      ...(input.allowedRotations ? { allowedRotations: input.allowedRotations } : {}),
      ...(input.minimumProximity !== undefined ? { minimumProximity: input.minimumProximity } : {}),
    });
  }

  const existingOccupiedRegions: PlacementConstraintRegion[] = allBounds.items
    .filter((item) => !requestedIds.has(item.id) && item.combinedBounds)
    .map((item) => ({
      id: `existing:${item.id}`,
      kind: 'existing-object' as const,
      ownerId: item.id,
      bounds: item.combinedBounds as SchematicBounds,
    }));

  const hardKeepouts: PlacementConstraintRegion[] = [
    {
      id: 'title-block',
      kind: 'title-block' as const,
      bounds: sheet.titleBlockBounds ?? { x: 0, y: 0, width: 0, height: 0 },
    },
    ...(options.hardKeepouts ?? []),
  ];

  return planFunctionalLayout({
    sheet,
    allowA3Fallback: options.a3FallbackAllowed ?? false,
    components: layoutComponents,
    hardKeepouts,
    existingOccupiedRegions,
    ...(options.constraints ? { constraints: options.constraints } : {}),
  });
}
