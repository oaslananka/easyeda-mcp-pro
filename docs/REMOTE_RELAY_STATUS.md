# Remote Relay implementation status

> **Canonical status source.** This page is the authoritative statement of Remote Relay maturity and implemented versus outstanding capabilities. Design documents and setup guides describe architecture or operation, but must link here instead of maintaining independent readiness claims.

## Current maturity: Experimental

`MCP_BRIDGE_BACKEND=remote_relay` is an implemented, explicitly selected runtime path. It is not the default and is not yet advertised as Beta or production-ready. Local bridge mode remains the supported default.

## Current owner-only Hosted Cloud pilot (2026-12-23 UTC, stable 1.31.0)

**Owner pilot operational; public rollout remains HOLD.** Official stable
[1.31.0](https://github.com/oaslananka/easyeda-mcp-pro/releases/tag/easyeda-mcp-pro-v1.31.0)
was published by successful
[workflow 51453976837](https://github.com/oaslananka/easyeda-mcp-pro/actions/runs/51453976837)
from revision `fb3b6e52d16f83328970a755bbfb95219f099e6c`.
The published EasyEDA extension is **403,642 bytes**, SHA-256
`cb9dc1011fccdf07564e27f3810fc491843ccb6c934402e9499883db2639616a`;
the release also includes its source-bound provenance and SBOM.

The Hosted Cloud service now runs on the host alias `vps` (container
`easyeda-cloud-cloud-1`, SQLite volume `easyeda-cloud_cloud-data`), pinned to
immutable GHCR
`sha256:34980405259bb4754edacf326a43ac093d885b5441b05d0b7d6de7f14ab342df`.
The in-place upgrade was done **by hand**, because that host had no non-secret
`.env` for the update script: digest pull, Compose configuration check, online
SQLite backup into `backups/`, then `docker compose up -d --no-build --wait`.
The operator recorded at deploy time that the health endpoint reported
**1.31.0**, the `GET /remote/audit` owner-scoping change was present in the
running container, external endpoints answered as they did before the
deployment, the database was intact and no error was logged.

Not exercised on this deployment: the audit filter with two real users, editor
reconnection, and an authenticated MCP request. The connector observations in
the 1.30.1 record below are not repeated for 1.31.0. See
[deployment adapter](https://github.com/oaslananka/easyeda-mcp-pro/tree/main/deploy/cloud),
[privacy and support](guide/privacy-and-support.md) and
[official directory readiness](guide/official-directory-readiness.md).

## Historical owner-only Hosted Cloud pilot (2026-12-16 UTC, stable 1.30.1)

**Owner pilot operational; public rollout remains HOLD.** Official stable
[1.30.1](https://github.com/oaslananka/easyeda-mcp-pro/releases/tag/easyeda-mcp-pro-v1.30.1)
was published by successful
[workflow 49779384180](https://github.com/oaslananka/easyeda-mcp-pro/actions/runs/49779384180)
from revision `821830f7366d848cba8bb38e99fa9f70165602f7`.
The published EasyEDA extension is **403,635 bytes**, SHA-256
`26b4a0e6c4bcb9b313e8fb32b14135ee874b80d7c52b51d560d30db02e666d73`;
the signed release also includes its source-bound provenance and SBOM.

The existing Hosted Cloud service was updated in place to immutable GHCR
`sha256:1fdb3756ede154297f0183dd26e8ee0c21abec1fed2347cfecc745d03696ceb9`.
Its OCI revision matches the 1.30.1 release. The authorized updater completed
a consistent, independently integrity-checked SQLite backup and verified
**one** healthy SQLite writer with **zero** container restarts, preserving
the existing owner account and rollback path. Public `/openapi.json` and
`/agents.json` return version **1.30.1** with HTTP 200; OAuth discovery
endpoints return 200 and unauthenticated `/mcp` returns 401.

An actual authenticated Claude connector performed the read-only
`easyeda_health_check` over MCP after deployment and received version
**1.30.1**. A connected ChatGPT MCP client also returned version **1.30.1**.
Both report no authorized EasyEDA editor paired at test time; that expected
`degraded` state is **not** a failed MCP login or an actual design read.
No production design was opened, exported or modified during these external
client checks. The provider's public Scan Tools review, live attachment/UI
rendering, reviewer tenant, domain verification and publisher verification
are still outstanding; the private integration is **not** a public directory
approval or launch.

Live write-grant invalidation, multiple simultaneous editors and first-account
onboarding remain separate native acceptance gates. Local MCP remains free
and account-free; optional Hosted Cloud remains restricted and Experimental,
without hosted billing or an enforced usage limit. See
[privacy and support](guide/privacy-and-support.md) and
[official directory readiness](guide/official-directory-readiness.md).

## Historical owner-only Hosted Cloud pilot (2026-12-16 UTC, stable 1.30.0)

**Owner pilot operational; public rollout remains HOLD.** The official
[1.30.0 release](https://github.com/oaslananka/easyeda-mcp-pro/releases/tag/easyeda-mcp-pro-v1.30.0)
was published successfully by workflow
[49745951754](https://github.com/oaslananka/easyeda-mcp-pro/actions/runs/49745951754),
from source `9580624eb1f7a44c2beb8c8a057cdaa162282bba`.
The extension is **403,632 bytes**, SHA-256
`c094efcec953331201487532c269c7109dbf43d5833207816f6587f91d66fdea`;
the release includes CycloneDX SBOM and source-bound Sigstore provenance.
npm version 1.30.0 and its `latest` dist-tag were verified.

The existing Oracle owner-pilot service was upgraded **in place** to pinned
GHCR digest
`sha256:00d79e68350c95c2edde42199379fe4f15e8c1638e5fe5a7b022f45b187fe27f`.
The installer created and independently integrity-checked a consistent SQLite
backup, retained the 1.29.1 rollback image and existing persistent database
volume, and verified **one** healthy SQLite writer. The deployed OCI
version/revision match the release commit. Live public `/openapi.json` and
`/agents.json` return 1.30.0; OAuth authorization and protected-resource
discovery, `/agent-permissions.json` and `/llms.txt` return HTTP 200 with
HSTS. Anonymous `/mcp`, `/cloud/api/me` and `/cloud/api/usage` return
HTTP **401**.

New in 1.30.0: signed-in owners can access **Account → Delete Cloud account**,
behind a collapsed warning and exact typed confirmation. A valid newly
created session (at most ten minutes old) is required. The implementation
first revokes that owner's native editor access, then removes provider-bound
account/OAuth records and application-owned device, consent and usage state
from the active SQLite database. Synthetic signed-session, shared OAuth
client, second-owner isolation, rollback-on-error and stale MCP grant tests
passed. An isolated headless Chrome browser test at 1440px and 390px
verified the Account screen, confirmation enablement, dark theme and no
horizontal overflow. **No production account was deleted to test this.**
Retained backups, logs and external client/provider copies are **not**
immediately erased by this action; a service-wide retention policy and
independent reviewer validation are still outstanding.

Previously verified native pairing, follow-active and BOM export behavior
remains historical bounded owner evidence from 1.29.1; no new physical
EasyEDA editor acceptance is claimed for 1.30.0, whose compatibility-sensitive
bridge and tools are equivalent to that validated baseline. Live
write-grant invalidation, multiple concurrent editors, independent first
account onboarding, actual client attachment rendering and external
ChatGPT/Claude directory acceptance remain unverified. Local MCP is still
free and account-free; official Hosted Cloud is optional, experimental
and restricted to the owner. No Cloud billing or enforced quota is enabled.
See [privacy and support](guide/privacy-and-support.md) and
[official directory readiness](guide/official-directory-readiness.md).

## Historical owner-only Hosted Cloud pilot (2026-12-16 UTC, stable 1.29.1)

**Owner pilot operational; public rollout remains HOLD.** The existing service
was upgraded in place to official stable **1.29.1**, source
`e100df2daaf86b6c7f5d29dc9b2ec5aed51c80f1`, immutable image
`sha256:7d9ab2a51ca7d7659e443fb6dc4b0ea225d410782f2d76ddd4a571389900b3d5`.
The upgrade preserved a consistent SQLite backup, one healthy database writer
and the previous rollback image. Public discovery reports 1.29.1; protected
anonymous MCP and account requests return 401.

The official [1.29.1 extension release](https://github.com/oaslananka/easyeda-mcp-pro/releases/tag/easyeda-mcp-pro-v1.29.1)
was installed and cold-started on EasyEDA Pro 4.1.128 in an isolated Linux
profile. A session-only pairing, explicit follow-active selection, genuine
MCP health and focused schematic read passed. The native-approved BOM export
returned inline CSV (97 bytes, one entry, no file path); a repeated export did
not prompt again. Switching schematic → PCB → schematic stopped in-flight
reads during the transitions and subsequently routed to the intended document
(27 PCB layers and two schematic components). An identical BOM export then
required a new native approval, which was rejected. Removing only the temporary
connection blocked subsequent reads. The five disposable design files remained
unchanged and the editor was closed.

This is bounded owner acceptance, not an independent external-user or provider
directory test. Live write-grant invalidation, first-ever account onboarding,
multiple simultaneous active editors with current follow mode, and real host
download rendering of other inline export formats remain separately unverified.
Local MCP remains account-free. See [privacy and support](guide/privacy-and-support.md)
and [official directory readiness](guide/official-directory-readiness.md).

## Historical owner-only Hosted Cloud pilot (2026-12-15 UTC, stable 1.26.4)

**Owner pilot operational; public rollout remains HOLD.** The owner-operated
Hosted Cloud service was upgraded in place to official stable **1.26.4**,
source 7a74fc543855118357a77517f1ed3e03e8c61e79, pinned to immutable
GHCR image sha256:ecbd072b1ec9a5b7f91fb104093fec615a4dacd08b713fa613d3814ef14b0056.
The upgrade preserved the sole healthy SQLite writer, a verified consistent
backup, original tables/row counts, OAuth workspace and the controlled
rollback image. Anonymous /mcp and /cloud/api/me return 401;
OAuth resource discovery returns 200. The authenticated workspace renders
dark independent of OS preference, with accurate continuous consent text.

The unmodified official
[1.26.4 EEXT](https://github.com/oaslananka/easyeda-mcp-pro/releases/tag/easyeda-mcp-pro-v1.26.4)
(SHA-256 fc42f2e4f57b252094a970dd434214de2d500ddcffe92dc5abae7344996d9c44)
was independently installed in **real EasyEDA Pro 4.1.128** on Ubuntu Linux
and paired to this owner pilot with an isolated disposable five-file schematic.

- Signed-in owner one-time pairing and opted-in P-256 Remember device;
  explicit P1 selection and real MCP read of 33 title-block fields passed.
- First routine Reviewed-field write needed native approval; the next write
  succeeded **without another prompt**, and unrelated fields were preserved.
- Separate first export approval was granted; the second inline CSV export
  succeeded **without another prompt**. A real 97-byte CSV was saved,
  reopened and parsed as R1/R2 quantity 2.
- A full editor stop/cold reopen restored the exact selected design without
  a new code or manual re-selection. Another routine write succeeded
  **without renewed consent**; a second GUI save and cold reopen independently
  verified restoration of the blank Reviewed field.
- The isolated QA device was explicitly revoked in the authenticated
  Cloud workspace, resulting in **zero connected devices** and denied MCP
  access. All five original fixture files remained unchanged; the QA editor
  was stopped.

See [actual native 1.26.4 owner evidence](./evidence/easyeda-live/2026-12-15-easyeda-4.1.128-official-v1.26.4-hosted-owner-qa.json).

**Evidence boundary:** One owner, one Linux EasyEDA build and one
disposable project. Independent second-human OAuth isolation,
Windows/macOS native coverage, broader public ingress/provider testing
and unaided external-user onboarding were not tested in this run.
Continuous same-authorized-device/client/design use does **not** impose
recurring user-facing time-only consent prompts; revoked/changed
permissions and high-risk operations retain their safety boundaries.
The **public rollout remains HOLD** despite successful owner pilot.
Local MCP remains account-free.

## Historical owner-pilot deployment (2026-12-14 UTC, stable 1.26.2)

**Experimental; public rollout #850 remains HOLD.** Hosted Cloud 1.26.2
runs in the existing owner-restricted Oracle pilot, pinned to the published
GHCR image digest
`sha256:21bda74a1dc05a5a8b38494d99c35e9b102388347889d721ae85fdafffebb62b`.
Release source: `f400b4cf96dfa3058d338eb7bca6f382c41ac16d`.
The [in-place upgrade](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7699084655)
preserved the sole SQLite writer, existing volume, user/client records,
loopback ingress and dedicated Tunnel. The restricted backup and live database
passed integrity and foreign-key checks; the previous 1.26.1 image remains
available for rollback. An existing signed-in workspace was verified, not
fresh provider callbacks or independent-user acceptance.

The exact published 1.26.2 extension passed these bounded owner-operated tests
on official Linux EasyEDA Pro 4.1.128 and isolated disposable fixtures:

- [Native and portal connection reference](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7699570642):
  matching reference, explicit selection, 33-field read, exact device removal
  and stale-access denial. Refreshing the portal loaded the new frontend.
- [Two simultaneous same-name projects](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7699965549):
  distinct references, reference-specific selection and revocation; the
  unselected project was denied and removing one connection preserved the other.
- [Remembered-device recovery](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7700366893):
  explicit Remember 23h, full editor stop/reopen without a new pairing code,
  new connection reference and mandatory project reselection. Removing the
  exact device blocked a second cold reopen from reconnecting.
- [Same-window project switch](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7701166415):
  native File > Open Project changed the actual project in the same editor
  session and connection; both old and new project reads were denied until
  explicit reselection. The newly selected project read succeeded and the old
  one remained denied.

The preceding read-boundary runs left original and disposable files unchanged.
Additional exact-version owner-operated native checks passed:

- [Controlled process suspension](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7702365351):
  all seven isolated Linux editor processes stopped for 60 seconds and resumed;
  the same native session, connection reference and selection remained valid.
  A new read returned all 33 fields. No read was attempted during suspension.
- [Naturally elapsed pending approval](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7702792612):
  an unanswered 60-second write approval expired; identical retry was denied
  without changing the target field. The native dialog remained visible after
  expiry and was dismissed with Reject. The server denies expired approvals;
  automatic dialog dismissal remains a UX limitation.
- [Single TCP interruption and recovery](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7703230506):
  only the verified isolated editor socket was interrupted. Offline MCP read
  was denied; the same editor reconnected without a new pairing code, with a
  new connection reference and mandatory explicit reselection before read.
- [Approved write, inline BOM, save and restore](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7703799678):
  a value-only Reviewed edit preserved the other 32 fields and visibility.
  A separate native export approval returned a 97-byte CSV (R1/R2, grouped
  quantity 2). GUI save and full cold reopen verified persistence; a fresh
  pairing required explicit selection and a fresh native approval for restore.
  A second cold reopen verified the original empty Reviewed value. Four
  editor-managed date/time fields changed; the disposable copy was not
  byte-identical after saves. All five original fixture hashes were preserved.

All test connections were removed, stale access was denied and the isolated
editor stopped. The write/export run covers one title-block value and inline
CSV, not all write/export tools or same-window approval-replay acceptance.
The earlier 1.26.1 evidence below remains version-specific. The separate
[local native title-block acceptance](https://github.com/oaslananka/easyeda-mcp-pro/pull/1260#issuecomment-7696806710)
also remains distinct from Hosted acceptance.

[Local OAuth integration verification](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7700767641)
passed; a separate live insufficient-scope test did not execute.
[Focused local expiry/suspension regressions](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7701799677)
on the exact released source passed 185 tests (135 server and 50 extension).
Those controlled tests and the bounded native observations describe the recorded
1.26.2 pilot, not the desired future user experience. A subsequent
[maintainer clarification](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7714870745)
supersedes legacy user-facing timed approval and forced reselection acceptance
goals. The corrected target is continuous scoped authorization, secure internal
credential renewal, same-device/same-design reconnection, and dark-by-default
Cloud UI. The 1.26.2 proof is historical; corrected 1.26.4 Hosted behavior is now
deployed and independently owner-verified as described above.

Independent second-human acceptance, live insufficient OAuth scope, continuous
authorization and transparent interruption recovery, broader ingress and
credential safety, provider acceptance, supported-platform coverage and
unaided new-user UX remain open. The same-owner Linux results are not independent
humans, independent physical devices or all-platform sign-off. Local MCP
remains account-free and unaffected.

## Earlier recorded owner-pilot deployment (1.26.1, 2026-12-14 UTC)

**Experimental; public rollout #850 remains HOLD.** Hosted Cloud 1.26.1
is deployed to the existing owner-restricted Oracle pilot, pinned to the
published GHCR image digest
`sha256:94039b5b275be7771024f752608dd1b5ab00b6c978c3babe071f95cb986df3cf`.
The release source is `a5a6676f0d1512baaa203affe9a03ee597abfb87`.
The in-place upgrade preserved one SQLite writer, the persistent volume,
existing account and client records, loopback binding and outbound-only
Cloudflare Tunnel. A fresh restricted SQLite backup passed integrity
checks and the prior image was retained for rollback. See the
[deployment evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7692190931).

The deployed 1.26.1 and published extension 1.26.1 passed a bounded
[owner-operated native V4 acceptance run](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7692784633)
on Linux EasyEDA Pro 4.1.128 using a separate disposable project copy:

- Existing authenticated workspace, session-only pairing, explicit
  schematic selection and remote sheet metadata read.
- Rejected write replay denied; a fresh native approval allowed a
  value-only Reviewed title-block edit, preserving the other 32 fields
  and visibility. GUI save and full editor cold reopen verified persistence.
- A separately approved inline CSV BOM was saved and parsed (R1/R2,
  grouped quantity 2).
- Cold restart denied stale MCP access; fresh pairing still required
  explicit reselection. A new native approval restored the original
  Reviewed value; other fields and visibility were preserved during that
  write. The test marker was absent after save/close, the specific QA
  device was revoked, stale MCP access was denied and the original five
  fixture files were unchanged. Native date/time metadata changed on
  reopen, so the disposable copy was not byte-identical after restore.

The owner previously completed real GitHub and Google callbacks using
replacement credentials, retired old grants and signing authority, and
moved the pilot behind its dedicated Tunnel; see the
[operator recovery record](./evidence/hosted-cloud-deployment-history.md#oracle-ingress-and-credential-recovery-2026-12-14-historical).
The 1.26.1 update verified the existing authenticated workspace, not fresh
provider callbacks. Do not infer comprehensive origin isolation or
historical-secret exposure resolution from these bounded observations.

Independent second-human acceptance, separate cross-project and scope
isolation, actual suspension/expiry, remembered-device recovery and
broader supported-platform/new-user UX validation remain open. Local MCP
remains account-free and unaffected. This is a dated owner-pilot result,
not general availability or a guarantee that Hosted tracks every npm release.

## Earlier recorded owner-pilot deployment (2026-11-25 UTC)

**Experimental; public rollout #850 remains HOLD.** Hosted Cloud 1.19.1
was deployed to the existing owner-restricted pilot from the immutable
published release image. One healthy SQLite writer, verified backup and
rollback image, OAuth discovery, unauthenticated access denial and preservation
of the authenticated workspace were recorded in the
[deployment evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7159351365).

The exact deployed 1.19.1 subsequently passed bounded owner-operated
[native pairing, read and ERC](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7160975188),
[session-only recovery](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7161153065)
and [browser-scoped simulated network interruption](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7161367364).
The separately authenticated second account was operated by the same maintainer;
[read isolation evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7161621550)
is not independent human acceptance. Earlier native write/export evidence
remains version-specific.

As of 2026-11-28, published stable 1.24.4 was **not deployed** to this pilot.
The [isolated image rollback rehearsal](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7241641071)
and [synthetic OAuth grant continuity and revocation rehearsal](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7241797843)
passed; these are not live provider callbacks, native acceptance or production
rollout evidence. Production origin isolation remains unaccepted
([ingress evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7236727150)).
At that observation, historical credential remediation, actual suspension/expiry
and remembered-device recovery, remaining native V4 checks and the independent
new-user journey were still open. See the latest dated record above for
subsequent evidence; Local MCP is unaffected.

## Earlier recorded owner-pilot deployment (2026-11-24 UTC)

**Experimental; public rollout #850 remains HOLD.** Hosted Cloud 1.19.0
was deployed in place to the existing owner-restricted pilot from the
immutable published release image. The running version and local health,
single SQLite writer, database integrity, public OAuth discovery, unchanged
public JWKS, unauthenticated MCP rejection, and preservation of the existing
authenticated workspace were verified. See the
[deployment evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7148198015).

This is a dated deployment observation, not a guarantee that Hosted always
runs the latest npm or Local MCP release. Authenticated MCP health reported
no authorized editor ready, and the subsequent isolated native launch
failed before pairing. No new native end-to-end or independent-user
acceptance was established for 1.19.0.

## Earlier owner-pilot native acceptance (2026-11-21)

On Hosted Cloud 1.17.0, actual EasyEDA Pro 4.1.105 and MCP Pro Bridge 1.17.0
completed a bounded owner-authorized workflow on a disposable schematic:

- Session-only native pairing and explicit document selection, followed by
  a scoped read.
- Read-only OAuth client denied mutation; separately Write-authorized
  client received native approval and successfully added an annotation.
- Native Save and full-process cold reopen preserved the exact annotation.
- After process restart, fresh pairing and intentional project reselection
  restored access. Separate native Export approval returned a header-only
  inline CSV. A different unselected project was rejected.

See [the live acceptance record](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7051285101).
These are bounded owner-pilot results, not a populated BOM test in V4, a
new user's unaided journey, or acceptance of every newer extension release.

The remaining [rollout acceptance criteria](https://github.com/oaslananka/easyeda-mcp-pro/issues/850)
include repeatable independent-user isolation across design switches and
scopes, longer interruptions and token/session expiry, provider credential
rotation, exact supported editor/version coverage, and a complete new-user
journey without operator intervention. Earlier provider sign-in and
second-account read-denial observations below remain valid for their own
recorded scope.

## Released device-trust option; bounded owner recovery verified

PR [#1077](https://github.com/oaslananka/easyeda-mcp-pro/pull/1077) added the
explicit native **Remember Cloud on this device for 23 hours** option, which
is included in the published 1.17.0 release. Session-only remains the
default; Local MCP remains account-free and the default connection mode.
Profile-stored rotating credentials are not a hardware-backed keychain.
Remembered-device credentials can reconnect only the device, never restore
OAuth grants, selected projects or write/export approvals.

Session-only re-pairing and explicit reselection were observed in the earlier
V4 owner pilot. The latest 1.26.2 owner run verified automatic remembered-device
recovery on cold reopen, fresh project selection and revocation preventing a
second cold reconnect. This was the legacy pilot behavior; timed user-facing expiry is not an active rollout objective.
If a device is offline, reconnect it and deliberately select the intended
document. If trust has expired or been revoked, generate a fresh one-time
code. Do not retry a potentially applied write until its native result has
been inspected. See [Remote MCP modes](./REMOTE_MCP_MODES.md) for the
connection and recovery controls.

## Earlier owner-only acceptance (2026-11-17)

The Oracle Always Free pilot is live for the authenticated owner, but **public
rollout #850 remains HOLD**. The merged feature PR [#1057](https://github.com/oaslananka/easyeda-mcp-pro/pull/1057)
implements opt-in Cloud alongside the account-free Local MCP path.

**Real GitHub OAuth callback: PASS.** The owner signed in through GitHub's
actual account selection and provider callback on one browser, and repeated
GitHub sign-in from a separate device/browser. Both landed in the same
owner Cloud workspace, with the previously selected disposable PCB, paired
device, MCP client permissions and usage counters visible. An earlier
owner-only real Google sign-in also succeeded. These are real provider
callbacks, not the local fake-credential login simulation; GitHub/Google
Cloud login remains distinct from the MCP client's own OAuth scopes.

**Real native owner-pilot READ, approved WRITE/EXPORT and negative rejection:
PASS within their documented scope.** On a disposable EasyEDA Pro 3.2.209
project, the owner-authorized remote read returned 33 PCB components;
an approved schematic write persisted through Save/reopen. After refreshing
a separately versioned test extension, an approved Gerber EXPORT returned a
CRC-valid ZIP with 13 nonempty files. A rejected export failed closed and
left the earlier ZIP unchanged. Two wrong-project native reads were denied.
This proves transport and permission behavior, **not** PCB correctness,
manufacturing readiness, a public stable extension release or a complete
standalone desktop acceptance.

**Real second-account portal and MCP READ isolation: PASS, bounded scope.**
A second, separately authenticated GitHub identity opened a separate Cloud
workspace with **zero** paired devices, MCP consent grants or tool calls;
the original owner retained six device registrations, two MCP clients and
56 completed calls. With that second identity, a temporary native OAuth
client requested **easyeda.read only** through the real Hosted provider
and PKCE flow. Its issued bearer returned **zero** Cloud relay sessions;
a real MCP `tools/call` read targeting the first owner's disposable PCB
returned an error without component disclosure. The second owner's temporary
consent was explicitly revoked (HTTP 200), the old token then returned
HTTP **401**, and the account's consent list was empty. The first owner's
device, consent and usage counts were unchanged. No native mutation,
write/export permission, or production release occurred. This proves real
two-identity portal isolation, bounded remote read denial, and revoke
behavior; it is **not** two independent human operators or exhaustive
cross-owner security certification.

**At this earlier observation, still not verified:** standalone Electron desktop
revoke/no-retry, cold restart and live approval-timeout behavior; disposition
and rotation of historically exposed OAuth credentials; and independent
real-user acceptance. Consult the latest dated record for subsequent bounded
results. Keep remote relay maturity **Experimental** and public rollout #850
**HOLD** until the remaining gates close.

### First-party Cloud identity foundation (owner-only live pilot, not public release)

The issue #849 branch adds an opt-in hosted OAuth identity provider and MCP resource discovery. The
provider starts **only** when `CLOUD_HOSTED_ENABLED=true`, `TRANSPORT=http`,
`MCP_BRIDGE_BACKEND=remote_relay`, and `OAUTH_ENABLED=true`, with exact canonical
`OAUTH_ISSUER=<origin>/api/auth`, `OAUTH_AUDIENCE=<origin>/mcp`, and
`OAUTH_JWKS_URI=<origin>/api/auth/jwks`. The operator supplies `CLOUD_HOSTED_ORIGIN`,
`CLOUD_AUTH_SECRET`, and private GitHub/Google OAuth client ID/secret environment variables.
These hosted-only credentials are not part of the local MCP Registry configuration. Provider
state uses a dedicated `hosted-cloud.sqlite` database under `DATA_DIR`.

A loopback process test confirms OAuth discovery, JWKS, a rendered GitHub/Google sign-in
screen, a fake-credential GitHub OAuth redirect and SQLite startup with **fake provider
credentials**, not a real signed-in user. A separate cookie-authenticated browser portal
shows linked extensions, creates owner-bound pairing codes, revokes sessions and supports
explicit owner-selected extension/project binding. The extension's optional Connect Cloud menu asks only for a pairing code and
uses the official WSS relay URL; Custom Remote remains independent.
Cloud requires explicit project selection even when only one extension is
paired. Real loopback MCP HTTP tests use locally signed RFC 9068-style resource
access tokens against the JWKS verifier in both legacy and 2026-07-28 modes;
they cover owner and scope isolation, expired tokens, session JWT rejection,
forged owner headers and cross-client legacy session replay. Legacy MCP sessions
are bound to the OAuth subject and authorized client; token refresh for the
same account/client can retain the session while a different client cannot use
or delete it. **These tokens are signed by the test fixture**, not issued by
an authenticated GitHub/Google production OAuth flow. Simulated WebSocket
tests cover disconnect, one-time-code replay
rejection, fresh pairing, project reselection, read dispatch, and revocation.
Periodic extension-originated heartbeats report the current project without
acknowledgement loops, and an extension-side dispatch guard rejects a switched
project before the EasyEDA tool is called. A changed project identity requires
reselection before remote tool routing; tampered/expired consent requests fail closed. These tests alone do not prove real provider sign-in, owner consent or native
desktop pairing. The separate 2026-11-14 owner-only live pilot below verified
Google sign-in, actual native pairing, owner-approved PKCE OAuth and a real
read-only MCP call. A later 2026-11-17 owner-only pilot accepted the real
GitHub provider callback on two browsers; general production rollout remains
unverified.

A separate end-to-end loopback test uses the **actual first-party Better Auth provider**,
not an independently signed access token. A test-only Better Auth utility creates the
owner's browser session in the same isolated SQLite database; it is **not** installed in the
production provider. From there, a native public MCP client is registered and the running
provider signs the consent query, receives explicit approval, issues a PKCE authorization
code, and exchanges it for a resource-bound `at+jwt` with the expected owner and client
claims. The official MCP SDK uses that **provider-issued token** over HTTP /mcp.
The extension fixture connects through a **real loopback WebSocket upgrade**
to /remote/relay, sends a single-use pairing code, handles actual JSON
tool_request and tool_response frames, and reports a project-switching
heartbeat. The old selected project then fails with actionable MCP
isError=true and PROJECT_INACTIVE without dispatch; explicitly reselecting
the new project restores reads. Closing the socket returns an explicit
SESSION_DISCONNECTED MCP error instead of a misleading successful empty
schematic. The common MCP registry preserves critical remote authorization,
session, project and timeout errors even when an individual read tool normally
returns a best-effort not_available result. The same first-party provider
test now also authorizes a **separate read/write/export OAuth client** via
actual PKCE and signed owner consent. Its `at+jwt` includes all requested
scopes; the original read-only token is denied both write and export before
approval. Over the loopback WebSocket, write approval requests are owner/session/
tool bound: rejection blocks dispatch, approval permits one simulated tool
result, and replay is denied. Export produces a separate approval request,
and rejecting it prevents any simulated export dispatch. The account page
also distinguishes read-only from write/export-authorized clients and
explains that the **MCP client must request missing scopes again**; an
existing read-only bearer cannot be upgraded silently. **The WebSocket
peer is a simulated EasyEDA extension, not the live EasyEDA desktop process
or public WSS service, and no native design mutation or file export was
performed in this test.**
Cloud's project identity now uses the native EasyEDA Pro
`dmt_Project.getCurrentProjectInfo` project UUID and
`dmt_SelectControl.getCurrentDocumentInfo` focused document UUID rather
than a window title/URL guess. These are read-only calls, and the focus
API is an EasyEDA beta capability: **if either UUID or the document's
parent-project relationship is unavailable or inconsistent, Cloud cannot
select or execute that document**. The extension refreshes the pair on
registration, heartbeat, approval and immediately before remote tool
execution; changing focus to another PCB in the _same_ project invalidates
the previous document selection. The relay and owner selection require
both UUIDs in Hosted mode. Custom Remote retains its historical fallback
for older editors; Local MCP does not need an account.

This is verified by negative-path tests against the real protocol and
simulated native identity getters. Real EasyEDA Pro 3.2.209 read-only
acceptance confirmed both identity getters on disposable PCBs, and the
2026-11-14 owner-operated pilot independently verified a real Hosted WSS
pairing. A subsequent populated-board Hosted read also succeeded on
2026-11-14; genuine cross-owner isolation remains outstanding.

The experimental extension now uses the EasyEDA-native `sys_Dialog.showInputDialog`
and `sys_WebSocket.register/send/close` APIs in its main process, avoiding
browser `prompt()`/`WebSocket` assumptions that do not hold in the native
sandbox. The input API is beta and capability-checked; missing or denied
External Interactions permission fails without silently connecting. The
native socket adapter uses independent IDs per attempt, a bounded open
timeout and the existing server-heartbeat liveness watchdog. Native
callback, timeout, cancellation and denied-permission cases are tested
with **simulated EasyEDA SDK implementations**. Actual native outbound Hosted WSS pairing with the official domain
was observed in the 2026-11-14 owner pilot; the automated
permission/cancellation tests remain a separate, simulated evidence level.

The browser's **Revoke** control
now cuts off previously issued MCP bearer tokens on the very next protected
request: the hosted resource validates active user/client/scope/resource consent
and retains a SQLite revocation epoch so an old JWT cannot revive after
reauthorization. A newly consented token remains usable. These checks and the
SQLite deletion trigger apply only to explicitly enabled Hosted Cloud; Local
mode and custom relay configurations are unaffected. Code replay, tampered consent scopes,
explicit denial, and an incorrect S256 PKCE verifier are rejected. These automated
checks alone are not provider login or native-user acceptance; the separate
2026-11-14 live owner pilot verified real Google login, browser-click consent,
MCP reads on an empty disposable PCB and revocation.

Keep Cloud disabled until all mandatory live acceptance gates are satisfied.

### Native EasyEDA extension navigation and Local acceptance (not Cloud rollout)

On 2026-11-13, an isolated EasyEDA Pro 3.2.209 desktop session exposed a
user-facing navigation defect: MCP Bridge was available on the Start Page but
disappeared in the PCB and 3D PCB editors. The extension manifest now declares
consistent Local and optional Cloud controls in the `home`, `sch`, `pcb` and
`pcbView` contexts, with globally unique menu/item identifiers. An extension
regression test checks all four contexts and controls. A test-built
**1.15.4 candidate** was imported into the isolated editor; the extension
manager reported it enabled, and real GUI checks confirmed the Bridge menu
and its Cloud/Local actions appeared in PCB and 3D PCB views. The installed
package was then activated after a complete application restart.

The restarted 3.2.209 editor subsequently paired with a **temporary
loopback-only Local bridge** via its actual extension menu. The bridge
reported extension 1.15.4 with matching method registry/server version,
and read-only `system.getStatus` and `system.loaderStatus` succeeded.
With an explicitly disposable PCB focused, independent read-only native
project/document queries confirmed matching project identity, and
`pcb.listComponents` reported 33 components (30 returned in the first page).
The document identity remained unchanged after reading. **No design
writes, exports or saves were performed**; the temporary bridge listener
was closed and the diagnostic scripts removed. The previous published
extension 1.15.3 artifact was retained for local rollback.

These observations establish **real native extension Local connectivity
and menu navigation**. The later separate owner-operated Hosted pilot validated
real WSS pairing and Google OAuth, but did not authorize a production rollout.

### Local browser acceptance (test account only)

On 2026-11-13, real Chrome 157 interacted with the running Cloud portal on
loopback using a temporary Better Auth test account and **simulated** EasyEDA
extension. The browser selected an explicit schematic project, generated a
one-time pairing code, denied a signed OAuth consent (returned `access_denied`
without a code), then approved a new consent (received an authorization code).
After approval, the owner dashboard originally displayed an opaque client ID
rather than its recognisable application name. The portal now displays the
Better Auth-registered client name, with an authenticated, owner-scoped
`/cloud/api/clients` view; the actual Revoke button removed it from the list.
The same Chrome session exposed stale cached `app.js` after a code update;
HTML now references content-fingerprinted JS/CSS URLs so refreshed pages use the
current interface. All user-visible controls above were clicked in Chrome,
not merely asserted in DOM mocks.

This **2026-11-13** acceptance was local, fake-identity/fake-extension
evidence only. The separate 2026-11-14 owner pilot below superseded its
limitations for real Google sign-in, real native WSS pairing and one
read-only remote MCP call, but not live writes, exports or public rollout.

### 2026-11-14 — real owner-assisted Hosted pilots, populated Local and Hosted PCB acceptance

On existing draft [PR #1057](https://github.com/oaslananka/easyeda-mcp-pro/pull/1057)
at source commit `5726f77eb0bf9e2f787ffc81f57635e7946adf26`, the maintainer
entered a fresh single-use code **personally** into the actual isolated
EasyEDA Pro **3.2.209** extension **1.15.4**. The official HTTPS Cloud
application temporarily ran with owner-only access to the account panel
and an explicit disposable **Z480/PCB1** selected. The native WSS
session appeared **Connected / Selected PCB** in the authenticated
dashboard. The separate browser completed **real Google sign-in**,
registered a native public MCP client, and approved `easyeda.read`
through the real consent screen. An OAuth **PKCE S256** authorization
code exchanged successfully; the provider-issued bearer token was
accepted by `/mcp`, the MCP SDK listed **82** tools and its
`easyeda_pcb_components` call was successful, with **0 components**
because this selected PCB was empty. The browser's **Revoke** control
caused reuse of the same token to fail with `consent_revoked`;
**Remove access** removed the native session.

The short pilot was then **stopped and rolled back**. The original
Cloud source pin, local design data and persistent hosted storage were
preserved; temporary owner-only access was deleted. The working pilot
does **not** imply that a public Hosted service is currently online.
See [live owner acceptance evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/849#issuecomment-6875143319).

Separately, another disposable copy of the shipped **Quick Start**
PCB was opened in the real editor against the same PR source. A Local
MCP server first started its loopback listener and the native
**MCP Bridge > Connect** menu established the connection; native
project and document UUIDs matched. The actual
`easyeda_pcb_components` call returned **33/33 components**, all
with identifiers and observable coordinates, with **no native
design writes, saves or exports**. This proves a **populated LOCAL**
PCB read, **not** a populated Hosted relay result. See
[populated native Local read evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/849#issuecomment-6876884760).

A second, independent owner-controlled pilot used the **same real
populated disposable Quick Start PCB** and the updated reviewed source
commit `587e62976ca34c17b2e18c5ceac56db13f258c41`. The operator
used the existing authenticated Cloud portal to generate a fresh
single-use pairing code and enter it into the native EasyEDA Pro
3.2.209 extension 1.15.4 on the authorized test workstation.
The dashboard again showed **Connected / Selected PCB**.
A separate public-native MCP test client obtained an actual
owner-approved `easyeda.read` OAuth code using **PKCE S256**.
The bearer-authorized `/remote/sessions` returned the focused PCB
project **and document** UUIDs; MCP `initialize` using protocol
`2025-11-25` succeeded over the official Hosted HTTP transport.
The real `tools/call` to `easyeda_pcb_components` was dispatched to
the native paired extension over WSS and returned
`isError=false`, `not_available=false`, `total=33`, and **33
components with 33/33 identifiers and 33/33 coordinate values**.
A mismatched project UUID was denied with no component payload,
and a call without OAuth authorization was rejected with HTTP
**401**. Revoking the client consent made the previously valid token
fail with HTTP **403**. The owner dashboard's **Remove access**
disconnected the device and left no approved clients. This is real
**populated HOSTED** acceptance, not simulated or merely Local.
The short test was then fully stopped and rolled back to the original
production source pin; the existing stored data was preserved, the
temporary Cloudflare Access rule was removed and the test client was
cleaned up. No live PCB write or export occurred. See
[real populated Hosted Cloud acceptance](https://github.com/oaslananka/easyeda-mcp-pro/issues/849#issuecomment-6877504456).

**Remaining Hosted acceptance:** verify wrong-owner/client isolation under
real multi-client conditions, project/document reselection and
connect/disconnect/reconnect, final GitHub identity-provider callback,
and any required write/export approval and operational gates. Keep
`#850` **production HOLD**, `#1057` **DRAFT**, and the maturity
level **Experimental** until those are satisfied. The first
real design mutation still requires separate owner approval.

### 2026-11-15 — real owner MCPJam web OAuth; production still HOLD

The owner-only reviewed candidate at #1057 source `36fc628e46dd54ba4e8a48f898dd2c706d92929f`
passed a **real MCPJam web Inspector** OAuth/CIMD/PKCE login on the official
HTTPS `/mcp` URL. The initial request for read/write/export/project-admin
scopes was **denied**; an `easyeda.read`-only request was approved and
connected. MCPJam discovered **83 tools**, loaded the MCP Apps resource and
successfully invoked `easyeda_health_check` (`status: ok`, version 1.15.5).
The live owner portal was accessible, but **no native EasyEDA design was
paired** during this MCPJam test. Its earlier health output incorrectly
showed the bridge as connected: the remote diagnostic adapter assumed
connectivity before checking the owner's selected editor. The subsequent
candidate now reports `degraded` until an owned, paired, selected editor
is reachable; fixture JWT/WSS and both MCP protocol eras pass regression
tests. **At the time of that earlier pilot, the corrected diagnostic had not yet passed a live Cloud retest.**
A later database inspection found the
MCPJam consent had been revoked; reuse of its old token **after** revocation
was not tested during the short live pilot.

Coolify's initial Docker build exposed OAuth credential values in image
history. The candidate was stopped, build secrets were enabled and a clean
image was confirmed free of those values in its final Docker metadata.
Preview and unused legacy images were removed, Coolify restored its original
main source pin, and temporary Cloudflare Access removed. The public health
route returned HTTP 503 again. See [issue #849 live results](https://github.com/oaslananka/easyeda-mcp-pro/issues/849#issuecomment-6886979844).

**At the time of that earlier pilot**, independent second-owner isolation,
new native paired read, post-revoke live replay, and write persistence were
NOT VERIFIED. The later live acceptance below supersedes the read and revoke
gaps but not the independent-owner or durable write gates.

### 2026-11-15 — MCPJam current-head live owner acceptance: 33 PCB + 34 schematic records

**Current reviewed candidate:** Draft PR [#1057](https://github.com/oaslananka/easyeda-mcp-pro/pull/1057)
at exact commit `f1c9b700baa3b362f1ef19c80f72a6f48673339f`
(30/30 terminal CI checks: 28 successful, one neutral, one skipped).
The earlier unpaired-health diagnostic was corrected on this commit.
During the bounded owner-authorized HTTPS pilot, the **real MCPJam web
Inspector** completed OAuth (CIMD/PKCE) with precisely `easyeda.read`,
discovered **83 MCP tools**, and received the correct `degraded` /
`bridge_connected: false` health result while no editor was paired.
The owner's previously authorized MCPJam consent was revoked, and reuse
of the old bearer failed with **HTTP 403**.

The operator then used a separately isolated **real EasyEDA Pro 3.2.209**
instance with the reviewed **MCP Bridge 1.15.5** package, paired it using
a one-time Cloud code, opened disposable
`QS_33_COMPONENT_CLOUD_PILOT_DISPOSABLE_20261114` and clicked
**Use this PCB** on the owner dashboard. A real OAuth-authorized MCPJam
`tools/call easyeda_pcb_components` returned **33 actual PCB components**
(`total: 33`, **33 unique designators**), with identifiers, footprints,
coordinates, rotations and layers. In the **same session**, the operator
focused the native schematic, selected **Use this schematic**, and the real
MCPJam `easyeda_schematic_components` returned **34 schematic records**
(`total: 34`, 33 unique references including one multi-unit duplicate),
component values, footprints and native positions. Its consistency report
was `stable: true` with two attempts. These are **live, populated Hosted
Cloud results**, not local-only results or mocked fixtures.

After selecting **Remove access** for that disposable native session,
the owner portal displayed **zero paired devices**. The already-connected
MCPJam client immediately received `isError: true` and
`SESSION_UNPAIRED` on a repeat schematic read. The remaining test
`easyeda.read` consent was then revoked, leaving **zero owner consents**
at the end of that pilot. The isolated editor was closed normally.
No native writes, exports or production design edits were performed.

The deployed image was independently checked to contain **no actual OAuth
credential values in image history or image environment**, while all
three credentials were available at runtime. The three OAuth secrets in
both production and preview Coolify settings (six entries) were changed
to **runtime-only**, and the BuildKit/ARG-injection safeguards remain.
The temporary candidate was stopped and reverted to the existing `main`
source pin; **zero Cloud containers were running** and public health
returned HTTP **503** afterward. The temporary MCP feature flags and
Access gate were removed. The earlier initial Docker build-history
exposure still needs scoped cache/registry assessment and credential
rotation disposition before public release.

**Remaining NOT VERIFIED:** two truly independent owner identities with
real cross-account isolation; **actual** ChatGPT, Claude and eligible
Gemini host connectors; a separately owner-approved and cold-reopen
verified Cloud WRITE/export path; the beta native text-deletion durability
issue [#1060](https://github.com/oaslananka/easyeda-mcp-pro/issues/1060);
and earlier credential-exposure disposition. At that pilot date, **PR #1057
was Draft** and **issue #850 remained on production HOLD**; Hosted maturity
was Experimental. The later owner-only acceptance above does not lift the
public-release HOLD.

[Full live acceptance evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/849#issuecomment-6888075039).

## Implemented and continuously tested

| Capability                                                                                            | Evidence level                                                  | Current state                              |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------ |
| Versioned relay message schemas                                                                       | Unit and deterministic property tests                           | Implemented                                |
| Pairing codes and user/session binding                                                                | Unit and fake-extension integration tests                       | Implemented                                |
| Session router and one-extension-session serialization                                                | Concurrency and integration tests                               | Implemented                                |
| Streamable HTTP client session isolation                                                              | HTTP MCP integration tests                                      | Implemented                                |
| OAuth protected-resource metadata and scope normalization                                             | HTTP transport tests                                            | Implemented                                |
| Read-tool routing through a paired fake extension                                                     | Streamable HTTP integration test                                | Implemented                                |
| Write/export/destructive approval request, retry, rejection, timeout, mismatch, and replay protection | Registry, gateway, extension-client, and HTTP integration tests | Implemented                                |
| Extension outbound relay client, heartbeat, and reconnect/backoff                                     | Extension unit tests                                            | Implemented                                |
| Owner-scoped persistent completed-call usage dashboard and sanitized terminal outcome log             | SQLite, authenticated portal, browser fixture and relay tests   | Implemented; live Cloud acceptance pending |
| Audit events with redaction boundaries                                                                | Gateway and observability tests                                 | Implemented                                |

The Cloud preview also maintains a persistent **per-owner MCP usage counter** in the existing
`hosted-cloud.sqlite` database. The account workspace shows total, successful and failed
**completed native-relay tool calls** and refreshes every 30 seconds while the
signed-in page is visible, with manual refresh still available. Concurrent
refreshes are deduplicated and the timer stops when the page is closed. One
sanitized terminal line reports each outcome and elapsed time. The counter does not count denied OAuth,
unpaired, insufficient-scope or approval-pending calls, and it does not store design
content, raw tool arguments, account tokens, project names or individual call history.
Native-tool errors/timeouts are counted as failed; a timeout does **not** prove
that an attempted write left EasyEDA unchanged. The first-party account-isolation,
persistence, dashboard and simulated relay tests pass, but the new usage display has
**not** yet undergone actual Hosted owner browser acceptance. It is not a billing meter.

The fake-extension tests prove protocol and policy behavior without claiming compatibility with an untested EasyEDA desktop runtime.

## Available deployment paths

### Established self-hosted HTTP path

A user can run the MCP server and EasyEDA Pro on the same always-on machine, keep the EasyEDA bridge on loopback, and expose only the OAuth-protected HTTP MCP endpoint through a reverse proxy or tunnel. This path does not require Remote Relay pairing because the bridge remains local to the server.

### Experimental paired relay path

A server configured with `MCP_BRIDGE_BACKEND=remote_relay` routes MCP tool calls to an outbound, paired extension session. Risky calls require a human decision in the EasyEDA extension and a bound one-time approval retry. This path remains experimental until the gates below have current evidence.

## Outstanding Beta gates

| Gate                                | Required evidence                                                                                                                                              | Status       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Hosted service deployment           | Maintainer-operated TLS endpoint, production OAuth/account linking, operational runbook, and rollback evidence                                                 | Not complete |
| Identity-provider validation        | Real issuer/JWKS/audience/scopes tested through the public deployment                                                                                          | Not complete |
| Project/session selection UX        | User-visible selection and revocation flows tested with multiple projects and clients                                                                          | Not complete |
| Hosted multi-client load validation | Bounded load/concurrency report including disconnect and reconnect behavior                                                                                    | Not complete |
| Live EasyEDA relay dogfood          | Disposable-project read, approved write, export, rejection, timeout, reconnect, and cleanup report bound to exact EasyEDA/extension/server versions and commit | Not complete |
| Incident and support readiness      | Alerting, audit retention, token/session revocation, operator escalation, and status communication exercise                                                    | Not complete |

A release or README must not upgrade the maturity label while any mandatory Beta gate lacks evidence. Documentation or fake-extension tests alone cannot clear the live EasyEDA relay dogfood gate.

## Tracked evidence and continuity

- [#391 — patch-release stabilization](https://github.com/oaslananka/easyeda-mcp-pro/issues/391) records the completed v0.35.3 publication, rollback, and release evidence.
- [#392 — exact EasyEDA runtime compatibility](https://github.com/oaslananka/easyeda-mcp-pro/issues/392) records the completed disposable-project live validation for v0.35.3.
- [#407 — solo-maintainer continuity and release recovery](https://github.com/oaslananka/easyeda-mcp-pro/issues/407) tracks the remaining continuity, recovery, and ownership-transfer controls.

The release and compatibility records are closed evidence. Continuity remains separately tracked so Remote Relay maturity cannot imply operational redundancy that the solo-maintainer project does not have.

## Status vocabulary

- **Planned:** design only; no callable path.
- **Experimental:** callable behind explicit configuration with documented limitations.
- **Beta:** externally usable with current live-runtime and hosted operational evidence, but with known limits.
- **Production-ready:** Beta evidence plus security review, service objectives, incident response, load evidence, and maintained runbooks.

## Related documents

- [Gateway architecture](./REMOTE_GATEWAY_DESIGN.md)
- [Deployment modes](./REMOTE_MCP_MODES.md)
- [Release-readiness evidence checklist](./REMOTE_RELEASE_READINESS.md)
- [Self-hosted setup](./SELF_HOSTED_REMOTE_MCP.md)
- [Remote security model](./REMOTE_SECURITY_MODEL.md)
- [Relay protocol](./EXTENSION_RELAY_PROTOCOL.md)
- [Tool approval policy](./TOOL_APPROVAL_POLICY.md)
