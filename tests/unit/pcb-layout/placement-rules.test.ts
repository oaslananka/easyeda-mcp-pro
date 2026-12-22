import { describe, expect, it } from 'vitest';
import type { PlanConstraint } from '../../../src/pcb-layout/placement-plan.js';
import {
  derivePlacementRules,
  isGroundNet,
  isSupplyNet,
  mergeConstraints,
  netWeight,
  partRole,
} from '../../../src/pcb-layout/placement-rules.js';
import { chip, component, importedBoard, small } from '../../fixtures/placement-board.js';

const rulesOf = (constraints: PlanConstraint[], rule: string) =>
  constraints.filter((constraint) => constraint.rule === rule);

describe('placement rule vocabulary', () => {
  it('reads a role from the designator prefix only', () => {
    expect(partRole('C12')).toBe('capacitor');
    expect(partRole('x2')).toBe('crystal');
    expect(partRole('XTAL1')).toBe('crystal');
    expect(partRole('USB1')).toBe('connector');
    expect(partRole('U3')).toBe('ic');
    expect(partRole('R1')).toBe('other');
    expect(partRole('TP')).toBe('other');
    expect(partRole(null)).toBe('other');
  });

  it('recognises ground and supply nets by name', () => {
    expect(isGroundNet('gnd')).toBe(true);
    expect(isGroundNet('SIG')).toBe(false);
    expect(isGroundNet(null)).toBe(false);
    expect(isSupplyNet('3V3')).toBe(true);
    expect(isSupplyNet('+5V')).toBe(true);
    expect(isSupplyNet('3.3V')).toBe(true);
    expect(isSupplyNet('VCC_3V3')).toBe(true);
    expect(isSupplyNet('SIG')).toBe(false);
    expect(isSupplyNet(null)).toBe(false);
  });

  it('lets ground pull less than any other net', () => {
    expect(netWeight('GND')).toBe(0.25);
    expect(netWeight('VCC')).toBe(1);
  });
});

