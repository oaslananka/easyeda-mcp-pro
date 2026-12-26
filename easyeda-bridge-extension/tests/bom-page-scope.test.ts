import { describe, expect, it, vi } from 'vitest';
import { resolveBomPageScope } from '../src/bom-page-scope.js';

const PROJECT = 'project-1';

function schematic(uuid: string, name: string, pages: string[]) {
  return {
    uuid,
    name,
    parentProjectUuid: PROJECT,
    page: pages.map((page) => ({ uuid: page, name: `name-${page}` })),
  };
}

function tab(page: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    tabId: `${page}@${PROJECT}`,
    title,
    data: { doctype: 1, pid: PROJECT, 'data-model-sheet-uuid': page, ...overrides },
  };
}

const main = schematic('s1', 'Main', ['p1']);
const twoPages = schematic('s2', 'Power', ['p2', 'p3']);

function runtime(options: { current?: unknown; all?: unknown; tabs?: unknown[] }) {
  const answers = new Map<string, unknown>([
    ['DMT_Schematic.getCurrentSchematicInfo', options.current],
    ['DMT_Schematic.getAllSchematicsInfo', options.all],
    [
      'DMT_EditorControl.getSplitScreenTree',
      options.tabs && { id: 'main', children: [{ tabs: options.tabs }] },
    ],
  ]);
  return vi.fn(async ([path]: readonly string[]) => {
    const answer = answers.get(path);
    if (answer === undefined) throw new Error(`No EasyEDA API implementation found for ${path}`);
    return answer;
  });
}

describe('BOM page scope', () => {
  it('reads only the focused page of a one-page schematic, whatever else is open', async () => {
    const scope = await resolveBomPageScope(
      runtime({ current: main, all: [main, twoPages], tabs: [tab('p1', 'A'), tab('p2', 'B')] }),
    );
    expect(scope.allPages).toBe(false);
    expect(() => scope.assertRead(0)).not.toThrow();
  });

  it('reads all open pages when they are exactly the pages of the schematic', async () => {
    const pcb = { tabId: `b@${PROJECT}`, title: 'PCB', data: { doctype: 3, pid: PROJECT } };
    const otherProject = tab('x', 'Elsewhere', { pid: 'project-2' });
    const scope = await resolveBomPageScope(
      runtime({ current: twoPages, tabs: [tab('p2', 'A'), pcb, otherProject, tab('p3', 'B')] }),
    );
    expect(scope.allPages).toBe(true);
    expect(() => scope.assertRead(3)).not.toThrow();
  });

  it('refuses to mix in the parts of another schematic', async () => {
    await expect(
      resolveBomPageScope(
        runtime({
          current: twoPages,
          tabs: [tab('p1', 'P1.Main'), tab('p2', 'A'), tab('p3', 'B')],
        }),
      ),
    ).rejects.toThrow(/^BOM_OTHER_SCHEMATIC_OPEN: .*P1\.Main$/);
  });

  it('refuses an incomplete BOM and names the closed page', async () => {
    await expect(
      resolveBomPageScope(runtime({ current: twoPages, tabs: [tab('p2', 'A')] })),
    ).rejects.toThrow(/^BOM_PAGES_NOT_OPEN: .*: name-p3$/);
  });

  it('identifies a page by its tab id when the tab data has no page id', async () => {
    const scope = await resolveBomPageScope(
      runtime({
        current: twoPages,
        tabs: [
          tab('p2', 'A', { 'data-model-sheet-uuid': undefined }),
          tab('p3', 'B', { 'data-model-sheet-uuid': undefined }),
        ],
      }),
    );
    expect(scope.allPages).toBe(true);
  });

  describe('while the PCB has focus', () => {
    it('uses the only schematic and rejects a page that is listed but not loaded', async () => {
      const scope = await resolveBomPageScope(runtime({ all: [main], tabs: [tab('p1', 'A')] }));
      expect(scope.allPages).toBe(true);
      expect(() => scope.assertRead(22)).not.toThrow();
      expect(() => scope.assertRead(0)).toThrow(/^BOM_PAGES_NOT_OPEN: .*: name-p1$/);
    });

    it('asks for focus when the project has several schematics', async () => {
      await expect(
        resolveBomPageScope(runtime({ all: [main, twoPages], tabs: [tab('p1', 'A')] })),
      ).rejects.toThrow(/^BOM_SCHEMATIC_NOT_FOCUSED: .*Main, Power/);
    });
  });

  it.each([
    ['no schematic API', {}],
    ['no tab list', { current: twoPages }],
  ])('keeps the previous read on a runtime with %s', async (_label, options) => {
    const scope = await resolveBomPageScope(runtime(options));
    expect(scope.allPages).toBe(true);
    expect(() => scope.assertRead(0)).not.toThrow();
  });
});
