import { z } from 'zod';
import {
  assertSchematicReadScopeSupported,
  componentReadScope,
  readScopeOutputSchema,
  readScopeResult,
  schematicReadBridgeParams,
  schematicReadScopeInputSchema,
  scopeErrorDataSchema,
  scopeErrorFields,
  withSchematicReadScope,
} from './schematic-read-scope.js';
import { type ToolDefinition, type ToolContext } from './types.js';
import { type EnvConfig } from '../config/env.js';
import { validateNets } from '../net-validation/validation.js';
import { type NetValidationIssue } from '../net-validation/errors.js';
import {
  type DeviceValidationEntry,
  type NetValidationEntry,
  type PinValidationMetadata,
} from '../net-validation/schema.js';
import {
  classifyNetType,
  classifyPinElectricalType,
  hasUsefulNativePinTypes,
} from '../net-validation/pin-classifier.js';
import { analyzePowerTree } from '../power-tree/index.js';
import {
  classifyPostWriteQa,
  collectNativeRuleRunsForPostWriteQa,
} from '../workflows/schematic-post-write-qa.js';
import { fetchComponentPins } from './schematic-helpers.js';
import { normalizeSchematicNets } from '../schematic-model/index.js';
import { reviewDatasheetConstraints } from '../net-validation/datasheet-review.js';

/** Shared error/warning mapper for both the hand-authored and auto-extracted
 *  semantic ERC tools — same NetValidationIssue shape, same response fields. */
function mapSemanticIssue(issue: NetValidationIssue) {
  return {
    code: issue.code,
    message: issue.message,
    severity: issue.severity,
    path: issue.path,
    net_name: issue.netName,
    component_ref: issue.componentRef,
    pin: issue.pin,
    remediation_hint: issue.remediationHint,
    details: issue.details,
  };
}

/**
 * Extract nets + devices from the live schematic (schematic.listNets +
 * schematic.listComponents + per-component pin fetch) and classify net/pin
 * electrical types from naming conventions — see pin-classifier.ts for why
 * EasyEDA's own pinType metadata isn't trusted as the primary source.
 * Unclassified pins default to 'passive' so they never trigger a false
 * floating-input/output-contention/missing-power finding.
 */
async function extractLiveSemanticNetlist(
  ctx: ToolContext,
  projectId: string,
): Promise<{
  nets: NetValidationEntry[];
  devices: DeviceValidationEntry[];
  pinReadFailures: number;
  componentInventoryComplete: boolean;
}> {
  const netsResult = (await ctx.bridge.call('schematic.listNets', { projectId })) as Array<{
    netName?: string;
    nodes?: Array<{ component?: string; pin?: string }>;
  }>;
  // listNets reads the focused page only. Parts of other open pages, which can
  // belong to another board, would add devices and duplicate designators here.
  const compsResult = (await ctx.bridge.call('schematic.listComponents', {
    projectId,
    limit: 500,
    offset: 0,
    ...componentReadScope('focused').bridgeParams,
  })) as { total?: number; items?: Array<{ primitiveId?: string; reference?: string }> };
  const components = compsResult?.items ?? [];
  const componentInventoryComplete =
    typeof compsResult?.total === 'number'
      ? compsResult.total === components.length
      : components.length < 500;

  let pinReadFailures = 0;
  const devices: DeviceValidationEntry[] = [];
  for (const c of components) {
    if (!c.primitiveId || !c.reference) continue;
    let pins;
    try {
      pins = await fetchComponentPins(ctx, c.primitiveId);
    } catch {
      pinReadFailures++;
      continue; // ordinary inferred ERC still runs best-effort
    }
    if (pins.length === 0) pinReadFailures++;
    const useNative = hasUsefulNativePinTypes(pins.map((p) => p.pinType));
    const devicePins: PinValidationMetadata[] = pins.map((p) => ({
      pin: p.pinNumber,
      name: p.pinName,
      electricalType:
        classifyPinElectricalType(p.pinName, useNative ? p.pinType : undefined) ?? 'passive',
    }));
    devices.push({ id: c.reference, ref: c.reference, pins: devicePins });
  }

  const nets: NetValidationEntry[] = normalizeSchematicNets(netsResult ?? []).map((net) => ({
    id: net.id,
    name: net.canonicalNetName,
    type: classifyNetType(net.canonicalNetName),
    nodes: net.nodes.map((node) => ({
      deviceRef: node.componentRef,
      pin: node.pin,
    })),
  }));

  return { nets, devices, pinReadFailures, componentInventoryComplete };
}