describe('derivePlacementRules', () => {
  it('derives the expected set for a small microcontroller board', () => {
    const rules = derivePlacementRules(importedBoard());
    expect(rules.every((rule) => rule.source === 'derived')).toBe(true);
    expect(rulesOf(rules, 'connector_on_edge')).toEqual([
      {
        type: 'edge',
        source: 'derived',
        rule: 'connector_on_edge',
        ref: 'J1',
        edge: 'any',
        outward: [[0, 1]],
      },
    ]);
    expect(rulesOf(rules, 'crystal_near_ic')).toMatchObject([
      { ref: 'X1', refPad: '1', to: 'U1', toPad: '2', weight: 6 },
      { ref: 'X1', refPad: '2', to: 'U1', toPad: '3', weight: 6 },
    ]);
    expect(rulesOf(rules, 'load_capacitor_near_crystal')).toMatchObject([
      { ref: 'C1', refPad: '1', to: 'X1', toPad: '1', weight: 5 },
      { ref: 'C2', refPad: '1', to: 'X1', toPad: '2', weight: 5 },
    ]);
    expect(rulesOf(rules, 'decoupling_near_supply_pin')).toMatchObject([
      { ref: 'C3', refPad: '1', to: 'U1', toPad: '1', weight: 6 },
    ]);
    expect(rulesOf(rules, 'decoupling_return_path')).toMatchObject([
      { ref: 'C3', refPad: '2', to: 'U1', toPad: '4', weight: 2 },
    ]);
    expect(rules).toHaveLength(7);
  });

  it('points a connector away from its pads, or along its short axis when they are centred', () => {
    const connector = (name: string, width: number, height: number, center: [number, number]) =>
      component(name, { width, height, center, pads: [['1', 0, 0, 'A']] });
    const rules = derivePlacementRules([
      connector('J1', 300, 100, [-60, 0]),
      connector('J2', 300, 100, [0, -40]),
      connector('J3', 300, 100, [0, 0]),
      connector('J4', 100, 300, [0, 0]),
      component('J5', { width: 100, height: 100, pads: [] }),
    ]);
    expect(rules.map((rule) => [rule.ref, rule.type === 'edge' ? rule.outward : null])).toEqual([
      ['J1', [[-1, 0]]],
      ['J2', [[0, -1]]],
      [
        'J3',
        [
          [0, 1],
          [0, -1],
        ],
      ],
      [
        'J4',
        [
          [1, 0],
          [-1, 0],
        ],
      ],
    ]);
  });

  it('ignores the ground and supply pads of a crystal and capacitors that are not load capacitors', () => {
    const crystal = component('Y1', {
      width: 120,
      height: 100,
      pads: [
        ['1', -40, -30, 'XIN'],
        ['2', 40, -30, 'GND'],
        ['3', 40, 30, 'XOUT'],
        ['4', -40, 30, 'VCC'],
      ],
    });
    const series = small('C1', 'XIN', 'OTHER');
    const array = component('C2', {
      width: 100,
      height: 100,
      pads: [
        ['1', 0, 0, 'XOUT'],
        ['2', 10, 0, 'GND'],
        ['3', 20, 0, 'GND'],
      ],
    });
    const rules = derivePlacementRules([crystal, series, array, small('R1', 'XIN', 'XOUT')]);
    expect(rules).toEqual([]);
  });

  it('gives each run of supply pins a capacitor and shares targets when capacitors outnumber them', () => {
    const wide = component('U1', {
      width: 400,
      height: 400,
      pads: [
        ['1', -200, 100, '3V3'],
        ['2', -200, 50, '3V3'],
        ['3', -200, 0, 'GND'],
        ['9', 200, 0, '3V3'],
        ['10', 200, 50, 'GND'],
      ],
    });
    const rules = derivePlacementRules([
      small('C10', '3V3', 'GND'),
      small('C2', 'GND', '3V3'),
      small('C3', '3V3', 'GND'),
      wide,
    ]);
    expect(rulesOf(rules, 'decoupling_near_supply_pin')).toMatchObject([
      { ref: 'C2', refPad: '2', to: 'U1', toPad: '1' },
      { ref: 'C3', refPad: '1', to: 'U1', toPad: '9' },
      { ref: 'C10', refPad: '1', to: 'U1', toPad: '1' },
    ]);
    expect(rulesOf(rules, 'decoupling_return_path')).toMatchObject([
      { ref: 'C2', refPad: '1', to: 'U1', toPad: '3' },
      { ref: 'C3', refPad: '2', to: 'U1', toPad: '10' },
      { ref: 'C10', refPad: '2', to: 'U1', toPad: '3' },
    ]);
  });

  it('uses one target per chip and no return path when pad numbers are not numeric', () => {
    const bga = component('U1', {
      width: 300,
      height: 300,
      pads: [
        ['A1', -100, 100, 'VDD'],
        ['B2', 0, 0, 'VDD'],
        ['C3', 100, -100, 'GND'],
      ],
    });
    const rules = derivePlacementRules([small('C1', 'VDD', 'GND'), bga]);
    expect(rules).toMatchObject([{ rule: 'decoupling_near_supply_pin', ref: 'C1', toPad: 'A1' }]);
    expect(rules).toHaveLength(1);
  });

  it('adds no return path when the chip shows no ground pin', () => {
    const regulator = component('U2', { width: 200, height: 200, pads: [['3', 0, 0, 'VIN']] });
    const rules = derivePlacementRules([small('C1', 'VIN', 'GND'), regulator]);
    expect(rules).toMatchObject([{ rule: 'decoupling_near_supply_pin', ref: 'C1', toPad: '3' }]);
    expect(rules).toHaveLength(1);
  });

  it('derives nothing for a capacitor without a chip on its supply, a ground or a supply pad', () => {
    const rules = derivePlacementRules([
      small('C1', 'VBAT', 'GND'),
      small('C2', 'VCC', 'SIG'),
      small('C3', 'SIG', 'GND'),
      small('R1', 'VBAT', 'SIG'),
      component('U1', { width: 200, height: 200, pads: [['1', 0, 0, 'SIG']] }),
    ]);
    expect(rules).toEqual([]);
  });

  it('leaves out parts without a unique designator and orders the rest naturally', () => {
    const rules = derivePlacementRules([
      component('P2', { id: 'p2', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component('J10', { id: 'j10', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component('J2', { id: 'j2', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component('J1', { id: 'a', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component('J1', { id: 'b', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component(null, { id: 'c', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component('J', { id: 'd', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component('J1A', { id: 'e', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      component('LED', { id: 'f', width: 100, height: 300, pads: [['1', 0, 0, 'A']] }),
      chip(),
    ]);
    expect(rules.map((rule) => rule.ref)).toEqual(['J2', 'J10', 'P2']);
  });
});

describe('mergeConstraints', () => {
  const derived: PlanConstraint[] = [
    {
      type: 'edge',
      source: 'derived',
      rule: 'connector_on_edge',
      ref: 'J1',
      edge: 'any',
      outward: [[0, 1]],
    },
    { type: 'near', source: 'derived', rule: 'crystal_near_ic', ref: 'X1', to: 'U1', weight: 6 },
  ];

  it('lets a requested edge replace the derived one and keep the side it opens to', () => {
    const merged = mergeConstraints(derived, [
      { type: 'edge', source: 'user', rule: 'requested', ref: 'J1', edge: 'left' },
    ]);
    expect(merged).toEqual([
      {
        type: 'edge',
        source: 'user',
        rule: 'requested',
        ref: 'J1',
        edge: 'left',
        outward: [[0, 1]],
      },
      derived[1],
    ]);
  });

  it('keeps an outward direction that comes with the request', () => {
    const merged = mergeConstraints(derived, [
      {
        type: 'edge',
        source: 'user',
        rule: 'requested',
        ref: 'J1',
        edge: 'top',
        outward: [[1, 0]],
      },
    ]);
    expect(merged[0]).toMatchObject({ edge: 'top', outward: [[1, 0]] });
  });

  it('adds every other request after the derived constraints', () => {
    const requests: PlanConstraint[] = [
      { type: 'edge', source: 'user', rule: 'requested', ref: 'J2', edge: 'right' },
      { type: 'center', source: 'user', rule: 'requested', ref: 'U1' },
      { type: 'apart', source: 'user', rule: 'requested', ref: 'U1', from: 'X1', minMm: 5 },
    ];
    expect(mergeConstraints(derived, requests)).toEqual([...derived, ...requests]);
    expect(derived).toHaveLength(2);
  });
});
