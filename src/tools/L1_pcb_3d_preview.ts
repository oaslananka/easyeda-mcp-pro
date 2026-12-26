import { z } from 'zod';
import { PreviewBudgetError, renderNativeObjPreview } from '../pcb-3d-preview/index.js';
import type { ToolRegistry } from './registry.js';
import type { ToolContext, ToolDefinition } from './types.js';

const inputSchema = z.object({
  projectId: z.string().trim().min(1).max(256),
  pcbId: z.string().trim().min(1).max(256),
  view: z.enum(['isometric', 'underside']).default('isometric'),
});

const outputSchema = z.object({
  project_id: z.string(),
  pcb_id: z.string(),
  view: z.enum(['isometric', 'underside']),
  preview_generated: z.boolean(),
  source: z.literal('exported-obj-geometry'),
  native_capture: z.literal(false),
  model_coverage: z.literal('unverified'),
  component_models_included: z.boolean().optional(),
  warnings: z.array(z.string()),
  source_sha256: z.string().optional(),
  vertex_count: z.number().int().positive().optional(),
  triangle_count: z.number().int().positive().optional(),
  image_dimensions: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .optional(),
  image_base64: z.string().optional(),
  mime_type: z.literal('image/png').optional(),
  not_available: z.boolean().optional(),
  error_code: z.string().optional(),
  error: z.string().optional(),
});

type PreviewInput = z.output<typeof inputSchema>;

type PreviewProof = {
  projectId?: unknown;
  pcbId?: unknown;
  autoGenerateModels?: unknown;
  componentModels?: unknown;
};

async function renderPreview(
  context: ToolContext,
  { projectId, pcbId, view }: PreviewInput,
  componentModels: boolean,
) {
  const response = await context.bridge.call(
    'board.preview3d',
    { projectId, pcbId, ...(componentModels ? {} : { componentModels: false }) },
    { timeoutMs: 60_000 },
  );
  const proof = response as PreviewProof | undefined;
  if (
    proof?.projectId !== projectId ||
    proof.pcbId !== pcbId ||
    proof.autoGenerateModels !== false
  ) {
    throw new Error('Native export does not prove the requested PCB identity and export settings.');
  }
  return {
    ...renderNativeObjPreview(response, view),
    // Older extensions always export the component models and do not report it.
    componentModels: proof.componentModels !== false,
  };
}

function errorCode(error: unknown): unknown {
  return (error as { code?: unknown } | null | undefined)?.code;
}

function isTooLarge(error: unknown): boolean {
  return error instanceof PreviewBudgetError || errorCode(error) === 'PAYLOAD_TOO_LARGE';
}

async function renderWithinBudget(context: ToolContext, input: PreviewInput) {
  try {
    return await renderPreview(context, input, true);
  } catch (error) {
    // The extension already leaves the models out when the file is too large to send.
    if (!(error instanceof PreviewBudgetError)) throw error;
    return renderPreview(context, input, false);
  }
}

function previewError(error: unknown): { error_code?: string; error: string } {
  if (isTooLarge(error)) {
    return {
      error_code: 'PREVIEW_TOO_LARGE',
      error:
        'The exported 3D geometry is too large for a preview, even without component models. Use easyeda_export_3d instead.',
    };
  }
  if (errorCode(error) === 'DOCUMENT_NOT_FOCUSED') {
    return {
      error_code: 'DOCUMENT_NOT_FOCUSED',
      error: 'The requested PCB is not focused. Activate it in EasyEDA, then retry.',
    };
  }
  return {
    error:
      'PCB preview unavailable. Focus the requested PCB, use a current bridge and an export-capable EasyEDA version, and check the board outline. Larger or unsupported meshes require regular 3D export.',
  };
}

export const pcb3dPreviewTool: ToolDefinition<typeof inputSchema, typeof outputSchema> = {
  name: 'easyeda_pcb_3d_preview',
  title: 'Render a PCB 3D geometry preview',
  description:
    'Render the focused PCB native OBJ export as a PNG without design edits. Beta export API, tested on EasyEDA Pro 4.1.140. Not a native screenshot. Models may be missing, placeholders, or omitted on large boards; not clearance, dimension or manufacturing evidence. Requires export permission.',
  profile: 'pro',
  evidence: ['official-docs', 'runtime-probe'],
  risk: 'low',
  confirmWrite: false,
  sideEffect: 'artifact-write',
  group: 'export',
  version: '1.0.0',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema,
  outputSchema,
  imageContentOmitFields: ['image_base64'],
  imageContent: (output) =>
    output.preview_generated && output.image_base64
      ? [{ data: output.image_base64, mimeType: 'image/png' }]
      : [],
  handler: async (context, input) => {
    const { projectId, pcbId, view } = input;
    const base = {
      project_id: projectId,
      pcb_id: pcbId,
      view,
      source: 'exported-obj-geometry' as const,
      native_capture: false as const,
      model_coverage: 'unverified' as const,
      warnings: [
        'Exported geometry may omit real models or include placeholders even with automatic model generation disabled.',
        'Image is a visual aid, not verified component dimensions, mechanical clearance, or manufacturing approval.',
        'Camera orientation is relative to the exported mesh, not the EasyEDA editor view state.',
      ],
    };
    try {
      const result = await renderWithinBudget(context, input);
      return {
        ...base,
        warnings: result.componentModels
          ? base.warnings
          : [
              'Component models are left out because the full geometry is too large to preview. The image shows the board, silkscreen and copper wires.',
              ...base.warnings,
            ],
        preview_generated: true,
        component_models_included: result.componentModels,
        source_sha256: result.sourceSha256,
        vertex_count: result.vertexCount,
        triangle_count: result.triangleCount,
        image_dimensions: { width: result.width, height: result.height },
        image_base64: result.png.toString('base64'),
        mime_type: 'image/png',
      };
    } catch (error) {
      return {
        ...base,
        preview_generated: false,
        not_available: true,
        ...previewError(error),
      };
    }
  },
};

export function registerPcb3dPreviewTool(registry: ToolRegistry): void {
  registry.register(pcb3dPreviewTool);
}
