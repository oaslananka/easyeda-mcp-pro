import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Runs the real update.sh against stand-ins for sudo, docker, doppler and curl.
// Nothing here talks to a Docker daemon, a secret store or a network.
const operator = resolve('deploy/cloud/update.sh');
const guide = resolve('deploy/cloud/README.md');
const enabled =
  process.platform !== 'win32' &&
  spawnSync('python3', ['--version']).status === 0 &&
  spawnSync('flock', ['--version']).status === 0;

const repository = 'ghcr.io/oaslananka/easyeda-mcp-pro@sha256:';
const runningImage = repository + 'a'.repeat(64);
const candidateImage = repository + 'b'.repeat(64);
const origin = 'https://cloud.example.test';
const proxy = '172.18.0.1';
const secret = 'synthetic-secret-that-must-never-be-printed';

const fakeDocker = `#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

root = Path(os.environ["FAKE_ROOT"])
state = json.loads((root / "state.json").read_text())
args = sys.argv[1:]

def save():
    (root / "state.json").write_text(json.dumps(state))

def image_id(reference):
    return "sha256:id-" + reference[-64:]

def setting(env_file, name):
    if name in os.environ:
        return os.environ[name]
    for line in Path(env_file).read_text().splitlines():
        if line.startswith(name + "="):
            return line[len(name) + 1:]
    return ""

if args[0] == "ps":
    print("\\n".join(state["writers"]))
elif args[0] == "port":
    print("127.0.0.1:" + state.get("port", "13000"))
elif args[0] == "pull":
    reference = args[-1]
    if "@" not in reference:
        if "channel" not in state:
            sys.exit("manifest unknown")
        print("Digest: sha256:" + state["channel"])
elif args[:2] == ["image", "inspect"]:
    if "org.opencontainers.image.revision" in args[-1]:
        print(state.get("revisions", {}).get(args[2], ""))
    else:
        print(image_id(args[2]))
elif args[:2] == ["volume", "inspect"]:
    print(root / "volume")
elif args[0] == "inspect":
    template = args[args.index("--format") + 1]
    environment = [name + "=" + value for name, value in state["env"].items()]
    if template == "{{.Image}}":
        print(image_id(state["image"]))
    elif template == "{{.Config.Image}}":
        print(state["image"])
    elif template == "{{json .Config.Env}}":
        print(json.dumps(environment))
    elif template == "{{range .Config.Env}}{{println .}}{{end}}":
        print("\\n".join(environment))
    else:
        sys.exit("unsupported inspect template: " + template)
elif args[0] == "compose":
    env_file = args[args.index("--env-file") + 1]
    image = setting(env_file, "EASYEDA_IMAGE")
    environment = {
        "CLOUD_HOSTED_ORIGIN": setting(env_file, "EASYEDA_PUBLIC_ORIGIN"),
        "CLOUD_TRUSTED_PROXY_IP": setting(env_file, "CLOUD_TRUSTED_PROXY_IP"),
        "CLOUD_AUTH_SECRET": state["env"]["CLOUD_AUTH_SECRET"],
    }
    if "config" in args and "--quiet" in args:
        pass
    elif "config" in args:
        published = setting(env_file, "EASYEDA_HOST_PORT") or "13000"
        ports = [{"host_ip": "127.0.0.1", "published": published, "target": 3000}]
        service = {"image": image, "environment": environment, "ports": ports}
        print(json.dumps({"services": {"cloud": service}}, indent=2))
    elif "up" in args:
        with (root / "up.log").open("a") as log:
            log.write(image + "\\n")
        if image == state.get("failUp"):
            sys.exit(1)
        state["image"] = image
        state["env"].update(environment)
        state["writers"] = ["easyeda-cloud-cloud-1"]
        save()
    else:
        sys.exit("unsupported compose command")
else:
    sys.exit("unsupported docker command")
`;

const stubs: Record<string, string> = {
  docker: fakeDocker,
  sudo: '#!/usr/bin/env bash\nwhile [[ "$1" == -n || "$1" == -E ]]; do shift; done\nexec "$@"\n',
  doppler:
    '#!/usr/bin/env bash\necho "$@" >> "$FAKE_ROOT/doppler.log"\nwhile [[ "$1" != -- ]]; do shift; done\nshift\nexec "$@"\n',
  curl: '#!/usr/bin/env bash\necho "${@: -1}" >> "$FAKE_ROOT/curl.log"\n',
  systemctl: '#!/usr/bin/env bash\necho "$@" >> "$FAKE_ROOT/systemctl.log"\n',
};

