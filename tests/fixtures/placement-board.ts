import type { Bounds, ContextComponent } from '../../src/pcb-layout/placement-context.js';

/** A 2000 x 1600 mil board (50.8 x 40.64 mm) with its lower-left corner at the origin. */
export const BOARD: Bounds = { min_x: 0, min_y: 0, max_x: 2000, max_y: 1600 };

export type PadSpec = [number: string, dx: number, dy: number, net: string | null];

export interface PartSpec {
  x?: number;
  y?: number;
  width: number;
  height: number;
  pads: PadSpec[];
  /** Where the middle of the body sits relative to the origin. */
  center?: [number, number];
  rotation?: number;
  locked?: boolean;
  side?: ContextComponent['side'];
  id?: string;
}

export function component(designator: string | null, spec: PartSpec): ContextComponent {
  const x = spec.x ?? 0;
  const y = spec.y ?? 0;
  const [cx, cy] = spec.center ?? [0, 0];
  const id = spec.id ?? `id-${designator ?? 'none'}`;
  const bounds = {
    min_x: x + cx - spec.width / 2,
    min_y: y + cy - spec.height / 2,
    max_x: x + cx + spec.width / 2,
    max_y: y + cy + spec.height / 2,
  };
  return {
    primitive_id: id,
    designator,
    footprint_name: 'FP',
    side: spec.side ?? 'top',
    x,
    y,
    rotation: spec.rotation ?? 0,
    locked: spec.locked ?? false,
    bounds,
    width_mm: spec.width * 0.0254,
    height_mm: spec.height * 0.0254,
    inside_outline:
      bounds.min_x >= BOARD.min_x &&
      bounds.max_x <= BOARD.max_x &&
      bounds.min_y >= BOARD.min_y &&
      bounds.max_y <= BOARD.max_y,
    pads: spec.pads.map(([number, dx, dy, net]) => ({
      primitive_id: `${id}-${number}`,
      number,
      net,
      x: x + dx,
      y: y + dy,
      through_hole: false,
    })),
  };
}

const twoPads = (left: string | null, right: string | null): PadSpec[] => [
  ['1', -25, 0, left],
  ['2', 25, 0, right],
];

export const chip = (x = 2600, y = 1400): ContextComponent =>
  component('U1', {
    x,
    y,
    width: 240,
    height: 260,
    pads: [
      ['1', -120, 75, 'VCC'],
      ['2', -120, 25, 'XTAL1'],
      ['3', -120, -25, 'XTAL2'],
      ['4', -120, -75, 'GND'],
      ['5', 120, -75, 'SIG'],
      ['6', 120, -25, null],
      ['7', 120, 25, 'LED'],
      ['8', 120, 75, null],
    ],
  });

export const small = (
  designator: string,
  left: string | null,
  right: string | null,
  x = 2600,
  y = 0,
): ContextComponent =>
  component(designator, { x, y, width: 80, height: 50, pads: twoPads(left, right) });

/** Eight parts as an import leaves them: in a column to the right of the board. */
export function importedBoard(): ContextComponent[] {
  return [
    chip(),
    component('X1', {
      x: 2600,
      y: 1100,
      width: 180,
      height: 80,
      pads: [
        ['1', -60, 0, 'XTAL1'],
        ['2', 60, 0, 'XTAL2'],
      ],
    }),
    small('C1', 'XTAL1', 'GND', 2600, 950),
    small('C2', 'XTAL2', 'GND', 2600, 850),
    small('C3', 'VCC', 'GND', 2600, 750),
    component('J1', {
      x: 2600,
      y: 500,
      width: 300,
      height: 200,
      center: [0, 40],
      pads: [
        ['1', -100, -20, 'VCC'],
        ['2', 0, -20, 'GND'],
        ['3', 100, -20, 'SIG'],
      ],
    }),
    small('R1', 'LED', 'LEDA', 2600, 250),
    small('D1', 'LEDA', 'GND', 2600, 150),
  ];
}
