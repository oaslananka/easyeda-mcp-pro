import { pcbZoneRectangleSchema } from './pcb-zone-preview.js';
import { z } from 'zod';
import { type ToolDefinition, type ToolContext } from './types.js';
import { type EnvConfig } from '../config/env.js';

const pcbListInputSchema = z.object({
  projectId: z
    .string()
    .min(1)
    .refine((id) => id === id.trim(), {
      message: 'projectId must be an exact native project UUID without surrounding whitespace.',
    })
    .describe('Exact focused EasyEDA project UUID.'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const pcbPointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });
const pcbBoundsSchema = z.object({
  minX: z.number().finite(),
  minY: z.number().finite(),
  maxX: z.number().finite(),
  maxY: z.number().finite(),
});
const pcbPolygonContourSchema = z.object({
  points: z.array(pcbPointSchema).max(500),
  pointCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  bounds: pcbBoundsSchema,
});
const pcbPolygonSchema = z.object({
  contours: z.array(pcbPolygonContourSchema).max(500),
  contourCount: z.number().int().nonnegative(),
  pointCount: z.number().int().nonnegative(),
  truncated: z.boolean(),
  bounds: pcbBoundsSchema,
});

type PcbPoint = { x: number; y: number };
type PcbBounds = { minX: number; minY: number; maxX: number; maxY: number };
const MAX_PCB_POLYGON_POINTS = 500;
const FALLBACK_CIRCLE_SEGMENTS = 32;

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function circleSourcePoints(source: unknown[]): PcbPoint[] {
  const cx = finiteNumber(source[1]);
  const cy = finiteNumber(source[2]);
  const radius = finiteNumber(source[3]);
  if (cx === undefined || cy === undefined || radius === undefined || radius <= 0) return [];
  return Array.from({ length: FALLBACK_CIRCLE_SEGMENTS }, (_, index) => {
    const angle = (index / FALLBACK_CIRCLE_SEGMENTS) * Math.PI * 2;
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
  });
}

function rectangleSourcePoints(source: unknown[]): PcbPoint[] {
  const [x, y, width, height, rotation, round] = source.slice(1, 7).map(finiteNumber);
  if ([x, y, width, height].includes(undefined)) return [];
  if (rotation !== 0 || round !== 0 || (width as number) < 0 || (height as number) < 0) return [];
  const right = (x as number) + (width as number);
  // Native R rectangles extend downward from y toward negative Y.
  const bottom = (y as number) - (height as number);
  return [
    { x: x as number, y: y as number },
    { x: right, y: y as number },
    { x: right, y: bottom },
    { x: x as number, y: bottom },
  ];
}

function lineSourcePoints(source: unknown[]): PcbPoint[] {
  if (source.some((token) => typeof token === 'string' && token !== 'L')) return [];
  const coordinates = source.filter((token) => token !== 'L');
  if (coordinates.length < 6 || coordinates.length % 2) return [];
  const points: PcbPoint[] = [];
  for (let index = 0; index < coordinates.length; index += 2) {
    const x = finiteNumber(coordinates[index]);
    const y = finiteNumber(coordinates[index + 1]);
    if (x === undefined || y === undefined) return [];
    points.push({ x, y });
  }
  return points;
}

function sourcePoints(source: unknown[]): PcbPoint[] {
  if (source[0] === 'CIRCLE') return circleSourcePoints(source);
  if (source[0] === 'R') return rectangleSourcePoints(source);
  return lineSourcePoints(source);
}

function pointBounds(points: PcbPoint[]): PcbBounds {
  return points.reduce<PcbBounds>(
    (bounds, point) => ({
      minX: Math.min(bounds.minX, point.x),
      minY: Math.min(bounds.minY, point.y),
      maxX: Math.max(bounds.maxX, point.x),
      maxY: Math.max(bounds.maxY, point.y),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
}

function normalizePolygonSource(source: unknown) {
  if (!Array.isArray(source) || source.length === 0) return undefined;
  const candidates = Array.isArray(source[0]) ? source : [source];
  const contours = [];
  let pointCount = 0;
  let storedPointCount = 0;
  let bounds: PcbBounds | undefined;
  let contourCount = 0;
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    const points = sourcePoints(candidate);
    if (points.length === 0) continue;
    contourCount += 1;
    pointCount += points.length;
    const contourBounds = pointBounds(points);
    bounds = bounds
      ? {
          minX: Math.min(bounds.minX, contourBounds.minX),
          minY: Math.min(bounds.minY, contourBounds.minY),
          maxX: Math.max(bounds.maxX, contourBounds.maxX),
          maxY: Math.max(bounds.maxY, contourBounds.maxY),
        }
      : contourBounds;
    const stored = points.slice(0, Math.max(0, MAX_PCB_POLYGON_POINTS - storedPointCount));
    storedPointCount += stored.length;
    if (stored.length) {
      contours.push({
        points: stored,
        pointCount: points.length,
        truncated: stored.length < points.length,
        bounds: contourBounds,
      });
    }
  }
  if (!bounds || pointCount === 0) return undefined;
  return {
    contours,
    contourCount,
    pointCount,
    truncated: storedPointCount < pointCount,
    bounds,
  };
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function withPolygon(item: Record<string, unknown>, publicItem: Record<string, unknown>) {
  const polygon = normalizePolygonSource(item.polygonSource);
  return polygon ? { ...publicItem, polygon } : publicItem;
}

function normalizeFillItem(item: Record<string, unknown>): Record<string, unknown> {
  const net = typeof item.net === 'string' ? item.net : '';
  return withPolygon(item, {
    primitiveId: typeof item.primitiveId === 'string' ? item.primitiveId : '',
    layer: optionalNumber(item.layer),
    net,
    netless: !net,
    fillMode: Number.isInteger(item.fillMode) ? item.fillMode : undefined,
    lineWidth: optionalNumber(item.lineWidth),
    locked: item.locked === true,
  });
}

function normalizeRegionItem(item: Record<string, unknown>): Record<string, unknown> {
  return withPolygon(item, {
    primitiveId: typeof item.primitiveId === 'string' ? item.primitiveId : '',
    layer: optionalNumber(item.layer),
    ruleTypes: Array.isArray(item.ruleTypes) ? item.ruleTypes.filter(Number.isInteger) : [],
    regionName: typeof item.regionName === 'string' ? item.regionName : '',
    lineWidth: optionalNumber(item.lineWidth),
    locked: item.locked === true,
  });
}

const fillRecordIdsSchema = z
  .array(
    z
      .string()
      .min(1)
      .max(128)
      .refine((id) => id.trim() === id),
  )
  .min(1)
  .max(32)
  .refine((ids) => new Set(ids).size === ids.length);
function normalizePourItem(item: Record<string, unknown>): Record<string, unknown> {
  const { fillRecordIds, ...rest } = item;
  const ids = fillRecordIdsSchema.safeParse(fillRecordIds);
  if (
    !ids.success ||
    item.copperLinkStatus !== 'present' ||
    item.pouredId !== item.primitiveId ||
    item.fillRecordCount !== ids.data.length
  )
    return rest;
  return { ...rest, fillRecordIds: ids.data };
}

/** Shared handler for the PCB list-* tools: call the bridge, map its
 *  {total, items} shape onto the caller-provided list key, and degrade to
 *  an empty (not_available) list instead of throwing — "no PCB tab focused"
 *  is a normal state for these tools, not an error. */
function makePcbListHandler(
  bridgeMethod: string,
  listKey: string,
  mapItem?: (item: Record<string, unknown>) => Record<string, unknown>,
) {
  return async (ctx: ToolContext, params: unknown) => {
    const { projectId, limit, offset } = pcbListInputSchema.parse(params);
    try {
      const result = await ctx.bridge.call<
        Record<string, unknown>,
        { total?: number; items?: Record<string, unknown>[] }
      >(bridgeMethod, { projectId, limit, offset });
      const items = result?.items ?? [];
      return {
        project_id: projectId,
        [listKey]: mapItem ? items.map(mapItem) : items,
        total: result?.total ?? items.length,
      };
    } catch (err) {
      return {
        project_id: projectId,
        [listKey]: [],
        total: 0,
        not_available: true,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

/** Shared registration for PCB list-* tools: identical profile,
 *  risk, annotations, and output-schema envelope — only name/description/
 *  bridge method/item shape vary. */
function registerPcbListTool(
  registry: { register: (def: ToolDefinition) => void },
  opts: {
    name: string;
    title: string;
    description: string;
    bridgeMethod: string;
    listKey: string;
    itemSchema: z.ZodTypeAny;
    mapItem?: (item: Record<string, unknown>) => Record<string, unknown>;
  },
): void {
  registry.register({
    name: opts.name,
    title: opts.title,
    description: opts.description,
    profile: 'core',
    evidence: ['runtime-probe'],
    risk: 'low',
    confirmWrite: false,
    group: 'board',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: pcbListInputSchema,
    outputSchema: z.object({
      project_id: z.string(),
      [opts.listKey]: z.array(opts.itemSchema),
      total: z.number().int().nonnegative(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: makePcbListHandler(opts.bridgeMethod, opts.listKey, opts.mapItem),
  });
}

function registerPcbReadTools(
  registry: { register: (def: ToolDefinition) => void },
  _config: EnvConfig,
) {
  registry.register({
    name: 'easyeda_pcb_zone_preflight',
    title: 'Inspect native PCB zone safety prerequisites (read-only)',
    description:
      'Verify the live EasyEDA Pro version, focused PCB, exact net membership, supported copper layer and native zone capabilities. ' +
      'This is a read-only diagnostic of supported rectangular or simple closed-polyline outlines, never proof of copper continuity or permission for zone writes.',
    profile: 'full',
    evidence: ['runtime-probe', 'pro-api-types'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'board',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: z
      .object({
        netName: z.string().trim().min(1).max(128),
        layer: z.union([z.literal(1), z.literal(2)]),
        rectangle: pcbZoneRectangleSchema
          .optional()
          .describe(
            'Optional native R rectangle: x is the left X anchor, y is the top Y anchor, ' +
              'width is positive and extends to x + width, height is positive and extends ' +
              'DOWN to y - height (native negative-Y). Native coordinates, not millimetres; ' +
              'the rectangle must stay within the +/-1,000,000 native coordinate limits. ' +
              'An intersection is a read-only diagnostic, never permission to write.',
          ),
      })
      .strict(),
    outputSchema: z.object({
      runtimeVersion: z.string().nullable(),
      runtimeVerified: z.boolean(),
      activePcb: z.boolean(),
      nativeCapabilities: z.boolean(),
      netVerified: z.boolean(),
      layerVerified: z.boolean(),
      boardGeometry: z
        .object({
          status: z.enum([
            'intersection-confirmed',
            'outside-board',
            'unsupported-outline',
            'observed',
            'unavailable',
          ]),
          intersectionVerified: z.boolean(),
          containmentVerified: z.boolean(),
          outline: pcbZoneRectangleSchema.nullable(),
          outlineKind: z.enum(['rectangle', 'closed-polyline']).optional(),
          intersection: z.enum(['inside', 'partial', 'outside']).optional(),
        })
        .nullable()
        .optional()
        .describe(
          'Null when no rectangle is supplied or there is no active PCB; otherwise ' +
            'status is intersection-confirmed/outside-board for a single native rectangle; ' +
            'observed for one explicitly closed, simple native L polyline with a verified ' +
            'inside/partial/outside intersection field. unsupported-outline means ambiguous ' +
            'geometry; unavailable means native identity/inspection was not verified. ' +
            'intersectionVerified denotes contact, whereas containmentVerified requires a ' +
            'strictly interior candidate without boundary contact or overhang. Neither is ' +
            'proof of copper fill, keepout clearance, plane continuity, DRC, or apply approval. ' +
            'outline is the native rectangle only; null for polygons to avoid suggesting that ' +
            'their bounding box is a board outline. readyToApply always stays false.',
        ),
      readyToApply: z.literal(false),
      blockers: z.array(z.string()),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, input: unknown) => {
      const parsed = z
        .object({
          netName: z.string().trim().min(1).max(128),
          layer: z.union([z.literal(1), z.literal(2)]),
          rectangle: pcbZoneRectangleSchema
            .optional()
            .describe(
              'Optional native R rectangle: x is the left X anchor, y is the top Y anchor, ' +
                'width is positive and extends to x + width, height is positive and extends ' +
                'DOWN to y - height (native negative-Y). Native coordinates, not millimetres; ' +
                'the rectangle must stay within the +/-1,000,000 native coordinate limits. ' +
                'An intersection is a read-only diagnostic, never permission to write.',
            ),
        })
        .strict()
        .parse(input);
      try {
        return await ctx.bridge.call<
          { netName: string; layer: number; rectangle?: z.infer<typeof pcbZoneRectangleSchema> },
          {
            runtimeVersion: string | null;
            runtimeVerified: boolean;
            activePcb: boolean;
            nativeCapabilities: boolean;
            netVerified: boolean;
            layerVerified: boolean;
            boardGeometry?: {
              status: string;
              intersectionVerified: boolean;
              containmentVerified: boolean;
              outline: z.infer<typeof pcbZoneRectangleSchema> | null;
              outlineKind?: 'rectangle' | 'closed-polyline';
              intersection?: 'inside' | 'partial' | 'outside';
            } | null;
            readyToApply: false;
            blockers: string[];
          }
        >('pcb.zonePreflight', parsed);
      } catch (error) {
        return {
          runtimeVersion: null,
          runtimeVerified: false,
          activePcb: false,
          nativeCapabilities: false,
          netVerified: false,
          layerVerified: false,
          boardGeometry: null,
          readyToApply: false as const,
          blockers: ['runtime-preflight-unavailable'],
          not_available: true,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  });
  registerPcbListTool(registry, {
    name: 'easyeda_pcb_components',
    title: 'List PCB components',
    description:
      'List native PCB components, designators, footprints and positions. Requires exact active project UUID and a focused PCB document; mismatched or missing focus returns not_available, not a successful empty list.',
    bridgeMethod: 'pcb.listComponents',
    listKey: 'components',
    itemSchema: z.object({
      primitiveId: z.string().optional(),
      designator: z.string().optional(),
      footprintName: z.string().optional(),
      footprintUuid: z.string().optional(),
      footprintLibraryUuid: z.string().optional(),
      deviceName: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      rotation: z.number().optional(),
      layer: z.number().optional(),
      locked: z.boolean().optional(),
    }),
  });

  registerPcbListTool(registry, {
    name: 'easyeda_pcb_pours',
    title: 'Inspect PCB copper pours and associated fills',
    description:
      'Read native copper Pour boundaries and associated Poured fills: IDs, net, layer, count and bounded unique fill record IDs when available. ' +
      'Distinguishes missing, unsupported and mismatched beta API results from verified associations. ' +
      'Requires exact focused project and PCB. Read-only; no rebuild, create, or edit.',
    bridgeMethod: 'pcb.listPours',
    listKey: 'pours',
    mapItem: normalizePourItem,
    itemSchema: z.object({
      primitiveId: z.string().min(1),
      net: z.string(),
      layer: z.number().optional(),
      fillMethod: z.string(),
      pourName: z.string(),
      locked: z.boolean(),
      copperLinkStatus: z.enum(['present', 'absent', 'unavailable', 'mismatch']),
      pouredId: z.string().optional(),
      fillRecordCount: z.number().int().nonnegative().optional(),
      fillRecordIds: fillRecordIdsSchema
        .optional()
        .describe('Complete bounded source-linked fill ID list, not validated contour geometry.'),
      readbackError: z.string().optional(),
    }),
  });

  registerPcbListTool(registry, {
    name: 'easyeda_pcb_fills',
    title: 'List PCB fills',
    description:
      'List native PCB Fill primitives separately from copper pours/zones, including net/layer, ' +
      'fill mode, line width, lock state, and a bounded normalized polygon representation. ' +
      'Netless fills are returned explicitly with netless=true. Read-only; no Fill mutation is exposed.',
    bridgeMethod: 'pcb.listFills',
    listKey: 'fills',
    mapItem: normalizeFillItem,
    itemSchema: z.object({
      primitiveId: z.string(),
      layer: z.number().optional(),
      net: z.string(),
      netless: z.boolean(),
      fillMode: z.number().int().optional(),
      lineWidth: z.number().optional(),
      locked: z.boolean(),
      polygon: pcbPolygonSchema.optional(),
    }),
  });

  registerPcbListTool(registry, {
    name: 'easyeda_pcb_regions',
    title: 'List PCB constraint regions',
    description:
      'List native PCB Region primitives separately from copper pours/zones, including layer, ' +
      'region rule types/name, line width, lock state, and a bounded normalized polygon representation. ' +
      'Read-only; no Region mutation is exposed.',
    bridgeMethod: 'pcb.listRegions',
    listKey: 'regions',
    mapItem: normalizeRegionItem,
    itemSchema: z.object({
      primitiveId: z.string(),
      layer: z.number().optional(),
      ruleTypes: z.array(z.number().int()),
      regionName: z.string(),
      lineWidth: z.number().optional(),
      locked: z.boolean(),
      polygon: pcbPolygonSchema.optional(),
    }),
  });

  registerPcbListTool(registry, {
    name: 'easyeda_pcb_tracks',
    title: 'List PCB tracks',
    description:
      'List native copper track segments and net/layer geometry. Requires exact active project UUID and focused PCB; mismatched or missing focus returns not_available, not a successful empty list.',
    bridgeMethod: 'pcb.listTracks',
    listKey: 'tracks',
    itemSchema: z.object({
      primitiveId: z.string().optional(),
      net: z.string().optional(),
      layer: z.number().optional(),
      startX: z.number().optional(),
      startY: z.number().optional(),
      endX: z.number().optional(),
      endY: z.number().optional(),
      width: z.number().optional(),
      locked: z.boolean().optional(),
    }),
  });

  registerPcbListTool(registry, {
    name: 'easyeda_pcb_vias',
    title: 'List PCB vias',
    description:
      'List native PCB vias, nets and dimensions. Requires exact active project UUID and focused PCB; mismatched or missing focus returns not_available, not a successful empty list. Units follow native PCB coordinate scale.',
    bridgeMethod: 'pcb.listVias',
    listKey: 'vias',
    itemSchema: z.object({
      primitiveId: z.string().optional(),
      net: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      holeDiameter: z.number().optional(),
      diameter: z.number().optional(),
      locked: z.boolean().optional(),
    }),
  });
}

export { registerPcbReadTools };
