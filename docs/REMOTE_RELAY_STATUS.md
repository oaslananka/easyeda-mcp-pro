# Remote Relay implementation status

> **Canonical status source.** This page is the authoritative statement of Remote Relay maturity and implemented versus outstanding capabilities. Design documents and setup guides describe architecture or operation, but must link here instead of maintaining independent readiness claims.

## Current maturity: Experimental

`MCP_BRIDGE_BACKEND=remote_relay` is an implemented, explicitly selected runtime path. It is not the default and is not yet advertised as Beta or production-ready. Local bridge mode remains the supported default.

## Current Hosted Cloud deployment (2026-12-24 UTC, stable 1.32.0)

**Open to public sign-up by the operator's decision of 2026-12-24; maturity
remains Experimental.** Official stable
[1.32.0](https://github.com/oaslananka/easyeda-mcp-pro/releases/tag/easyeda-mcp-pro-v1.32.0)
was published by successful
[workflow 51484590975](https://github.com/oaslananka/easyeda-mcp-pro/actions/runs/51484590975)
from revision `ed619e78fe85a2aaac600ae29ae9b0a102238637`.
The published EasyEDA extension is **403,642 bytes**, SHA-256
`d1696a4a725e58de561700eb380592227dc10e2a42855c565e4906d7653ef491`, identical to
the [live-validated candidate](reference/easyeda-compatibility.md).

The Hosted Cloud service is pinned to immutable GHCR
`sha256:a8b44e1756ff895301d0821e69e8d9d17318674d3f31afab868f0e13fc75bdbf`,
upgraded in place with `deploy/cloud/update.sh`: consistent SQLite backup,
integrity check, image and local health verification. After the upgrade the
database passed `integrity_check`, the account-status, sign-in provider and
admin-log tables existed, and anonymous `/mcp`, `/cloud/api/me` and
`/cloud/api/admin/*` requests returned 401.

The host has since moved to images built from `main`, so the running revision
can be newer than the release above; the service reports it in the
`x-easyeda-revision` response header.

The [historical credential exposure](HOSTED_CLOUD_DEPLOYMENT.md#historical-credential-exposure-remediated)
was remediated on 2026-12-24: the signing secret and both provider secrets were
replaced, and everything issued under the old signing secret was deleted.
Independent-user, ingress and supported-editor acceptance are still not
evidenced.

Not exercised on this deployment: a signed-in administrator session, suspension
or deletion of a live account, editor reconnection and an authenticated MCP
request. See the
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
