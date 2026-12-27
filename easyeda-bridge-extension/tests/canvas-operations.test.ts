import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCanvasOperations,
  type CanvasOperationDependencies,
} from '../src/canvas-operations.js';

function bridgeError(code: string, message: string, suggestion: string, data?: unknown): Error {
  return Object.assign(new Error(message), { code, suggestion, data });
}

function makeOperations(
  overrides: Partial<CanvasOperationDependencies> = {},
): ReturnType<typeof createCanvasOperations> {
  return createCanvasOperations({
    callFirst: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
    normalizeBinaryResult: vi.fn(async (value, fileName) => ({ value, fileName })),
    createBridgeError: bridgeError,
    animationRoot: {},
    ...overrides,
  });
}

type NativeCall = [string, ...unknown[]];

/** A fake EasyEDA: `image` is what its canvas currently shows. */
function fakeEditor(options: {
  documentType?: number;
  tabId?: string;
  images: () => unknown;
  zoomTo?: (x: number, y: number, scale: number) => unknown;
}) {
  const calls: NativeCall[] = [];
  const callFirst = vi.fn(async (paths: readonly string[], ...args: unknown[]) => {
    const name = String(paths[0]).split('.')[1] ?? '';
    calls.push([name, ...args]);
    if (name === 'getCurrentDocumentInfo') {
      return { documentType: options.documentType, tabId: options.tabId ?? 'tab-1', uuid: 'doc-1' };
    }
    if (name === 'getCurrentRenderedAreaImage') return options.images();
    if (name === 'zoomTo') {
      const [x, y, scale] = args as [number, number, number];
      return options.zoomTo?.(x, y, scale);
    }
    return true;
  });
  return { calls, callFirst, names: () => calls.map(([name]) => name) };
}

/** PCB viewport as EasyEDA reports it: 1310 x 520 mil at 100%, returned in 10 mil units. */
function pcbViewport(x: number, y: number, scale: number) {
  const halfWidth = 65_500 / scale;
  const halfHeight = 26_000 / scale;
  return {
    left: (x - halfWidth) / 10,
    right: (x + halfWidth) / 10,
    top: (y + halfHeight) / 10,
    bottom: (y - halfHeight) / 10,
  };
}

