import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type { RemoteSampleBoard, SampleBoardResponse } from '../remote/sample-board.js';

type Row = Record<string, unknown>;
type DocumentType = 'schematic' | 'pcb';

interface Recorded {
  method: string;
  params?: unknown;
  ok: boolean;
  result?: unknown;
}

interface Answer {
  document: DocumentType;
  result: unknown;
}

interface SampleRecording {
  projectId: string;
  documents: Record<DocumentType, { uuid: string; name: string }>;
  projectName: string;
  answers: Map<string, Answer[]>;
}

const DATA = join(dirname(fileURLToPath(import.meta.url)), 'sample-board');

/** Lists are recorded completely, so a page is cut from the full list. */
const LISTS: ReadonlyMap<string, { items: string; maxPage: number }> = new Map([
  ['schematic.listComponents', { items: 'items', maxPage: 500 }],
  ['system.inspectWires', { items: 'samples', maxPage: 50 }],
  ['pcb.listComponents', { items: 'items', maxPage: 200 }],
  ['pcb.listTracks', { items: 'items', maxPage: 200 }],
  ['pcb.listVias', { items: 'items', maxPage: 200 }],
  ['pcb.listPours', { items: 'items', maxPage: 200 }],
  ['pcb.listFills', { items: 'items', maxPage: 200 }],
  ['pcb.listRegions', { items: 'items', maxPage: 200 }],
]);

const row = (value: unknown): Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value).filter(([, item]) => item !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  return Object.fromEntries(entries.map(([key, item]) => [key, canonical(item)]));
}

/** Leaves out what does not change the answer: the target, paging and timeouts. */
function answerKey(method: string, params: unknown): string {
  const {
    projectId: _projectId,
    expectedProjectUuid: _expectedProject,
    expectedPcbUuid: _expectedPcb,
    expectedSchematicPageUuid: _expectedPage,
    operationTimeoutMs: _timeout,
    ...rest
  } = row(params);
  if (LISTS.has(method)) {
    delete rest.limit;
    delete rest.offset;
  }
  // The sample schematic has a single page, so every scope covers the same parts.
  if (method === 'schematic.listComponents') {
    delete rest.scope;
    delete rest.allPages;
  }
  // A recording has no selection, and the extension ignores includeWireCheck.
  if (method === 'canvas.captureRegion') delete rest.clearSelection;
  if (method === 'schematic.validateNetlist') delete rest.includeWireCheck;
  return `${method} ${JSON.stringify(canonical(rest))}`;
}

/** Recorded captures are separate files; a response refers to one with `$file`. */
function withImage(result: unknown): unknown {
  const file = row(row(result).base64).$file;
  if (file === undefined) return result;
  const image =
    file === 'images/pcb.png'
      ? readFileSync(join(DATA, 'images', 'pcb.png'))
      : readFileSync(join(DATA, 'images', 'schematic.png'));
  return { ...row(result), base64: image.toString('base64') };
}

function addAnswer(
  answers: Map<string, Answer[]>,
  document: DocumentType,
  { method, params, result }: Recorded,
): void {
  const key = answerKey(method, params);
  const known = answers.get(key) ?? [];
  answers.set(key, known);
  const existing = known.find((answer) => answer.document === document);
  const list = LISTS.get(method);
  if (!existing) {
    const { targetDocument: _target, ...rest } = row(result);
    const plain = Array.isArray(result) || row(result) !== result ? result : rest;
    known.push({ document, result: withImage(plain) });
    return;
  }
  if (!list) return;
  // Append a later recorded page to the list.
  const offset = Number(row(params).offset ?? 0);
  const items = row(existing.result)[list.items] as unknown[];
  if (offset === items.length) items.push(...(row(result)[list.items] as unknown[]));
}

function loadRecording(): SampleRecording {
  const manifest = JSON.parse(readFileSync(join(DATA, 'manifest.json'), 'utf8')) as Row;
  const files: Array<[DocumentType, string]> = [
    ['schematic', readFileSync(join(DATA, 'schematic.json'), 'utf8')],
    ['pcb', readFileSync(join(DATA, 'pcb.json'), 'utf8')],
  ];
  const answers: SampleRecording['answers'] = new Map();
  for (const [document, text] of files) {
    for (const entry of (JSON.parse(text) as { responses: Recorded[] }).responses) {
      if (entry.ok) addAnswer(answers, document, entry);
    }
  }
  const recorded = (method: string, params: unknown = {}): Row =>
    row(answers.get(answerKey(method, params))?.[0]?.result);
  const page = row(recorded('schematic.getSheetInfo').currentPage);
  const pcb = row(recorded('api.call', { path: 'DMT_Pcb.getCurrentPcbInfo', args: [] }).result);
  const project = row(
    recorded('api.call', { path: 'DMT_Project.getCurrentProjectInfo', args: [] }).result,
  );
  return {
    projectId: String(manifest.projectId),
    projectName: String(project.friendlyName),
    documents: {
      schematic: { uuid: String(manifest.schematicPageUuid), name: String(page.name) },
      pcb: { uuid: String(manifest.pcbUuid), name: String(pcb.name) },
    },
    answers,
  };
}

function page(method: string, params: unknown, result: unknown): unknown {
  const list = LISTS.get(method);
  if (!list) return result;
  const { limit, offset } = row(params);
  const start = Number(offset ?? 0);
  const size = Math.min(Number(limit ?? list.maxPage), list.maxPage);
  const items = row(result)[list.items] as unknown[];
  return { ...row(result), [list.items]: items.slice(start, start + size) };
}

