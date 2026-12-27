import type { ApiRuntime, BridgeErrorFactory } from './api-runtime.js';
import { isBlobLike, type BinaryResultNormalizer } from './binary-result.js';

export interface CanvasAnimationRoot {
  requestAnimationFrame?: (callback: () => void) => number;
}

export interface CanvasOperationDependencies {
  callFirst: ApiRuntime['callFirst'];
  normalizeBinaryResult: BinaryResultNormalizer;
  createBridgeError: BridgeErrorFactory;
  animationRoot?: CanvasAnimationRoot;
}

export interface CanvasOperations {
  capture(params: Record<string, unknown>): Promise<unknown>;
  captureRegion(params: Record<string, unknown>): Promise<unknown>;
  locate(params: Record<string, unknown>): Promise<unknown>;
}

interface CanvasRegion {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Why a returned image may not show the requested view. `background`: EasyEDA was not painting its
 * schematic canvas. `region`: EasyEDA could not prove that it framed the requested PCB region.
 */
type CaptureUnconfirmed = 'background' | 'region';

type CanvasKind = 'schematic' | 'pcb';

const FRAME_TIMEOUT_MS = 75;
const BACKGROUND_POLL_MS = 500;
/** Both stay well inside the default 15 s bridge timeout, including slow background timers. */
const ZOOM_REPAINT_BUDGET_MS = 4_000;
const PLAIN_REPAINT_BUDGET_MS = 2_500;
const DEFAULT_SCALE_RATIO = 100;
/** Leaves a small border, so rounding cannot cut off the requested region. */
const REGION_FIT = 0.98;

async function sameImage(left: unknown, right: unknown): Promise<boolean> {
  if (!isBlobLike(left) || !isBlobLike(right)) return left === right;
  if (left.size !== right.size) return false;
  const [a, b] = await Promise.all([left.arrayBuffer(), right.arrayBuffer()]);
  const other = new DataView(b);
  return new Uint8Array(a).every((value, index) => value === other.getUint8(index));
}

/**
 * EasyEDA returns PCB `zoomTo` bounds in 10 mil units although it takes mil. Only accept a scaling
 * that puts the returned center on the requested one.
 */
function readViewport(value: unknown, x: number, y: number): CanvasRegion | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as CanvasRegion;
  if (![raw.left, raw.right, raw.top, raw.bottom].every(Number.isFinite)) return undefined;
  const near = (actual: number, wanted: number) =>
    Math.abs(actual - wanted) <= Math.max(0.01, Math.abs(wanted) * 0.00001);
  const factor = [10, 1].find(
    (candidate) =>
      near(((raw.left + raw.right) / 2) * candidate, x) &&
      near(((raw.top + raw.bottom) / 2) * candidate, y),
  );
  return factor === undefined
    ? undefined
    : {
        left: raw.left * factor,
        right: raw.right * factor,
        top: raw.top * factor,
        bottom: raw.bottom * factor,
      };
}