let root: string;
let deploy: string;

function writeState(overrides: Record<string, unknown> = {}) {
  writeFileSync(
    join(root, 'state.json'),
    JSON.stringify({
      writers: ['easyeda-cloud-cloud-1'],
      image: runningImage,
      env: {
        CLOUD_HOSTED_ORIGIN: origin,
        CLOUD_TRUSTED_PROXY_IP: proxy,
        CLOUD_AUTH_SECRET: secret,
      },
      ...overrides,
    }),
  );
}

function writeEnv(lines: Record<string, string> = {}) {
  const values = {
    EASYEDA_IMAGE: runningImage,
    EASYEDA_PUBLIC_ORIGIN: origin,
    CLOUD_TRUSTED_PROXY_IP: proxy,
    ...lines,
  };
  writeFileSync(
    join(deploy, '.env'),
    Object.entries(values)
      .map(([name, value]) => `${name}=${value}\n`)
      .join(''),
  );
}

function environment() {
  // Only what the script needs; an operator's exported EASYEDA_* must not leak in.
  return {
    PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
    HOME: root,
    FAKE_ROOT: root,
  };
}

function update(image = candidateImage, exported: Record<string, string> = {}) {
  const result = spawnSync('bash', [operator, deploy, image], {
    encoding: 'utf8',
    env: { ...environment(), ...exported },
    timeout: 30_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.stdout + result.stderr).not.toContain(secret);
  return result;
}

const pinned = () => readFileSync(join(deploy, '.env'), 'utf8');
const started = () =>
  existsSync(join(root, 'up.log'))
    ? readFileSync(join(root, 'up.log'), 'utf8').trim().split('\n')
    : [];
const backups = () =>
  existsSync(join(deploy, 'backups')) ? readdirSync(join(deploy, 'backups')) : [];

const logged = (name: string) =>
  existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : '';

function expectNothingWritten() {
  expect(started()).toEqual([]);
  expect(backups()).toEqual([]);
  expect(readdirSync(deploy).filter((name) => name.startsWith('.env.pre-upgrade-'))).toEqual([]);
}

function prepareHost() {
  root = mkdtempSync(join(tmpdir(), 'easyeda-hosted-update-'));
  deploy = join(root, 'deploy');
  for (const folder of ['bin', 'deploy', 'volume', 'units']) mkdirSync(join(root, folder));
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(root, 'bin', name), body);
    chmodSync(join(root, 'bin', name), 0o755);
  }
  writeFileSync(join(deploy, 'compose.yaml'), 'services: {}\n');
  const db = new DatabaseSync(join(root, 'volume', 'hosted-cloud.sqlite'));
  db.exec('CREATE TABLE "hostedDeviceResume" ("deviceId" TEXT PRIMARY KEY,"revokedAt" INTEGER)');
  db.close();
  writeState();
}

function removeHost() {
  rmSync(root, { recursive: true, force: true });
}