const unavailable = (method: string): SampleBoardResponse => ({
  ok: false,
  message: `The sample board is a read-only recording and has no data for ${method}. Link your own EasyEDA editor in your Cloud account to use this.`,
});

/** Which accounts chose the sample board. Holds no design data. */
export class HostedSampleBoardStore {
  constructor(private readonly database: DatabaseSync) {
    database.exec(
      'CREATE TABLE IF NOT EXISTS "hostedSampleBoard" ("userId" TEXT PRIMARY KEY, "startedAt" INTEGER NOT NULL)',
    );
  }

  has(userId: string): boolean {
    return Boolean(
      this.database.prepare('SELECT 1 FROM "hostedSampleBoard" WHERE "userId" = ?').get(userId),
    );
  }

  add(userId: string, now = Date.now()): void {
    this.database
      .prepare('INSERT OR IGNORE INTO "hostedSampleBoard" ("userId","startedAt") VALUES (?,?)')
      .run(userId, now);
  }

  remove(userId: string): void {
    this.database.prepare('DELETE FROM "hostedSampleBoard" WHERE "userId" = ?').run(userId);
  }
}

/**
 * Answers relay calls from the recorded sample board.
 *
 * Only recorded data is returned; anything else is refused instead of guessed.
 * Unlike EasyEDA, a read does not need its document in focus: both documents are
 * always readable, so a client without write access can check the whole board.
 * Focus only decides calls that depend on it, such as a canvas capture.
 */
export class SampleEditor implements RemoteSampleBoard {
  private readonly recording: SampleRecording;
  private readonly focus = new Map<string, DocumentType>();

  constructor(private readonly accounts: Pick<HostedSampleBoardStore, 'has' | 'add' | 'remove'>) {
    this.recording = loadRecording();
  }

  get projectId(): string {
    return this.recording.projectId;
  }

  isActive(userId: string): boolean {
    return this.accounts.has(userId);
  }

  start(userId: string): void {
    this.focus.delete(userId);
    this.accounts.add(userId);
  }

  end(userId: string): void {
    this.focus.delete(userId);
    this.accounts.remove(userId);
  }

  respond(userId: string, method: string, params: unknown): SampleBoardResponse {
    if (method === 'document.activate') return this.activate(userId, row(params).documentId);
    if (method === 'project.list') return { ok: true, result: this.projects() };
    if (method === 'project.open') return { ok: true, result: this.openProject() };

    const target = this.target(params);
    if (target === 'mismatch') {
      return { ok: false, message: 'The requested document is not part of the sample board.' };
    }
    const known = this.recording.answers.get(answerKey(method, params)) ?? [];
    const wanted = target ?? this.focus.get(userId) ?? 'schematic';
    const answer =
      known.find((entry) => entry.document === wanted) ?? (target ? undefined : known[0]);
    if (!answer) return unavailable(method);
    const result = structuredClone(page(method, params, answer.result));
    if (!target || Array.isArray(result)) return { ok: true, result };
    return { ok: true, result: { ...row(result), targetDocument: this.evidence(target) } };
  }

  /** The document a caller pinned with an expected-document argument. */
  private target(params: unknown): DocumentType | 'mismatch' | undefined {
    const { expectedPcbUuid, expectedSchematicPageUuid, expectedProjectUuid } = row(params);
    const { schematic, pcb } = this.recording.documents;
    if (expectedProjectUuid !== undefined && expectedProjectUuid !== this.projectId) {
      return 'mismatch';
    }
    if (expectedPcbUuid !== undefined) return expectedPcbUuid === pcb.uuid ? 'pcb' : 'mismatch';
    if (expectedSchematicPageUuid === undefined) return undefined;
    return expectedSchematicPageUuid === schematic.uuid ? 'schematic' : 'mismatch';
  }

  private evidence(documentType: DocumentType): Row {
    const { schematic, pcb } = this.recording.documents;
    return {
      ...(documentType === 'pcb' ? pcb : schematic),
      documentType,
      projectUuid: this.projectId,
    };
  }

  private activate(userId: string, documentId: unknown): SampleBoardResponse {
    const { documents } = this.recording;
    const isPcb = documentId === documents.pcb.uuid;
    if (!isPcb && documentId !== documents.schematic.uuid) {
      return {
        ok: false,
        message: `The sample board has two documents: ${documents.schematic.uuid} (schematic) and ${documents.pcb.uuid} (PCB).`,
      };
    }
    const type: DocumentType = isPcb ? 'pcb' : 'schematic';
    this.focus.set(userId, type);
    return {
      ok: true,
      result: {
        success: true,
        status: 'activated',
        projectId: this.projectId,
        documentId,
        type,
      },
    };
  }

  private projects(): Row {
    return {
      status: 'ok',
      complete: true,
      activeProjectId: this.projectId,
      projects: [
        { projectId: this.projectId, name: this.recording.projectName, active: true, open: true },
      ],
    };
  }

  private openProject(): Row {
    const { schematic, pcb } = this.recording.documents;
    return {
      success: true,
      status: 'already_active',
      projectId: this.projectId,
      documents: [
        { documentId: schematic.uuid, type: 'schematic', tabId: null },
        { documentId: pcb.uuid, type: 'pcb', tabId: null },
      ],
    };
  }
}
