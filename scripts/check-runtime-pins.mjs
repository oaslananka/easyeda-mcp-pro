#!/usr/bin/env node

import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRepoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const NODE_IMAGE_RE = /^node:\d+\.\d+\.\d+-alpine@sha256:[0-9a-f]{64}$/;
const DOCUMENTATION_FILES = [
  'README.md',
  'CONTRIBUTING.md',
  'docs/INSTALLATION.md',
  'docs/guide/getting-started.md',
  'docs/guide/troubleshooting.md',
  'docs/TROUBLESHOOTING.md',
  'docs/COMPATIBILITY.md',
];

function normalizeText(value) {
  return value.replace(/\r\n/g, '\n');
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function optionValue(argv, name) {
  const direct = argv.find((argument) => argument.startsWith(`${name}=`));
  if (direct) return direct.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}

async function readRequired(root, path, errors) {
  try {
    return normalizeText(await readFile(resolve(root, path), 'utf8'));
  } catch {
    errors.push(`${path}: required runtime pin surface is missing or unreadable.`);
    return '';
  }
}

async function readOptional(root, path, errors) {
  try {
    return normalizeText(await readFile(resolve(root, path), 'utf8'));
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
      return null;
    errors.push(`${path}: optional runtime pin surface is unreadable.`);
    return null;
  }
}

function expectEqual(errors, label, actual, expected) {
  if (actual !== expected) {
    errors.push(`${label}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(actual)}.`);
  }
}

function expectContains(errors, path, text, expected) {
  if (!text.includes(expected)) {
    errors.push(`${path}: expected to contain ${JSON.stringify(expected)}.`);
  }
}

function expectNotContains(errors, path, text, unexpected) {
  if (text.includes(unexpected)) {
    errors.push(`${path}: must not contain obsolete config ${JSON.stringify(unexpected)}.`);
  }
}

function countTrimmedLines(text, predicate) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(predicate).length;
}

