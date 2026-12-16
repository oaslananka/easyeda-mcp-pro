import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import type { ToolContext } from './types.js';

const INLINE_MAX_BYTES = 1024 * 1024;

export const artifactDeliveryShape = {
  delivery: z.enum(['file', 'inline']).optional(),
  file_name: z.string().optional(),
  content_base64: z.string().optional(),
  sha256: z.string().optional(),
};

type ArtifactDelivery =
  | { ok: false; error: string }
  | {
      ok: true;
      filePath?: string;
      byteLength: number;
      delivery: 'file' | 'inline';
      file_name: string;
      content_base64?: string;
      sha256: string;
    };

export function hostedArtifactPathError(context: ToolContext, requestedPath?: string) {
  return context.config.MCP_BRIDGE_BACKEND === 'remote_relay' && requestedPath !== undefined
    ? 'Cloud cannot write to a client or server file path. Omit filePath for inline delivery.'
    : undefined;
}

function containedRelative(root: string, target: string): string | undefined {
  const relative = path.relative(root, target);
  return !relative ||
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
    ? undefined
    : relative;
}

/** The configured root belongs to the local operator, not to the MCP caller. */
function canonicalArtifactRoot(root: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured ARTIFACT_DIR, not an MCP input.
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  return canonicalDirectory(root);
}

function canonicalDirectory(directory: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only the configured root or an already lexically confined descendant reaches this check.
  const stat = fs.lstatSync(directory);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error('Artifact parent must be a real directory, not a symbolic link.');
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Resolve the inspected directory to verify its actual filesystem boundary.
  return fs.realpathSync(directory);
}

/**
 * Create only contained directories. Reject links and verify each canonical
 * child against its already verified parent. The local workspace must remain
 * under the operator's control; portable Node APIs cannot lock every ancestor
 * against concurrent modifications by another process running as that user.
 */
function ensureContainedParent(root: string, target: string): string {
  const relative = containedRelative(root, target);
  if (!relative) throw new Error('File path must be inside the artifact directory.');
  let parent = canonicalArtifactRoot(root);
  for (const component of relative.split(path.sep).slice(0, -1)) {
    const child = path.join(parent, component);
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- One path component from the confined relative path, under its verified canonical parent.
      fs.mkdirSync(child, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const canonical = canonicalDirectory(child);
    if (path.relative(parent, canonical) !== component) {
      throw new Error('Artifact parent resolves outside its expected directory.');
    }
    parent = canonical;
  }
  return path.join(parent, path.basename(relative));
}

function writeNewArtifact(root: string, target: string, bytes: Buffer): void {
  const destination = ensureContainedParent(root, target);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Canonically confined parent verified above; exclusive creation and no-follow protect existing files and final-component links.
  const fd = fs.openSync(
    destination,
    fs.constants.O_WRONLY |
      fs.constants.O_CREAT |
      fs.constants.O_EXCL |
      (Object.hasOwn(fs.constants, 'O_NOFOLLOW') ? fs.constants.O_NOFOLLOW : 0),
    0o600,
  );
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Numeric descriptor of the exclusively created, confined file; no pathname is resolved by this write.
    fs.writeFileSync(fd, bytes);
  } finally {
    fs.closeSync(fd);
  }
}

/** Cloud never writes shared server artifacts. Local writes are exclusive, not overwrites. */
export function deliverArtifact(
  context: ToolContext,
  bytes: Buffer,
  requestedPath: string | undefined,
  fileName: string,
): ArtifactDelivery {
  if (bytes.byteLength === 0) return { ok: false, error: 'Bridge returned an empty artifact.' };
  const pathError = hostedArtifactPathError(context, requestedPath);
  if (pathError) return { ok: false, error: pathError };
  // Native names are untrusted and must not become directory paths.
  const safeName = fileName.split(/[\\/]/).pop() || 'export.bin';
  if (safeName === '.' || safeName === '..') return { ok: false, error: 'Invalid artifact name.' };
  const common = {
    byteLength: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  if (context.config.MCP_BRIDGE_BACKEND === 'remote_relay') {
    if (bytes.byteLength > INLINE_MAX_BYTES) {
      return {
        ok: false,
        error: 'Artifact exceeds the 1 MiB Cloud inline limit; use a local export.',
      };
    }
    return {
      ok: true,
      delivery: 'inline',
      file_name: safeName,
      content_base64: bytes.toString('base64'),
      ...common,
    };
  }

  const root = path.resolve(context.config.artifactDir);
  let target =
    requestedPath !== undefined ? path.resolve(requestedPath) : path.join(root, safeName);
  try {
    writeNewArtifact(root, target, bytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (requestedPath !== undefined) {
      return {
        ok: false,
        error: 'Artifact already exists. Choose a new filePath; existing data was not overwritten.',
      };
    }
    const parsed = path.parse(target);
    target = path.join(parsed.dir, `${parsed.name}-${randomUUID()}${parsed.ext}`);
    writeNewArtifact(root, target, bytes);
  }
  return {
    ok: true,
    delivery: 'file',
    filePath: target,
    file_name: path.basename(target),
    ...common,
  };
}

export function artifactDeliveryFields(result: Extract<ArtifactDelivery, { ok: true }>) {
  return {
    delivery: result.delivery,
    file_name: result.file_name,
    content_base64: result.content_base64,
    sha256: result.sha256,
    byte_length: result.byteLength,
  };
}