export function createCanvasOperations({
  callFirst,
  normalizeBinaryResult,
  createBridgeError,
  animationRoot = globalThis,
}: CanvasOperationDependencies): CanvasOperations {
  function normalizeCanvasRegion(value: CanvasRegion): CanvasRegion {
    const coordinates = [value.left, value.right, value.top, value.bottom];
    if (!coordinates.every(Number.isFinite)) {
      throw createBridgeError(
        'INVALID_PARAMS',
        'Capture region coordinates must be finite numbers.',
        'Provide finite left, right, top, and bottom document coordinates.',
      );
    }

    const region = {
      left: Math.min(value.left, value.right),
      right: Math.max(value.left, value.right),
      top: Math.max(value.top, value.bottom),
      bottom: Math.min(value.top, value.bottom),
    };
    if (region.left === region.right || region.top === region.bottom) {
      throw createBridgeError(
        'INVALID_PARAMS',
        'Capture region must have non-zero width and height.',
        'Expand the bounds around the component before capturing it.',
      );
    }
    return region;
  }

  /** Resolves to false when EasyEDA is not painting, as in a background tab or minimized window. */
  async function waitForCanvasPaint(): Promise<boolean> {
    const requestFrame = animationRoot.requestAnimationFrame;
    if (typeof requestFrame === 'function') {
      return new Promise<boolean>((resolve) => {
        // Browsers suspend animation frames in the background, so keep the wait bounded.
        const timeout = setTimeout(() => {
          resolve(false);
        }, FRAME_TIMEOUT_MS);
        requestFrame.call(animationRoot, () =>
          requestFrame.call(animationRoot, () => {
            clearTimeout(timeout);
            resolve(true);
          }),
        );
      });
    }

    // Vitest/Node and older extension shells may not expose requestAnimationFrame.
    // A macrotask still lets an asynchronously scheduled canvas update settle.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    return true;
  }

  /** Undefined when the target is not the focused document, or its type cannot be read. */
  async function canvasKind(tabId: unknown): Promise<CanvasKind | undefined> {
    let info: unknown;
    try {
      info = await callFirst(['DMT_SelectControl.getCurrentDocumentInfo']);
    } catch {
      return undefined;
    }
    if (typeof info !== 'object' || info === null) return undefined;
    const current = info as { documentType?: unknown; tabId?: unknown; uuid?: unknown };
    if (typeof tabId === 'string' && tabId !== current.tabId && tabId !== current.uuid) {
      return undefined;
    }
    if (current.documentType === 1 || current.documentType === 2) return 'schematic';
    if (current.documentType === 3 || current.documentType === 4) return 'pcb';
    return undefined;
  }

  const readImage = (tabId: unknown) =>
    callFirst(['DMT_EditorControl.getCurrentRenderedAreaImage'], tabId);

  /**
   * EasyEDA copies the schematic image from its visible canvas, which a background tab repaints late
   * or not at all. After a zoom, the image is confirmed once it differs from the one before it.
   */
  async function readBackgroundImage(
    tabId: unknown,
    before?: { image: unknown },
  ): Promise<{ image: unknown; confirmed: boolean }> {
    const deadline = Date.now() + (before ? ZOOM_REPAINT_BUDGET_MS : PLAIN_REPAINT_BUDGET_MS);
    // Without a zoom there is nothing to compare with: take the first late repaint, if any.
    const reference = before ?? { image: await readImage(tabId) };
    let image: unknown;
    do {
      await new Promise<void>((resolve) => setTimeout(resolve, BACKGROUND_POLL_MS));
      image = await readImage(tabId);
      if (!(await sameImage(image, reference.image))) {
        return { image, confirmed: before !== undefined };
      }
    } while (Date.now() < deadline);
    return { image, confirmed: false };
  }

  async function finish(
    image: unknown,
    fileName: string,
    captureUnconfirmed?: CaptureUnconfirmed,
  ): Promise<unknown> {
    const result = await normalizeBinaryResult(image, fileName);
    return captureUnconfirmed && typeof result === 'object' && result !== null
      ? { ...result, captureUnconfirmed }
      : result;
  }

  /**
   * EasyEDA 4.1.140 ignores the region given to `zoomToRegion` on a PCB: it frames the whole board
   * and still reports success. `zoomTo` works and returns the bounds it reached.
   */
  async function zoomPcbToRegion(region: CanvasRegion, tabId: unknown): Promise<boolean> {
    const zoom = async (x: number, y: number, scaleRatio: number) => {
      try {
        const bounds = await callFirst(['DMT_EditorControl.zoomTo'], x, y, scaleRatio, tabId);
        return readViewport(bounds, x, y);
      } catch {
        return undefined;
      }
    };
    // The units show only away from the origin, so measure at the edge farthest from it.
    const edge = Math.abs(region.left) > Math.abs(region.right) ? region.left : region.right;
    const measured = await zoom(edge, region.top, DEFAULT_SCALE_RATIO);
    if (!measured) return false;
    const scale =
      DEFAULT_SCALE_RATIO *
      REGION_FIT *
      Math.min(
        (measured.right - measured.left) / (region.right - region.left),
        (measured.top - measured.bottom) / (region.top - region.bottom),
      );
    if (!Number.isFinite(scale) || scale <= 0) return false;
    const reached = await zoom(
      (region.left + region.right) / 2,
      (region.top + region.bottom) / 2,
      scale,
    );
    return (
      reached !== undefined &&
      reached.left <= region.left &&
      reached.right >= region.right &&
      reached.top >= region.top &&
      reached.bottom <= region.bottom
    );
  }

  async function capture(params: Record<string, unknown>): Promise<unknown> {
    const tabId = typeof params.tabId === 'string' ? params.tabId : undefined;
    // EasyEDA renders a PCB image on request, so it is current even in the background.
    if ((await waitForCanvasPaint()) || (await canvasKind(tabId)) === 'pcb') {
      return finish(await readImage(tabId), 'capture.png');
    }
    const { image } = await readBackgroundImage(tabId);
    return finish(image, 'capture.png', 'background');
  }

  async function captureRegion(params: Record<string, unknown>): Promise<unknown> {
    const region = normalizeCanvasRegion(params as unknown as CanvasRegion);
    const tabId = params.tabId;
    const kind = await canvasKind(tabId);
    if (kind === 'pcb' && (await zoomPcbToRegion(region, tabId))) {
      await waitForCanvasPaint();
      return finish(await readImage(tabId), 'capture-region.png');
    }

    const before =
      kind === 'pcb' || (await waitForCanvasPaint())
        ? undefined
        : { image: await readImage(tabId) };
    const zoomed = await callFirst(
      ['DMT_EditorControl.zoomToRegion'],
      region.left,
      region.right,
      region.top,
      region.bottom,
      tabId,
    );
    if (zoomed === false) {
      throw createBridgeError(
        'EASYEDA_API_ERROR',
        'EasyEDA could not zoom to the requested capture region.',
        'Verify that the target tab is open and the region uses document/canvas coordinates.',
      );
    }
    const painted = await waitForCanvasPaint();
    if (kind === 'pcb') return finish(await readImage(tabId), 'capture-region.png', 'region');
    if (painted) return finish(await readImage(tabId), 'capture-region.png');
    const { image, confirmed } = await readBackgroundImage(tabId, before);
    return finish(image, 'capture-region.png', confirmed ? undefined : 'background');
  }

  async function locate(params: Record<string, unknown>): Promise<unknown> {
    const { x, y, scaleRatio = DEFAULT_SCALE_RATIO, tabId } = params;
    // A missing value turns the EasyEDA schematic viewport into NaN until the page is reopened.
    if (![x, y, scaleRatio].every(Number.isFinite)) {
      throw createBridgeError(
        'INVALID_PARAMS',
        'Locating a point needs finite x and y coordinates.',
        'Provide both x and y in document coordinates. scaleRatio defaults to 100 (100%).',
      );
    }
    return callFirst(['DMT_EditorControl.zoomTo'], x, y, scaleRatio, tabId);
  }

  return { capture, captureRegion, locate };
}
