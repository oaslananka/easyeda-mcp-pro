import { describe, expect, it, vi } from 'vitest';
import { createDesignRuleCheckOperations } from '../src/design-rule-check-operations.js';

function bridgeError(code: string, message: string, suggestion: string, data?: unknown): Error {
  return Object.assign(new Error(message), { code, suggestion, data });
}

function createSubject() {
  const callFirst = vi.fn();
  const findFloatingPins = vi.fn().mockResolvedValue({ floatingPins: [], partRefs: [] });
  const logRecoverableError = vi.fn();
  const operations = createDesignRuleCheckOperations({
    callFirst,
    createBridgeError: bridgeError,
    logRecoverableError,
    errorMessage: (error) => (error instanceof Error ? error.message : String(error)),
    findFloatingPins,
  });
  return { operations, callFirst, findFloatingPins, logRecoverableError };
}

describe('design rule-check operations', () => {
  it('normalizes detailed leaves and nested UI trees', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      {
        name: 'Netlist mismatch',
        count: 1,
        list: [
          {
            ruleName: 'Missing connection',
            message: 'U1.1 is disconnected',
            severity: 'fatal',
            position: { x: 10, y: 20 },
            layer: 'TopLayer',
          },
        ],
      },
    ]);

    await expect(operations.runDrc()).resolves.toMatchObject({
      totalViolations: 1,
      errorCount: 1,
      warningCount: 0,
      passed: false,
      violations: [
        {
          rule: 'Missing connection',
          description: 'U1.1 is disconnected',
          severity: 'error',
          location: { x: 10, y: 20, layer: 'TopLayer' },
        },
      ],
    });
    expect(callFirst).toHaveBeenCalledWith(['PCB_Drc.check'], true, true, true);
  });

  it('fills the native explanation template with the named objects and distances', async () => {
    const { operations, callFirst } = createSubject();
    // Shape read from PCB_Drc.check on EasyEDA Pro 4.1.140.
    callFirst.mockResolvedValue([
      {
        ruleName: 'copperThickness1oz',
        errorType: 'Clearance Error',
        obj1: { suffix: '($1N1): e1', typeName: 'Track' },
        obj2: { suffix: ': e0e20', typeName: 'Slot Region' },
        explanation: {
          str: '{obj1} to {obj2} distance is {minDistance}, should be {shouldBe}',
          param: {
            obj1: 'Object 1',
            obj2: 'object 2',
            minDistance: '10.4mil',
            shouldBe: '>= 11.8mil',
          },
        },
      },
    ]);

    const result = await operations.runDrc();
    expect(result.violations[0]?.description).toBe(
      'Track($1N1): e1 to Slot Region: e0e20 distance is 10.4mil, should be >= 11.8mil',
    );
  });

  it('keeps a template placeholder that the native result gives no value for', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      {
        ruleName: 'Clearance',
        explanation: {
          str: '{obj1} is {minDistance} away, {unknown}',
          param: { obj1: 'Object 1', minDistance: 4 },
        },
      },
    ]);

    const result = await operations.runDrc();
    expect(result.violations[0]?.description).toBe('Object 1 is 4 away, {unknown}');
  });

  it('does not leak opaque netlist objects when native Import Changes has no explanation', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      {
        name: 'Netlist Error',
        count: 1,
        list: [
          {
            name: 'Netlist Error',
            count: 1,
            list: [
              {
                ruleName: 'Import Changes',
                ruleTypeName: 'Import Changes',
                errorType: 'Netlist Error',
                errorObjType: 'Netlist Error',
                explanation: '',
                obj1: { typeName: 'Schematic Netlist', uuid: 'private-schematic-id' },
                obj2: { typeName: 'PCB Netlist', uuid: 'private-pcb-id' },
              },
            ],
          },
        ],
      },
    ]);

    const result = await operations.runDrc();
    expect(result).toMatchObject({
      passed: false,
      errorCount: 1,
      totalViolations: 1,
      violations: [
        {
          rule: 'Import Changes',
          description: 'Import Changes (native detail unavailable)',
          severity: 'error',
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain('private-schematic-id');
    expect(JSON.stringify(result)).not.toContain('private-pcb-id');
  });

  it('falls back to a rule-only description when native message fields are blank', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      {
        ruleName: 'Missing connection',
        errorType: 'Netlist Error',
        message: ' ',
        explanation: { str: '' },
      },
    ]);

    const result = await operations.runDrc();
    expect(result.violations[0]?.description).toBe(
      'Missing connection (native detail unavailable)',
    );
    expect(result.passed).toBe(false);
  });

  it('uses a later explicit detail when an earlier native message field is blank', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      {
        ruleName: 'Import Changes',
        errorType: 'Netlist Error',
        message: ' ',
        description: 'Schematic and PCB netlists differ',
        obj1: { hidden: 'opaque-native-value' },
      },
    ]);

    const result = await operations.runDrc();
    expect(result.violations[0]?.description).toBe('Schematic and PCB netlists differ');
    expect(JSON.stringify(result)).not.toContain('opaque-native-value');
  });

  it('counts flat aggregate groups without inventing leaf detail', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      { type: 'error', count: 2 },
      { type: 'warn', count: 3 },
      { type: 'info', count: 4 },
    ]);

    await expect(operations.runDrc()).resolves.toMatchObject({
      totalViolations: 9,
      errorCount: 2,
      warningCount: 3,
      passed: false,
    });
  });

  it('normalizes primitive leaves and every supported message, rule, component, and location fallback', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      'raw violation',
      null,
      { msg: 'from msg', rule: 'rule-direct', netName: 'N1', ref: 'R1', location: { x: 1, y: 2 } },
      { description: 'from description', ruleTypeName: 'rule-type', component: 'U1' },
      { text: 'from text', errorType: 'error-type', designator: 'D1' },
      { detail: 'from detail', name: 'named-rule', primitiveId: 'primitive-1' },
      { explanation: { str: 'from explanation' }, type: 'typed-rule', x: 5, y: 6 },
      { message: { nested: true }, ruleName: 'json-message' },
    ]);

    const result = await operations.runDrc();

    expect(result).toMatchObject({ totalViolations: 8, errorCount: 1, passed: false });
    expect(result.violations).toEqual([
      expect.objectContaining({ rule: 'unknown', description: 'raw violation', severity: 'info' }),
      expect.objectContaining({ rule: 'unknown', description: 'null', severity: 'info' }),
      expect.objectContaining({
        rule: 'rule-direct',
        description: 'from msg',
        net: 'N1',
        component: 'R1',
        location: { x: 1, y: 2, layer: undefined },
      }),
      expect.objectContaining({
        rule: 'rule-type',
        description: 'from description',
        component: 'U1',
      }),
      expect.objectContaining({
        rule: 'error-type',
        description: 'from text',
        severity: 'error',
        component: 'D1',
      }),
      expect.objectContaining({
        rule: 'named-rule',
        description: 'from detail',
        component: 'primitive-1',
      }),
      expect.objectContaining({
        rule: 'typed-rule',
        description: 'from explanation',
        location: { x: 5, y: 6, layer: undefined },
      }),
      expect.objectContaining({ rule: 'json-message', description: '{"nested":true}' }),
    ]);
  });

  it('ignores object-valued severity and rule fields instead of leaking object stringification', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      {
        message: 'safe leaf',
        level: { unsafe: true },
        severity: { unsafe: true },
        rule: { unsafe: true },
        ruleName: { unsafe: true },
        ruleTypeName: 'safe-rule',
      },
    ]);

    await expect(operations.runDrc()).resolves.toMatchObject({
      violations: [
        expect.objectContaining({
          rule: 'safe-rule',
          description: 'safe leaf',
          severity: 'info',
        }),
      ],
    });
  });

  it('uses only scalar aggregate title values for severity classification', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      {
        type: { unsafe: true },
        severity: { unsafe: true },
        title: [{ unsafe: true }, 'WARN', 42],
        count: 2,
      },
    ]);

    await expect(operations.runDrc()).resolves.toMatchObject({
      totalViolations: 2,
      warningCount: 2,
      passed: true,
      violations: [expect.objectContaining({ severity: 'warning' })],
    });
  });

  it('handles nested aggregate-only and empty trees, zero counts, and title variants', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([
      { list: [{ type: 'warn', count: 2 }] },
      { list: [], type: 'info', count: 0 },
      { title: ['WARN', 'group'], count: 1 },
      { title: 'error group', count: 1 },
    ]);

    const result = await operations.runDrc();

    expect(result).toMatchObject({
      totalViolations: 4,
      errorCount: 1,
      warningCount: 3,
      passed: false,
    });
    expect(result.violations).toHaveLength(3);
  });

  it('fails closed for malformed native DRC array entries instead of silently ignoring them', async () => {
    const { operations, callFirst } = createSubject();
    for (const invalid of [
      {},
      { unexpected: true },
      { count: 'not-numeric' },
      { type: 'error', count: -1 },
      { type: 'error', count: 1.5 },
      { type: 'error', count: Number.NaN },
      { type: 'error', count: Number.POSITIVE_INFINITY },
      { list: { unexpected: true } },
      { list: [{ unknownChild: true }], type: 'info', count: 0 },
    ]) {
      callFirst.mockResolvedValueOnce([invalid]);
      await expect(operations.runDrc()).rejects.toMatchObject({
        code: 'CONTEXT_UNAVAILABLE',
        data: { cause: expect.stringContaining('unsupported native rule-check') },
      });
    }
    expect(callFirst).toHaveBeenCalledTimes(9);
  });

  it('never converts an unsupported native DRC response into a zero-violation pass', async () => {
    const { operations, callFirst } = createSubject();
    for (const unexpected of [
      undefined,
      null,
      true,
      '',
      { unexpected: true },
      { totalViolations: 0, violations: [] },
    ]) {
      callFirst.mockResolvedValueOnce(unexpected);
      await expect(operations.runDrc()).rejects.toMatchObject({
        code: 'CONTEXT_UNAVAILABLE',
        data: {
          cause: expect.stringContaining('unsupported native rule-check response'),
        },
      });
    }
    expect(callFirst).toHaveBeenCalledTimes(6);
  });

  it('accepts an actual empty array as a valid zero-finding native DRC response', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([]);
    await expect(operations.runDrc()).resolves.toEqual({
      violations: [],
      totalViolations: 0,
      errorCount: 0,
      warningCount: 0,
      passed: true,
    });
  });

  it('returns the PCB result without attempting schematic fallback when ruleCheck succeeds', async () => {
    const { operations, callFirst, logRecoverableError } = createSubject();
    callFirst.mockResolvedValue([{ type: 'info', count: 1 }]);

    await expect(operations.runRuleCheck()).resolves.toMatchObject({
      totalViolations: 1,
      passed: true,
    });
    expect(callFirst).toHaveBeenCalledTimes(1);
    expect(callFirst).toHaveBeenCalledWith(['PCB_Drc.check'], true, true, true);
    expect(logRecoverableError).not.toHaveBeenCalled();
  });

  it('never turns an invalid PCB DRC into a successful schematic fallback', async () => {
    const { operations, callFirst, logRecoverableError } = createSubject();
    callFirst.mockResolvedValueOnce([{ unexpected: true }]).mockResolvedValueOnce([]);

    await expect(operations.runRuleCheck()).rejects.toMatchObject({
      code: 'CONTEXT_UNAVAILABLE',
      data: { cause: expect.stringContaining('unsupported native rule-check') },
    });
    expect(callFirst).toHaveBeenCalledTimes(1);
    expect(callFirst).toHaveBeenCalledWith(['PCB_Drc.check'], true, true, true);
    expect(logRecoverableError).not.toHaveBeenCalled();
  });

  it('runs a native schematic check for cross-domain validation consumers', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockResolvedValue([{ type: 'warn', count: 2 }]);

    await expect(operations.runSchematicCheck()).resolves.toMatchObject({
      totalViolations: 2,
      errorCount: 0,
      warningCount: 2,
      passed: true,
    });
    expect(callFirst).toHaveBeenCalledWith(['SCH_Drc.check'], true, true, true);
  });

  it('translates an inactive PCB context for design.drc', async () => {
    const { operations, callFirst } = createSubject();
    callFirst.mockRejectedValue(new Error('no PCB canvas'));

    await expect(operations.runDrc()).rejects.toMatchObject({
      code: 'CONTEXT_UNAVAILABLE',
      message: 'Focus a PCB document, then retry design.drc.',
      suggestion: 'Focus a PCB document, then retry design.drc.',
      data: { cause: 'no PCB canvas' },
    });
  });

  it('translates an inactive schematic context for design.erc', async () => {
    const { operations, callFirst, findFloatingPins } = createSubject();
    callFirst.mockRejectedValue(new Error('no schematic canvas'));

    await expect(operations.runErc()).rejects.toMatchObject({
      code: 'CONTEXT_UNAVAILABLE',
      message: 'Focus a schematic document, then retry design.erc.',
      suggestion: 'Focus a schematic document, then retry design.erc.',
      data: { cause: 'no schematic canvas' },
    });
    expect(findFloatingPins).not.toHaveBeenCalled();
  });

  it('falls back from PCB to schematic for design.ruleCheck', async () => {
    const { operations, callFirst, logRecoverableError } = createSubject();
    callFirst
      .mockRejectedValueOnce(new Error('no PCB canvas'))
      .mockResolvedValueOnce([{ type: 'warn', count: 1 }]);

    await expect(operations.runRuleCheck()).resolves.toMatchObject({
      totalViolations: 1,
      errorCount: 0,
      warningCount: 1,
      passed: true,
    });
    expect(callFirst.mock.calls).toEqual([
      [['PCB_Drc.check'], true, true, true],
      [['SCH_Drc.check'], true, true, true],
    ]);
    expect(logRecoverableError).toHaveBeenCalledTimes(1);
  });

  it('reports both causes when neither canvas is available', async () => {
    const { operations, callFirst } = createSubject();
    callFirst
      .mockRejectedValueOnce(new Error('no PCB canvas'))
      .mockRejectedValueOnce(new Error('no schematic canvas'));

    await expect(operations.runRuleCheck()).rejects.toMatchObject({
      code: 'CONTEXT_UNAVAILABLE',
      data: { pcbCause: 'no PCB canvas', schematicCause: 'no schematic canvas' },
    });
  });

  it('supplements ERC with inferred floating pins', async () => {
    const floatingPins = [{ primitiveId: 'p1', designator: 'U1', pinNumber: '1' }];
    const { operations, callFirst, findFloatingPins } = createSubject();
    callFirst.mockResolvedValue([{ type: 'warn', count: 1 }]);
    findFloatingPins.mockResolvedValue({ floatingPins, partRefs: ['U1'] });

    await expect(operations.runErc()).resolves.toMatchObject({
      inferredFloatingPins: floatingPins,
      detailSource: 'inferred_partial',
    });
  });

  it('contains ERC inference failures and returns the native aggregate', async () => {
    const { operations, callFirst, findFloatingPins, logRecoverableError } = createSubject();
    callFirst.mockResolvedValue([{ type: 'warn', count: 1 }]);
    findFloatingPins.mockRejectedValue(new Error('inference failed'));

    await expect(operations.runErc()).resolves.toMatchObject({
      inferredFloatingPins: [],
      detailSource: 'native_aggregate_only',
      warningCount: 1,
    });
    expect(logRecoverableError).toHaveBeenCalledWith(
      'design.erc: floating-pin inference failed',
      expect.any(Error),
    );
  });
});
