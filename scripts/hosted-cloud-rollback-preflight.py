#!/usr/bin/env python3
"""Read-only fail-closed check before an unattended Hosted Cloud image rollback.

A newer Cloud server can persist signed-device trust, exact design selection
and consent revisions that an older image cannot enforce. The operator must
review and retire that state before an image downgrade; this program never
changes the database or prints any owner/client/device values.
"""
from __future__ import annotations

import sqlite3
import sys
from pathlib import Path


# All queries are literal SQL. Never interpolate a table or column name,
# including from this internal allowlist, into a database query.
CANDIDATE_QUERIES = (
    ("hostedSelectedDesign", 'SELECT 1 FROM "hostedSelectedDesign" LIMIT 1'),
    ("hostedRoutineConsent", 'SELECT 1 FROM "hostedRoutineConsent" LIMIT 1'),
    ("hostedPendingMutation", 'SELECT 1 FROM "hostedPendingMutation" LIMIT 1'),
    ("cloudClientConsentRevision", 'SELECT 1 FROM "cloudClientConsentRevision" LIMIT 1'),
    # An older image would let a suspended account back in.
    ("hostedAccountStatus", 'SELECT 1 FROM "hostedAccountStatus" WHERE "suspendedAt" IS NOT NULL LIMIT 1'),
)


def preflight(path: Path) -> bool:
    if not path.is_file():
        raise ValueError("SQLite database file is missing")
    # The caller supplies an already-resolved trusted SQLite path. It may be a
    # Docker volume, VM disk or local data directory; no host provider is assumed.
    # URI mode=ro neither creates a database nor opens it for writing.
    # A running single writer may be present during this bounded read-only check.
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=5) as db:
        db.execute("PRAGMA query_only=ON")
        if db.execute("PRAGMA quick_check(1)").fetchone()[0] != "ok":
            raise ValueError("SQLite quick integrity check failed")
        known = {
            row[0]
            for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        if "hostedDeviceResume" not in known:
            raise ValueError("Existing Hosted device table cannot be verified")

        columns = {
            row[1] for row in db.execute('PRAGMA table_info("hostedDeviceResume")')
        }
        if "revokedAt" not in columns:
            raise ValueError("Existing device revocation status cannot be verified")
        if "publicKey" in columns and db.execute(
            'SELECT 1 FROM "hostedDeviceResume" '
            'WHERE "publicKey" IS NOT NULL AND "revokedAt" IS NULL LIMIT 1'
        ).fetchone():
            return False

        # These candidate-owned states are not understood by a legacy image.
        # A pending native write must never be replayed or silently accepted,
        # and consent revisions must not be forgotten by an older service.
        for table, query in CANDIDATE_QUERIES:
            if table in known and db.execute(query).fetchone():
                return False
    return True


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: hosted-cloud-rollback-preflight.py <existing-hosted-cloud.sqlite>", file=sys.stderr)
        return 2
    try:
        if preflight(Path(sys.argv[1]).resolve()):
            print("Automatic legacy-image rollback state check passed.")
            return 0
    except (OSError, sqlite3.Error, ValueError) as error:
        # No paths, query errors, tokens, device IDs or user data in logs.
        print(
            f"Automatic image rollback blocked: database state could not be verified ({type(error).__name__}).",
            file=sys.stderr,
        )
        return 3
    print(
        "Automatic image rollback blocked: candidate-era device or authorization state exists; "
        "review and retire it before changing to an older image.",
        file=sys.stderr,
    )
    return 4


if __name__ == "__main__":
    raise SystemExit(main())