/** Like a background tab: animation frames are requested but never run. */
const suspendedFrames = { requestAnimationFrame: () => 1 };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('canvas operations', () => {
  it('captures the current area and normalizes string/non-string tab ids', async () => {
    const callFirst = vi.fn(async () => 'blob');
    const normalizeBinaryResult = vi.fn(async (value, fileName) => ({ value, fileName }));
    const operations = makeOperations({ callFirst, normalizeBinaryResult });

    await expect(operations.capture({ tabId: 'tab-1' })).resolves.toEqual({
      value: 'blob',
      fileName: 'capture.png',
    });
    await operations.capture({ tabId: 7 });

    expect(callFirst).toHaveBeenNthCalledWith(
      1,
      ['DMT_EditorControl.getCurrentRenderedAreaImage'],
      'tab-1',
    );
    expect(callFirst).toHaveBeenNthCalledWith(
      2,
      ['DMT_EditorControl.getCurrentRenderedAreaImage'],
      undefined,
    );
    expect(normalizeBinaryResult).toHaveBeenCalledWith('blob', 'capture.png');
  });

  it('normalizes region bounds, waits a macrotask, then captures', async () => {
    vi.useFakeTimers();
    const callOrder: string[] = [];
    const callFirst = vi.fn(async (paths: readonly string[]) => {
      if (paths[0] === 'DMT_SelectControl.getCurrentDocumentInfo') return undefined;
      if (paths[0] === 'DMT_EditorControl.zoomToRegion') {
        callOrder.push('zoom');
        return true;
      }
      callOrder.push('capture');
      return 'region-blob';
    });
    const operations = makeOperations({ callFirst });

    const resultPromise = operations.captureRegion({
      left: 100,
      right: 0,
      top: 0,
      bottom: 50,
      tabId: 'tab-1',
    });
    await vi.runAllTimersAsync();
    await expect(resultPromise).resolves.toEqual({
      value: 'region-blob',
      fileName: 'capture-region.png',
    });

    expect(callFirst).toHaveBeenNthCalledWith(
      2,
      ['DMT_EditorControl.zoomToRegion'],
      0,
      100,
      50,
      0,
      'tab-1',
    );
    expect(callFirst).toHaveBeenNthCalledWith(
      3,
      ['DMT_EditorControl.getCurrentRenderedAreaImage'],
      'tab-1',
    );
    expect(callOrder).toEqual(['zoom', 'capture']);
  });

  it('rejects non-finite and zero-area regions before touching EasyEDA', async () => {
    const callFirst = vi.fn(async () => true);
    const operations = makeOperations({ callFirst });

    await expect(
      operations.captureRegion({ left: Number.NaN, right: 10, top: 10, bottom: 0 }),
    ).rejects.toMatchObject({
      code: 'INVALID_PARAMS',
      message: 'Capture region coordinates must be finite numbers.',
    });
    await expect(
      operations.captureRegion({ left: 10, right: 10, top: 20, bottom: 0 }),
    ).rejects.toMatchObject({
      code: 'INVALID_PARAMS',
      message: 'Capture region must have non-zero width and height.',
    });
    await expect(
      operations.captureRegion({ left: 0, right: 10, top: 5, bottom: 5 }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    expect(callFirst).not.toHaveBeenCalled();
  });

  it('does not capture when EasyEDA rejects the region zoom', async () => {
    const callFirst = vi.fn(async () => false);
    const normalizeBinaryResult = vi.fn(async () => undefined);
    const operations = makeOperations({ callFirst, normalizeBinaryResult });

    await expect(
      operations.captureRegion({ left: 0, right: 10, top: 10, bottom: 0 }),
    ).rejects.toMatchObject({
      code: 'EASYEDA_API_ERROR',
      message: 'EasyEDA could not zoom to the requested capture region.',
    });
    expect(callFirst).toHaveBeenLastCalledWith(
      ['DMT_EditorControl.zoomToRegion'],
      0,
      10,
      10,
      0,
      undefined,
    );
    expect(normalizeBinaryResult).not.toHaveBeenCalled();
  });

  it('waits for two animation frames before capture', async () => {
    const callbacks: Array<() => void> = [];
    const requestAnimationFrame = vi.fn((callback: () => void) => callbacks.push(callback));
    const editor = fakeEditor({ documentType: 1, images: () => 'frame-blob' });
    const operations = makeOperations({
      callFirst: editor.callFirst,
      animationRoot: { requestAnimationFrame },
    });

    const result = operations.capture({ tabId: 'tab-1' });
    expect(callbacks).toHaveLength(1);
    callbacks[0]?.();
    expect(callbacks).toHaveLength(2);
    expect(editor.calls).toEqual([]);
    callbacks[1]?.();

    await expect(result).resolves.toEqual({ value: 'frame-blob', fileName: 'capture.png' });
    expect(editor.names()).toEqual(['getCurrentRenderedAreaImage']);
  });

  describe('in a background tab', () => {
    it('waits for the late repaint of a zoomed schematic instead of returning the old view', async () => {
      vi.useFakeTimers();
      const start = Date.now();
      const editor = fakeEditor({
        documentType: 1,
        images: () => new Blob([Date.now() - start > 2_000 ? 'new view' : 'old view']),
      });
      const operations = makeOperations({
        callFirst: editor.callFirst,
        animationRoot: suspendedFrames,
      });

      const pending = operations.captureRegion({ left: 0, right: 10, top: 10, bottom: 0 });
      await vi.runAllTimersAsync();
      const result = (await pending) as { value: Blob };

      expect(await result.value.text()).toBe('new view');
      expect(result).not.toHaveProperty('captureUnconfirmed');
    });

    it('marks the image when the schematic is never repainted, within the bridge timeout', async () => {
      vi.useFakeTimers();
      const start = Date.now();
      const editor = fakeEditor({ documentType: 1, images: () => new Blob(['old view']) });
      const operations = makeOperations({
        callFirst: editor.callFirst,
        animationRoot: suspendedFrames,
      });

      const pending = operations.captureRegion({ left: 0, right: 10, top: 10, bottom: 0 });
      await vi.runAllTimersAsync();

      await expect(pending).resolves.toMatchObject({ captureUnconfirmed: 'background' });
      expect(Date.now() - start).toBeLessThan(10_000);
    });

    it('replaces a blank first schematic image, but still marks it', async () => {
      vi.useFakeTimers();
      const start = Date.now();
      const editor = fakeEditor({
        documentType: 1,
        images: () => new Blob([Date.now() - start > 1_000 ? 'drawing' : 'blank']),
      });
      const operations = makeOperations({
        callFirst: editor.callFirst,
        animationRoot: suspendedFrames,
      });

      const pending = operations.capture({ tabId: 'tab-1' });
      await vi.runAllTimersAsync();
      const result = (await pending) as { value: Blob };

      expect(await result.value.text()).toBe('drawing');
      expect(result).toMatchObject({ captureUnconfirmed: 'background' });
    });

    it('takes a PCB image at once, because EasyEDA renders it on request', async () => {
      vi.useFakeTimers();
      const editor = fakeEditor({ documentType: 3, images: () => 'pcb' });
      const operations = makeOperations({
        callFirst: editor.callFirst,
        animationRoot: suspendedFrames,
      });

      const pending = operations.capture({ tabId: 'tab-1' });
      await vi.advanceTimersByTimeAsync(75);

      await expect(pending).resolves.toEqual({ value: 'pcb', fileName: 'capture.png' });
      expect(editor.names()).toEqual(['getCurrentDocumentInfo', 'getCurrentRenderedAreaImage']);
    });
  });

  describe('PCB regions', () => {
    const region = { left: 1200, right: 1600, top: -1900, bottom: -2200, tabId: 'tab-1' };

    it('frames the region with zoomTo, because zoomToRegion shows the whole board', async () => {
      const editor = fakeEditor({ documentType: 3, images: () => 'pcb', zoomTo: pcbViewport });
      const operations = makeOperations({ callFirst: editor.callFirst });

      await expect(operations.captureRegion(region)).resolves.toEqual({
        value: 'pcb',
        fileName: 'capture-region.png',
      });

      expect(editor.names()).toEqual([
        'getCurrentDocumentInfo',
        'zoomTo',
        'zoomTo',
        'getCurrentRenderedAreaImage',
      ]);
      const [, x, y, scale] = editor.calls[2] as [string, number, number, number];
      expect([x, y]).toEqual([1400, -2050]);
      const reached = pcbViewport(x, y, scale);
      expect(reached.top * 10).toBeGreaterThan(region.top);
      expect(reached.bottom * 10).toBeLessThan(region.bottom);
      expect((reached.top - reached.bottom) * 10).toBeLessThan(310);
    });

    it('finds the units for a region that touches the origin', async () => {
      const editor = fakeEditor({ documentType: 3, images: () => 'pcb', zoomTo: pcbViewport });
      const operations = makeOperations({ callFirst: editor.callFirst });

      const result = await operations.captureRegion({
        left: -200,
        right: 200,
        top: 100,
        bottom: -100,
      });

      expect(result).not.toHaveProperty('captureUnconfirmed');
      expect(editor.names()).not.toContain('zoomToRegion');
    });

    it.each([
      ['no bounds', () => undefined],
      ['another center', () => ({ left: 0, right: 10, top: 10, bottom: 0 })],
      ['bounds that miss the region', (x: number, y: number) => pcbViewport(x, y, 100_000)],
      [
        'an error',
        () => {
          throw new Error('minX of undefined');
        },
      ],
    ])('falls back and marks the image when zoomTo returns %s', async (_name, zoomTo) => {
      const editor = fakeEditor({ documentType: 3, images: () => 'pcb', zoomTo });
      const operations = makeOperations({ callFirst: editor.callFirst });

      await expect(operations.captureRegion(region)).resolves.toMatchObject({
        captureUnconfirmed: 'region',
      });
      expect(editor.calls).toContainEqual(['zoomToRegion', 1200, 1600, -1900, -2200, 'tab-1']);
    });

    it('does not treat another open document as the focused PCB', async () => {
      const editor = fakeEditor({ documentType: 3, tabId: 'tab-9', images: () => 'other' });
      const operations = makeOperations({ callFirst: editor.callFirst });

      await operations.captureRegion(region);

      expect(editor.names()).not.toContain('zoomTo');
    });
  });

  it('locates a point at full scale when no scale is given', async () => {
    const callFirst = vi.fn(async () => 'located');
    const operations = makeOperations({ callFirst });

    await expect(operations.locate({ x: 12, y: -4, scaleRatio: 2, tabId: 'tab-2' })).resolves.toBe(
      'located',
    );
    await operations.locate({ x: 0, y: 0 });

    expect(callFirst).toHaveBeenNthCalledWith(1, ['DMT_EditorControl.zoomTo'], 12, -4, 2, 'tab-2');
    expect(callFirst).toHaveBeenNthCalledWith(
      2,
      ['DMT_EditorControl.zoomTo'],
      0,
      0,
      100,
      undefined,
    );
  });

  it.each([{}, { x: 1 }, { y: 1 }, { x: 1, y: Number.NaN }, { x: 1, y: 1, scaleRatio: null }])(
    'does not send EasyEDA an incomplete point: %o',
    async (params) => {
      const callFirst = vi.fn(async () => 'located');
      const operations = makeOperations({ callFirst });

      await expect(operations.locate(params)).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(callFirst).not.toHaveBeenCalled();
    },
  );
});
