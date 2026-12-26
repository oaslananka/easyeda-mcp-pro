# Remote Relay implementation status

> **Canonical status source.** This page is the authoritative statement of Remote Relay maturity and implemented versus outstanding capabilities. Design documents and setup guides describe architecture or operation, but must link here instead of maintaining independent readiness claims.

## Current maturity: Experimental

`MCP_BRIDGE_BACKEND=remote_relay` is an implemented, explicitly selected runtime path. It is not the default and is not yet advertised as Beta or production-ready. Local bridge mode remains the supported default.

## Current Hosted Cloud deployment (2026-12-26 UTC, stable 1.34.0)

**Open to public sign-up by the operator's decision of 2026-12-24; maturity
remains Experimental.** Official stable
[1.34.0](https://github.com/oaslananka/easyeda-mcp-pro/releases/tag/easyeda-mcp-pro-v1.34.0)
was published by successful
[workflow 51997051064](https://github.com/oaslananka/easyeda-mcp-pro/actions/runs/51997051064)
from revision `ec3761ccd751384d1fa759a84b7d76402c8f63f3`.
The published EasyEDA extension is **366,833 bytes**, SHA-256
`f64d4ce4d9d4327fd71c06688ddc703e62ee1c011f9ef213889a3cb828c78c11`, identical to
the [live-validated candidate](reference/easyeda-compatibility.md).

The Hosted Cloud service runs the same revision from immutable GHCR
`sha256:f79ba6cdf2413f6c7f5425c40a196f0af858b4f2500542c5d6d9ce5cbc8aa45d`,
published by
[Deploy Cloud run 51998358357](https://github.com/oaslananka/easyeda-mcp-pro/actions/runs/51998358357).
The host pulls that image and applies it with `deploy/cloud/update.sh`:
consistent SQLite backup, integrity check, image and local health verification.
After the upgrade the service reported the revision in its `x-easyeda-revision`
response header, anonymous `/mcp`, `/cloud/api/me` and `/cloud/api/admin/*`
requests returned 401, and the operator's EasyEDA web editor reconnected without
a new pairing code.

Images are built from `main`, so the running revision can be newer than the
release above; the response header is authoritative.

The [historical credential exposure](HOSTED_CLOUD_DEPLOYMENT.md#historical-credential-exposure-remediated)
was remediated on 2026-12-24: the signing secret and both provider secrets were
replaced, and everything issued under the old signing secret was deleted.
Independent-user, ingress and supported-editor acceptance are still not
evidenced.

Not exercised on this deployment: a signed-in administrator session, suspension
or deletion of a live account, and an authenticated MCP request. The last
authenticated requests, from the operator's account, ran on revision
`14441491f1180e2a6fe94f6bc6e931b60d04e303`, which differs from this release only in
version numbers, the changelog and compatibility records. See the
[deployment adapter](https://github.com/oaslananka/easyeda-mcp-pro/tree/main/deploy/cloud),
[privacy and support](guide/privacy-and-support.md) and
[official directory readiness](guide/official-directory-readiness.md).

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