async function listWorkflowFiles(root) {
  const workflowRoot = resolve(root, '.github/workflows');
  let entries;
  try {
    entries = await readdir(workflowRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && /\.ya?ml$/i.test(entry.name))
    .map((entry) => `.github/workflows/${entry.name}`)
    .sort();
}

function stepBlock(lines, usesIndex) {
  let stepIndex = usesIndex;
  while (stepIndex >= 0 && !/^(\s*)-\s/.test(lines[stepIndex])) stepIndex -= 1;
  if (stepIndex < 0) return lines.slice(usesIndex, usesIndex + 1);
  const indent = /^(\s*)-\s/.exec(lines[stepIndex])?.[1].length ?? 0;
  let endIndex = stepIndex + 1;
  while (endIndex < lines.length) {
    const nextStep = /^(\s*)-\s/.exec(lines[endIndex]);
    if (nextStep && nextStep[1].length <= indent) break;
    endIndex += 1;
  }
  return lines.slice(stepIndex, endIndex);
}

function inspectWorkflowNodePins(path, text, lines, expectedNodePin, historicalVerifier, errors) {
  let exactNodePins = 0;
  for (const line of lines) {
    const match = /^\s*node-version:\s*(.+?)\s*$/.exec(line);
    if (!match) continue;
    const value = unquote(match[1]);
    if (!historicalVerifier && value === '${{ matrix.node-version }}') continue;
    exactNodePins += 1;
    expectEqual(errors, `${path} node-version`, value, expectedNodePin);
  }

  if (/actions\/setup-node@/.test(text) && exactNodePins === 0) {
    errors.push(`${path}: setup-node must expose at least one exact pinned Node.js version.`);
  }
}

function inspectWorkflowPnpmPins(path, lines, expectedPnpmPin, errors) {
  for (let index = 0; index < lines.length; index += 1) {
    if (!/uses:\s*pnpm\/setup@/.test(lines[index])) continue;
    const block = stepBlock(lines, index).join('\n');
    const versionMatch = /^\s*version:\s*(.+?)\s*$/m.exec(block);
    if (!versionMatch) {
      errors.push(`${path}: every pnpm/setup step must pin version ${expectedPnpmPin}.`);
      continue;
    }
    expectEqual(errors, `${path} pnpm/setup version`, unquote(versionMatch[1]), expectedPnpmPin);
    if (!/^\s*install:\s*false\s*$/m.test(block)) {
      errors.push(
        `${path}: pnpm/setup must set install: false; installs stay in explicit workflow steps.`,
      );
    }
    if (!/^\s*node-version-file:\s*false\s*$/m.test(block)) {
      errors.push(
        `${path}: pnpm/setup must set node-version-file: false; actions/setup-node owns the runtime pin.`,
      );
    }
  }
}

function inspectWorkflow(path, text, policy, errors) {
  const lines = text.split('\n');
  const historicalVerifier = path === '.github/workflows/verify-published-release.yml';
  const releaseNodePin = '${{ steps.release_runtime.outputs.node_version }}';
  const releasePnpmPin = '${{ steps.release_runtime.outputs.pnpm_version }}';
  if (historicalVerifier) {
    for (const required of [
      'cp scripts/resolve-release-runtime.mjs "$RELEASE_VERIFIER_ROOT/scripts/"',
      'id: release_runtime',
      'test "$(git rev-parse HEAD)" = "$RELEASE_COMMIT_SHA"',
      'node "$RELEASE_VERIFIER_ROOT/scripts/resolve-release-runtime.mjs" "$GITHUB_WORKSPACE"',
    ]) {
      expectContains(errors, path, text, required);
    }
  }
  inspectWorkflowNodePins(
    path,
    text,
    lines,
    historicalVerifier ? releaseNodePin : policy.node.pinnedVersion,
    historicalVerifier,
    errors,
  );
  inspectWorkflowPnpmPins(
    path,
    lines,
    historicalVerifier ? releasePnpmPin : policy.pnpm.pinnedVersion,
    errors,
  );
}

function isPinnedNodeAlpineImage(policy) {
  const image = policy?.docker?.nodeAlpineImage;
  const version = policy?.node?.pinnedVersion;
  return (
    typeof image === 'string' &&
    NODE_IMAGE_RE.test(image) &&
    image.startsWith(`node:${version}-alpine@sha256:`)
  );
}

function validateCompatibilityMajor(policy, errors) {
  if (
    policy?.node?.compatibilityMajor !== undefined &&
    (!Number.isInteger(policy.node.compatibilityMajor) ||
      policy.node.compatibilityMajor < 1 ||
      policy.node.compatibilityMajor >= policy.node.supportedMajor)
  ) {
    errors.push(
      'config/runtime-policy.json node.compatibilityMajor must be an older positive major.',
    );
  }
}

function validatePolicy(policy, errors) {
  if (policy?.schemaVersion !== 2) {
    errors.push('config/runtime-policy.json schemaVersion: expected 2.');
  }
  if (!Number.isInteger(policy?.node?.supportedMajor) || policy.node.supportedMajor < 1) {
    errors.push('config/runtime-policy.json node.supportedMajor must be a positive integer.');
  }
  validateCompatibilityMajor(policy, errors);
  if (!SEMVER_RE.test(policy?.node?.pinnedVersion ?? '')) {
    errors.push('config/runtime-policy.json node.pinnedVersion must be an exact semver version.');
  }
  if (!SEMVER_RE.test(policy?.pnpm?.pinnedVersion ?? '')) {
    errors.push('config/runtime-policy.json pnpm.pinnedVersion must be an exact semver version.');
  }
  if (!isPinnedNodeAlpineImage(policy)) {
    errors.push(
      'config/runtime-policy.json docker.nodeAlpineImage must be an official Node Alpine image with the exact pinned Node tag and SHA-256 digest.',
    );
  }
  const nodeMajor = Number(String(policy?.node?.pinnedVersion ?? '').split('.')[0]);
  if (Number.isInteger(policy?.node?.supportedMajor) && nodeMajor !== policy.node.supportedMajor) {
    errors.push(
      'config/runtime-policy.json node.pinnedVersion major must match node.supportedMajor.',
    );
  }
}

function inspectCompatibilitySource(policy, runtimeSource, errors) {
  if (policy.node.compatibilityMajor !== undefined) {
    expectContains(
      errors,
      'src/runtime/policy.ts',
      runtimeSource,
      `COMPATIBILITY_NODE_MAJOR = ${policy.node.compatibilityMajor}`,
    );
  }
}

function isHashPinnedPnpmPackage(entry, pnpmVersion) {
  return (
    entry?.version === pnpmVersion &&
    String(entry.resolved).startsWith('https://registry.npmjs.org/') &&
    /^sha512-[A-Za-z0-9+/]{86}==$/.test(String(entry.integrity))
  );
}

function inspectContainerPnpmLock(lock, pnpmVersion, errors) {
  const label = 'config/container-pnpm/package-lock.json';
  const { '': root, ...packages } = lock.packages ?? {};
  expectEqual(errors, `${label} pnpm dependency`, root?.dependencies?.pnpm, pnpmVersion);
  if (!packages['node_modules/pnpm']) errors.push(`${label}: expected a locked pnpm package.`);
  for (const [path, entry] of Object.entries(packages)) {
    if (!isHashPinnedPnpmPackage(entry, pnpmVersion)) {
      errors.push(
        `${label}: ${path} must be version ${pnpmVersion} from the npm registry with a SHA-512 integrity.`,
      );
    }
  }
}

async function inspectDockerPnpmInstall(root, policy, dockerfile, pnpmVersion, errors) {
  if (policy.node.supportedMajor < 25) {
    expectContains(
      errors,
      'Dockerfile',
      dockerfile,
      `corepack prepare pnpm@${pnpmVersion} --activate`,
    );
    return;
  }
  expectContains(errors, 'Dockerfile', dockerfile, 'RUN npm ci --prefix /opt/pnpm ');
  const directory = 'config/container-pnpm';
  const manifest = await readRequired(root, `${directory}/package.json`, errors);
  const lock = await readRequired(root, `${directory}/package-lock.json`, errors);
  if (!manifest || !lock) return;
  expectEqual(
    errors,
    `${directory}/package.json pnpm dependency`,
    JSON.parse(manifest).dependencies?.pnpm,
    pnpmVersion,
  );
  inspectContainerPnpmLock(JSON.parse(lock), pnpmVersion, errors);
}

export async function inspectRuntimePinParity(root = defaultRepoRoot) {
  const errors = [];
  const policyText = await readRequired(root, 'config/runtime-policy.json', errors);
  let policy;
  try {
    policy = JSON.parse(policyText);
  } catch {
    errors.push('config/runtime-policy.json: expected valid JSON.');
    return { ok: false, errors, policy: null };
  }
  validatePolicy(policy, errors);
  if (errors.length > 0) return { ok: false, errors, policy };

  const nodeVersion = policy.node.pinnedVersion;
  const pnpmVersion = policy.pnpm.pinnedVersion;
  const nodeEngine = [policy.node.compatibilityMajor, policy.node.supportedMajor]
    .filter(Number.isInteger)
    .map((major) => `>=${major} <${major + 1}`)
    .join(' || ');

  expectEqual(
    errors,
    '.node-version',
    (await readRequired(root, '.node-version', errors)).trim(),
    nodeVersion,
  );
  expectEqual(errors, '.nvmrc', (await readRequired(root, '.nvmrc', errors)).trim(), nodeVersion);

  const workspace = await readRequired(root, 'pnpm-workspace.yaml', errors);
  expectNotContains(errors, 'pnpm-workspace.yaml', workspace, 'engineStrict: true');

  const npmrc = await readOptional(root, '.npmrc', errors);
  if (npmrc !== null) {
    for (const obsolete of [
      'engine-strict',
      'min-release-age',
      'manage-package-manager-versions',
    ]) {
      expectNotContains(errors, '.npmrc', npmrc, obsolete);
    }
  }

  const packageText = await readRequired(root, 'package.json', errors);
  let packageJson = {};
  try {
    packageJson = JSON.parse(packageText);
  } catch {
    errors.push('package.json: expected valid JSON.');
  }
  expectEqual(
    errors,
    'package.json packageManager',
    packageJson.packageManager,
    `pnpm@${pnpmVersion}`,
  );
  expectEqual(errors, 'package.json engines.node', packageJson.engines?.node, nodeEngine);
  expectEqual(errors, 'package.json engines.pnpm', packageJson.engines?.pnpm, pnpmVersion);
  const runtimeSource = await readRequired(root, 'src/runtime/policy.ts', errors);
  expectContains(
    errors,
    'src/runtime/policy.ts',
    runtimeSource,
    `SUPPORTED_NODE_MAJOR = ${policy.node.supportedMajor}`,
  );
  expectContains(
    errors,
    'src/runtime/policy.ts',
    runtimeSource,
    `PINNED_NODE_VERSION = '${nodeVersion}'`,
  );
  expectContains(
    errors,
    'src/runtime/policy.ts',
    runtimeSource,
    `PINNED_PNPM_VERSION = '${pnpmVersion}'`,
  );

  inspectCompatibilitySource(policy, runtimeSource, errors);

  const dockerfile = await readRequired(root, 'Dockerfile', errors);
  const nodeVersionComment = `# node:${nodeVersion}-alpine`;
  const nodeImagePrefix = `FROM ${policy.docker.nodeAlpineImage}`;
  expectEqual(
    errors,
    'Dockerfile Node version comments',
    countTrimmedLines(dockerfile, (line) => line === nodeVersionComment),
    2,
  );
  expectEqual(
    errors,
    'Dockerfile Node image digest',
    countTrimmedLines(
      dockerfile,
      (line) => line === nodeImagePrefix || line.startsWith(`${nodeImagePrefix} AS `),
    ),
    2,
  );
  await inspectDockerPnpmInstall(root, policy, dockerfile, pnpmVersion, errors);

  const workflows = await listWorkflowFiles(root);
  if (workflows.length === 0) {
    errors.push('.github/workflows: expected at least one workflow file.');
  }
  for (const path of workflows) {
    inspectWorkflow(path, await readRequired(root, path, errors), policy, errors);
  }

  for (const path of DOCUMENTATION_FILES) {
    const text = await readRequired(root, path, errors);
    expectContains(errors, path, text, nodeVersion);
    expectContains(errors, path, text, pnpmVersion);
  }
  const contributing = await readRequired(root, 'CONTRIBUTING.md', errors);
  expectContains(errors, 'CONTRIBUTING.md', contributing, '### Atomic runtime upgrades');
  expectContains(errors, 'CONTRIBUTING.md', contributing, 'node scripts/check-runtime-pins.mjs');

  return { ok: errors.length === 0, errors, policy };
}

async function main(argv = process.argv.slice(2)) {
  const root = resolve(optionValue(argv, '--root') ?? defaultRepoRoot);
  const result = await inspectRuntimePinParity(root);
  if (!result.ok) {
    console.error('Runtime pin parity check failed:');
    for (const error of result.errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `Runtime pin parity check passed: Node.js ${result.policy.node.pinnedVersion}; pnpm ${result.policy.pnpm.pinnedVersion}.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

export { DOCUMENTATION_FILES };
