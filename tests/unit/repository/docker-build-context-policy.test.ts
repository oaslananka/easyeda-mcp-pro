import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8').replace(/\r\n/g, '\n');

function activeDockerignorePatterns(): string[] {
  return read('.dockerignore')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

describe('Docker build-context policy', () => {
  it('uses a default-deny allowlist with explicit local-state exclusions', () => {
    const patterns = activeDockerignorePatterns();

    expect(patterns[0]).toBe('**');
    for (const required of [
      '!Dockerfile',
      '!.dockerignore',
      '!package.json',
      '!pnpm-lock.yaml',
      '!pnpm-workspace.yaml',
      '!tsconfig.json',
      '!tsconfig.build.json',
      '!config/runtime-policy.json',
      'config/container-pnpm/**',
      '!config/container-pnpm/package.json',
      '!config/container-pnpm/package-lock.json',
      'config/**',
      '!scripts/check-runtime.mjs',
      '!scripts/clean.mjs',
      '!scripts/sync-versions.mjs',
      '!scripts/extension-metadata-policy.mjs',
      '!scripts/build-mcp-apps.mjs',
      '!scripts/build-private-ground-worker.mjs',
      '!scripts/private-ground/',
      'scripts/private-ground/**',
      '!scripts/private-ground/archive-evidence.py',
      '!scripts/private-ground/launcher.py',
      '!scripts/private-ground/native-rpc.txt',
      '!scripts/private-ground/proxy.py',
      '!scripts/private-ground/worker.mjs',
      '!scripts/private-ground/interactive.mjs',
      '!scripts/private-ground/host.mjs',
      '!scripts/private-ground/host-session.mjs',
      '!scripts/private-ground/worker.py',
      'scripts/**',
      '!src/**',
      'easyeda-bridge-extension/**',
      '!easyeda-bridge-extension/package.json',
      '!easyeda-bridge-extension/tsconfig.json',
      '!easyeda-bridge-extension/extension.json',
      '!easyeda-bridge-extension/README.md',
      '!easyeda-bridge-extension/CHANGELOG.md',
      '!easyeda-bridge-extension/images/**',
      '!easyeda-bridge-extension/src/**',
      '!easyeda-bridge-extension/scripts/build.mjs',
      '!easyeda-bridge-extension/scripts/package.mjs',
      '!easyeda-bridge-extension/scripts/archive.mjs',
      '!easyeda-bridge-extension/scripts/checksums.mjs',
      '!easyeda-bridge-extension/scripts/reproducible-time.mjs',
      '!easyeda-bridge-extension/scripts/release-changelog.mjs',
      '!easyeda-bridge-extension/scripts/marketplace-phone-content.mjs',
      '!CHANGELOG.md',
      'easyeda-bridge-extension/scripts/**',
      '**/.git',
      '**/.git/**',
      '**/node_modules',
      '**/node_modules/**',
      '**/.pnpm-store',
      '**/.pnpm-store/**',
      '**/coverage',
      '**/coverage/**',
      '**/reports',
      '**/reports/**',
      '**/.easyeda-mcp-pro',
      '**/.easyeda-mcp-pro/**',
      '**/dist',
      '**/dist/**',
      '**/*.log',
      '**/*.tmp',
      '**/*.temp',
      '**/*.tgz',
      '**/*.tar',
      '**/*.tar.gz',
      '**/*.zip',
      '**/*.eext',
      '**/.env',
      '**/.env.*',
      '!.env.example',
    ]) {
      expect(patterns, `missing Docker context policy pattern: ${required}`).toContain(required);
    }

    expect(patterns).not.toContain('!scripts/**');
    expect(patterns).not.toContain('!scripts/private-ground/**');
    expect(patterns).not.toContain('!easyeda-bridge-extension/**');
    expect(patterns.at(-1)).toBe('!.env.example');
  });

  it('prepares the hosted Cloud data volume for the non-root runtime and in-container health checks', () => {
    const dockerfile = read('Dockerfile');
    expect(dockerfile).toContain('mkdir -p /app/data');
    expect(dockerfile).toContain('chown node:node /app /app/data');
    expect(dockerfile).toContain('chmod 0700 /app/data');
    expect(dockerfile).toContain('command -v wget >/dev/null');
    expect(dockerfile.indexOf('chown node:node /app /app/data')).toBeLessThan(
      dockerfile.indexOf('USER node'),
    );
  });

  it('copies runtime artifacts only from the builder stage', () => {
    const dockerfile = read('Dockerfile');
    const localCopyLines = dockerfile
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('COPY ') && !line.includes('--from='));

    expect(dockerfile).not.toMatch(/^\s*(?:COPY|ADD)\s+(?:--\S+\s+)*\.\s+/m);
    expect(localCopyLines.join('\n')).not.toMatch(
      /(?:^|\s)(?:dist|node_modules|coverage|reports|\.easyeda-mcp-pro)(?:\/|\s|$)|\.(?:eext|zip|tgz)(?:\s|$)/,
    );
    expect(dockerfile).toContain(
      'RUN pnpm --filter easyeda-mcp-pro deploy --prod --frozen-lockfile /prod',
    );
    expect(dockerfile).toContain('COPY --from=builder --chown=node:node /prod ./');
    expect(dockerfile).not.toContain(
      'COPY --from=builder --chown=node:node /app/node_modules ./node_modules',
    );
    expect(dockerfile).not.toContain('RUN CI=true pnpm install --prod --ignore-scripts');
  });
});
