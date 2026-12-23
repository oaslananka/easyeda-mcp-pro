import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = resolve('scripts/hosted-cloud-rollback-preflight.py');
const operator = resolve('deploy/oracle-free/update.sh');
const py = spawnSync('python3', ['--version'], { encoding: 'utf8' });
const enabled = process.platform !== 'win32' && py.status === 0;
let folder: string;
let pathname: string;
let db: DatabaseSync;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'easyeda-hosted-rollback-'));
  pathname = join(folder, 'hosted-cloud.sqlite');
  db = new DatabaseSync(pathname);
});

afterEach(() => {
  db?.close();
  rmSync(folder, { recursive: true, force: true });
});

function check(path = pathname) {
  const result = spawnSync('python3', [script, path], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  expect(result.error).toBeUndefined();
  return result;
}

function makeDeviceTable(withKey = false) {
  db.exec(
    'CREATE TABLE "hostedDeviceResume" (' +
      '"deviceId" TEXT PRIMARY KEY,"revokedAt" INTEGER' +
      (withKey ? ',"publicKey" TEXT' : '') +
      ')',
  );
}

describe('Hosted Cloud deployment adapter rollback guard wiring', () => {
  it('runs the read-only safety check before the old image pin is restored', () => {
    const update = readFileSync(operator, 'utf8');
    const rollback = update.slice(
      update.indexOf('rollback() {'),
      update.indexOf('trap rollback ERR'),
    );
    expect(rollback).toContain('sudo -n python3 "$rollback_guard"');
    expect(rollback.indexOf('sudo -n python3 "$rollback_guard"')).toBeLessThan(
      rollback.indexOf('sudo -n cp -p "$env_backup" .env'),
    );
    expect(rollback).toContain('exit 1');
    expect(update).toContain('flock -n 9');
    expect(update).toContain('scripts/hosted-cloud-rollback-preflight.py');
  });
});

describe.skipIf(!enabled)('Hosted Cloud SQL preflight (real read-only SQLite)', () => {
  it('allows a verified unchanged 1.26.2 legacy device schema and preserves bytes', () => {
    makeDeviceTable();
    db.exec("INSERT INTO hostedDeviceResume VALUES ('old-device',NULL)");
    const hash = () => createHash('sha256').update(readFileSync(pathname)).digest('hex');
    const before = hash();
    const result = check();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('passed');
    expect(hash()).toBe(before);
  });

  it('allows a newly created but unused and empty candidate schema', () => {
    makeDeviceTable(true);
    db.exec(
      "INSERT INTO hostedDeviceResume VALUES ('legacy-device',NULL,NULL);" +
        'CREATE TABLE "hostedSelectedDesign" ("userId" TEXT PRIMARY KEY);' +
        'CREATE TABLE "hostedRoutineConsent" ("userId" TEXT PRIMARY KEY);' +
        'CREATE TABLE "hostedPendingMutation" ("deviceId" TEXT PRIMARY KEY);' +
        'CREATE TABLE "cloudClientConsentRevision" ("userId" TEXT PRIMARY KEY);',
    );
    expect(check().status).toBe(0);
  });

  it('blocks an active signing-key association without leaking its identity', () => {
    makeDeviceTable(true);
    db.exec(
      "INSERT INTO hostedDeviceResume VALUES ('private-signed-device',NULL,'private-public-key')",
    );
    const result = check();
    expect(result.status).toBe(4);
    expect(result.stderr).toContain('blocked');
    expect(result.stderr).not.toContain('private-signed-device');
    expect(result.stderr).not.toContain('private-public-key');
  });

  it('allows revoked signing-key history if no candidate authorization remains', () => {
    makeDeviceTable(true);
    db.exec("INSERT INTO hostedDeviceResume VALUES ('revoked-device',123,'public-key')");
    expect(check().status).toBe(0);
  });

  for (const table of [
    'hostedSelectedDesign',
    'hostedRoutineConsent',
    'hostedPendingMutation',
    'cloudClientConsentRevision',
  ]) {
    it('blocks nonempty candidate-only state in ' + table, () => {
      makeDeviceTable(true);
      db.exec('CREATE TABLE "' + table + '" ("id" TEXT PRIMARY KEY)');
      db.prepare('INSERT INTO "' + table + '" VALUES (?)').run('opaque-synthetic-record');
      const result = check();
      expect(result.status).toBe(4);
      expect(result.stderr).not.toContain('opaque-synthetic-record');
    });
  }

  it('blocks rollback only while an account is suspended', () => {
    makeDeviceTable(true);
    db.exec('CREATE TABLE "hostedAccountStatus" ("userId" TEXT PRIMARY KEY,"suspendedAt" INTEGER)');
    db.exec('INSERT INTO "hostedAccountStatus" VALUES (\'opaque-owner\', NULL)');
    expect(check().status).toBe(0);
    db.exec('UPDATE "hostedAccountStatus" SET "suspendedAt" = 1');
    const result = check();
    expect(result.status).toBe(4);
    expect(result.stderr).not.toContain('opaque-owner');
  });

  it('fails closed on a missing database, unknown device schema or corrupt file', () => {
    expect(check(join(folder, 'missing.sqlite')).status).not.toBe(0);
    expect(check().status).not.toBe(0);
    db.close();
    db = undefined as unknown as DatabaseSync;
    writeFileSync(pathname, 'not-a-sqlite-database');
    expect(check().status).not.toBe(0);
  });

  it('has no external network, Docker or credential dependency', () => {
    const source = readFileSync(script, 'utf8');
    expect(source).toContain('PRAGMA query_only=ON');
    expect(source).toContain('?mode=ro');
    expect(source).not.toContain('subprocess');
    expect(source).not.toContain('requests');
    expect(source).not.toContain('os.environ');
  });
});
