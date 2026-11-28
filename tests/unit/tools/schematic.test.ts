import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { ToolRegistry } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';
import { registerSchematicReadTools } from '../../../src/tools/L1_schematic_read.js';
import { registerSchematicWriteTools } from '../../../src/tools/L1_schematic_write.js';
import { EnvSchema } from '../../../src/config/env.js';
import { resetGlobalTransactionManagerForTests } from '../../../src/transactions/index.js';
import {
  schematicReadScopeInputSchema,
  scopeErrorDiagnostics,
  scopeErrorFields,
  resolveSheetInfoScope,
} from '../../../src/tools/schematic-read-scope.js';

describe('Schematic Tools', () => {
  let registry: ToolRegistry;
  let context: ToolContext;
  let bridgeCall: any;

  beforeEach(() => {
    resetGlobalTransactionManagerForTests();
    registry = new ToolRegistry();
    const config = EnvSchema.parse({ NODE_ENV: 'test' });
    registerSchematicReadTools(registry, config);
    registerSchematicWriteTools(registry, config);

    bridgeCall = vi.fn();

    context = {
      profile: 'core',
      bridge: {
        connected: true,
        call: bridgeCall,
      },
      config: {
        bridgeTimeoutMs: 1000,
        artifactDir: '.easyeda-mcp-pro/artifacts',
      },
      vendors: {
        lcsc: null,
        jlcpcb: null,
        mouser: null,
        digikey: null,
      },
    };
  });

  it('schematic read schemas normalize and validate page selectors consistently', () => {
    const cases = [
      ['easyeda_schematic_nets', { projectId: 'proj-123' }],
      ['easyeda_schematic_components', { projectId: 'proj-123' }],
      ['easyeda_schematic_wires', { projectId: 'proj-123' }],
      ['easyeda_schematic_net_detail', { projectId: 'proj-123', netName: 'GND' }],
      ['easyeda_schematic_sheet_info', { projectId: 'proj-123' }],
      ['easyeda_schematic_validate_netlist', { projectId: 'proj-123' }],
    ] as const;

    for (const [name, base] of cases) {
      const schema = registry.get(name)?.inputSchema;
      expect(schema).toBeDefined();
      expect(schema?.parse(base)).not.toHaveProperty('scope');
      expect(schema?.parse({ ...base, scope: 'focused' })).toMatchObject({ scope: 'focused' });
      expect(schema?.parse({ ...base, pageUuid: 'page-2' })).toMatchObject({
        pageUuid: 'page-2',
      });
      expect(schema?.parse({ ...base, pageUuid: 'page-2' })).not.toHaveProperty('scope');
      expect(() => schema?.parse({ ...base, scope: 'page' })).toThrow();
      expect(() => schema?.parse({ ...base, scope: 'focused', pageUuid: 'page-2' })).toThrow();
      expect(() => schema?.parse({ ...base, scope: 'all_pages', pageUuid: 'page-2' })).toThrow();
      expect(() => schema?.parse({ ...base, pageUuid: '   ' })).toThrow();
    }
    expect(schematicReadScopeInputSchema.parse({ pageUuid: 'page-2' })).toEqual({
      pageUuid: 'page-2',
      scope: 'page',
    });
  });

  it('schematic scoped-read failures preserve sanitized PAGE diagnostics', async () => {
    const pageError = Object.assign(new Error('Wire scope metadata became unavailable'), {
      code: 'PAGE_SCOPE_UNAVAILABLE',
      data: {
        requestedScope: 'focused',
        focusedPageUuid: 'page-1',
        operation: 'system.inspectWires',
        missingCapability: 'page-aware-wire-read',
        privatePayload: 'must-not-leak',
      },
    });
    bridgeCall.mockRejectedValue(pageError);

    const wires = await registry.get('easyeda_schematic_wires')?.handler(context, {
      projectId: 'proj-123',
      scope: 'focused',
    });

    expect(wires).toMatchObject({
      not_available: true,
      error_code: 'PAGE_SCOPE_UNAVAILABLE',
      error_data: {
        requestedScope: 'focused',
        focusedPageUuid: 'page-1',
        operation: 'system.inspectWires',
        missingCapability: 'page-aware-wire-read',
      },
    });
    expect(wires?.error_data).not.toHaveProperty('privatePayload');
  });

  it('sanitizes arbitrary scope-error shapes without leaking unapproved PAGE data', () => {
    expect(scopeErrorFields('transport failed')).toEqual({});
    expect(scopeErrorFields({ code: 'NETWORK_FAILURE', data: { privatePayload: 'raw' } })).toEqual({
      error_code: 'NETWORK_FAILURE',
    });
    expect(scopeErrorDiagnostics('transport failed')).toBeUndefined();
    expect(scopeErrorDiagnostics({ code: 'NETWORK_FAILURE', data: { retryable: true } })).toEqual({
      retryable: true,
    });
    expect(scopeErrorFields({ code: 'PAGE_NOT_FOUND', data: ['must', 'not', 'leak'] })).toEqual({
      error_code: 'PAGE_NOT_FOUND',
    });
  });

  it('resolves page-scope metadata fallbacks without inventing focus or source data', () => {
    expect(resolveSheetInfoScope(null)).toEqual({ current: undefined, pages: [], allPages: false });

    const legacy = { uuid: 'legacy-page', name: 'Legacy' };
    expect(resolveSheetInfoScope(legacy)).toEqual({ current: legacy, pages: [], allPages: false });

    const focused = resolveSheetInfoScope(
      { currentPage: { name: 'Untitled' }, pages: [null, { uuid: 'page-2' }] },
      'focused',
    );
    expect(focused).toMatchObject({
      current: { name: 'Untitled' },
      pages: [{ uuid: 'page-2' }],
      metadataSource: 'focused',
      readScope: { requested: 'focused', resolved: 'focused', source: 'focused' },
    });
    expect(focused.readScope).not.toHaveProperty('focused_page_uuid');

    const selectedFromList = resolveSheetInfoScope(
      {
        currentPage: { uuid: 'page-1', name: 'Main' },
        pages: [
          { uuid: 'page-1', name: 'Main' },
          { uuid: 'page-2', name: 'Power' },
        ],
        source: 'current_page',
      },
      'page',
      'page-2',
    );
    expect(selectedFromList).toMatchObject({
      current: { uuid: 'page-2', name: 'Power' },
      metadataSource: 'page_list',
      readScope: { requested: 'page', resolved: 'page', page_uuid: 'page-2', source: 'page_list' },
    });
    expect(selectedFromList.readScope).not.toHaveProperty('focused_page_uuid');

    expect(() => resolveSheetInfoScope({ pages: [] }, 'all_pages')).toThrowError(
      expect.objectContaining({
        code: 'PAGE_SCOPE_UNAVAILABLE',
        data: expect.not.objectContaining({ focusedPageUuid: expect.anything() }),
      }),
    );
  });

  it('normalizes non-Error schematic read failures', async () => {
    bridgeCall.mockRejectedValue('transport exploded');

    const result = await registry.get('easyeda_schematic_nets')?.handler(context, {
      projectId: 'proj-123',
    });

    expect(result).toMatchObject({ not_available: true, error: 'transport exploded' });
  });

  it('unsupported schematic scopes fail closed before primitive bridge reads', async () => {
    const cases = [
      [
        'easyeda_schematic_nets',
        { projectId: 'proj-123', pageUuid: 'page-2' },
        'schematic.listNets',
      ],
      [
        'easyeda_schematic_nets',
        { projectId: 'proj-123', scope: 'all_pages' },
        'schematic.listNets',
      ],
      [
        'easyeda_schematic_components',
        { projectId: 'proj-123', pageUuid: 'page-2' },
        'schematic.listComponents',
      ],
      [
        'easyeda_schematic_wires',
        { projectId: 'proj-123', pageUuid: 'page-2' },
        'system.inspectWires',
      ],
      [
        'easyeda_schematic_wires',
        { projectId: 'proj-123', scope: 'all_pages' },
        'system.inspectWires',
      ],
      [
        'easyeda_schematic_net_detail',
        { projectId: 'proj-123', netName: 'GND', pageUuid: 'page-2' },
        'schematic.getNetDetail',
      ],
      [
        'easyeda_schematic_net_detail',
        { projectId: 'proj-123', netName: 'GND', scope: 'all_pages' },
        'schematic.getNetDetail',
      ],
      [
        'easyeda_schematic_validate_netlist',
        { projectId: 'proj-123', pageUuid: 'page-2' },
        'schematic.validateNetlist',
      ],
      [
        'easyeda_schematic_validate_netlist',
        { projectId: 'proj-123', scope: 'all_pages' },
        'schematic.validateNetlist',
      ],
    ] as const;

    for (const [name, input, operation] of cases) {
      bridgeCall.mockClear();
      const result = await registry.get(name)?.handler(context, input);
      expect(result).toMatchObject({
        not_available: true,
        error_code: 'PAGE_SCOPE_UNSUPPORTED',
        error_data: {
          requestedScope: input.scope ?? 'page',
          ...(input.pageUuid ? { pageUuid: input.pageUuid } : {}),
          operation,
        },
      });
      expect(bridgeCall).not.toHaveBeenCalled();
    }
  });

  it('explicit focused schematic reads report scope metadata without changing native operations', async () => {
    const focusedScope = (source: string) => ({
      requested: 'focused',
      resolved: 'focused',
      focus_changed: false,
      source,
    });

    bridgeCall.mockResolvedValue([]);
    const nets = await registry.get('easyeda_schematic_nets')?.handler(context, {
      projectId: 'proj-123',
      scope: 'focused',
    });
    expect(nets).toMatchObject({ read_scope: focusedScope('schematic.listNets') });
    expect(bridgeCall).toHaveBeenCalledWith('schematic.listNets', {
      projectId: 'proj-123',
      scope: 'focused',
    });

    bridgeCall.mockReset().mockResolvedValue({ total: 0, samples: [] });
    const wires = await registry.get('easyeda_schematic_wires')?.handler(context, {
      projectId: 'proj-123',
      limit: 50,
      offset: 0,
      scope: 'focused',
    });
    expect(wires).toMatchObject({ read_scope: focusedScope('system.inspectWires') });
    expect(bridgeCall).toHaveBeenCalledWith('system.inspectWires', {
      projectId: 'proj-123',
      limit: 50,
      offset: 0,
      scope: 'focused',
    });

    bridgeCall.mockReset().mockResolvedValue({ netName: 'GND', nodes: [] });
    const detail = await registry.get('easyeda_schematic_net_detail')?.handler(context, {
      projectId: 'proj-123',
      netName: 'GND',
      scope: 'focused',
    });
    expect(detail).toMatchObject({ read_scope: focusedScope('schematic.getNetDetail') });
    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.getNetDetail',
      {
        projectId: 'proj-123',
        netName: 'GND',
        operationTimeoutMs: 15_000,
        scope: 'focused',
      },
      { timeoutMs: 20_000 },
    );

    bridgeCall.mockReset().mockResolvedValue({ nets: [], floatingPins: [], warnings: [] });
    const validation = await registry.get('easyeda_schematic_validate_netlist')?.handler(context, {
      projectId: 'proj-123',
      includeWireCheck: false,
      scope: 'focused',
    });
    expect(validation).toMatchObject({ read_scope: focusedScope('schematic.validateNetlist') });
    expect(bridgeCall).toHaveBeenCalledWith('schematic.validateNetlist', {
      projectId: 'proj-123',
      includeWireCheck: false,
      scope: 'focused',
    });
  });

  it('documents library-search provenance for placement instead of project-instance cloning', () => {
    const placeDescription = registry.get('easyeda_schematic_place_component')?.description ?? '';
    const componentsDescription = registry.get('easyeda_schematic_components')?.description ?? '';

    expect(placeDescription).toContain('schematic_search_device');
    expect(placeDescription).toContain('project-local');
    expect(componentsDescription).toContain('not valid place_component deviceItem values');
    expect(componentsDescription).not.toContain('identity for cloning');
  });

  it('documents explicit project transaction participation for standalone placement and deletion', () => {
    const placeDescription = registry.get('easyeda_schematic_place_component')?.description ?? '';
    const deleteDescription = registry.get('easyeda_schematic_delete_primitive')?.description ?? '';

    expect(placeDescription).toContain('projectId + transactionId');
    expect(placeDescription).toContain('without transactionId');
    expect(deleteDescription).toContain('projectId + transactionId');
    expect(deleteDescription).toContain('Without transactionId');
  });

  it('easyeda_schematic_net_detail should call schematic.getNetDetail and return net nodes', async () => {
    const tool = registry.get('easyeda_schematic_net_detail');
    expect(tool).toBeDefined();

    bridgeCall.mockResolvedValue({
      netName: 'GND',
      nodes: [
        { component: 'R1', pin: '2' },
        { component: 'C1', pin: '1' },
      ],
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'GND',
    });

    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.getNetDetail',
      { projectId: 'proj-123', netName: 'GND', operationTimeoutMs: 15_000 },
      { timeoutMs: 20_000 },
    );

    expect(result).toMatchObject({
      project_id: 'proj-123',
      net_name: 'GND',
      node_count: 2,
      nodes: [
        { component_ref: 'R1', pin: '2' },
        { component_ref: 'C1', pin: '1' },
      ],
    });
  });

  it('easyeda_schematic_net_detail applies a bounded bridge deadline and returns timeout diagnostics', async () => {
    const tool = registry.get('easyeda_schematic_net_detail');
    const timeoutError = Object.assign(
      new Error('Net detail timed out during component pin read'),
      {
        code: 'NET_DETAIL_TIMEOUT',
        data: { stage: 'component_pin_read', component: 'U1', netName: 'VBUS' },
      },
    );
    bridgeCall.mockRejectedValue(timeoutError);

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'VBUS',
    });

    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.getNetDetail',
      { projectId: 'proj-123', netName: 'VBUS', operationTimeoutMs: 15_000 },
      { timeoutMs: 20_000 },
    );
    expect(result).toMatchObject({
      project_id: 'proj-123',
      net_name: 'VBUS',
      node_count: 0,
      nodes: [],
      not_available: true,
      timed_out: true,
      error_code: 'NET_DETAIL_TIMEOUT',
      timeout_stage: 'component_pin_read',
      timeout_component: 'U1',
    });
  });

  it('easyeda_schematic_net_detail should handle missing net gracefully', async () => {
    const tool = registry.get('easyeda_schematic_net_detail');
    expect(tool).toBeDefined();

    bridgeCall.mockResolvedValue(null);

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'UNKNOWN_NET',
    });

    expect(result).toMatchObject({
      project_id: 'proj-123',
      net_name: 'UNKNOWN_NET',
      node_count: 0,
      nodes: [],
      not_available: true,
    });
  });

  it('easyeda_schematic_sheet_info preserves the legacy argument-less call', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: { uuid: 'page-1', name: 'Main' },
      pages: [{ uuid: 'page-1', name: 'Main' }],
      source: 'current_page',
      focusedDocument: { uuid: 'page-1' },
    });

    await expect(tool?.handler(context, undefined)).resolves.toMatchObject({
      sheet: { uuid: 'page-1', name: 'Main' },
      geometry_available: false,
    });
    expect(bridgeCall).toHaveBeenCalledWith('schematic.getSheetInfo', { projectId: undefined });
  });

  it('easyeda_schematic_sheet_info sanitizes PAGE diagnostics from bridge failures', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockRejectedValue(
      Object.assign(new Error('scope metadata unavailable'), {
        code: 'PAGE_SCOPE_UNAVAILABLE',
        data: {
          requestedScope: 'focused',
          focusedPageUuid: 'page-1',
          operation: 'schematic.getSheetInfo',
          missingCapability: 'page-metadata',
          privatePayload: 'must-not-leak',
        },
      }),
    );

    const result = await tool?.handler(context, { scope: 'focused' });

    expect(result).toMatchObject({
      not_available: true,
      error_code: 'PAGE_SCOPE_UNAVAILABLE',
      error_data: {
        requestedScope: 'focused',
        focusedPageUuid: 'page-1',
        operation: 'schematic.getSheetInfo',
        missingCapability: 'page-metadata',
      },
    });
    expect(result?.error_data).not.toHaveProperty('privatePayload');
    expect(result?.diagnostics).not.toHaveProperty('privatePayload');
  });

  it('easyeda_schematic_sheet_info preserves legacy root-level sheet metadata', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    const frame = { enabled: true };
    const origin = { x: 10, y: 20 };
    bridgeCall.mockResolvedValue({
      name: 'Legacy sheet',
      width: '1170',
      height: '826',
      units: 'mil',
      frame,
      origin,
      gridSize: 5,
      source: 'legacy_direct',
    });

    const result = await tool?.handler(context, { projectId: 'proj-123' });

    expect(result).toMatchObject({
      project_id: 'proj-123',
      sheet: { name: 'Legacy sheet' },
      page_size: { width: 1170, height: 826, unit: 'mil' },
      frame,
      origin,
      grid: 5,
      metadata_source: 'legacy_direct',
      geometry_available: true,
    });
    expect(result).not.toHaveProperty('not_available');
  });

  it('easyeda_schematic_sheet_info reports focused page identity without inventing geometry', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: {
        uuid: 'page-1',
        name: 'Sheet 1',
        parentSchematicUuid: 'sch-1',
        showTitleBlock: true,
      },
      pages: [{ uuid: 'page-1', name: 'Sheet 1' }],
      source: 'focused_document',
      focusedDocument: { uuid: 'page-1', tabId: 'tab-1' },
      diagnostics: { currentPageAvailable: true, pageListAvailable: true },
    });

    const result = await tool?.handler(context, { projectId: 'proj-123' });

    expect(result).toMatchObject({
      project_id: 'proj-123',
      sheet: { uuid: 'page-1', name: 'Sheet 1' },
      metadata_source: 'focused_document',
      geometry_available: false,
      warning:
        'Focused schematic page identity is available, but this EasyEDA runtime did not expose page geometry.',
    });
    expect(result).not.toHaveProperty('page_size');
    expect(result).not.toHaveProperty('not_available');
  });

  it('easyeda_schematic_sheet_info falls back to current page identity and parses numeric string geometry', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: { uuid: 'page-1', name: 'Main', width: '1170', height: '826' },
      pages: [{ uuid: 'page-1', name: 'Main' }],
      source: 'current_page',
    });

    const result = await tool?.handler(context, { projectId: 'proj-123', scope: 'focused' });

    expect(result).toMatchObject({
      geometry_available: true,
      page_size: { width: 1170, height: 826 },
      read_scope: {
        requested: 'focused',
        resolved: 'focused',
        focused_page_uuid: 'page-1',
        focus_changed: false,
        source: 'current_page',
      },
    });
  });

  it('easyeda_schematic_sheet_info fails closed when an explicit non-focused scope has no page list', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: { uuid: 'page-1', name: 'Main' },
      pages: [],
      source: 'current_page',
      focusedDocument: { uuid: 'page-1' },
    });

    const result = await tool?.handler(context, { projectId: 'proj-123', scope: 'all_pages' });

    expect(result).toMatchObject({
      project_id: 'proj-123',
      geometry_available: false,
      not_available: true,
      error_code: 'PAGE_SCOPE_UNAVAILABLE',
      error_data: {
        requestedScope: 'all_pages',
        focusedPageUuid: 'page-1',
        operation: 'schematic.getSheetInfo',
      },
    });
  });

  it('easyeda_schematic_sheet_info prefers bridge-selected non-focused page metadata without changing focus', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    const page1 = { uuid: 'page-1', name: 'Main' };
    const listedPage2 = { uuid: 'page-2', name: 'Power' };
    const selectedPage2 = { uuid: 'page-2', name: 'Power', width: 1170, height: 826 };
    bridgeCall.mockResolvedValue({
      currentPage: selectedPage2,
      pages: [page1, listedPage2],
      source: 'requested_page',
      focusedDocument: { uuid: 'page-1', tabId: 'tab-1' },
      diagnostics: {
        stage: 'page_scope_resolution',
        requestedScope: 'page',
        requestedPageUuid: 'page-2',
        focusedPageUuid: 'page-1',
      },
    });

    const result = await tool?.handler(context, { projectId: 'proj-123', pageUuid: 'page-2' });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(bridgeCall).toHaveBeenCalledWith('schematic.getSheetInfo', {
      projectId: 'proj-123',
      pageUuid: 'page-2',
      scope: 'page',
    });
    expect(result).toMatchObject({
      project_id: 'proj-123',
      sheet: selectedPage2,
      page_size: { width: 1170, height: 826 },
      metadata_source: 'requested_page',
      focused_document: { uuid: 'page-1', tabId: 'tab-1' },
      geometry_available: true,
      read_scope: {
        requested: 'page',
        resolved: 'page',
        page_uuid: 'page-2',
        focused_page_uuid: 'page-1',
        focus_changed: false,
        source: 'requested_page',
      },
    });
  });

  it('easyeda_schematic_sheet_info returns all page metadata without inventing combined geometry', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    const pages = [
      { uuid: 'page-1', name: 'Main' },
      { uuid: 'page-2', name: 'Power' },
    ];
    bridgeCall.mockResolvedValue({
      currentPage: pages[0],
      pages,
      source: 'current_page',
      focusedDocument: { uuid: 'page-1' },
      diagnostics: { currentPageAvailable: true, pageListAvailable: true },
    });

    const result = await tool?.handler(context, { projectId: 'proj-123', scope: 'all_pages' });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(bridgeCall).toHaveBeenCalledWith('schematic.getSheetInfo', {
      projectId: 'proj-123',
      scope: 'all_pages',
    });
    expect(result).toMatchObject({
      project_id: 'proj-123',
      pages,
      metadata_source: 'page_list',
      geometry_available: false,
      read_scope: {
        requested: 'all_pages',
        resolved: 'all_pages',
        focused_page_uuid: 'page-1',
        focus_changed: false,
        source: 'page_list',
      },
    });
    expect(result).not.toHaveProperty('sheet');
    expect(result).not.toHaveProperty('page_size');
  });

  it('easyeda_schematic_sheet_info fails unknown page UUIDs before any fallback read', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: { uuid: 'page-1', name: 'Main' },
      pages: [{ uuid: 'page-1', name: 'Main' }],
      focusedDocument: { uuid: 'page-1' },
    });

    const result = await tool?.handler(context, { projectId: 'proj-123', pageUuid: 'missing' });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      project_id: 'proj-123',
      geometry_available: false,
      not_available: true,
      error_code: 'PAGE_NOT_FOUND',
      error_data: {
        requestedScope: 'page',
        pageUuid: 'missing',
        focusedPageUuid: 'page-1',
        operation: 'schematic.getSheetInfo',
      },
    });
  });

  it('easyeda_schematic_sheet_info adds scope metadata only for explicit focused requests', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: { uuid: 'page-1', name: 'Main' },
      pages: [{ uuid: 'page-1', name: 'Main' }],
      source: 'current_page',
      focusedDocument: { uuid: 'page-1' },
    });

    const explicit = await tool?.handler(context, { projectId: 'proj-123', scope: 'focused' });
    expect(explicit).toMatchObject({
      read_scope: {
        requested: 'focused',
        resolved: 'focused',
        focused_page_uuid: 'page-1',
        focus_changed: false,
        source: 'current_page',
      },
    });

    bridgeCall.mockClear();
    bridgeCall.mockResolvedValue({
      currentPage: { uuid: 'page-1', name: 'Main' },
      pages: [{ uuid: 'page-1', name: 'Main' }],
      source: 'current_page',
      focusedDocument: { uuid: 'page-1' },
    });
    const legacy = await tool?.handler(context, { projectId: 'proj-123' });
    expect(legacy).not.toHaveProperty('read_scope');
  });

  it('easyeda_schematic_sheet_info rejects empty metadata as unavailable', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: null,
      pages: [],
      diagnostics: { currentPageAvailable: false, pageListAvailable: false },
    });

    const result = await tool?.handler(context, { projectId: 'proj-123' });

    expect(result).toMatchObject({
      project_id: 'proj-123',
      not_available: true,
      geometry_available: false,
      error: 'EasyEDA did not expose metadata for the focused schematic page.',
    });
    expect(result).not.toHaveProperty('sheet');
    expect(result).not.toHaveProperty('page_size');
  });

  it('easyeda_schematic_sheet_info handles non-record and incomplete geometry fallbacks', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');

    bridgeCall.mockResolvedValueOnce(null);
    await expect(tool?.handler(context, { projectId: 'proj-123' })).resolves.toMatchObject({
      project_id: 'proj-123',
      geometry_available: false,
      not_available: true,
    });

    bridgeCall.mockResolvedValueOnce({
      currentPage: { uuid: 'page-1', name: 'Main', width: 'not-a-number' },
      pages: [{ uuid: 'page-1', name: 'Main' }],
    });
    const focused = await tool?.handler(context, { projectId: 'proj-123' });
    expect(focused).toMatchObject({
      project_id: 'proj-123',
      sheet: { uuid: 'page-1', width: 'not-a-number' },
      geometry_available: false,
      warning:
        'Focused schematic page identity is available, but this EasyEDA runtime did not expose page geometry.',
    });
    expect(focused).not.toHaveProperty('metadata_source');
    expect(focused).not.toHaveProperty('page_size');
  });

  it('easyeda_schematic_sheet_info reports page-specific missing geometry without changing focus', async () => {
    const tool = registry.get('easyeda_schematic_sheet_info');
    bridgeCall.mockResolvedValue({
      currentPage: { uuid: 'page-2', name: 'Power' },
      pages: [
        { uuid: 'page-1', name: 'Main' },
        { uuid: 'page-2', name: 'Power' },
      ],
      focusedDocument: { uuid: 'page-1' },
    });

    const result = await tool?.handler(context, { projectId: 'proj-123', pageUuid: 'page-2' });

    expect(result).toMatchObject({
      sheet: { uuid: 'page-2', name: 'Power' },
      geometry_available: false,
      warning:
        'Selected schematic page identity is available, but this EasyEDA runtime did not expose page geometry.',
    });
  });

  it('easyeda_schematic_place_component preserves typed invalid-device errors', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockRejectedValue(
      Object.assign(new Error('deviceItem does not resolve to a library device'), {
        code: 'INVALID_PARAMS',
        data: {
          deviceUuid: 'project-device-1',
          libraryUuid: 'lib-uuid',
          reason: 'library_device_not_resolved',
        },
      }),
    );

    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'project-device-1' },
      x: 100,
      y: 200,
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      error_code: 'INVALID_PARAMS',
      error: 'deviceItem does not resolve to a library device',
      details: {
        deviceUuid: 'project-device-1',
        libraryUuid: 'lib-uuid',
        reason: 'library_device_not_resolved',
      },
    });
  });

  it('easyeda_schematic_place_component preserves unstructured bridge failures', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockRejectedValue('bridge exploded');

    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      confirmWrite: true,
    });

    expect(result).toEqual({
      success: false,
      error_code: undefined,
      error: 'bridge exploded',
      details: undefined,
    });
  });

  it('easyeda_schematic_place_component ignores non-object structured error data', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockRejectedValue(Object.assign(new Error('bad device'), { data: [] }));

    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      confirmWrite: true,
    });

    expect(result).toEqual({
      success: false,
      error_code: undefined,
      error: 'bad device',
      details: undefined,
    });
  });

  it.each([
    ['dry-run', { dryRun: true }],
    ['standalone apply', {}],
    ['transactional apply', { projectId: 'project-1', transactionId: 'tx-subpart-1' }],
  ])(
    'requires a shared physical identity for subPartName before %s reads or writes',
    async (_flow, options) => {
      const tool = registry.get('easyeda_schematic_place_component');
      const result = await tool?.handler(context, {
        deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
        x: 100,
        y: 200,
        subPartName: 'OPA2333AIDR.1',
        confirmWrite: true,
        ...options,
      });

      expect(result).toMatchObject({
        success: false,
        error_code: 'SUBPART_LINK_REQUIRED',
        error: expect.stringContaining('designator'),
      });
      expect(bridgeCall).not.toHaveBeenCalled();
    },
  );

  it('routes a verified subpart with an explicit shared reference and unique ID to the native bridge', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockResolvedValue({ primitiveId: 'native-1', subPartName: 'OPA2333AIDR.1' });
    const params = {
      deviceItem: { libraryUuid: 'library-1', uuid: 'source-device' },
      x: 1400,
      y: 500,
      subPartName: 'OPA2333AIDR.1',
      designator: 'U995',
      uniqueId: 'gge9950',
      confirmWrite: true,
    };
    const result = await tool?.handler(context, params);
    expect(result).toMatchObject({ success: true, component: { primitiveId: 'native-1' } });
    expect(bridgeCall).toHaveBeenCalledWith('schematic.placeComponent', {
      deviceItem: params.deviceItem,
      x: 1400,
      y: 500,
      subPartName: 'OPA2333AIDR.1',
      designator: 'U995',
      uniqueId: 'gge9950',
      rotation: undefined,
      mirror: undefined,
      addIntoBom: undefined,
      addIntoPcb: undefined,
    });
  });

  it('easyeda_schematic_place_component should call bridge and return success', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockResolvedValue({ componentId: 'comp-123' });

    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.placeComponent', {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      rotation: undefined,
      mirror: undefined,
      subPartName: undefined,
      addIntoBom: undefined,
      addIntoPcb: undefined,
    });
    expect(result).toEqual({
      success: true,
      component: { componentId: 'comp-123' },
    });
  });

  it('easyeda_schematic_place_component supports dry-run collision warnings', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockResolvedValueOnce([
      { reference: 'R1', position: { x: 105, y: 203 } },
      { reference: 'C1', position: { x: 400, y: 400 } },
    ]);

    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      dryRun: true,
      checkPlacementCollision: true,
      collisionRadius: 10,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(bridgeCall).toHaveBeenCalledWith('schematic.listComponents', {
      allPages: false,
      limit: 500,
      offset: 0,
    });
    expect(result).toMatchObject({
      success: true,
      dry_run: true,
      placement_guard: {
        collision_checked: true,
        collision_radius: 10,
        nearby_components: [{ reference: 'R1' }],
      },
      verification: {
        applied: false,
        before_component_count: 2,
      },
    });
  });

  it('easyeda_schematic_place_component can verify write readback', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall
      .mockResolvedValueOnce([{ reference: 'R1', position: { x: 10, y: 10 } }])
      .mockResolvedValueOnce({ componentId: 'comp-123' })
      .mockResolvedValueOnce([
        { reference: 'R1', position: { x: 10, y: 10 } },
        { reference: 'R2', position: { x: 100, y: 200 } },
      ]);

    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      verifyAfterWrite: true,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledTimes(3);
    expect(bridgeCall).toHaveBeenNthCalledWith(2, 'schematic.placeComponent', {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      rotation: undefined,
      mirror: undefined,
      subPartName: undefined,
      addIntoBom: undefined,
      addIntoPcb: undefined,
    });
    expect(result).toMatchObject({
      success: true,
      component: { componentId: 'comp-123' },
      verification: {
        applied: true,
        before_component_count: 1,
        after_component_count: 2,
        component_count_delta: 1,
        readback_available: true,
      },
    });
  });
  it('blocks a placement before mutation when requested focused-document verification is unavailable', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockRejectedValueOnce(new Error('focused native inventory unavailable'));
    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      verifyAfterWrite: true,
      confirmWrite: true,
    });
    expect(result).toMatchObject({
      success: false,
      error_code: 'SCHEMATIC_READBACK_UNAVAILABLE',
    });
    expect(bridgeCall).toHaveBeenCalledTimes(1);
  });

  it('reports an unconfirmed write rather than success when post-write readback fails', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockResolvedValueOnce([]);
    bridgeCall.mockResolvedValueOnce({ primitiveId: 'just-created' });
    bridgeCall.mockRejectedValueOnce(new Error('native inventory read failed'));
    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 100,
      y: 200,
      verifyAfterWrite: true,
      confirmWrite: true,
    });
    expect(result).toMatchObject({
      success: false,
      unconfirmed: true,
      error_code: 'POST_WRITE_READBACK_UNCONFIRMED',
      verification: {
        applied: true,
        readback_available: false,
      },
    });
    expect(bridgeCall).toHaveBeenCalledTimes(3);
  });

  it('rejects false-positive subpart verification even if the component count increased', async () => {
    const tool = registry.get('easyeda_schematic_place_component');
    bridgeCall.mockResolvedValueOnce([]);
    bridgeCall.mockResolvedValueOnce({ primitiveId: 'created-2' });
    bridgeCall.mockResolvedValueOnce([
      {
        primitiveId: 'created-2',
        reference: 'U997',
        uniqueId: 'gge9970',
        subPartName: 'OPA2333AIDR.2',
      },
    ]);
    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 1800,
      y: 900,
      subPartName: 'OPA2333AIDR.1',
      designator: 'U997',
      uniqueId: 'gge9970',
      verifyAfterWrite: true,
      confirmWrite: true,
    });
    expect(result).toMatchObject({
      success: false,
      unconfirmed: true,
      error_code: 'POST_WRITE_READBACK_UNCONFIRMED',
      verification: { readback_available: true, identity_confirmed: false },
    });
  });

  it.each([
    [{ designator: 'U997' }],
    [{ uniqueId: 'gge9970' }],
    [{ designator: 'U997', uniqueId: 'gge9970' }],
  ])(
    'rejects unpaired identity parameters without a subpart before any bridge call',
    async (extra) => {
      const tool = registry.get('easyeda_schematic_place_component');
      const result = await tool?.handler(context, {
        deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
        x: 100,
        y: 200,
        confirmWrite: true,
        ...extra,
      });
      expect(result).toMatchObject({ success: false, error_code: 'SUBPART_LINK_REQUIRED' });
      expect(bridgeCall).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['no native ID', { result: { componentId: 'unlinked' } }],
    ['previously existing native ID', { before: [{ primitiveId: 'placed-1' }] }],
    ['native ID not present in readback', { after: [{ primitiveId: 'other' }] }],
    ['wrong linked designator', { after: [{ primitiveId: 'placed-1', reference: 'U999' }] }],
    ['wrong linked uniqueId', { after: [{ primitiveId: 'placed-1', uniqueId: 'wrong-id' }] }],
    [
      'wrong linked subpart',
      { after: [{ primitiveId: 'placed-1', subPartName: 'OPA2333AIDR.2' }] },
    ],
    ['wrong native X', { after: [{ primitiveId: 'placed-1', x: 999 }] }],
    ['wrong native Y', { after: [{ primitiveId: 'placed-1', y: 999 }] }],
  ])('rejects a false native subpart confirmation: %s', async (_case, options) => {
    const tool = registry.get('easyeda_schematic_place_component');
    const expected = {
      primitiveId: 'placed-1',
      reference: 'U997',
      uniqueId: 'gge9970',
      subPartName: 'OPA2333AIDR.1',
      x: 1400,
      y: 900,
    };
    const after =
      'after' in options && options.after ? [{ ...expected, ...options.after[0] }] : [expected];
    bridgeCall.mockResolvedValueOnce(('before' in options && options.before) || []);
    bridgeCall.mockResolvedValueOnce(
      ('result' in options && options.result) || { primitiveId: 'placed-1' },
    );
    bridgeCall.mockResolvedValueOnce(after);
    const result = await tool?.handler(context, {
      deviceItem: { libraryUuid: 'lib-uuid', uuid: 'device-uuid' },
      x: 1400,
      y: 900,
      subPartName: 'OPA2333AIDR.1',
      designator: 'U997',
      uniqueId: 'gge9970',
      verifyAfterWrite: true,
      confirmWrite: true,
    });
    expect(result).toMatchObject({
      success: false,
      unconfirmed: true,
      error_code: 'POST_WRITE_READBACK_UNCONFIRMED',
      verification: { readback_available: true, identity_confirmed: false },
    });
    expect(bridgeCall).toHaveBeenCalledTimes(3);
  });

  it('easyeda_schematic_add_wire should call bridge and return success', async () => {
    const tool = registry.get('easyeda_schematic_add_wire');
    bridgeCall.mockResolvedValue({ wireId: 'wire-123' });

    const result = await tool?.handler(context, {
      points: [
        { x: 10, y: 10 },
        { x: 50, y: 10 },
      ],
      netName: 'VCC',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.addWire', {
      points: [
        { x: 10, y: 10 },
        { x: 50, y: 10 },
      ],
      netName: 'VCC',
      color: undefined,
      lineWidth: undefined,
      lineType: undefined,
    });
    expect(result).toEqual({
      success: true,
      wire: { wireId: 'wire-123' },
    });
  });

  it('easyeda_schematic_delete_primitive reports only verified native deletion, never durable save', async () => {
    const tool = registry.get('easyeda_schematic_delete_primitive');
    bridgeCall.mockResolvedValue({
      success: true,
      deleted: ['prim-1', 'prim-2'],
      notFound: [],
    });

    const result = await tool?.handler(context, {
      primitiveIds: ['prim-1', 'prim-2'],
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.deletePrimitive', {
      primitiveIds: ['prim-1', 'prim-2'],
    });
    expect(result).toEqual({
      success: true,
      persistence_verified: false,
    });
  });

  it('preserves the standalone legacy text-deletion refusal and manual recovery guidance', async () => {
    const tool = registry.get('easyeda_schematic_delete_primitive')!;
    const message =
      'Native text deletion requires the verified EasyEDA Pro 4.1.105 single-text workflow';
    const suggestion =
      'Use the editor Delete and Save workflow on other runtimes; reopen to confirm persistence.';
    bridgeCall.mockRejectedValueOnce(
      Object.assign(new Error(message), {
        code: 'UNSUPPORTED_RUNTIME',
        suggestion,
      }),
    );

    const result = await tool.handler(context, {
      primitiveIds: ['legacy-text'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      persistence_verified: false,
      error_code: 'UNSUPPORTED_RUNTIME',
      error: message,
      details: { suggestion },
    });
    expect(tool.outputSchema?.safeParse(result).success).toBe(true);
    expect(bridgeCall).toHaveBeenCalledTimes(1);
  });

  it('provides safe manual recovery when the native standalone deletion owner is unknown', async () => {
    const tool = registry.get('easyeda_schematic_delete_primitive')!;
    const message = 'Standalone delete refused for legacy-text: native component type read failed';
    const suggestion =
      'Use a verified rollback-capable workflow; net flags, ports, sheets, and unknown component kinds cannot be deleted standalone.';
    bridgeCall.mockRejectedValueOnce(
      Object.assign(new Error(message), {
        code: 'UNSUPPORTED_RUNTIME',
        suggestion,
        data: { primitiveId: 'legacy-text' },
      }),
    );

    const result = await tool.handler(context, {
      primitiveIds: ['legacy-text'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      persistence_verified: false,
      error_code: 'UNSUPPORTED_RUNTIME',
      error: message,
      details: {
        primitiveId: 'legacy-text',
        suggestion,
        recovery_guidance:
          'Do not retry automated deletion. Inspect the intended object in the focused schematic. If it is the intended text, use the editor Delete and Save workflow, then reopen to confirm persistence.',
      },
    });
    expect(tool.outputSchema?.safeParse(result).success).toBe(true);
    expect(bridgeCall).toHaveBeenCalledTimes(1);
  });

  it('offers conditional text recovery even when an unsupported runtime gives no suggestion', async () => {
    const tool = registry.get('easyeda_schematic_delete_primitive')!;
    bridgeCall.mockRejectedValueOnce(
      Object.assign(new Error('Unsupported runtime'), {
        code: 'UNSUPPORTED_RUNTIME',
      }),
    );
    const result = await tool.handler(context, { primitiveIds: ['text-1'], confirmWrite: true });
    expect(result).toEqual({
      success: false,
      persistence_verified: false,
      error_code: 'UNSUPPORTED_RUNTIME',
      error: 'Unsupported runtime',
      details: {
        recovery_guidance:
          'Do not retry automated deletion. Inspect the intended object in the focused schematic. If it is the intended text, use the editor Delete and Save workflow, then reopen to confirm persistence.',
      },
    });
    expect(tool.outputSchema?.safeParse(result).success).toBe(true);
    expect(bridgeCall).toHaveBeenCalledTimes(1);
  });

  it('preserves other standalone deletion errors without adding manual text recovery', async () => {
    const tool = registry.get('easyeda_schematic_delete_primitive')!;
    const details = { reason: 'target changed' };
    bridgeCall.mockRejectedValueOnce(
      Object.assign(new Error('Document changed'), {
        code: 'DOCUMENT_TARGET_MISMATCH',
        data: details,
      }),
    );
    const result = await tool.handler(context, { primitiveIds: ['text-1'], confirmWrite: true });
    expect(result).toEqual({
      success: false,
      persistence_verified: false,
      error_code: 'DOCUMENT_TARGET_MISMATCH',
      error: 'Document changed',
      details,
    });
    expect(tool.outputSchema?.safeParse(result).success).toBe(true);
    expect(bridgeCall).toHaveBeenCalledTimes(1);
  });

  it.each([
    true,
    undefined,
    { success: false, deleted: ['prim-1'], notFound: [] },
    { success: true, deleted: ['prim-1'], notFound: [] },
    { success: true, deleted: ['prim-1', 'prim-2'], notFound: ['prim-3'] },
    { success: true, deleted: ['prim-1', 'prim-1'], notFound: [] },
    { success: true, deleted: ['prim-1', 'prim-2'] },
    { success: true, deleted: ['prim-1', 'prim-2'], notFound: null },
  ])(
    'schematic delete refuses ambiguous or incomplete native acknowledgment %s',
    async (native) => {
      const tool = registry.get('easyeda_schematic_delete_primitive');
      bridgeCall.mockResolvedValue(native);
      const result = await tool?.handler(context, {
        primitiveIds: ['prim-1', 'prim-2'],
        confirmWrite: true,
      });
      expect(result).toMatchObject({
        success: false,
        error_code: 'NATIVE_DELETE_UNVERIFIED',
      });
    },
  );

  it('easyeda_schematic_modify_primitive should call bridge and return success', async () => {
    const tool = registry.get('easyeda_schematic_modify_primitive');
    bridgeCall.mockResolvedValue(true);

    const result = await tool?.handler(context, {
      primitiveId: 'prim-1',
      property: { value: '10k' },
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.modifyPrimitive', {
      primitiveId: 'prim-1',
      property: { value: '10k' },
    });
    expect(result).toEqual({
      success: true,
      result: true,
    });
  });

  it('easyeda_schematic_modify_primitive records a snapshot-backed transaction operation', async () => {
    const tool = registry.get('easyeda_schematic_modify_primitive');
    const manager = resetGlobalTransactionManagerForTests();
    const transaction = manager.begin({ documentId: 'proj-1' });
    let snapshotRead = 0;
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'schematic.getPrimitiveSnapshot') {
        snapshotRead += 1;
        return {
          schemaVersion: 'schematic-primitive-snapshot/v1',
          primitiveId: 'prim-1',
          primitiveKind: 'component',
          property: { value: snapshotRead === 1 ? '1k' : '10k' },
        };
      }
      if (method === 'schematic.modifyPrimitive') return { result: true };
      throw new Error(`unexpected ${method}`);
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-1',
      transactionId: transaction.id,
      primitiveId: 'prim-1',
      property: { value: '10k' },
      confirmWrite: true,
    });

    expect(bridgeCall.mock.calls.map((call: any[]) => call[0])).toEqual([
      'schematic.getPrimitiveSnapshot',
      'schematic.modifyPrimitive',
      'schematic.getPrimitiveSnapshot',
    ]);
    expect(result).toMatchObject({
      success: true,
      transaction: {
        id: transaction.id,
        operation_state: 'applied',
        before_hash: expect.any(String),
        after_hash: expect.any(String),
      },
    });
    expect(manager.get(transaction.id).operations).toHaveLength(1);
  });

  it('easyeda_schematic_modify_primitive compensates when post-write snapshot read fails', async () => {
    const tool = registry.get('easyeda_schematic_modify_primitive');
    const manager = resetGlobalTransactionManagerForTests();
    const transaction = manager.begin({ documentId: 'proj-1' });
    const before = {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId: 'prim-1',
      primitiveKind: 'component',
      property: { value: '1k' },
    };
    let current = structuredClone(before);
    let snapshotCalls = 0;
    bridgeCall.mockImplementation(async (method: string, params: any) => {
      if (method === 'schematic.getPrimitiveSnapshot') {
        snapshotCalls += 1;
        if (snapshotCalls === 2) throw new Error('post-write read failed');
        return structuredClone(current);
      }
      if (method === 'schematic.modifyPrimitive') {
        current = { ...before, property: { value: '10k' } };
        return true;
      }
      if (method === 'schematic.restorePrimitiveSnapshot') {
        current = structuredClone(params.snapshot);
        return { restored: true, snapshot: current };
      }
      throw new Error(`unexpected ${method}`);
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-1',
      transactionId: transaction.id,
      primitiveId: 'prim-1',
      property: { value: '10k' },
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      error_code: 'TRANSACTION_OPERATION_FAILED',
      details: { compensation: 'restored' },
    });
    expect(current).toEqual(before);
    expect(bridgeCall).toHaveBeenCalledWith('schematic.restorePrimitiveSnapshot', {
      snapshot: before,
    });
    expect(manager.get(transaction.id)).toMatchObject({
      state: 'active',
      operations: [expect.objectContaining({ state: 'cancelled', compensation: 'restored' })],
    });
  });

  it('easyeda_schematic_modify_primitive rejects a transaction bound to another project', async () => {
    const tool = registry.get('easyeda_schematic_modify_primitive');
    const manager = resetGlobalTransactionManagerForTests();
    const transaction = manager.begin({ documentId: 'proj-A' });

    const result = await tool?.handler(context, {
      projectId: 'proj-B',
      transactionId: transaction.id,
      primitiveId: 'prim-1',
      property: { value: '10k' },
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      error_code: 'TRANSACTION_INVALID_STATE',
    });
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  describe('easyeda_schematic_set_pin_no_connect', () => {
    it('sets native no-connect state by default and returns verified readback', async () => {
      const tool = registry.get('easyeda_schematic_set_pin_no_connect');
      expect(tool).toBeDefined();
      expect(tool?.confirmWrite).toBe(true);
      bridgeCall.mockResolvedValue({
        componentPrimitiveId: 'comp-1',
        pinPrimitiveId: 'pin-1',
        pinNumber: '7',
        previousNoConnected: false,
        noConnected: true,
        changed: true,
        verified: true,
      });

      const result = await tool?.handler(context, {
        projectId: 'project-1',
        primitiveId: 'comp-1',
        pinNumber: '7',
        confirmWrite: true,
      });

      expect(bridgeCall).toHaveBeenCalledWith('schematic.setPinNoConnect', {
        projectId: 'project-1',
        primitiveId: 'comp-1',
        pinNumber: '7',
        noConnected: true,
      });
      expect(result).toEqual({
        success: true,
        project_id: 'project-1',
        component_primitive_id: 'comp-1',
        pin_primitive_id: 'pin-1',
        pin_number: '7',
        previous_no_connected: false,
        no_connected: true,
        changed: true,
        verified: true,
      });
    });

    it('clears the native marker when noConnected is false', async () => {
      const tool = registry.get('easyeda_schematic_set_pin_no_connect');
      bridgeCall.mockResolvedValue({
        componentPrimitiveId: 'comp-2',
        pinPrimitiveId: 'pin-2',
        pinNumber: '8',
        previousNoConnected: true,
        noConnected: false,
        changed: true,
        verified: true,
      });

      await tool?.handler(context, {
        projectId: 'project-2',
        primitiveId: 'comp-2',
        pinNumber: '8',
        noConnected: false,
        confirmWrite: true,
      });

      expect(bridgeCall).toHaveBeenCalledWith('schematic.setPinNoConnect', {
        projectId: 'project-2',
        primitiveId: 'comp-2',
        pinNumber: '8',
        noConnected: false,
      });
    });

    it('preserves structured bridge error codes', async () => {
      const tool = registry.get('easyeda_schematic_set_pin_no_connect');
      bridgeCall.mockRejectedValue(
        Object.assign(new Error('Pin 9 was not found'), { code: 'PIN_NOT_FOUND' }),
      );

      const result = await tool?.handler(context, {
        projectId: 'project-3',
        primitiveId: 'comp-3',
        pinNumber: '9',
        confirmWrite: true,
      });

      expect(result).toMatchObject({
        success: false,
        project_id: 'project-3',
        component_primitive_id: 'comp-3',
        pin_number: '9',
        error_code: 'PIN_NOT_FOUND',
        error: 'Pin 9 was not found',
      });
    });

    it('requires literal write confirmation in its public schema', () => {
      const tool = registry.get('easyeda_schematic_set_pin_no_connect');
      expect(
        tool?.inputSchema.safeParse({
          projectId: 'project-4',
          primitiveId: 'comp-4',
          pinNumber: '10',
        }).success,
      ).toBe(false);
      expect(
        tool?.inputSchema.safeParse({
          projectId: 'project-4',
          primitiveId: 'comp-4',
          pinNumber: '10',
          confirmWrite: true,
        }).success,
      ).toBe(true);
    });
  });

  // ── Real schematic net creation tools ─────────────────────────────

  it('easyeda_schematic_create_net_flag should call bridge and return success', async () => {
    const tool = registry.get('easyeda_schematic_create_net_flag');
    expect(tool).toBeDefined();
    expect(tool?.confirmWrite).toBe(true);

    bridgeCall.mockResolvedValue({
      primitiveId: 'netflag-1',
      netName: 'TEST_NET',
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'TEST_NET',
      x: 100,
      y: 200,
      rotation: 0,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.createNetFlag', {
      projectId: 'proj-123',
      netName: 'TEST_NET',
      x: 100,
      y: 200,
      rotation: 0,
      identification: undefined,
    });
    expect(result).toEqual({
      success: true,
      netFlag: {
        primitiveId: 'netflag-1',
        netName: 'TEST_NET',
      },
    });
  });

  it('easyeda_schematic_create_net_flag should forward power-flag identification', async () => {
    const tool = registry.get('easyeda_schematic_create_net_flag');
    expect(tool).toBeDefined();

    bridgeCall.mockResolvedValue({ primitiveId: 'netflag-2', netName: 'VCC' });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'VCC',
      x: 0,
      y: 0,
      identification: 'Power',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.createNetFlag', {
      projectId: 'proj-123',
      netName: 'VCC',
      x: 0,
      y: 0,
      rotation: undefined,
      identification: 'Power',
    });
    expect(result).toEqual({
      success: true,
      netFlag: { primitiveId: 'netflag-2', netName: 'VCC' },
    });
  });

  it('easyeda_schematic_create_net_flag should handle bridge error', async () => {
    const tool = registry.get('easyeda_schematic_create_net_flag');
    expect(tool).toBeDefined();

    bridgeCall.mockRejectedValue(new Error('Bridge timeout'));

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'TEST_NET',
      x: 100,
      y: 200,
      confirmWrite: true,
    });

    expect(result).toEqual({
      success: false,
      error: 'Bridge timeout',
    });
  });

  it('easyeda_schematic_create_net_port should call bridge and return success', async () => {
    const tool = registry.get('easyeda_schematic_create_net_port');
    expect(tool).toBeDefined();
    expect(tool?.confirmWrite).toBe(true);

    bridgeCall.mockResolvedValue({
      primitiveId: 'netport-1',
      netName: 'DATA_BUS',
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'DATA_BUS',
      x: 300,
      y: 400,
      portType: 'bidirectional',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.createNetPort', {
      projectId: 'proj-123',
      netName: 'DATA_BUS',
      x: 300,
      y: 400,
      portType: 'bidirectional',
      rotation: undefined,
    });
    expect(result).toEqual({
      success: true,
      netPort: {
        primitiveId: 'netport-1',
        netName: 'DATA_BUS',
      },
    });
  });

  it('easyeda_schematic_connect_pin_to_net should call bridge and return success', async () => {
    const tool = registry.get('easyeda_schematic_connect_pin_to_net');
    expect(tool).toBeDefined();
    expect(tool?.confirmWrite).toBe(true);

    bridgeCall.mockResolvedValue({ connected: true });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      primitiveId: 'comp-1',
      pinNumber: '1',
      netName: 'VCC',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.connectPinToNet', {
      projectId: 'proj-123',
      primitiveId: 'comp-1',
      pinNumber: '1',
      netName: 'VCC',
    });
    expect(result).toEqual({
      success: true,
      connection: {
        primitiveId: 'comp-1',
        pinNumber: '1',
        netName: 'VCC',
      },
    });
  });

  it('easyeda_schematic_connect_pin_to_net should handle bridge error', async () => {
    const tool = registry.get('easyeda_schematic_connect_pin_to_net');
    expect(tool).toBeDefined();

    bridgeCall.mockRejectedValue(new Error('Invalid primitiveId'));

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      primitiveId: 'invalid-comp',
      pinNumber: '99',
      netName: 'VCC',
      confirmWrite: true,
    });

    expect(result).toEqual({
      success: false,
      error: 'Invalid primitiveId',
    });
  });

  it('easyeda_schematic_connect_pins_by_net should call bridge and return success', async () => {
    const tool = registry.get('easyeda_schematic_connect_pins_by_net');
    expect(tool).toBeDefined();
    expect(tool?.confirmWrite).toBe(true);

    bridgeCall.mockResolvedValue({ count: 3 });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'DATA_BUS',
      pins: [
        { primitiveId: 'comp-1', pinNumber: '1' },
        { primitiveId: 'comp-2', pinNumber: '3' },
        { primitiveId: 'comp-3', pinNumber: '5' },
      ],
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.connectPinsByNet', {
      projectId: 'proj-123',
      netName: 'DATA_BUS',
      pins: [
        { primitiveId: 'comp-1', pinNumber: '1' },
        { primitiveId: 'comp-2', pinNumber: '3' },
        { primitiveId: 'comp-3', pinNumber: '5' },
      ],
    });
    expect(result).toMatchObject({
      success: true,
      count: 3,
      connections: [
        { primitiveId: 'comp-1', pinNumber: '1', netName: 'DATA_BUS' },
        { primitiveId: 'comp-2', pinNumber: '3', netName: 'DATA_BUS' },
        { primitiveId: 'comp-3', pinNumber: '5', netName: 'DATA_BUS' },
      ],
    });
  });

  it('easyeda_schematic_validate_netlist should call bridge and return netlist data', async () => {
    const tool = registry.get('easyeda_schematic_validate_netlist');
    expect(tool).toBeDefined();
    expect(tool?.confirmWrite).toBe(false);

    bridgeCall.mockResolvedValue({
      nets: [
        { netName: 'VCC', refs: ['R1', 'C1'], pins: ['1', '2'], hasNetFlag: true },
        { netName: 'GND', refs: ['C1'], pins: ['2'], hasNetFlag: true },
      ],
      floatingPins: [{ primitiveId: 'comp-4', pinNumber: '3' }],
      warnings: [],
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      includeWireCheck: false,
    });

    expect(bridgeCall).toHaveBeenCalledWith('schematic.validateNetlist', {
      projectId: 'proj-123',
      includeWireCheck: false,
    });
    expect(result).toMatchObject({
      project_id: 'proj-123',
      total_nets: 2,
      valid: true,
      warnings: [],
      floating_pins: [{ primitiveId: 'comp-4', pinNumber: '3' }],
    });
    expect(result?.netlist).toHaveLength(2);
    expect(result?.netlist[0]).toMatchObject({
      net_name: 'VCC',
      connected_refs: ['R1', 'C1'],
      connected_pins: ['1', '2'],
      has_net_flag: true,
    });
  });

  it('easyeda_schematic_validate_netlist preserves a filtered no-connect result and native ERC', async () => {
    const tool = registry.get('easyeda_schematic_validate_netlist');
    bridgeCall.mockResolvedValue({
      nets: [{ netName: 'NET_A', refs: ['R1'], pins: ['1'], hasNetFlag: true }],
      floatingPins: [],
      nativeErc: { errorCount: 0, warningCount: 2, passed: true },
      warnings: [],
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-no-connect',
      includeWireCheck: false,
    });

    expect(result).toMatchObject({
      project_id: 'proj-no-connect',
      floating_pins: [],
      native_erc: { error_count: 0, warning_count: 2, passed: true },
      valid: true,
      warnings: [],
    });
  });

  it('easyeda_schematic_validate_netlist should handle bridge error', async () => {
    const tool = registry.get('easyeda_schematic_validate_netlist');
    expect(tool).toBeDefined();

    bridgeCall.mockRejectedValue(new Error('Bridge not connected'));

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      includeWireCheck: false,
    });

    expect(result).toMatchObject({
      project_id: 'proj-123',
      valid: false,
      not_available: true,
      total_nets: 0,
      floating_pins: [],
      warnings: [],
    });
    expect(result?.error).toBeDefined();
  });

  it('easyeda_project_save reports native acknowledgment without claiming durable success', async () => {
    const tool = registry.get('easyeda_project_save');
    expect(tool).toBeDefined();
    expect(tool?.confirmWrite).toBe(true);
    bridgeCall.mockResolvedValue({
      success: true,
      status: 'native_save_acknowledged_persistence_unverified',
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('project.save', {
      projectId: 'proj-123',
      confirmWrite: true,
    });
    expect(result).toMatchObject({
      success: false,
      project_id: 'proj-123',
      native_acknowledged: true,
      status: 'persistence_unverified',
      persistence_verified: false,
    });
    expect(result?.saved_at).toBeUndefined();
    expect(result?.error).toMatch(/do not retry blindly/i);
    expect(result?.error).toMatch(/Ctrl\+S.*reopen/i);
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it.each([
    false,
    undefined,
    null,
    { success: false },
    { success: true },
    { savedAt: '2026-11-15T01:00:00Z' },
  ])('easyeda_project_save rejects unconfirmed native result %s', async (nativeResult) => {
    const tool = registry.get('easyeda_project_save');
    bridgeCall.mockResolvedValue(nativeResult);
    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      confirmWrite: true,
    });
    expect(result).toMatchObject({
      success: false,
      project_id: 'proj-123',
      persistence_verified: false,
      native_acknowledged: false,
    });
    expect(result?.saved_at).toBeUndefined();
    expect(result?.error).toMatch(/not confirm success/i);
    expect(result?.error).toMatch(/Ctrl\+S.*reopen/i);
  });

  it('easyeda_project_save rejects unscoped legacy boolean acknowledgments', async () => {
    const tool = registry.get('easyeda_project_save');
    bridgeCall.mockResolvedValue(true);
    const result = await tool?.handler(context, { projectId: 'proj-123', confirmWrite: true });
    expect(result).toMatchObject({
      success: false,
      project_id: 'proj-123',
      persistence_verified: false,
      native_acknowledged: false,
      status: 'native_save_unconfirmed',
    });
    expect(result?.saved_at).toBeUndefined();
  });

  it('easyeda_project_save should handle bridge error', async () => {
    const tool = registry.get('easyeda_project_save');
    expect(tool).toBeDefined();

    bridgeCall.mockRejectedValue(new Error('Save failed: permission denied'));

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      project_id: 'proj-123',
    });
    expect(result?.error).toContain('outcome is unknown');
    expect(result?.error).not.toContain('permission denied');
    expect(result).toMatchObject({
      native_acknowledged: false,
      status: 'native_outcome_unknown',
    });
  });

  describe('schematic cosmetic and title-block write tools', () => {
    it('rejects schematic text alignment outside the documented 1..9 enum', async () => {
      const textTool = registry.get('easyeda_schematic_add_text');

      await expect(
        textTool?.handler(context, {
          x: 10,
          y: 20,
          content: 'INVALID ALIGN',
          alignMode: 0,
          confirmWrite: true,
        }),
      ).rejects.toThrow();
      expect(bridgeCall).not.toHaveBeenCalled();
    });

    it('writes schematic text, rectangles, circles, and polygons through the bridge', async () => {
      bridgeCall
        .mockResolvedValueOnce({ primitiveId: 'txt-1' })
        .mockResolvedValueOnce({ primitiveId: 'rect-1' })
        .mockResolvedValueOnce({ primitiveId: 'circle-1' })
        .mockResolvedValueOnce({ primitiveId: 'poly-1' });

      const textTool = registry.get('easyeda_schematic_add_text');
      const rectTool = registry.get('easyeda_schematic_add_rectangle');
      const circleTool = registry.get('easyeda_schematic_add_circle');
      const polyTool = registry.get('easyeda_schematic_add_polygon');

      await expect(
        textTool?.handler(context, {
          x: 10,
          y: 20,
          content: 'POWER',
          color: '#FF0000',
          fontName: 'Arial',
          fontSize: 16,
          bold: true,
          italic: false,
          underline: true,
          alignMode: 1,
          confirmWrite: true,
        }),
      ).resolves.toEqual({ success: true, text: { primitiveId: 'txt-1' } });

      await expect(
        rectTool?.handler(context, {
          x: 1,
          y: 2,
          width: 30,
          height: 40,
          cornerRadius: 2,
          rotation: 0,
          color: '#00FF00',
          fillColor: 'none',
          lineWidth: 2,
          lineType: 1,
          fillStyle: 'none',
          confirmWrite: true,
        }),
      ).resolves.toEqual({ success: true, rectangle: { primitiveId: 'rect-1' } });

      await expect(
        circleTool?.handler(context, {
          centerX: 50,
          centerY: 60,
          radius: 7,
          color: '#0000FF',
          fillColor: 'none',
          lineWidth: 1,
          lineType: 0,
          fillStyle: 'none',
          confirmWrite: true,
        }),
      ).resolves.toEqual({ success: true, circle: { primitiveId: 'circle-1' } });

      await expect(
        polyTool?.handler(context, {
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 0, y: 10 },
          ],
          color: '#123456',
          fillColor: 'none',
          lineWidth: 1,
          lineType: 0,
          confirmWrite: true,
        }),
      ).resolves.toEqual({ success: true, polygon: { primitiveId: 'poly-1' } });

      expect(bridgeCall).toHaveBeenNthCalledWith(1, 'schematic.addText', {
        x: 10,
        y: 20,
        content: 'POWER',
        rotation: undefined,
        color: '#FF0000',
        fontName: 'Arial',
        fontSize: 16,
        bold: true,
        italic: false,
        underline: true,
        alignMode: 1,
      });
      expect(bridgeCall).toHaveBeenNthCalledWith(2, 'schematic.addRectangle', {
        x: 1,
        y: 2,
        width: 30,
        height: 40,
        cornerRadius: 2,
        rotation: 0,
        color: '#00FF00',
        fillColor: 'none',
        lineWidth: 2,
        lineType: 1,
        fillStyle: 'none',
      });
      expect(bridgeCall).toHaveBeenNthCalledWith(3, 'schematic.addCircle', {
        centerX: 50,
        centerY: 60,
        radius: 7,
        color: '#0000FF',
        fillColor: 'none',
        lineWidth: 1,
        lineType: 0,
        fillStyle: 'none',
      });
      expect(bridgeCall).toHaveBeenNthCalledWith(4, 'schematic.addPolygon', {
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 0, y: 10 },
        ],
        color: '#123456',
        fillColor: 'none',
        lineWidth: 1,
        lineType: 0,
      });
    });

    it('reports non-Error bridge failures from schematic cosmetic tools', async () => {
      const tool = registry.get('easyeda_schematic_add_text');
      bridgeCall.mockRejectedValue('native refused text');

      const result = await tool?.handler(context, {
        x: 1,
        y: 2,
        content: 'NOTE',
        confirmWrite: true,
      });

      expect(result).toEqual({ success: false, error: 'native refused text' });
    });

    it('publishes Gemini-compatible title block fields without phantom required keys', () => {
      const schema = registry.get('easyeda_schematic_set_title_block')?.inputSchema;
      expect(schema).toBeDefined();
      expect(
        schema?.safeParse({ fields: { Company: { value: 'ACME' } }, confirmWrite: true }).success,
      ).toBe(true);
      expect(
        schema?.safeParse({ fields: { Symbol: { value: 'unsafe' } }, confirmWrite: true }).success,
      ).toBe(false);

      const jsonSchema = z.toJSONSchema(schema!);
      const fields = jsonSchema.properties?.fields as {
        properties?: Record<string, unknown>;
        required?: string[];
        additionalProperties?: boolean;
      };
      expect(Object.keys(fields.properties ?? {})).toEqual([
        'Company',
        'Version',
        'Drawn',
        'Reviewed',
        'Page Size',
      ]);
      expect(fields.required ?? []).toEqual([]);
      expect(fields.additionalProperties).toBe(false);
    });

    it('updates title block fields and defaults missing success to false', async () => {
      const tool = registry.get('easyeda_schematic_set_title_block');
      bridgeCall.mockResolvedValue({});

      const result = await tool?.handler(context, {
        fields: { Company: { value: 'ACME', showValue: true } },
        showTitleBlock: true,
        confirmWrite: true,
      });

      expect(bridgeCall).toHaveBeenCalledWith('schematic.setTitleBlock', {
        fields: { Company: { value: 'ACME', showValue: true } },
        showTitleBlock: true,
      });
      expect(result).toEqual({ success: false });
    });

    it('returns title block success when the bridge confirms the write', async () => {
      const tool = registry.get('easyeda_schematic_set_title_block');
      bridgeCall.mockResolvedValue({ success: true });

      const result = await tool?.handler(context, {
        fields: { Drawn: { value: 'Agent' } },
        confirmWrite: true,
      });

      expect(result).toEqual({ success: true });
    });

    it('reports title block bridge errors', async () => {
      const tool = registry.get('easyeda_schematic_set_title_block');
      bridgeCall.mockRejectedValue(new Error('unsafe title field'));

      const result = await tool?.handler(context, {
        fields: { Version: { value: '0.22.0' } },
        confirmWrite: true,
      });

      expect(result).toEqual({ success: false, error: 'unsafe title field' });
    });
  });

  describe('easyeda_schematic_sync_to_pcb', () => {
    it('calls schematic.syncToPcb and reports success', async () => {
      const tool = registry.get('easyeda_schematic_sync_to_pcb');
      expect(tool).toBeDefined();
      expect(tool?.confirmWrite).toBe(true);

      bridgeCall.mockImplementation(async (method: string) =>
        method === 'schematic.listComponents' ? { items: [], total: 0 } : { synced: true },
      );

      const result = await tool?.handler(context, {
        projectId: 'proj-123',
        confirmWrite: true,
      });

      expect(bridgeCall).toHaveBeenNthCalledWith(1, 'schematic.listComponents', {
        projectId: 'proj-123',
        limit: 1,
        offset: 0,
        scope: 'focused',
      });
      expect(bridgeCall).toHaveBeenNthCalledWith(2, 'schematic.syncToPcb', {
        projectId: 'proj-123',
      });
      expect(result).toMatchObject({ success: true, requested: true });
      expect(result?.note).toContain('confirmation dialog');
    });

    it('rejects a wrong focused project before sending a native PCB sync request', async () => {
      const tool = registry.get('easyeda_schematic_sync_to_pcb');
      bridgeCall.mockRejectedValueOnce(
        new Error('Schematic project identity mismatch: current-project-uuid-mismatch'),
      );

      const result = await tool?.handler(context, {
        projectId: 'different-project',
        confirmWrite: true,
      });

      expect(result).toMatchObject({ success: false });
      expect(result?.error).toContain('project identity mismatch');
      expect(bridgeCall).toHaveBeenCalledTimes(1);
      expect(bridgeCall).not.toHaveBeenCalledWith('schematic.syncToPcb', expect.anything());
    });

    it('refuses an unverified schematic read before opening native import', async () => {
      const tool = registry.get('easyeda_schematic_sync_to_pcb');
      bridgeCall.mockResolvedValueOnce({ not_available: true });

      const result = await tool?.handler(context, {
        projectId: 'some-project',
        confirmWrite: true,
      });

      expect(result).toMatchObject({ success: false });
      expect(result?.error).toContain('Unable to verify');
      expect(bridgeCall).toHaveBeenCalledTimes(1);
    });

    it('does not claim a sync request when bridge acknowledgement is missing', async () => {
      const tool = registry.get('easyeda_schematic_sync_to_pcb');
      bridgeCall.mockResolvedValue({});

      const result = await tool?.handler(context, { confirmWrite: true });

      expect(result).toMatchObject({ success: false, requested: false });
      expect(result?.error).toContain('did not confirm');
    });

    it('preserves a false sync request result from the bridge', async () => {
      const tool = registry.get('easyeda_schematic_sync_to_pcb');
      bridgeCall.mockImplementation(async (method: string) =>
        method === 'schematic.listComponents' ? { items: [], total: 0 } : { synced: false },
      );

      const result = await tool?.handler(context, { projectId: 'proj-123', confirmWrite: true });

      expect(result).toMatchObject({ success: false, requested: false });
      expect(result?.error).toContain('did not confirm');
    });

    it('reports failure when the schematic tab is not focused', async () => {
      const tool = registry.get('easyeda_schematic_sync_to_pcb');

      bridgeCall.mockRejectedValue(
        Object.assign(new Error('schematic.syncToPcb requires the schematic tab to be focused.'), {
          code: 'SCHEMATIC_NOT_FOCUSED',
        }),
      );

      const result = await tool?.handler(context, { confirmWrite: true });

      expect(result).toMatchObject({ success: false });
      expect(result?.error).toContain('requires the schematic tab');
    });
  });

  describe('easyeda_schematic_nets', () => {
    it('lists nets with node connections', async () => {
      const tool = registry.get('easyeda_schematic_nets');
      expect(tool).toBeDefined();
      bridgeCall.mockResolvedValue([{ netName: 'GND', nodes: [{ component: 'R1', pin: '2' }] }]);

      const result = await tool?.handler(context, { projectId: 'proj-123' });

      expect(bridgeCall).toHaveBeenCalledWith('schematic.listNets', { projectId: 'proj-123' });
      expect(result).toMatchObject({
        project_id: 'proj-123',
        total: 1,
        nets: [
          {
            net_name: 'GND',
            raw_net_name: 'GND',
            canonical_net_name: 'GND',
            net_kind: 'ground',
            normalization_rules: [],
            imported_alias: false,
            node_count: 1,
            nodes: [{ component_ref: 'R1', pin: '2' }],
          },
        ],
        read_consistency: { stable: true, attempts: 2 },
      });
    });

    it('waits for net readback to settle before returning', async () => {
      const tool = registry.get('easyeda_schematic_nets');
      bridgeCall
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ netName: 'GND', nodes: [{ component: 'R1', pin: '2' }] }])
        .mockResolvedValueOnce([{ netName: 'GND', nodes: [{ component: 'R1', pin: '2' }] }]);

      const result = await tool?.handler(context, { projectId: 'proj-123' });

      expect(bridgeCall).toHaveBeenCalledTimes(3);
      expect(result).toMatchObject({
        project_id: 'proj-123',
        total: 1,
        read_consistency: { stable: true, attempts: 3 },
      });
    });

    it('exposes canonical imported power names without hiding the raw name', async () => {
      const tool = registry.get('easyeda_schematic_nets');
      bridgeCall.mockResolvedValue([
        { netName: 'SYMBOLS_+3V3', nodes: [{ component: 'U1', pin: '1' }] },
      ]);

      const result = await tool?.handler(context, { projectId: 'proj-imported' });

      expect(result?.nets).toEqual([
        expect.objectContaining({
          net_name: 'SYMBOLS_+3V3',
          raw_net_name: 'SYMBOLS_+3V3',
          canonical_net_name: '+3V3',
          net_kind: 'power',
          imported_alias: true,
          normalization_rules: ['strip-imported-symbols-power-prefix'],
        }),
      ]);
    });

    it('returns not_available on bridge error', async () => {
      const tool = registry.get('easyeda_schematic_nets');
      bridgeCall.mockRejectedValue(new Error('bridge down'));

      const result = await tool?.handler(context, { projectId: 'proj-123' });

      expect(result).toMatchObject({
        project_id: 'proj-123',
        nets: [],
        total: 0,
        not_available: true,
      });
      expect(result?.error).toBe('bridge down');
    });
  });

  describe('easyeda_schematic_components', () => {
    it('lists components with defaults for missing fields', async () => {
      const tool = registry.get('easyeda_schematic_components');
      expect(tool).toBeDefined();
      bridgeCall.mockResolvedValue({ total: 1, items: [{ reference: 'R1', value: '10k' }] });

      const result = await tool?.handler(context, {
        projectId: 'proj-123',
        limit: 100,
        offset: 0,
      });

      expect(bridgeCall).toHaveBeenCalledWith('schematic.listComponents', {
        projectId: 'proj-123',
        limit: 100,
        offset: 0,
      });
      expect(result).toMatchObject({
        project_id: 'proj-123',
        total: 1,
        components: [{ reference: 'R1', value: '10k', footprint: '' }],
        read_consistency: { stable: true, attempts: 2 },
      });
    });

    it('exposes real multi-unit physical identity evidence for read-only BOM review', async () => {
      const tool = registry.get('easyeda_schematic_components');
      bridgeCall.mockResolvedValue({
        total: 2,
        items: [
          {
            reference: 'U7',
            value: 'AMP',
            primitiveId: 'p1',
            uniqueId: 'physical-7',
            subPartName: 'AMP.1',
            addIntoBom: true,
          },
          {
            reference: 'U7',
            value: 'AMP',
            primitiveId: 'p2',
            uniqueId: 'physical-7',
            subPartName: 'AMP.2',
            addIntoBom: false,
          },
        ],
      });
      const result = await tool?.handler(context, { projectId: 'proj-123', limit: 100, offset: 0 });
      expect(result?.components).toMatchObject([
        { reference: 'U7', uniqueId: 'physical-7', subPartName: 'AMP.1', addIntoBom: true },
        { reference: 'U7', uniqueId: 'physical-7', subPartName: 'AMP.2', addIntoBom: false },
      ]);
    });

    it('forwards explicit focused/all-pages component scope without changing legacy calls', async () => {
      const tool = registry.get('easyeda_schematic_components');
      bridgeCall.mockResolvedValue({ total: 0, items: [] });

      const focused = await tool?.handler(context, {
        projectId: 'proj-123',
        limit: 100,
        offset: 0,
        scope: 'focused',
      });
      expect(bridgeCall).toHaveBeenCalledWith('schematic.listComponents', {
        projectId: 'proj-123',
        limit: 100,
        offset: 0,
        scope: 'focused',
        allPages: false,
      });
      expect(focused).toMatchObject({
        read_scope: {
          requested: 'focused',
          resolved: 'focused',
          focus_changed: false,
          source: 'SCH_PrimitiveComponent.getAll',
        },
      });

      bridgeCall.mockClear();
      const allPages = await tool?.handler(context, {
        projectId: 'proj-123',
        limit: 100,
        offset: 0,
        scope: 'all_pages',
      });
      expect(bridgeCall).toHaveBeenCalledWith('schematic.listComponents', {
        projectId: 'proj-123',
        limit: 100,
        offset: 0,
        scope: 'all_pages',
        allPages: true,
      });
      expect(allPages).toMatchObject({
        read_scope: {
          requested: 'all_pages',
          resolved: 'all_pages',
          focus_changed: false,
          source: 'SCH_PrimitiveComponent.getAll',
        },
      });
    });

    it('waits for component readback to settle before returning', async () => {
      const tool = registry.get('easyeda_schematic_components');
      bridgeCall
        .mockResolvedValueOnce({ total: 0, items: [] })
        .mockResolvedValueOnce({ total: 1, items: [{ reference: 'R1', value: '10k' }] })
        .mockResolvedValueOnce({ total: 1, items: [{ reference: 'R1', value: '10k' }] });

      const result = await tool?.handler(context, {
        projectId: 'proj-123',
        limit: 100,
        offset: 0,
      });

      expect(bridgeCall).toHaveBeenCalledTimes(3);
      expect(result).toMatchObject({
        project_id: 'proj-123',
        total: 1,
        components: [{ reference: 'R1', value: '10k', footprint: '' }],
        read_consistency: { stable: true, attempts: 3 },
      });
    });

    it('returns not_available on bridge error', async () => {
      const tool = registry.get('easyeda_schematic_components');
      bridgeCall.mockRejectedValue(new Error('bridge down'));

      const result = await tool?.handler(context, { projectId: 'proj-123', limit: 100, offset: 0 });

      expect(result).toMatchObject({
        project_id: 'proj-123',
        components: [],
        total: 0,
        not_available: true,
      });
    });
  });

  describe('easyeda_schematic_wires', () => {
    it('lists wires with read consistency metadata', async () => {
      const tool = registry.get('easyeda_schematic_wires');
      expect(tool).toBeDefined();
      bridgeCall.mockResolvedValue({
        total: 1,
        samples: [{ primitiveId: 'wire-1', line: [0, 0, 10, 0], net: 'GND', lineWidth: 1 }],
      });

      const result = await tool?.handler(context, {
        projectId: 'proj-123',
        limit: 50,
        offset: 0,
      });

      expect(bridgeCall).toHaveBeenCalledWith('system.inspectWires', {
        projectId: 'proj-123',
        limit: 50,
        offset: 0,
      });
      expect(result).toMatchObject({
        project_id: 'proj-123',
        total: 1,
        wires: [{ primitiveId: 'wire-1', line: [0, 0, 10, 0], net: 'GND', lineWidth: 1 }],
        read_consistency: { stable: true, attempts: 2 },
      });
    });

    it('reports unstable wire readback after the bounded retry window', async () => {
      const tool = registry.get('easyeda_schematic_wires');
      bridgeCall
        .mockResolvedValueOnce({ total: 0, samples: [] })
        .mockResolvedValueOnce({ total: 1, samples: [{ primitiveId: 'wire-1' }] })
        .mockResolvedValueOnce({
          total: 2,
          samples: [{ primitiveId: 'wire-1' }, { primitiveId: 'wire-2' }],
        })
        .mockResolvedValueOnce({
          total: 3,
          samples: [
            { primitiveId: 'wire-1' },
            { primitiveId: 'wire-2' },
            { primitiveId: 'wire-3' },
          ],
        });

      const result = await tool?.handler(context, {
        projectId: 'proj-123',
        limit: 50,
        offset: 0,
      });

      expect(bridgeCall).toHaveBeenCalledTimes(4);
      expect(result).toMatchObject({
        project_id: 'proj-123',
        total: 3,
        read_consistency: { stable: false, attempts: 4 },
      });
    });
  });

  describe('easyeda_schematic_device_subparts', () => {
    it('returns #995 live-declared subpart names and package reference as metadata only', async () => {
      const tool = registry.get('easyeda_schematic_device_subparts');
      expect(tool).toBeDefined();
      bridgeCall.mockResolvedValue({
        deviceUuid: '70a09759383a4d13b9f66aa2bf10f850',
        libraryUuid: '0819f05c4eef4c71ace90d822a990e87',
        name: 'OPA2333AIDR',
        subPartNames: ['A', 'B'],
        multiUnit: true,
        declaredFootprintUuid: 'fp-1',
        evidenceScope: 'library-metadata',
      });
      const result = await tool?.handler(context, {
        deviceUuid: '70a09759383a4d13b9f66aa2bf10f850',
        libraryUuid: '0819f05c4eef4c71ace90d822a990e87',
      });
      expect(bridgeCall).toHaveBeenCalledWith('library.getDeviceSubParts', {
        deviceUuid: '70a09759383a4d13b9f66aa2bf10f850',
        libraryUuid: '0819f05c4eef4c71ace90d822a990e87',
      });
      expect(result).toMatchObject({
        sub_part_names: ['A', 'B'],
        multi_unit: true,
        declared_footprint_uuid: 'fp-1',
        evidence_scope: 'library-metadata',
      });
    });
    it('rejects malformed bridge unit names instead of returning false success', async () => {
      const tool = registry.get('easyeda_schematic_device_subparts');
      bridgeCall.mockResolvedValue({ subPartNames: ['A', 123] });
      const result = await tool?.handler(context, {
        deviceUuid: '70a09759383a4d13b9f66aa2bf10f850',
        libraryUuid: '0819f05c4eef4c71ace90d822a990e87',
      });
      expect(result).toMatchObject({ not_available: true });
      expect(result).not.toHaveProperty('sub_part_names');
    });

    it('refuses unverifiable #995 subpart lookup without inventing A/B parts', async () => {
      const tool = registry.get('easyeda_schematic_device_subparts');
      bridgeCall.mockResolvedValue({ not_available: true, reason: 'SUBPART_METADATA_UNAVAILABLE' });
      const result = await tool?.handler(context, {
        deviceUuid: '70a09759383a4d13b9f66aa2bf10f850',
        libraryUuid: '0819f05c4eef4c71ace90d822a990e87',
      });
      expect(result).toMatchObject({ not_available: true });
      expect(result).not.toHaveProperty('sub_part_names');
    });
  });

  describe('easyeda_schematic_device_subparts additional failure/edge cases', () => {
    const ids = {
      deviceUuid: '70a09759383a4d13b9f66aa2bf10f850',
      libraryUuid: '0819f05c4eef4c71ace90d822a990e87',
    };
    it.each([
      ['undefined result', undefined, 'Device subpart metadata unavailable'],
      ['empty response', {}, 'Device subpart metadata unavailable'],
      [
        'explicit unavailability',
        { not_available: true, reason: 'DEVICE_NOT_FOUND' },
        'DEVICE_NOT_FOUND',
      ],
      ['malformed unit list', { subPartNames: 'A' }, 'Device subpart metadata unavailable'],
      ['numeric unit name', { subPartNames: ['A', 2] }, 'Device subpart metadata unavailable'],
    ])('returns not_available for #995 %s', async (_, raw, error) => {
      bridgeCall.mockResolvedValue(raw);
      const result = await registry.get('easyeda_schematic_device_subparts')?.handler(context, ids);
      expect(result).toMatchObject({
        device_uuid: ids.deviceUuid,
        library_uuid: ids.libraryUuid,
        not_available: true,
        error,
      });
      expect(result).not.toHaveProperty('sub_part_names');
    });

    it.each([
      [
        'native API failure',
        new Error('Native LIB_Device.get unavailable'),
        'Native LIB_Device.get unavailable',
      ],
      ['non-Error bridge rejection', 'bridge-reset', 'bridge-reset'],
    ])('reports #995 %s without pretending subpart readback', async (_, failure, error) => {
      bridgeCall.mockRejectedValue(failure);
      const result = await registry.get('easyeda_schematic_device_subparts')?.handler(context, ids);
      expect(result).toMatchObject({ not_available: true, error });
      expect(result).not.toHaveProperty('sub_part_names');
    });

    it('treats declared empty units as single-unit metadata and omits unavailable optional fields', async () => {
      bridgeCall.mockResolvedValue({ subPartNames: [] });
      const result = await registry.get('easyeda_schematic_device_subparts')?.handler(context, ids);
      expect(result).toMatchObject({
        sub_part_names: [],
        multi_unit: false,
        evidence_scope: 'library-metadata',
      });
      expect(result).not.toHaveProperty('not_available');
      expect(result?.name).toBeUndefined();
      expect(result?.declared_footprint_uuid).toBeUndefined();
    });

    it('rejects invalid device and library UUIDs before bridge requests', async () => {
      const tool = registry.get('easyeda_schematic_device_subparts');
      await expect(
        tool?.handler(context, { deviceUuid: '../bad', libraryUuid: ids.libraryUuid }),
      ).rejects.toThrow();
      await expect(
        tool?.handler(context, { deviceUuid: ids.deviceUuid, libraryUuid: 'unknown' }),
      ).rejects.toThrow();
      expect(bridgeCall).not.toHaveBeenCalled();
    });
  });

  describe('easyeda_schematic_search_device', () => {
    it('returns devices found by the bridge', async () => {
      const tool = registry.get('easyeda_schematic_search_device');
      expect(tool).toBeDefined();
      bridgeCall.mockResolvedValue([{ libraryUuid: 'lib-1', uuid: 'dev-1' }]);

      const result = await tool?.handler(context, { key: 'resistor' });

      expect(bridgeCall).toHaveBeenCalledWith('schematic.searchDevice', {
        key: 'resistor',
        libraryUuid: undefined,
        classification: undefined,
        symbolType: undefined,
        itemsOfPage: 20,
        page: 1,
      });
      expect(result).toEqual({
        devices: [{ libraryUuid: 'lib-1', uuid: 'dev-1' }],
        total: 1,
        provider_tier: 'local_library',
      });
    });

    it('treats a non-array bridge response as no results', async () => {
      const tool = registry.get('easyeda_schematic_search_device');
      bridgeCall.mockResolvedValue(null);

      const result = await tool?.handler(context, { key: 'resistor' });

      expect(result).toEqual({ devices: [], total: 0, provider_tier: 'local_library' });
    });

    it('returns not_available on bridge error', async () => {
      const tool = registry.get('easyeda_schematic_search_device');
      bridgeCall.mockRejectedValue(new Error('search timeout'));

      const result = await tool?.handler(context, { key: 'resistor' });

      expect(result).toMatchObject({
        devices: [],
        total: 0,
        not_available: true,
        error: 'search timeout',
      });
    });

    it('minimal:true strips full library metadata down to uuid/libraryUuid/name/pin_count/symbol_type', async () => {
      const tool = registry.get('easyeda_schematic_search_device');
      bridgeCall.mockResolvedValue([
        {
          libraryUuid: 'lib-1',
          uuid: 'dev-1',
          name: 'USB2.0-TYPE-C-16P',
          jlcpcbPartClass: 'Connectors',
          description: 'A very long vendor description nobody asked for',
          pins: [{ pinNumber: '1' }, { pinNumber: '2' }],
        },
      ]);

      const result = (await tool?.handler(context, { key: 'usb-c', minimal: true })) as any;

      expect(result.devices).toEqual([
        { uuid: 'dev-1', libraryUuid: 'lib-1', name: 'USB2.0-TYPE-C-16P', pin_count: 2 },
      ]);
    });

    it('omits minimal fields that are absent rather than emitting them as undefined', async () => {
      const tool = registry.get('easyeda_schematic_search_device');
      bridgeCall.mockResolvedValue([{ libraryUuid: 'lib-1', uuid: 'dev-1' }]);

      const result = (await tool?.handler(context, { key: 'resistor', minimal: true })) as any;

      expect(result.devices).toEqual([{ uuid: 'dev-1', libraryUuid: 'lib-1' }]);
    });
  });

  it('easyeda_schematic_verify_write returns component delta and netlist readback', async () => {
    const tool = registry.get('easyeda_schematic_verify_write');
    bridgeCall
      .mockResolvedValueOnce([{ reference: 'R1' }, { reference: 'R2' }, { reference: 'C1' }])
      .mockResolvedValueOnce({ valid: true, nets: [{ netName: 'OUT' }] });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      netName: 'OUT',
      beforeComponentCount: 2,
      expectedComponentCountDelta: 1,
      includeWireCheck: true,
    });

    expect(bridgeCall).toHaveBeenNthCalledWith(1, 'schematic.listComponents', {
      projectId: 'proj-123',
      limit: 500,
      offset: 0,
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(2, 'schematic.validateNetlist', {
      projectId: 'proj-123',
      netName: 'OUT',
      includeWireCheck: true,
    });
    expect(result).toEqual({
      project_id: 'proj-123',
      net_name: 'OUT',
      components_available: true,
      component_count: 3,
      component_count_delta: 1,
      component_delta_matches: true,
      netlist_available: true,
      netlist_validation: { valid: true, nets: [{ netName: 'OUT' }] },
      warnings: [],
    });
  });

  it('easyeda_schematic_verify_write reports unavailable readbacks as warnings', async () => {
    const tool = registry.get('easyeda_schematic_verify_write');
    bridgeCall
      .mockRejectedValueOnce(new Error('components unavailable'))
      .mockRejectedValueOnce(new Error('netlist unavailable'));

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      beforeComponentCount: 2,
      expectedComponentCountDelta: 1,
    });

    expect(result).toMatchObject({
      project_id: 'proj-123',
      components_available: false,
      netlist_available: false,
    });
    expect((result as { warnings: string[] }).warnings).toEqual([
      'Component read-back unavailable: components unavailable',
      'Netlist validation unavailable: netlist unavailable',
    ]);
  });
  describe('easyeda_schematic_component_pins', () => {
    it('parses pin data from a direct field response', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      expect(tool).toBeDefined();
      bridgeCall.mockResolvedValue({
        result: [{ pinNumber: '1', pinName: 'VCC', x: 10, y: 20, rotation: 0, pinLength: 5 }],
      });

      const result = await tool?.handler(context, { primitiveId: 'comp-1' });

      expect(bridgeCall).toHaveBeenCalledWith('api.call', {
        path: 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId',
        args: ['comp-1'],
      });
      expect(result).toMatchObject({
        primitiveId: 'comp-1',
        success: true,
        pins: [{ pinNumber: '1', pinName: 'VCC', x: 10, y: 20, rotation: 0, pinLength: 5 }],
      });
    });

    it('exposes native pinType when the bridge reports one', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockResolvedValue({
        result: [
          {
            pinNumber: '1',
            pinName: 'VCC',
            x: 10,
            y: 20,
            rotation: 0,
            pinLength: 5,
            pinType: 'IN',
          },
        ],
      });

      const result = await tool?.handler(context, { primitiveId: 'comp-1' });

      expect(result?.pins[0]).toMatchObject({ pinNumber: '1', pinType: 'IN' });
    });

    it('exposes native pin primitive ID and no-connect state', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockResolvedValue({
        result: [
          {
            primitiveId: 'pin-1',
            pinNumber: '1',
            pinName: 'NC',
            x: 10,
            y: 20,
            rotation: 0,
            pinLength: 5,
            noConnected: true,
          },
          {
            state: {
              PrimitiveId: 'pin-2',
              PinNumber: '2',
              PinName: 'IO',
              X: 30,
              Y: 40,
              Rotation: 90,
              PinLength: 6,
              NoConnected: false,
            },
          },
        ],
      });

      const result = await tool?.handler(context, { primitiveId: 'comp-1' });

      expect(result?.pins).toEqual([
        expect.objectContaining({ primitiveId: 'pin-1', pinNumber: '1', noConnected: true }),
        expect.objectContaining({ primitiveId: 'pin-2', pinNumber: '2', noConnected: false }),
      ]);
    });

    it('ignores malformed native no-connect values instead of stringifying objects', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockResolvedValue({
        result: [
          {
            primitiveId: 'pin-malformed',
            pinNumber: '3',
            pinName: 'IO',
            x: 0,
            y: 0,
            rotation: 0,
            pinLength: 0,
            noConnected: { unexpected: true },
          },
          {
            primitiveId: 'pin-string',
            pinNumber: '4',
            pinName: 'NC',
            x: 0,
            y: 0,
            rotation: 0,
            pinLength: 0,
            noConnected: 'true',
          },
        ],
      });

      const result = await tool?.handler(context, { primitiveId: 'comp-malformed' });

      expect(result?.pins[0]?.noConnected).toBeUndefined();
      expect(result?.pins[1]).toMatchObject({ noConnected: true });
    });

    it('falls back to the nested state object when direct fields are absent', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockResolvedValue({
        result: [
          { state: { PinNumber: '2', PinName: 'GND', X: 1, Y: 2, Rotation: 90, PinLength: 3 } },
        ],
      });

      const result = await tool?.handler(context, { primitiveId: 'comp-2' });

      expect(result?.pins).toEqual([
        { pinNumber: '2', pinName: 'GND', x: 1, y: 2, rotation: 90, pinLength: 3 },
      ]);
    });

    it('returns an empty pin list when the bridge result has no pins', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockResolvedValue(undefined);

      const result = await tool?.handler(context, { primitiveId: 'comp-3' });

      expect(result).toMatchObject({ primitiveId: 'comp-3', pins: [], success: true });
    });

    it('reports CONTEXT_UNAVAILABLE when native pin reads fail with a PCB focused', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockImplementation(async (method: string, params: { path: string }) => {
        if (method !== 'api.call') throw new Error('unexpected method');
        if (params.path === 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId')
          throw new Error('获取器件关联的所有引脚失败');
        if (params.path === 'DMT_SelectControl.getCurrentDocumentInfo')
          return { result: { documentType: 3, uuid: 'private-pcb-id' } };
        throw new Error('unexpected API path');
      });
      const result = await tool?.handler(context, { primitiveId: 'part' });
      expect(result).toMatchObject({
        primitiveId: 'part',
        pins: [],
        success: false,
        not_available: true,
        error_code: 'CONTEXT_UNAVAILABLE',
        error: expect.stringContaining('Focus a schematic'),
      });
      expect(JSON.stringify(result)).not.toContain('获取器件关联的所有引脚失败');
      expect(JSON.stringify(result)).not.toContain('private-pcb-id');
      expect(bridgeCall).toHaveBeenNthCalledWith(2, 'api.call', {
        path: 'DMT_SelectControl.getCurrentDocumentInfo',
        args: [],
      });
    });

    it('does not misclassify invalid pins in a verified focused schematic', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockImplementation(async (_method: string, params: { path: string }) =>
        params.path === 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId'
          ? Promise.reject(new Error('获取器件关联的所有引脚失败'))
          : { result: { documentType: 1 } },
      );
      const result = await tool?.handler(context, { primitiveId: 'invalid' });
      expect(result).toMatchObject({
        success: false,
        not_available: true,
        error_code: 'PIN_READ_UNAVAILABLE',
        error: expect.stringContaining('Verify the component primitive ID'),
      });
      expect(JSON.stringify(result)).not.toContain('获取器件关联的所有引脚失败');
    });

    it('rejects native error envelopes instead of reporting successful empty pins', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockImplementation(async (_method: string, params: { path: string }) =>
        params.path === 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId'
          ? { success: false, error: '获取器件关联的所有引脚失败' }
          : { result: { documentType: 3 } },
      );
      const result = await tool?.handler(context, { primitiveId: 'part' });
      expect(result).toMatchObject({
        success: false,
        pins: [],
        not_available: true,
        error_code: 'CONTEXT_UNAVAILABLE',
      });
    });

    it('does not claim a PCB focus when the document getter is unavailable', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockImplementation(async (_method: string, params: { path: string }) => {
        if (params.path === 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId')
          throw new Error('native pins failed');
        throw new Error('native document getter unavailable');
      });
      const result = await tool?.handler(context, { primitiveId: 'part' });
      expect(result).toMatchObject({
        success: false,
        not_available: true,
        error_code: 'PIN_READ_UNAVAILABLE',
        error: expect.stringContaining('Verify the component primitive ID'),
      });
      expect(JSON.stringify(result)).not.toContain('native pins failed');
    });

    it('does not claim a PCB focus when native document metadata is empty', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockImplementation(async (_method: string, params: { path: string }) => {
        if (params.path === 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId')
          throw new Error('native pins failed');
        return { result: undefined };
      });
      const result = await tool?.handler(context, { primitiveId: 'part' });
      expect(result).toMatchObject({ success: false, error_code: 'PIN_READ_UNAVAILABLE' });
    });

    it('rejects a native error-only envelope without guessing a focused context', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockImplementation(async (_method: string, params: { path: string }) =>
        params.path === 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId'
          ? { error: 'raw native error string' }
          : { result: { documentType: 1 } },
      );
      const result = await tool?.handler(context, { primitiveId: 'part' });
      expect(result).toMatchObject({
        success: false,
        pins: [],
        not_available: true,
        error_code: 'PIN_READ_UNAVAILABLE',
      });
      expect(JSON.stringify(result)).not.toContain('raw native error string');
    });

    it('preserves a native CONTEXT_UNAVAILABLE error without a second native read', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockRejectedValue(
        Object.assign(new Error('raw native failure'), { code: 'CONTEXT_UNAVAILABLE' }),
      );
      const result = await tool?.handler(context, { primitiveId: 'part' });
      expect(result).toMatchObject({
        success: false,
        not_available: true,
        error_code: 'CONTEXT_UNAVAILABLE',
        error: expect.stringContaining('Focus a schematic'),
      });
      expect(bridgeCall).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(result)).not.toContain('raw native failure');
    });

    it('returns success=false on bridge error', async () => {
      const tool = registry.get('easyeda_schematic_component_pins');
      bridgeCall.mockRejectedValue(new Error('not found'));

      const result = await tool?.handler(context, { primitiveId: 'missing' });

      expect(result).toMatchObject({
        primitiveId: 'missing',
        pins: [],
        success: false,
        not_available: true,
        error_code: 'PIN_READ_UNAVAILABLE',
        error: expect.stringContaining('Verify the component primitive ID'),
      });
    });
  });

  describe('easyeda_schematic_check_collisions', () => {
    function mockPinsByComponent(
      pinsByPrimitiveId: Record<string, Array<Record<string, unknown>>>,
    ) {
      bridgeCall.mockImplementation(async (method: string, params: any) => {
        if (method === 'schematic.listComponents') {
          const ids = Object.keys(pinsByPrimitiveId);
          return { total: ids.length, items: ids.map((primitiveId) => ({ primitiveId })) };
        }
        if (
          method === 'api.call' &&
          params?.path === 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId'
        ) {
          const primitiveId = params.args?.[0];
          return { result: pinsByPrimitiveId[primitiveId] ?? [] };
        }
        return {};
      });
    }

    it('reports a collision when two different components share a pin coordinate', async () => {
      const tool = registry.get('easyeda_schematic_check_collisions');
      mockPinsByComponent({
        A: [{ pinNumber: '1', pinName: 'VCC', x: 10, y: 10 }],
        B: [{ pinNumber: '2', pinName: 'GND', x: 10, y: 10 }],
        C: [{ pinNumber: '1', pinName: 'OUT', x: 50, y: 50 }],
      });

      const result = (await tool?.handler(context, { projectId: 'proj-1' })) as any;

      expect(result.success).toBe(true);
      expect(result.collision_count).toBe(1);
      expect(result.collisions[0]).toMatchObject({ x: 10, y: 10 });
      const primitiveIds = result.collisions[0].pins.map((p: any) => p.primitiveId).sort();
      expect(primitiveIds).toEqual(['A', 'B']);
    });

    it('reports no collisions when every pin coordinate is unique', async () => {
      const tool = registry.get('easyeda_schematic_check_collisions');
      mockPinsByComponent({
        A: [{ pinNumber: '1', pinName: 'VCC', x: 10, y: 10 }],
        B: [{ pinNumber: '2', pinName: 'GND', x: 20, y: 20 }],
      });

      const result = (await tool?.handler(context, { projectId: 'proj-1' })) as any;

      expect(result.success).toBe(true);
      expect(result.collision_count).toBe(0);
      expect(result.collisions).toEqual([]);
    });

    it('returns partial collisions and actionable diagnostics when one pin lookup times out', async () => {
      const tool = registry.get('easyeda_schematic_check_collisions');
      bridgeCall.mockImplementation(
        async (method: string, params: any, opts?: { timeoutMs?: number }) => {
          if (method === 'schematic.listComponents') {
            return {
              total: 3,
              items: [{ primitiveId: 'A' }, { primitiveId: 'B' }, { primitiveId: 'C' }],
            };
          }
          if (method === 'api.call') {
            expect(opts?.timeoutMs).toBeGreaterThan(0);
            const primitiveId = params.args?.[0];
            if (primitiveId === 'B') {
              throw new Error('Bridge method "api.call" timed out after 5000ms');
            }
            return {
              result: [{ pinNumber: '1', pinName: primitiveId, x: 10, y: 10 }],
            };
          }
          return {};
        },
      );

      const result = (await tool?.handler(context, { projectId: 'proj-1' })) as any;

      expect(result).toMatchObject({
        success: false,
        scan_complete: false,
        collision_count: 1,
        scan_diagnostics: {
          stage: 'pin_lookup',
          component_count: 3,
          components_scanned: 2,
          failed_component_count: 1,
          failed_components: [{ primitive_id: 'B' }],
          concurrency: 4,
        },
      });
      expect(result.error).toContain('incomplete');
    });

    it('returns success=false on bridge error', async () => {
      const tool = registry.get('easyeda_schematic_check_collisions');
      bridgeCall.mockRejectedValue(new Error('bridge down'));

      const result = (await tool?.handler(context, { projectId: 'proj-1' })) as any;

      expect(result).toMatchObject({ success: false, collision_count: 0, error: 'bridge down' });
    });
  });

  describe('easyeda_schematic_audit_imported_design', () => {
    it('builds a read-only imported-design audit with normalization preview', async () => {
      const tool = registry.get('easyeda_schematic_audit_imported_design');
      expect(tool).toBeDefined();
      expect(tool?.confirmWrite).toBe(false);
      expect(tool?.annotations.readOnlyHint).toBe(true);

      bridgeCall.mockImplementation(async (method: string) => {
        if (method === 'schematic.listComponents') {
          return {
            total: 501,
            items: [
              {
                primitiveId: 'u1',
                componentType: 'part',
                reference: 'U?',
                value: 'RP2040',
                footprint: '',
                symbolSource: 'KiCad imported',
              },
              {
                primitiveId: 'r1a',
                componentType: 'part',
                reference: 'R1',
                value: '10k',
                footprint: 'R_0603',
              },
              {
                primitiveId: 'r1b',
                componentType: 'part',
                reference: 'R1',
                value: '1k',
                footprint: 'R_0603',
              },
            ],
          };
        }
        if (method === 'schematic.listNets') {
          return [
            { netName: 'SYMBOLS_GND', nodes: [{ component: 'U?', pin: '1' }] },
            { netName: 'GND', nodes: [{ component: 'R1', pin: '2' }] },
            { netName: 'SYMBOLS_+3V3', nodes: [{ component: 'U?', pin: '2' }] },
          ];
        }
        return null;
      });

      const result = await tool?.handler(context, {
        projectId: 'servo-module',
        includeInfo: true,
        componentLimit: 500,
      });

      expect(bridgeCall).toHaveBeenCalledWith('schematic.listComponents', {
        projectId: 'servo-module',
        limit: 500,
        offset: 0,
      });
      expect(bridgeCall).toHaveBeenCalledWith('schematic.listNets', {
        projectId: 'servo-module',
      });
      expect(result).toMatchObject({
        project_id: 'servo-module',
        audit_schema_version: 'imported-design-audit/v1',
        status: 'blocked',
        read_only: true,
        safe_to_normalize: false,
        source: {
          component_total: 501,
          component_items_read: 3,
          net_items_read: 3,
          source_truncated: true,
        },
        summary: {
          duplicate_reference_count: 1,
          unannotated_component_count: 1,
          missing_footprint_count: 1,
          imported_net_count: 2,
          aliased_net_count: 1,
        },
      });
      expect(result?.findings).toContainEqual(
        expect.objectContaining({
          code: 'DUPLICATE_COMPONENT_REFERENCE',
          severity: 'error',
          component_ref: 'R1',
        }),
      );
      expect(result?.normalization_preview.net_aliases).toContainEqual(
        expect.objectContaining({
          canonical_net_name: 'GND',
          raw_net_names: ['GND', 'SYMBOLS_GND'],
        }),
      );
    });

    it('returns a structured unavailable result when live readback fails', async () => {
      const tool = registry.get('easyeda_schematic_audit_imported_design');
      bridgeCall.mockRejectedValue(new Error('bridge unavailable'));

      const result = await tool?.handler(context, {
        projectId: 'servo-module',
        includeInfo: true,
        componentLimit: 500,
      });

      expect(result).toMatchObject({
        project_id: 'servo-module',
        status: 'blocked',
        read_only: true,
        safe_to_normalize: false,
        findings: [],
        not_available: true,
        error: 'bridge unavailable',
      });
    });
  });

  describe('easyeda_schematic_preview_imported_normalization', () => {
    it('returns a deterministic read-only plan using only component and net readback', async () => {
      const tool = registry.get('easyeda_schematic_preview_imported_normalization');
      expect(tool).toBeDefined();
      expect(tool?.confirmWrite).toBe(false);
      expect(tool?.annotations.readOnlyHint).toBe(true);

      bridgeCall.mockImplementation(async (method: string) => {
        if (method === 'schematic.listComponents') {
          return {
            total: 2,
            items: [
              {
                primitiveId: 'u1',
                componentType: 'part',
                reference: 'U1',
                value: 'NE555',
                footprint: 'DIP-8',
              },
              {
                primitiveId: 'u-imported',
                componentType: 'part',
                reference: 'U?',
                value: '={Value}',
                footprint: '={Footprint}',
                attributes: { Value: 'RP2040', Footprint: 'QFN-56' },
              },
            ],
          };
        }
        if (method === 'schematic.listNets') {
          return [
            { netName: 'SYMBOLS_+3V3', nodes: [{ component: 'U?', pin: '1' }] },
            { netName: 'SYMBOLS_GND', nodes: [{ component: 'U?', pin: '2' }] },
          ];
        }
        throw new Error(`unexpected bridge method: ${method}`);
      });

      const input = {
        projectId: 'servo-module',
        componentLimit: 500,
        normalizeNetNames: true,
        annotateReferences: true,
        resolveMetadataExpressions: true,
        componentOverrides: [],
      };
      const first = await tool?.handler(context, input);
      const second = await tool?.handler(context, input);

      expect(bridgeCall).toHaveBeenCalledTimes(4);
      expect(new Set(bridgeCall.mock.calls.map((call: any[]) => call[0]))).toEqual(
        new Set(['schematic.listComponents', 'schematic.listNets']),
      );
      expect(first?.plan).toEqual(second?.plan);
      expect(first).toMatchObject({
        project_id: 'servo-module',
        source: {
          component_total: 2,
          component_items_read: 2,
          net_items_read: 2,
          source_truncated: false,
        },
        plan: {
          schemaVersion: 'imported-normalization-plan/v1',
          readOnly: true,
          status: 'ready',
          applicationReady: true,
          safeToAutoApply: true,
          summary: {
            operationCount: 5,
            netRenameCount: 2,
            referenceAnnotationCount: 1,
            valueUpdateCount: 1,
            footprintUpdateCount: 1,
            blockerCount: 0,
          },
        },
      });
      expect(first?.plan.operations).toContainEqual(
        expect.objectContaining({
          kind: 'annotate-reference',
          targetId: 'u-imported',
          after: { reference: 'U2' },
        }),
      );
    });

    it('uses explicit overrides and marks the resulting plan for confirmation', async () => {
      const tool = registry.get('easyeda_schematic_preview_imported_normalization');
      bridgeCall.mockImplementation(async (method: string) => {
        if (method === 'schematic.listComponents') {
          return {
            total: 1,
            items: [
              {
                primitiveId: 'c1',
                componentType: 'part',
                reference: 'C1',
                value: '',
                footprint: '',
              },
            ],
          };
        }
        if (method === 'schematic.listNets') return [];
        return null;
      });

      const result = await tool?.handler(context, {
        projectId: 'servo-module',
        componentLimit: 500,
        normalizeNetNames: true,
        annotateReferences: true,
        resolveMetadataExpressions: true,
        componentOverrides: [{ componentId: 'c1', value: '100nF', footprint: 'C_0603' }],
      });

      expect(result?.plan).toMatchObject({
        status: 'review',
        applicationReady: true,
        safeToAutoApply: false,
        requiresConfirmation: true,
        summary: {
          operationCount: 2,
          confirmationOperationCount: 2,
          valueUpdateCount: 1,
          footprintUpdateCount: 1,
        },
      });
    });

    it('rejects duplicate overrides in the public input schema', () => {
      const tool = registry.get('easyeda_schematic_preview_imported_normalization');
      const parsed = tool?.inputSchema.safeParse({
        projectId: 'servo-module',
        componentOverrides: [
          { componentId: 'c1', value: '1nF' },
          { componentId: 'c1', value: '10nF' },
        ],
      });

      expect(parsed?.success).toBe(false);
    });

    it('returns a blocked truncated plan when live readback fails', async () => {
      const tool = registry.get('easyeda_schematic_preview_imported_normalization');
      bridgeCall.mockRejectedValue(new Error('bridge unavailable'));

      const result = await tool?.handler(context, {
        projectId: 'servo-module',
        componentLimit: 500,
        normalizeNetNames: true,
        annotateReferences: true,
        resolveMetadataExpressions: true,
        componentOverrides: [],
      });

      expect(result).toMatchObject({
        project_id: 'servo-module',
        source: {
          component_total: 0,
          component_items_read: 0,
          net_items_read: 0,
          source_truncated: true,
        },
        plan: {
          status: 'blocked',
          applicationReady: false,
          safeToAutoApply: false,
          summary: { blockerCount: 1 },
        },
        not_available: true,
        error: 'bridge unavailable',
      });
      expect(result?.plan.blockers).toContainEqual(
        expect.objectContaining({ code: 'SOURCE_COMPONENTS_TRUNCATED' }),
      );
    });
  });
});