describe.skipIf(!enabled)('Hosted Cloud update operator', () => {
  beforeEach(prepareHost);
  afterEach(removeHost);

  it('backs up SQLite and moves the pin to the requested digest', () => {
    writeEnv();
    const result = update();
    expect(result.status, result.stderr).toBe(0);
    expect(pinned()).toContain(`EASYEDA_IMAGE=${candidateImage}\n`);
    expect(started()).toEqual([candidateImage]);
    expect(backups()).toHaveLength(1);
  });

  it('restores the previous pin when the candidate does not start', () => {
    writeEnv();
    writeState({ failUp: candidateImage });
    expect(update().status).toBe(1);
    expect(pinned()).toContain(`EASYEDA_IMAGE=${runningImage}\n`);
    expect(started()).toEqual([candidateImage, runningImage]);
  });

  it('refuses a second SQLite writer', () => {
    writeEnv();
    writeState({ writers: ['easyeda-cloud-cloud-1', 'other-cloud'] });
    expect(update().status).toBe(2);
    expectNothingWritten();
  });

  it('points at the setup guide when the non-secret .env does not exist', () => {
    const result = update();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('deploy/cloud/README.md');
    expectNothingWritten();
  });

  it.each([
    ['CLOUD_TRUSTED_PROXY_IP', ''],
    ['EASYEDA_PUBLIC_ORIGIN', 'https://other.example.test'],
  ])('refuses when %s in .env differs from the running container', (name, value) => {
    writeEnv({ [name]: value });
    for (const image of [candidateImage, runningImage]) {
      const result = update(image);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain(
        name === 'EASYEDA_PUBLIC_ORIGIN' ? 'CLOUD_HOSTED_ORIGIN' : name,
      );
      expect(result.stdout + result.stderr).not.toContain(proxy);
    }
    expectNothingWritten();
  });

  it('refuses a current pin that is not an immutable digest', () => {
    writeEnv({ EASYEDA_IMAGE: 'ghcr.io/oaslananka/easyeda-mcp-pro:latest' });
    const result = update();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('immutable');
    expectNothingWritten();
  });

  it('refuses a current pin that is not the running image', () => {
    writeEnv({ EASYEDA_IMAGE: repository + 'c'.repeat(64) });
    const result = update();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('disagree');
    expectNothingWritten();
  });

  it('refuses when an exported EASYEDA_IMAGE would override the .env pin', () => {
    writeEnv();
    const result = update(candidateImage, { EASYEDA_IMAGE: repository + 'c'.repeat(64) });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('EASYEDA_IMAGE');
    expectNothingWritten();
  });

  it('takes secrets from the environment on a host without Doppler', () => {
    writeFileSync(join(root, 'bin', 'doppler'), '#!/usr/bin/env bash\nexit 1\n');
    writeEnv({ EASYEDA_SECRET_SOURCE: 'env' });
    const result = update();
    expect(result.status, result.stderr).toBe(0);
    expect(started()).toEqual([candidateImage]);
  });

  it('refuses an unknown secret source', () => {
    writeEnv({ EASYEDA_SECRET_SOURCE: 'vault' });
    const result = update();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('EASYEDA_SECRET_SOURCE');
    expectNothingWritten();
  });

  it.each([
    [{}, '-p easyeda-mcp-pro -c main --no-fallback'],
    [
      { EASYEDA_DOPPLER_PROJECT: 'other', EASYEDA_DOPPLER_CONFIG: 'live' },
      '-p other -c live --no-fallback',
    ],
  ])('asks Doppler for the configured project and config', (lines, expected) => {
    writeEnv(lines);
    expect(update().status).toBe(0);
    expect(logged('doppler.log')).toContain(expected);
  });

  it('checks health on the published port', () => {
    writeState({ port: '14000' });
    writeEnv({ EASYEDA_HOST_PORT: '14000' });
    const result = update();
    expect(result.status, result.stderr).toBe(0);
    expect(logged('curl.log')).toContain('http://127.0.0.1:14000/healthz');
  });

  it('refuses when the published port would change', () => {
    writeState({ port: '14000' });
    writeEnv();
    const result = update();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('EASYEDA_HOST_PORT');
    expectNothingWritten();
  });

  it('accepts the .env built by the README from a running container without one', () => {
    writeState({ port: '14000' });
    const block = readFileSync(guide, 'utf8')
      .replace(/\r\n/g, '\n')
      .split('## Create the non-secret .env from a running container')[1]
      ?.split('```bash\n')[1]
      ?.split('```')[0];
    expect(block).toBeDefined();
    const created = spawnSync('bash', ['-c', block!], {
      cwd: deploy,
      encoding: 'utf8',
      env: environment(),
    });
    expect(created.status, created.stderr).toBe(0);
    expect(created.stdout + created.stderr + pinned()).not.toContain(secret);

    const result = update(runningImage);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('nothing changed');
    expectNothingWritten();

    // Running it again must not overwrite an existing pin.
    writeEnv({ EASYEDA_IMAGE: candidateImage });
    expect(spawnSync('bash', ['-c', block!], { cwd: deploy, env: environment() }).status).not.toBe(
      0,
    );
    expect(pinned()).toContain(`EASYEDA_IMAGE=${candidateImage}\n`);
  });
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync(
    'git',
    ['-c', 'user.name=test', '-c', 'user.email=test@example.test', ...args],
    { cwd, encoding: 'utf8' },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

// A host follows the image that the Deploy Cloud workflow published, from a
// checkout of this repository. `origin` stands in for GitHub.
describe.skipIf(!enabled)('Hosted Cloud image follower', () => {
  let origin_: string;
  let checkout: string;
  let first: string;
  let second: string;
  const channel = 'b'.repeat(64);

  const follow = () => {
    const result = spawnSync('bash', [join(checkout, 'deploy/cloud/follow.sh'), deploy], {
      encoding: 'utf8',
      env: environment(),
      timeout: 30_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.stdout + result.stderr).not.toContain(secret);
    return result;
  };
  const publish = (overrides: Record<string, unknown> = {}) =>
    writeState({
      channel,
      revisions: { [runningImage]: first, [candidateImage]: second },
      ...overrides,
    });
  const head = () => git(checkout, 'rev-parse', 'HEAD');

  beforeEach(() => {
    prepareHost();
    origin_ = join(root, 'origin');
    checkout = join(root, 'checkout');
    mkdirSync(join(origin_, 'deploy/cloud'), { recursive: true });
    mkdirSync(join(origin_, 'scripts'));
    for (const file of [
      'deploy/cloud/update.sh',
      'deploy/cloud/follow.sh',
      'scripts/hosted-cloud-rollback-preflight.py',
    ]) {
      copyFileSync(resolve(file), join(origin_, file));
      chmodSync(join(origin_, file), 0o755);
    }
    git(origin_, 'init', '--quiet', '--initial-branch=main');
    git(origin_, 'add', '-A');
    git(origin_, 'commit', '--quiet', '-m', 'first');
    first = git(origin_, 'rev-parse', 'HEAD');
    git(root, 'clone', '--quiet', origin_, checkout);
    git(origin_, 'commit', '--quiet', '--allow-empty', '-m', 'second');
    second = git(origin_, 'rev-parse', 'HEAD');
    writeEnv();
    publish();
  });
  afterEach(removeHost);

  it('applies the published image and brings the checkout up to main', () => {
    const result = follow();
    expect(result.status, result.stderr).toBe(0);
    expect(pinned()).toContain(`EASYEDA_IMAGE=${candidateImage}\n`);
    expect(started()).toEqual([candidateImage]);
    expect(head()).toBe(second);
  });

  it('stays silent and leaves the checkout alone when nothing was published', () => {
    publish({ channel: 'a'.repeat(64) });
    const result = follow();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout + result.stderr).toBe('');
    expect(head()).toBe(first);
    expectNothingWritten();
  });

  it('deletes its database backups after 30 days, even when nothing new was published', () => {
    const folder = join(deploy, 'backups');
    mkdirSync(folder);
    const aged = (name: string, days: number) => {
      const file = join(folder, name);
      writeFileSync(file, '');
      const taken = new Date(Date.now() - days * 86_400_000);
      utimesSync(file, taken, taken);
    };
    aged('hosted-cloud-pre-upgrade-20000101T000000Z.sqlite', 30.5);
    aged('hosted-cloud-pre-upgrade-20000102T000000Z.sqlite', 29.5);
    aged('operator-export.sqlite', 90);
    publish({ channel: 'a'.repeat(64) });

    const result = follow();

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout + result.stderr).toBe('');
    expect(backups().sort()).toEqual([
      'hosted-cloud-pre-upgrade-20000102T000000Z.sqlite',
      'operator-export.sqlite',
    ]);
  });

  it('does not retry an image that failed after changing the deployment', () => {
    publish({ failUp: candidateImage });
    expect(follow().status).toBe(1);
    expect(started()).toEqual([candidateImage, runningImage]);
    const again = follow();
    expect(again.status).toBe(1);
    expect(again.stderr).toContain('failed');
    expect(started()).toEqual([candidateImage, runningImage]);
  });

  it('retries after a refusal that changed nothing', () => {
    publish({ writers: ['easyeda-cloud-cloud-1', 'other-cloud'] });
    expect(follow().status).not.toBe(0);
    expectNothingWritten();
    publish();
    expect(follow().status).toBe(0);
    expect(started()).toEqual([candidateImage]);
  });

  it('refuses an image built from a commit that is not on main', () => {
    publish({ revisions: { [runningImage]: first, [candidateImage]: 'f'.repeat(40) } });
    const result = follow();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('main');
    expectNothingWritten();
  });

  it('moves to an older commit only after the rollback preflight passes', () => {
    const older = { [runningImage]: second, [candidateImage]: first };
    publish({ revisions: older });
    writeFileSync(join(root, 'volume', 'hosted-cloud.sqlite'), 'not a database');
    const refused = follow();
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('older');
    expectNothingWritten();

    rmSync(join(root, 'volume', 'hosted-cloud.sqlite'));
    const db = new DatabaseSync(join(root, 'volume', 'hosted-cloud.sqlite'));
    db.exec('CREATE TABLE "hostedDeviceResume" ("deviceId" TEXT PRIMARY KEY,"revokedAt" INTEGER)');
    db.close();
    expect(follow().status).toBe(0);
    expect(started()).toEqual([candidateImage]);
  });
});

describe.skipIf(!enabled)('Hosted Cloud host setup', () => {
  beforeEach(prepareHost);
  afterEach(removeHost);

  const setup = (...args: string[]) => {
    const result = spawnSync('bash', [resolve('deploy/cloud/setup.sh'), ...args], {
      encoding: 'utf8',
      env: {
        ...environment(),
        EASYEDA_DEPLOY_DIR: deploy,
        EASYEDA_UNIT_DIR: join(root, 'units'),
      },
      timeout: 30_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.stdout + result.stderr).not.toContain(secret);
    return result;
  };

  it('starts the published image on a new host and schedules the follower', () => {
    writeState({ writers: [], channel: 'b'.repeat(64) });
    const result = setup(origin);
    expect(result.status, result.stderr).toBe(0);
    expect(pinned()).toContain(`EASYEDA_IMAGE=${candidateImage}\n`);
    expect(pinned()).toContain(`EASYEDA_PUBLIC_ORIGIN=${origin}\n`);
    expect(started()).toEqual([candidateImage]);
    expect(logged('units/easyeda-cloud-follow.service')).toContain('follow.sh');
    expect(logged('systemctl.log')).toContain('enable --now easyeda-cloud-follow.timer');
  });

  it('only schedules the follower on a host that already runs the service', () => {
    writeEnv();
    const before = pinned();
    const result = setup();
    expect(result.status, result.stderr).toBe(0);
    expect(pinned()).toBe(before);
    expect(started()).toEqual([]);
    expect(logged('systemctl.log')).toContain('enable --now easyeda-cloud-follow.timer');
  });

  it('asks for the public origin when there is no .env yet', () => {
    writeState({ writers: [], channel: 'b'.repeat(64) });
    const result = setup();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('https://');
    expect(started()).toEqual([]);
  });
});

describe('Hosted Cloud host-local deployment state', () => {
  it.each([
    '.env',
    '.env.pre-upgrade-20261223T000000Z',
    '.easyeda-cloud-update.lock',
    '.easyeda-cloud-follow.lock',
    '.cloud-follow-failed',
    'backups/hosted-cloud-pre-upgrade-20261223T000000Z.sqlite',
  ])('keeps %s out of Git when the compose directory is inside a checkout', (path) => {
    const result = spawnSync('git', ['check-ignore', '-q', `deploy/cloud/${path}`]);
    expect(result.status).toBe(0);
  });
});

describe('Hosted Cloud deployment stays host-neutral', () => {
  it.each([
    'deploy/cloud/README.md',
    'deploy/cloud/compose.yaml',
    'deploy/cloud/update.sh',
    'deploy/cloud/follow.sh',
    'deploy/cloud/setup.sh',
    'docs/HOSTED_CLOUD_DEPLOYMENT.md',
  ])('names no hosting provider or particular machine in %s', (path) => {
    const text = readFileSync(resolve(path), 'utf8');
    expect(text).not.toMatch(/oracle|coolify|always[- ]free|\/opt\/apps|alias `vps`/i);
  });
});
