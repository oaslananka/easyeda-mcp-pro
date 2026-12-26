import type { ApiRuntime } from './api-runtime.js';
import { tabsFrom } from './project-operations.js';
import { isRecord } from './utils.js';

export interface BomPageScope {
  allPages: boolean;
  /** Fails when a read that should have found parts returned none. */
  assertRead(componentCount: number): void;
}

const accept = () => undefined;

interface SchematicPage {
  uuid: string;
  name: string;
}

interface OpenPage extends SchematicPage {
  title: string;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function bomScopeError(code: string, reason: string): Error {
  return new Error(`${code}: ${reason}`);
}

function schematicPages(schematic: Record<string, unknown>): SchematicPage[] {
  const pages = Array.isArray(schematic.page) ? schematic.page.filter(isRecord) : [];
  return pages.flatMap((page) => {
    const uuid = text(page.uuid);
    return uuid ? [{ uuid, name: text(page.name) || uuid }] : [];
  });
}

function openSchematicPages(tree: unknown, projectId: string): OpenPage[] | undefined {
  const tabs = tabsFrom(tree);
  return tabs?.flatMap((tab) => {
    const data = isRecord(tab.data) ? tab.data : {};
    if (data.doctype !== 1 || text(data.pid) !== projectId) return [];
    const uuid = text(data['data-model-sheet-uuid']) || text(tab.tabId).split('@')[0];
    const title = text(tab.title) || uuid;
    return uuid ? [{ uuid, name: title, title }] : [];
  });
}

const names = (pages: SchematicPage[]) => pages.map((page) => page.name).join(', ');

/**
 * Decides which pages a BOM may be read from.
 *
 * SCH_PrimitiveComponent.getAll(undefined, true) returns the parts of every page
 * that is open in the editor: pages of another board's schematic are included,
 * and closed pages of this one are left out without notice. Parts carry no page
 * identity, so both cases have to be ruled out before the read.
 */
export async function resolveBomPageScope(
  callFirst: ApiRuntime['callFirst'],
): Promise<BomPageScope> {
  const read = (path: string) => callFirst([path]).catch(() => undefined);

  const current = await read('DMT_Schematic.getCurrentSchematicInfo');
  let schematic = isRecord(current) && text(current.uuid) ? current : undefined;
  if (schematic && schematicPages(schematic).length === 1) {
    return { allPages: false, assertRead: accept };
  }

  if (!schematic) {
    const all = await read('DMT_Schematic.getAllSchematicsInfo');
    const schematics = Array.isArray(all) ? all.filter(isRecord) : [];
    if (schematics.length > 1) {
      throw bomScopeError(
        'BOM_SCHEMATIC_NOT_FOCUSED',
        `the project has ${schematics.length} schematics (${schematics
          .map((item) => text(item.name) || text(item.uuid))
          .join(', ')}); focus a page of the one to list, then retry`,
      );
    }
    if (schematics.length === 0) return { allPages: true, assertRead: accept };
    schematic = schematics[0];
  }

  const pages = schematicPages(schematic);
  const open = openSchematicPages(
    await read('DMT_EditorControl.getSplitScreenTree'),
    text(schematic.parentProjectUuid),
  );
  if (!pages.length || !open) return { allPages: true, assertRead: accept };

  const own = new Set(pages.map((page) => page.uuid));
  const foreign = open.filter((page) => !own.has(page.uuid));
  if (foreign.length) {
    throw bomScopeError(
      'BOM_OTHER_SCHEMATIC_OPEN',
      `pages of another schematic are open and their parts cannot be told apart; close them and retry: ${names(foreign)}`,
    );
  }
  const opened = new Set(open.map((page) => page.uuid));
  const notOpen = (missing: SchematicPage[]) =>
    bomScopeError(
      'BOM_PAGES_NOT_OPEN',
      `EasyEDA only returns the parts of open pages; open these pages and retry: ${names(missing)}`,
    );
  const closed = pages.filter((page) => !opened.has(page.uuid));
  if (closed.length) throw notOpen(closed);
  return {
    allPages: true,
    // A tab restored at startup is listed before EasyEDA has loaded its page.
    assertRead: (componentCount) => {
      if (componentCount === 0) throw notOpen(pages);
    },
  };
}
