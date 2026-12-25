import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { withoutSchemaDialect } from '../tools/wire-schema.js';

export const REVIEW_URI = 'ui://easyeda/read-only-project-review';
const VIEW_ASSET = fileURLToPath(new URL('../../dist/apps/project-review.html', import.meta.url));

interface ReviewAppOptions {
  hostedOAuthResource?: string;
  observeResult?: (extra: unknown, succeeded: boolean) => void;
}

export function registerReadonlyAppIfEnabled(
  server: McpServer,
  enabled: boolean,
  options: ReviewAppOptions = {},
): void {
  if (!enabled) return;
  const hostedOrigin = options.hostedOAuthResource
    ? new URL(options.hostedOAuthResource).origin
    : undefined;
  const resourceUi = {
    prefersBorder: true,
    ...(hostedOrigin?.startsWith('https://') ? { domain: hostedOrigin } : {}),
    csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
  };

  // Intentionally no bridge access. The view must use the preexisting ToolRegistry
  // registered read-only tools, which enforce OAuth, scope and Remote Relay policy.
  registerAppTool(
    server,
    'easyeda_readonly_project_review_app',
    {
      title: 'Read-only PCB/BOM/ERC review panel',
      description:
        'Open a sandboxed, read-only EasyEDA project review UI; projectId is only echoed. Reports are fetched via existing approved tools.',
      inputSchema: withoutSchemaDialect(
        z.object({
          projectId: z
            .string()
            .min(1)
            .max(128)
            .refine((s) => s.trim() === s),
        }),
      ),
      outputSchema: withoutSchemaDialect(z.object({ projectId: z.string() })),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { resourceUri: REVIEW_URI },
        ...(hostedOrigin
          ? { securitySchemes: [{ type: 'oauth2', scopes: ['easyeda.read'] }] }
          : {}),
      },
    },
    async ({ projectId }, context) => {
      options.observeResult?.(context, true);
      return {
        content: [
          { type: 'text' as const, text: 'Read-only review panel ready for requested project.' },
        ],
        structuredContent: { projectId },
      };
    },
  );

  registerAppResource(
    server,
    REVIEW_URI,
    REVIEW_URI,
    { mimeType: RESOURCE_MIME_TYPE, _meta: { ui: resourceUi } },
    async () => ({
      contents: [
        {
          uri: REVIEW_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: await readFile(VIEW_ASSET, 'utf8'),
          _meta: { ui: resourceUi },
        },
      ],
    }),
  );
}
