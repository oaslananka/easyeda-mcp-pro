import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
const checker = resolve(repoRoot, 'scripts/check-runtime-pins.mjs');
const temporaryRoots: string[] = [];

async function write(path: string, content: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, 'utf8');
}

async function writeJson(path: string, value: unknown) {
  await write(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function createCanonicalFixture() {
  const root = await mkdtemp(join(tmpdir(), 'runtime-pin-parity-'));
  temporaryRoots.push(root);
  const nodeVersion = '24.23.0';
  const pnpmVersion = '11.29.0';
  const nodeImage =
    'node:24.23.0-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c';

  await writeJson(join(root, 'config/runtime-policy.json'), {
    schemaVersion: 2,
    node: {
      supportedMajor: 24,
      pinnedVersion: nodeVersion,
    },
    pnpm: {
      pinnedVersion: pnpmVersion,
    },
    docker: {
      nodeAlpineImage: nodeImage,
    },
  });
  await write(join(root, '.node-version'), `${nodeVersion}\n`);
  await write(join(root, '.nvmrc'), `${nodeVersion}\n`);
  await write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - easyeda-bridge-extension\n');
  await writeJson(join(root, 'package.json'), {
    packageManager: `pnpm@${pnpmVersion}`,
    engines: {
      node: '>=24 <25',
      pnpm: pnpmVersion,
    },
    scripts: {
      verify: 'pnpm test',
    },
  });
  await write(
    join(root, 'src/runtime/policy.ts'),
    `export const SUPPORTED_NODE_MAJOR = 24;\n` +
      `export const PINNED_NODE_VERSION = '${nodeVersion}';\n` +
      `export const PINNED_PNPM_VERSION = '${pnpmVersion}';\n`,
  );
  await write(
    join(root, 'Dockerfile'),
    `# node:${nodeVersion}-alpine\n` +
      `FROM ${nodeImage} AS builder\n` +
      `RUN corepack enable && corepack prepare pnpm@${pnpmVersion} --activate\n` +
      `# node:${nodeVersion}-alpine\n` +
      `FROM ${nodeImage} AS runner\n`,
  );
  await write(
    join(root, '.github/workflows/ci.yml'),
    `steps:\n` +
      `  - uses: pnpm/setup@731dfb6463bbd11c11fd0ee11fe00ed0e36d48a1\n` +
      `    with:\n` +
      `      version: '${pnpmVersion}'\n` +
      `      install: false\n` +
      `      node-version-file: false\n` +
      `  - uses: actions/setup-node@0123456789012345678901234567890123456789\n` +
      `    with:\n` +
      `      node-version: '${nodeVersion}'\n`,
  );

  const documentationFiles = [
    'README.md',
    'CONTRIBUTING.md',
    'docs/INSTALLATION.md',
    'docs/guide/getting-started.md',
    'docs/guide/troubleshooting.md',
    'docs/TROUBLESHOOTING.md',
    'docs/COMPATIBILITY.md',
  ];
  for (const relativePath of documentationFiles) {
    const upgrade =
      relativePath === 'CONTRIBUTING.md'
        ? '\n### Atomic runtime upgrades\n\nRun `node scripts/check-runtime-pins.mjs` in one pull request.\n'
        : '';
    await write(
      join(root, relativePath),
      `Node.js ${nodeVersion}; pnpm ${pnpmVersion}; pnpm@${pnpmVersion}.${upgrade}\n`,
    );
  }

  return root;
}

function runChecker(root: string) {
  return spawnSync(process.execPath, [checker, '--root', root], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

const containerLockPath = 'config/container-pnpm/package-lock.json';

function lockedPnpm(version: string) {
  return {
    version,
    resolved: `https://registry.npmjs.org/pnpm/-/pnpm-${version}.tgz`,
    integrity: `sha512-${'A'.repeat(86)}==`,
  };
}

/** The canonical fixture moved to Node.js 26, whose image installs pnpm from a lockfile. */
async function createNode26Fixture() {
  const root = await createCanonicalFixture();
  for (const path of [
    '.node-version',
    '.nvmrc',
    'config/runtime-policy.json',
    'package.json',
    'src/runtime/policy.ts',
    'Dockerfile',
    '.github/workflows/ci.yml',
    'README.md',
    'CONTRIBUTING.md',
    'docs/INSTALLATION.md',
    'docs/guide/getting-started.md',
    'docs/guide/troubleshooting.md',
    'docs/TROUBLESHOOTING.md',
    'docs/COMPATIBILITY.md',
  ]) {
    const text = await readFile(join(root, path), 'utf8');
    await write(
      join(root, path),
      text
        .replaceAll('24.23.0', '26.0.0')
        .replace('"supportedMajor": 24', '"supportedMajor": 26')
        .replace('>=24 <25', '>=26 <27')
        .replace('SUPPORTED_NODE_MAJOR = 24', 'SUPPORTED_NODE_MAJOR = 26')
        .replace(/RUN corepack .*/, 'RUN npm ci --prefix /opt/pnpm --no-audit --no-fund'),
    );
  }
  await writeJson(join(root, 'config/container-pnpm/package.json'), {
    dependencies: { pnpm: '11.29.0' },
  });
  await writeJson(join(root, containerLockPath), {
    packages: {
      '': { dependencies: { pnpm: '11.29.0' } },
      'node_modules/pnpm': lockedPnpm('11.29.0'),
      'node_modules/@pnpm/exe.linux-x64-musl': lockedPnpm('11.29.0'),
    },
  });
  return root;
}

describe('runtime pin parity', () => {
  it('accepts one canonical Node.js and pnpm version across every runtime surface', async () => {
    const root = await createCanonicalFixture();

    const result = runChecker(root);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(
      'Runtime pin parity check passed: Node.js 24.23.0; pnpm 11.29.0.',
    );
  });

  it('accepts the checked-out repository runtime surfaces', () => {
    const result = runChecker(repoRoot);

    expect(result.status, result.stderr).toBe(0);
  });

  it.each(['engine-strict=true', 'min-release-age=7', 'manage-package-manager-versions=false'])(
    'rejects pnpm 11 project config left in .npmrc: %s',
    async (legacySetting) => {
      const root = await createCanonicalFixture();
      await write(join(root, '.npmrc'), `${legacySetting}\n`);

      const result = runChecker(root);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('must not contain obsolete config');
      expect(result.stderr).toContain(legacySetting.split('=')[0]);
    },
  );

  it('rejects package-manager metadata drift', async () => {
    const root = await createCanonicalFixture();
    const packagePath = join(root, 'package.json');
    const packageJson = JSON.parse(await readFile(packagePath, 'utf8')) as Record<string, unknown>;
    packageJson.packageManager = 'pnpm@11.14.0';
    await writeJson(packagePath, packageJson);

    const result = runChecker(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('package.json packageManager');
  });

  it('rejects a pnpm setup action without the canonical version', async () => {
    const root = await createCanonicalFixture();
    const workflowPath = join(root, '.github/workflows/ci.yml');
    const workflow = await readFile(workflowPath, 'utf8');
    await writeFile(workflowPath, workflow.replace("      version: '11.29.0'\n", ''), 'utf8');

    const result = runChecker(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('every pnpm/setup step must pin version 11.29.0');
  });

  it.each([
    ['tagless digest', 'node@sha256:'],
    ['latest tag', 'node:latest@sha256:'],
    ['wrong patch', 'node:24.18.1-alpine@sha256:'],
    ['non-Alpine tag', 'node:24.23.0@sha256:'],
  ])('rejects a %s even when Dockerfile and policy agree', async (_label, replacement) => {
    const root = await createCanonicalFixture();
    const policyPath = join(root, 'config/runtime-policy.json');
    const dockerPath = join(root, 'Dockerfile');
    for (const path of [policyPath, dockerPath]) {
      const text = await readFile(path, 'utf8');
      await writeFile(path, text.replaceAll('node:24.23.0-alpine@sha256:', replacement), 'utf8');
    }
    const result = runChecker(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('docker.nodeAlpineImage');
  });

  it('rejects a tag without an immutable digest', async () => {
    const root = await createCanonicalFixture();
    const policyPath = join(root, 'config/runtime-policy.json');
    const policy = JSON.parse(await readFile(policyPath, 'utf8'));
    policy.docker.nodeAlpineImage = 'node:24.23.0-alpine';
    await writeJson(policyPath, policy);
    const result = runChecker(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('docker.nodeAlpineImage');
  });

  it('rejects a runner digest different from the builder and policy', async () => {
    const root = await createCanonicalFixture();
    const dockerPath = join(root, 'Dockerfile');
    const text = await readFile(dockerPath, 'utf8');
    await writeFile(
      dockerPath,
      text.replace(/sha256:[0-9a-f]{64} AS runner/, 'sha256:' + 'a'.repeat(64) + ' AS runner'),
      'utf8',
    );
    const result = runChecker(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Dockerfile Node image digest');
  });

  it('accepts a container pnpm lockfile that pins every package by hash', async () => {
    const result = runChecker(await createNode26Fixture());

    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ['another version', { version: '11.28.0' }],
    ['a missing hash', { integrity: undefined }],
    ['a weak hash', { integrity: 'sha1-W1TNgTkvUuJLT2hjvkzLCgu/9pc=' }],
    ['another registry', { resolved: 'https://registry.example.com/pnpm.tgz' }],
  ])('rejects a container pnpm platform binary with %s', async (_label, change) => {
    const root = await createNode26Fixture();
    const lock = JSON.parse(await readFile(join(root, containerLockPath), 'utf8'));
    Object.assign(lock.packages['node_modules/@pnpm/exe.linux-x64-musl'], change);
    await writeJson(join(root, containerLockPath), lock);

    const result = runChecker(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      `${containerLockPath}: node_modules/@pnpm/exe.linux-x64-musl must be version 11.29.0`,
    );
  });

  it('rejects a container pnpm lockfile without pnpm or for another request', async () => {
    const root = await createNode26Fixture();
    await writeJson(join(root, containerLockPath), {
      packages: { '': { dependencies: { pnpm: '11.28.0' } } },
    });

    const result = runChecker(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${containerLockPath} pnpm dependency`);
    expect(result.stderr).toContain(`${containerLockPath}: expected a locked pnpm package.`);
  });

  it('rejects a missing container pnpm lockfile and a direct install', async () => {
    const root = await createNode26Fixture();
    await rm(join(root, containerLockPath));
    const dockerPath = join(root, 'Dockerfile');
    const dockerfile = await readFile(dockerPath, 'utf8');
    await write(
      dockerPath,
      dockerfile.replace(/RUN npm ci .*/, 'RUN npm install --global pnpm@11.29.0'),
    );

    const result = runChecker(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${containerLockPath}: required runtime pin surface`);
    expect(result.stderr).toContain('Dockerfile: expected to contain "RUN npm ci');
  });

  it('rejects Node, Docker, and documentation drift with file-specific diagnostics', async () => {
    const root = await createCanonicalFixture();
    await writeFile(join(root, '.nvmrc'), '24.18.1\n', 'utf8');
    const dockerPath = join(root, 'Dockerfile');
    const dockerfile = await readFile(dockerPath, 'utf8');
    await writeFile(
      dockerPath,
      dockerfile.replace('node:24.23.0-alpine', 'node:24.18.1-alpine'),
      'utf8',
    );
    await writeFile(join(root, 'README.md'), 'runtime documentation without exact pins\n', 'utf8');

    const result = runChecker(root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.nvmrc');
    expect(result.stderr).toContain('Dockerfile Node version comments');
    expect(result.stderr).toContain('README.md');
  });
});