function registerDrcErcTools(
  registry: { register: (def: ToolDefinition) => void },
  _config: EnvConfig,
) {
  registry.register({
    name: 'easyeda_drc_run',
    title: 'Run design rule check',
    description:
      "Run EasyEDA Pro's native PCB DRC and refresh its visible DRC panel. Requires a PCB document " +
      'to be focused; otherwise returns an indeterminate not_available result with an actionable focus error. ' +
      'Returns coarse severity counts; per-violation detail stays in EasyEDA Pro.',
    profile: 'core',
    evidence: ['official-docs'],
    risk: 'medium',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'drc-erc',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string(),
      rules: z.array(z.string()).optional(),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      violations: z.array(
        z.object({
          rule: z.string(),
          description: z.string(),
          location: z
            .object({
              x: z.number(),
              y: z.number(),
              layer: z.string().optional(),
            })
            .optional(),
          severity: z.enum(['error', 'warning', 'info']),
          net: z.string().optional(),
          component: z.string().optional(),
        }),
      ),
      total_violations: z.number().int().nonnegative(),
      error_count: z.number().int().nonnegative(),
      warning_count: z.number().int().nonnegative(),
      passed: z.boolean().nullable(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, rules } = params as { projectId: string; rules?: string[] };
      try {
        const result = await ctx.bridge.call('design.drc', { projectId, rules });
        const data = result as {
          violations?: Array<{
            rule?: string;
            description?: string;
            location?: { x?: number; y?: number; layer?: string };
            severity?: string;
            net?: string;
            component?: string;
          }>;
          totalViolations?: number;
          errorCount?: number;
          warningCount?: number;
          passed?: boolean;
        };
        const violations = (data.violations ?? []).map((v) => ({
          rule: v.rule ?? '',
          description: v.description ?? '',
          location: v.location
            ? {
                x: v.location.x ?? 0,
                y: v.location.y ?? 0,
                layer: v.location.layer,
              }
            : undefined,
          severity: (v.severity === 'error' || v.severity === 'warning' || v.severity === 'info'
            ? v.severity
            : 'info') as 'error' | 'warning' | 'info',
          net: v.net,
          component: v.component,
        }));
        const errorCount =
          data.errorCount ??
          violations.filter((violation) => violation.severity === 'error').length;
        const warningCount =
          data.warningCount ??
          violations.filter((violation) => violation.severity === 'warning').length;
        return {
          project_id: projectId,
          violations,
          total_violations: data.totalViolations ?? violations.length,
          error_count: errorCount,
          warning_count: warningCount,
          passed: data.passed ?? errorCount === 0,
        };
      } catch (err) {
        return {
          project_id: projectId,
          violations: [],
          total_violations: 0,
          error_count: 0,
          warning_count: 0,
          passed: null,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_erc_run',
    title: 'Run electrical rule check',
    description:
      'Run native schematic ERC and supplement aggregate counts with inferred_floating_pins. Requires a focused schematic. ' +
      'Explicit focused is supported; page/all_pages fail closed on EasyEDA Pro 3.2.149. ' +
      'Native counts remain authoritative; unavailable focus returns not_available.',
    profile: 'core',
    evidence: ['official-docs', 'runtime-probe'],
    risk: 'medium',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'drc-erc',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: withSchematicReadScope(
      z.object({
        projectId: z.string(),
        checks: z.array(z.string()).optional(),
      }),
    ),
    outputSchema: z.object({
      project_id: z.string(),
      violations: z.array(
        z.object({
          net: z.string().optional(),
          component: z.string().optional(),
          description: z.string(),
          severity: z.enum(['error', 'warning', 'info']),
          location: z
            .object({
              x: z.number(),
              y: z.number(),
            })
            .optional(),
        }),
      ),
      total_violations: z.number().int().nonnegative(),
      error_count: z.number().int().nonnegative(),
      warning_count: z.number().int().nonnegative(),
      passed: z.boolean().nullable(),
      inferred_floating_pins: z
        .array(
          z.object({
            primitiveId: z.string(),
            designator: z.string(),
            pinNumber: z.string(),
          }),
        )
        .optional(),
      detail_source: z.enum(['inferred_partial', 'native_aggregate_only']).optional(),
      read_scope: readScopeOutputSchema.optional(),
      not_available: z.boolean().optional(),
      error_code: z.string().optional(),
      error_data: scopeErrorDataSchema.optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, checks } = params as { projectId: string; checks?: string[] };
      const { scope, pageUuid } = schematicReadScopeInputSchema.parse(params);
      try {
        assertSchematicReadScopeSupported(
          scope,
          pageUuid,
          ['focused'],
          'design.erc',
          'page-aware-erc',
        );
        const result = await ctx.bridge.call('design.erc', {
          projectId,
          checks,
          ...schematicReadBridgeParams(scope, pageUuid),
        });
        const data = result as {
          violations?: Array<{
            net?: string;
            component?: string;
            description?: string;
            severity?: string;
            location?: { x?: number; y?: number };
          }>;
          totalViolations?: number;
          errorCount?: number;
          warningCount?: number;
          inferredFloatingPins?: Array<{
            primitiveId: string;
            designator: string;
            pinNumber: string;
          }>;
          detailSource?: 'inferred_partial' | 'native_aggregate_only';
        };
        const violations = (data.violations ?? []).map((v) => ({
          net: v.net,
          component: v.component,
          description: v.description ?? '',
          severity: (v.severity === 'error' || v.severity === 'warning' || v.severity === 'info'
            ? v.severity
            : 'info') as 'error' | 'warning' | 'info',
          location: v.location
            ? {
                x: v.location.x ?? 0,
                y: v.location.y ?? 0,
              }
            : undefined,
        }));
        return {
          project_id: projectId,
          violations,
          total_violations: data.totalViolations ?? violations.length,
          error_count: data.errorCount ?? violations.filter((v) => v.severity === 'error').length,
          warning_count:
            data.warningCount ?? violations.filter((v) => v.severity === 'warning').length,
          passed: (data.errorCount ?? 0) === 0,
          inferred_floating_pins: data.inferredFloatingPins,
          detail_source: data.detailSource,
          ...readScopeResult(scope, 'design.erc'),
        };
      } catch (err) {
        return {
          project_id: projectId,
          violations: [],
          total_violations: 0,
          error_count: 0,
          warning_count: 0,
          passed: null,
          not_available: true,
          ...scopeErrorFields(err),
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  const semanticPinSchema = z.object({
    pin: z.string(),
    name: z.string().optional(),
    electricalType: z.enum([
      'input',
      'output',
      'bidirectional',
      'passive',
      'power_input',
      'power_output',
      'power_source',
      'open_drain',
      'tri_state',
      'no_connect',
    ]),
    required: z.boolean().optional(),
    expectedNetType: z.enum(['power', 'signal', 'ground']).optional(),
    expectedVoltage: z.number().optional(),
    noConnectAllowed: z.boolean().optional(),
  });

  const semanticNodeSchema = z.object({
    deviceRef: z.string(),
    pin: z.string(),
    electricalType: semanticPinSchema.shape.electricalType.optional(),
    pinName: z.string().optional(),
    expectedVoltage: z.number().optional(),
  });

  const semanticNetSchema = z.object({
    id: z.string(),
    name: z.string(),
    type: z.enum(['power', 'signal', 'ground']),
    voltage: z.number().optional(),
    nodes: z.array(semanticNodeSchema),
  });

  const semanticDeviceSchema = z.object({
    id: z.string(),
    ref: z.string(),
    category: z.string().optional(),
    pins: z.array(semanticPinSchema).optional(),
    requiresDecoupling: z.boolean().optional(),
  });

  const semanticInterfaceSchema = z.object({
    id: z.string(),
    name: z.string(),
    pinout: z.array(
      z.object({
        pin: z.string(),
        signal: z.string(),
        type: z.string().optional(),
      }),
    ),
  });

  const semanticIssueSchema = z.object({
    code: z.string(),
    message: z.string(),
    severity: z.enum(['error', 'warning']),
    path: z.string().optional(),
    net_name: z.string().optional(),
    component_ref: z.string().optional(),
    pin: z.string().optional(),
    remediation_hint: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  });

  const referenceSchema = z.object({
    partNumber: z.string().trim().min(1).max(150),
    package: z.string().trim().min(1).max(120),
    revision: z.string().trim().min(1).max(100),
    source: z.string().trim().min(3).max(500),
    section: z.string().trim().min(1).max(120),
  });
  const constrainedRef = z
    .string()
    .min(1)
    .max(100)
    .refine(
      (value) => value === value.trim(),
      'Use exact netlist identity without added whitespace.',
    );
  const datasheetConstraintSchema = z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('pin_voltage'),
      componentRef: constrainedRef,
      pin: constrainedRef,
      reference: referenceSchema,
      expectedNet: constrainedRef.optional(),
      minVoltageV: z.number().finite().optional(),
      maxVoltageV: z.number().finite().optional(),
    }),
    z.object({
      kind: z.literal('io_domain_voltage'),
      componentRef: constrainedRef,
      pin: constrainedRef,
      supplyPin: constrainedRef,
      maxAboveSupplyV: z.number().finite().nonnegative(),
      reference: referenceSchema,
    }),
    z.object({
      kind: z.literal('intentional_nc'),
      componentRef: constrainedRef,
      pin: constrainedRef,
      reference: referenceSchema,
    }),
    z.object({
      kind: z.literal('required_support'),
      componentRef: constrainedRef,
      pin: constrainedRef,
      supportRef: constrainedRef,
      supportPin: constrainedRef.optional(),
      function: z.enum(['pull', 'decoupling', 'reset_boot', 'esd', 'protection']),
      reference: referenceSchema,
    }),
    z.object({
      kind: z.literal('regulator_headroom'),
      componentRef: constrainedRef,
      inputPin: constrainedRef,
      outputPin: constrainedRef,
      minHeadroomV: z.number().finite().nonnegative(),
      reference: referenceSchema,
    }),
  ]);
  const datasheetReviewSchema = z.object({
    status: z.enum(['WARNING', 'UNKNOWN']),
    source_authenticity: z.literal('CALLER_DECLARED_UNVERIFIED'),
    netlist_scope: z.enum([
      'CALLER_SUPPLIED_NOT_LIVE_VERIFIED',
      'LIVE_BRIDGE_READ_NOT_INDEPENDENTLY_VERIFIED',
    ]),
    finding_count: z.number().int().nonnegative(),
    findings: z.array(
      z.object({
        id: z.string(),
        kind: z.enum([
          'pin_voltage',
          'io_domain_voltage',
          'intentional_nc',
          'required_support',
          'regulator_headroom',
        ]),
        status: z.enum(['WARNING', 'UNKNOWN']),
        component_ref: z.string(),
        related_component_ref: z.string().optional(),
        related_pin: z.string().optional(),
        pins: z.array(z.string()),
        nets: z.array(z.string()),
        observed_voltages_v: z.array(z.object({ net: z.string(), voltage_v: z.number() })),
        source: referenceSchema,
        message: z.string(),
        evidence: z.enum(['explicit_netlist', 'incomplete_or_ambiguous']),
      }),
    ),
    limitations: z.array(z.string()),
    engineering_sign_off: z.literal(false),
  });

  const semanticValidateSchema = z
    .object({
      projectId: z.string().optional(),
      nets: z.array(semanticNetSchema),
      devices: z.array(semanticDeviceSchema).optional(),
      interfaces: z.array(semanticInterfaceSchema).optional(),
      datasheetConstraints: z.array(datasheetConstraintSchema).min(1).max(24).optional(),
    })
    .superRefine((input, ctx) => {
      input.datasheetConstraints?.forEach((constraint, index) => {
        if (
          constraint.kind === 'pin_voltage' &&
          constraint.minVoltageV !== undefined &&
          constraint.maxVoltageV !== undefined &&
          constraint.minVoltageV > constraint.maxVoltageV
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['datasheetConstraints', index],
            message: 'Minimum voltage cannot exceed maximum voltage.',
          });
        }
        if (constraint.kind === 'io_domain_voltage' && constraint.pin === constraint.supplyPin) {
          ctx.addIssue({
            code: 'custom',
            path: ['datasheetConstraints', index],
            message: 'I/O and supply pins must differ.',
          });
        }
        if (
          constraint.kind === 'regulator_headroom' &&
          constraint.inputPin === constraint.outputPin
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['datasheetConstraints', index],
            message: 'Regulator input and output pins must differ.',
          });
        }
      });
    });

  const semanticAutoSchema = z
    .object({
      projectId: z.string(),
      datasheetConstraints: z.array(datasheetConstraintSchema).min(1).max(24).optional(),
    })
    .superRefine((input, ctx) => {
      // Apply the same cross-field constraints as manual ERC.
      const checked = semanticValidateSchema.safeParse({
        projectId: input.projectId,
        nets: [],
        datasheetConstraints: input.datasheetConstraints,
      });
      if (!checked.success) {
        for (const issue of checked.error.issues) {
          ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
        }
      }
    });

  registry.register({
    name: 'easyeda_semantic_erc_validate',
    title: 'Run semantic ERC validation',
    description:
      'Run typed semantic ERC over caller-supplied pin/net metadata. Optional exact part/package/revision constraints report source-declared voltage, I/O supply-domain, intentional NC, support-part and headroom evidence; a requested but unverified datasheet review never yields passed=true or electrical approval.',
    profile: 'core',
    evidence: ['official-docs'],
    risk: 'medium',
    confirmWrite: false,
    group: 'drc-erc',
    version: '1.1.0',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: semanticValidateSchema,
    outputSchema: z.object({
      project_id: z.string(),
      passed: z.boolean(),
      error_count: z.number().int().nonnegative(),
      warning_count: z.number().int().nonnegative(),
      total_issues: z.number().int().nonnegative(),
      errors: z.array(semanticIssueSchema),
      warnings: z.array(semanticIssueSchema),
      datasheet_review: datasheetReviewSchema.optional(),
      electrical_approval: z.literal(false).optional(),
    }),
    handler: async (_ctx: ToolContext, params: unknown) => {
      const parsed = semanticValidateSchema.parse(params);

      const result = validateNets({
        nets: parsed.nets,
        devices: parsed.devices,
        interfaces: parsed.interfaces,
      });

      const errors = result.errors.map(mapSemanticIssue);
      const warnings = result.warnings.map(mapSemanticIssue);
      const datasheet =
        parsed.datasheetConstraints === undefined
          ? undefined
          : reviewDatasheetConstraints(parsed.datasheetConstraints, parsed.nets, parsed.devices);

      return {
        project_id: parsed.projectId ?? '',
        // Datasheet-specific results are WARNING or UNKNOWN, never a verified PASS.
        // A clean semantic/ERC graph cannot satisfy a requested, unverified
        // datasheet review; keep the legacy no-constraints path unchanged.
        passed: result.valid && datasheet === undefined,
        error_count: errors.length,
        warning_count: warnings.length,
        total_issues: errors.length + warnings.length,
        errors,
        warnings,
        ...(datasheet === undefined
          ? {}
          : { datasheet_review: datasheet, electrical_approval: false }),
      };
    },
  });

  registry.register({
    name: 'easyeda_semantic_erc_auto',
    title: 'Auto-extract netlist and run semantic ERC',
    description:
      'Read LIVE nets, devices and pins of the focused schematic page for semantic ERC. Optional caller-declared datasheet rules compare pin/net identity without source authentication; UNKNOWN evidence never yields passed=true or electrical approval. Pin types remain inferred; incomplete inventories block datasheet review.',
    profile: 'core',
    evidence: ['inferred', 'runtime-probe'],
    risk: 'low',
    confirmWrite: false,
    group: 'drc-erc',
    version: '1.1.0',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: semanticAutoSchema,
    outputSchema: z.object({
      project_id: z.string(),
      passed: z.boolean(),
      error_count: z.number().int().nonnegative(),
      warning_count: z.number().int().nonnegative(),
      total_issues: z.number().int().nonnegative(),
      errors: z.array(semanticIssueSchema),
      warnings: z.array(semanticIssueSchema),
      inferred_net_count: z.number().int().nonnegative(),
      inferred_device_count: z.number().int().nonnegative(),
      datasheet_review: datasheetReviewSchema.optional(),
      electrical_approval: z.literal(false).optional(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, datasheetConstraints } = semanticAutoSchema.parse(params);
      try {
        const { nets, devices, pinReadFailures, componentInventoryComplete } =
          await extractLiveSemanticNetlist(ctx, projectId);
        if (
          datasheetConstraints !== undefined &&
          (pinReadFailures > 0 || !componentInventoryComplete)
        ) {
          throw new Error(
            'Live schematic component or pin inventory incomplete; no datasheet review.',
          );
        }
        const result = validateNets({ nets, devices, pinTypesInferred: true });
        const errors = result.errors.map(mapSemanticIssue);
        const warnings = result.warnings.map(mapSemanticIssue);
        const review =
          datasheetConstraints === undefined
            ? undefined
            : reviewDatasheetConstraints(datasheetConstraints, nets, devices);
        const datasheet =
          review === undefined
            ? undefined
            : {
                ...review,
                netlist_scope: 'LIVE_BRIDGE_READ_NOT_INDEPENDENTLY_VERIFIED' as const,
                limitations: [
                  ...review.limitations.map((message) =>
                    message.replace(
                      'Caller-supplied device and pin inventories',
                      'Live-extracted device and pin inventories',
                    ),
                  ),
                  'Live bridge data is not an independent electrical/netlist verification, even when all components are readable.',
                ],
              };
        return {
          project_id: projectId,
          // Datasheet-specific results are WARNING or UNKNOWN, never a verified PASS.
          // A clean semantic/ERC graph cannot satisfy a requested, unverified
          // datasheet review; keep the legacy no-constraints path unchanged.
          passed: result.valid && datasheet === undefined,
          error_count: errors.length,
          warning_count: warnings.length,
          total_issues: errors.length + warnings.length,
          errors,
          warnings,
          inferred_net_count: nets.length,
          inferred_device_count: devices.length,
          ...(datasheet === undefined
            ? {}
            : { datasheet_review: datasheet, electrical_approval: false }),
        };
      } catch (err) {
        return {
          project_id: projectId,
          passed: false,
          error_count: 0,
          warning_count: 0,
          total_issues: 0,
          errors: [],
          warnings: [],
          inferred_net_count: 0,
          inferred_device_count: 0,
          ...(datasheetConstraints === undefined ? {} : { electrical_approval: false }),
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  const powerRailSchema = z.object({
    id: z.string(),
    name: z.string(),
    voltage: z.number(),
    maxCurrentA: z.number().nonnegative().optional(),
    sourceRefs: z.array(z.string()).optional(),
    regulatorRefs: z.array(z.string()).optional(),
    external: z.boolean().optional(),
    requiresProtection: z.boolean().optional(),
    requiresBulkCapacitance: z.boolean().optional(),
    sequenceAfterRailRefs: z.array(z.string()).optional(),
  });

  const powerSourceSchema = z.object({
    id: z.string(),
    name: z.string().optional(),
    kind: z.enum(['usb', 'battery', 'barrel-jack', 'bench', 'ac-dc', 'external', 'custom']),
    railId: z.string(),
    voltage: z.number(),
    maxCurrentA: z.number().nonnegative().optional(),
    currentLimitA: z.number().nonnegative().optional(),
    requiresProtection: z.boolean().optional(),
  });

  const powerRegulatorSchema = z.object({
    id: z.string(),
    ref: z.string().optional(),
    kind: z.enum(['ldo', 'linear', 'buck', 'boost', 'buck-boost', 'load-switch', 'custom']),
    inputRailId: z.string(),
    outputRailId: z.string(),
    inputVoltage: z.number().optional(),
    outputVoltage: z.number().optional(),
    maxOutputCurrentA: z.number().nonnegative().optional(),
    currentLimitA: z.number().nonnegative().optional(),
    dropoutVoltage: z.number().nonnegative().optional(),
    efficiency: z.number().positive().max(1).optional(),
    quiescentCurrentA: z.number().nonnegative().optional(),
    thermalResistanceCPerW: z.number().positive().optional(),
    maxJunctionTempC: z.number().optional(),
    package: z.string().optional(),
  });

  const powerLoadSchema = z.object({
    id: z.string(),
    ref: z.string().optional(),
    railId: z.string(),
    currentA: z.number().nonnegative(),
    peakCurrentA: z.number().nonnegative().optional(),
    category: z.string().optional(),
    required: z.boolean().optional(),
  });

  const powerProtectionSchema = z.object({
    id: z.string(),
    railId: z.string(),
    kind: z.enum([
      'fuse',
      'polyfuse',
      'tvs',
      'reverse-polarity',
      'ideal-diode',
      'current-limit',
      'esd',
      'custom',
    ]),
    ref: z.string().optional(),
    currentRatingA: z.number().nonnegative().optional(),
    location: z.enum(['input', 'output', 'rail', 'connector']).optional(),
  });

  const powerCapacitorSchema = z.object({
    id: z.string(),
    railId: z.string(),
    ref: z.string().optional(),
    capacitanceUf: z.number().nonnegative(),
    role: z.enum(['bulk', 'input', 'output', 'decoupling', 'hold-up', 'custom']),
    voltageRating: z.number().positive().optional(),
  });

  const powerIssueSchema = z.object({
    code: z.string(),
    severity: z.enum(['error', 'warning', 'info']),
    message: z.string(),
    railId: z.string().optional(),
    railName: z.string().optional(),
    componentRef: z.string().optional(),
    remediationHint: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  });

  registry.register({
    name: 'easyeda_power_tree_analyze',
    title: 'Analyze power-tree current and thermal budget',
    description:
      'Analyze supply sources, regulators, loads, protection, bulk capacitance, current budget, dropout, and regulator thermal risk. Returns machine-readable issues and a human-readable summary.',
    profile: 'core',
    evidence: ['inferred'],
    risk: 'medium',
    confirmWrite: false,
    group: 'drc-erc',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().optional(),
      rails: z.array(powerRailSchema),
      sources: z.array(powerSourceSchema).optional(),
      regulators: z.array(powerRegulatorSchema).optional(),
      loads: z.array(powerLoadSchema).optional(),
      protections: z.array(powerProtectionSchema).optional(),
      capacitors: z.array(powerCapacitorSchema).optional(),
      limits: z
        .object({
          minCurrentMarginPercent: z.number().nonnegative().optional(),
          minThermalMarginC: z.number().nonnegative().optional(),
          ambientTempC: z.number().optional(),
          minBulkCapacitanceUfPerA: z.number().nonnegative().optional(),
          minBulkCapacitanceUf: z.number().nonnegative().optional(),
        })
        .optional(),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      passed: z.boolean(),
      rails: z.array(
        z.object({
          railId: z.string(),
          railName: z.string(),
          voltage: z.number(),
          loadCurrentA: z.number(),
          peakCurrentA: z.number(),
          availableCurrentA: z.number().optional(),
          marginA: z.number().optional(),
          marginPercent: z.number().optional(),
          loadCount: z.number().int().nonnegative(),
          sourceRefs: z.array(z.string()),
          regulatorRefs: z.array(z.string()),
          protectionRefs: z.array(z.string()),
          bulkCapacitanceUf: z.number(),
          requiredBulkCapacitanceUf: z.number().optional(),
          passed: z.boolean(),
        }),
      ),
      regulators: z.array(
        z.object({
          regulatorId: z.string(),
          ref: z.string().optional(),
          kind: z.string(),
          inputRailId: z.string(),
          outputRailId: z.string(),
          inputVoltage: z.number(),
          outputVoltage: z.number(),
          outputCurrentA: z.number(),
          maxOutputCurrentA: z.number().optional(),
          currentMarginA: z.number().optional(),
          currentMarginPercent: z.number().optional(),
          dropoutMarginV: z.number().optional(),
          estimatedDissipationW: z.number().optional(),
          estimatedJunctionTempC: z.number().optional(),
          thermalMarginC: z.number().optional(),
          passed: z.boolean(),
        }),
      ),
      issues: z.array(powerIssueSchema),
      summary: z.object({
        railCount: z.number().int().nonnegative(),
        sourceCount: z.number().int().nonnegative(),
        regulatorCount: z.number().int().nonnegative(),
        loadCount: z.number().int().nonnegative(),
        totalLoadCurrentA: z.number(),
        totalPeakCurrentA: z.number(),
        errorCount: z.number().int().nonnegative(),
        warningCount: z.number().int().nonnegative(),
        passed: z.boolean(),
        humanSummary: z.string(),
      }),
    }),
    handler: async (_ctx: ToolContext, params: unknown) => {
      const report = analyzePowerTree(params as Parameters<typeof analyzePowerTree>[0]);
      return {
        project_id: report.projectId,
        passed: report.passed,
        rails: report.rails,
        regulators: report.regulators,
        issues: report.issues,
        summary: report.summary,
      };
    },
  });

  const qaViolationSchema = z.object({
    rule: z.string().optional(),
    description: z.string().optional(),
    message: z.string().optional(),
    severity: z.enum(['error', 'warning', 'info']).optional(),
    net: z.string().optional(),
    component: z.string().optional(),
  });

  const qaRunOverrideSchema = z.object({
    not_available: z.boolean().optional(),
    error: z.string().optional(),
    violations: z.array(qaViolationSchema).optional(),
    total_violations: z.number().int().nonnegative().optional(),
    error_count: z.number().int().nonnegative().optional(),
    warning_count: z.number().int().nonnegative().optional(),
    passed: z.boolean().optional(),
    inferred_floating_pins: z
      .array(
        z.object({
          primitiveId: z.string().optional(),
          designator: z.string().optional(),
          pinNumber: z.string().optional(),
        }),
      )
      .optional(),
  });

  registry.register({
    name: 'easyeda_post_write_qa',
    title: 'Classify post-write schematic QA results',
    description:
      'Run and classify post-write schematic QA after generated edits. Combines native DRC/ERC results ' +
      'with policy-aware classification so duplicate net names, free networks, and unconnected pins are ' +
      'reported as pass/fail/inconclusive instead of raw warning counts.',
    profile: 'core',
    evidence: ['runtime-probe', 'inferred'],
    risk: 'medium',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'drc-erc',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string(),
      policy: z.enum(['circuit', 'diagnostic-fixture']).default('circuit'),
      useNativeChecks: z.boolean().default(true),
      manualDrcMessages: z
        .array(z.string())
        .optional()
        .describe(
          'Optional user-copied EasyEDA DRC log lines for classification when native details are unavailable',
        ),
      manualErcMessages: z
        .array(z.string())
        .optional()
        .describe(
          'Optional user-copied EasyEDA ERC log lines for classification when native details are unavailable',
        ),
      drc: qaRunOverrideSchema
        .optional()
        .describe('Optional explicit DRC result override for tests or log ingestion'),
      erc: qaRunOverrideSchema
        .optional()
        .describe('Optional explicit ERC result override for tests or log ingestion'),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      status: z.enum(['pass', 'fail', 'inconclusive']),
      passed: z.boolean(),
      policy: z.enum(['circuit', 'diagnostic-fixture']),
      issue_count: z.number().int().nonnegative(),
      fatal_count: z.number().int().nonnegative(),
      warning_count: z.number().int().nonnegative(),
      inconclusive_count: z.number().int().nonnegative(),
      categories: z.record(z.string(), z.number().int().nonnegative()),
      issues: z.array(
        z.object({
          source: z.enum(['drc', 'erc', 'layout', 'manual-log']),
          category: z.string(),
          severity: z.enum(['error', 'warning', 'info']),
          fatal: z.boolean(),
          message: z.string(),
          rule: z.string().optional(),
          net: z.string().optional(),
          component: z.string().optional(),
          remediation_hint: z.string(),
        }),
      ),
      summary: z.string(),
      detail_source: z.enum(['native', 'manual', 'override', 'mixed']).optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = z
        .object({
          projectId: z.string(),
          policy: z.enum(['circuit', 'diagnostic-fixture']).default('circuit'),
          useNativeChecks: z.boolean().default(true),
          manualDrcMessages: z.array(z.string()).optional(),
          manualErcMessages: z.array(z.string()).optional(),
          drc: qaRunOverrideSchema.optional(),
          erc: qaRunOverrideSchema.optional(),
        })
        .parse(params ?? {});

      const manualDrc = p.manualDrcMessages?.map((description) => ({
        description,
        severity: 'warning' as const,
      }));
      const manualErc = p.manualErcMessages?.map((description) => ({
        description,
        severity: 'warning' as const,
      }));
      let drc =
        p.drc ??
        (manualDrc ? { violations: manualDrc, total_violations: manualDrc.length } : undefined);
      let erc =
        p.erc ??
        (manualErc ? { violations: manualErc, total_violations: manualErc.length } : undefined);
      let nativeUsed = false;

      if (p.useNativeChecks) {
        const native = await collectNativeRuleRunsForPostWriteQa(ctx.bridge, p.projectId, {
          drc: !drc,
          erc: !erc,
        });
        if (!drc) drc = native.drc;
        if (!erc) erc = native.erc;
        nativeUsed = Boolean(native.drc || native.erc);
      }

      const summary = classifyPostWriteQa({ projectId: p.projectId, policy: p.policy, drc, erc });
      const hasManual = Boolean(p.manualDrcMessages?.length || p.manualErcMessages?.length);
      const hasOverride = Boolean(p.drc || p.erc);
      return {
        ...summary,
        detail_source:
          [nativeUsed, hasManual, hasOverride].filter(Boolean).length > 1
            ? 'mixed'
            : nativeUsed
              ? 'native'
              : hasManual
                ? 'manual'
                : hasOverride
                  ? 'override'
                  : undefined,
      };
    },
  });

  registry.register({
    name: 'easyeda_rule_check_summary',
    title: 'Get rule check summary',
    description: 'Get a summary of all design and electrical rule check results for the project.',
    profile: 'core',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'drc-erc',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
    inputSchema: z.object({
      projectId: z.string(),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      drc: z.object({
        total: z.number().int().nonnegative(),
        errors: z.number().int().nonnegative(),
        warnings: z.number().int().nonnegative(),
        passed: z.boolean().nullable(),
        not_available: z.boolean().optional(),
        error: z.string().optional(),
      }),
      erc: z.object({
        total: z.number().int().nonnegative(),
        errors: z.number().int().nonnegative(),
        warnings: z.number().int().nonnegative(),
        passed: z.boolean().nullable(),
        not_available: z.boolean().optional(),
        error: z.string().optional(),
      }),
      overall_passed: z.boolean().nullable(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId } = params as { projectId: string };
      const [drcResult, ercResult] = await Promise.allSettled([
        ctx.bridge.call('design.drc', { projectId }),
        ctx.bridge.call('design.erc', { projectId }),
      ]);

      const normalize = (result: PromiseSettledResult<unknown>) => {
        if (result.status === 'rejected') {
          return {
            total: 0,
            errors: 0,
            warnings: 0,
            passed: null,
            not_available: true as const,
            error: result.reason instanceof Error ? result.reason.message : String(result.reason),
          };
        }
        const data = result.value as {
          totalViolations?: number;
          errorCount?: number;
          warningCount?: number;
        };
        const errors = data.errorCount ?? 0;
        const warnings = data.warningCount ?? 0;
        return {
          total: data.totalViolations ?? errors + warnings,
          errors,
          warnings,
          passed: errors === 0,
        };
      };

      const drc = normalize(drcResult);
      const erc = normalize(ercResult);
      const bothUnavailable = drc.passed === null && erc.passed === null;
      const errors = [drc.error, erc.error].filter((value): value is string => Boolean(value));

      return {
        project_id: projectId,
        drc,
        erc,
        overall_passed:
          drc.passed === null || erc.passed === null ? null : drc.passed && erc.passed,
        not_available: bothUnavailable ? true : undefined,
        error: bothUnavailable ? [...new Set(errors)].join('; ') : undefined,
      };
    },
  });
}

export { registerDrcErcTools };
