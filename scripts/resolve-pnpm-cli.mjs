import { existsSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

/**
 * Resolve the pnpm CLI used by the current invocation. Portable Node installs
 * do not necessarily ship Corepack alongside node.exe.
 */
export function resolvePnpmCli({
  nodeExecutable = process.execPath,
  pnpmExecPath = process.env.npm_execpath,
  platform = process.platform,
  pnpmHome = process.env.PNPM_HOME,
  realpath = realpathSync,
  exists = existsSync,
} = {}) {
  if (
    typeof pnpmExecPath === 'string' &&
    /(?:^|[/\\])(?:pnpm\.(?:mjs|cjs)|pnpm\.js)$/i.test(pnpmExecPath) &&
    exists(pnpmExecPath)
  ) {
    return pnpmExecPath;
  }

  const detected = resolveDistributionCli({ pnpmHome, platform, pnpmExecPath, exists, realpath });
  if (detected) return detected;

  const installed = resolveGlobalCli({ nodeExecutable, platform, exists });
  if (installed) return installed;

  throw new Error(
    'Cannot find the pnpm CLI for package preparation. Run this command through the repository-pinned pnpm installation.',
  );
}

// pnpm/setup installs a standalone executable. npm on Unix can expose a symlink instead.
function resolveDistributionCli({ pnpmHome, platform, pnpmExecPath, exists, realpath }) {
  if (typeof pnpmHome === 'string' && isAbsolute(pnpmHome)) {
    const standalone = join(pnpmHome, platform === 'win32' ? 'pnpm.exe' : 'pnpm');
    if (exists(standalone)) return standalone;
  }
  if (typeof pnpmExecPath === 'string' && exists(pnpmExecPath)) {
    const entry = realpath(pnpmExecPath);
    // pnpm 12's npm distribution reports its platform-specific native binary.
    if (isNativeNpmCli(entry)) return entry;
    if (/(?:^|[/\\])pnpm\.(?:mjs|cjs|js)$/i.test(entry)) return entry;
  }
  return undefined;
}

function isNativeNpmCli(entry) {
  const parts = entry.replaceAll('\\', '/').split('/');
  return (
    ['pnpm', 'pnpm.exe'].includes(parts.at(-1)) &&
    /^exe\.[a-z0-9-]+$/.test(parts.at(-2) ?? '') &&
    parts.at(-3) === '@pnpm' &&
    parts.at(-4) === 'node_modules'
  );
}

function resolveGlobalCli({ nodeExecutable, platform, exists }) {
  const bin = dirname(nodeExecutable);
  const nodeModules =
    platform === 'win32' ? join(bin, 'node_modules') : join(dirname(bin), 'lib', 'node_modules');
  for (const entry of ['pnpm.mjs', 'pnpm.cjs']) {
    const globalCli = join(nodeModules, 'pnpm', 'bin', entry);
    if (exists(globalCli)) return globalCli;
  }
  const corepackCli = join(nodeModules, 'corepack', 'dist', 'pnpm.js');
  if (exists(corepackCli)) return corepackCli;
  return undefined;
}
