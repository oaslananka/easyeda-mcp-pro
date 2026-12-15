# Extension relay protocol

> **Status authority:** [Canonical Remote Relay status](./REMOTE_RELAY_STATUS.md) is the
> authoritative source for current maturity and outstanding gates. This document describes a
> protocol, test plan, observability model, or security boundary and does not independently upgrade
> the relay beyond Experimental.

**Current status:** the wire protocol and envelope shapes below are implemented
(`src/remote/protocol.ts`, `easyeda-bridge-extension/src/remote-client.ts`) and covered by
unit and real Streamable HTTP MCP integration tests. In `remote_relay` mode, an `/mcp`
tool call can produce `approval_request` and `tool_request` messages for a paired fake
extension without starting the local bridge listener. `RemoteRelayClient` includes
reconnect/backoff, heartbeat liveness, status diagnostics, EasyEDA bridge dispatch, and
an explicit confirmation-dialog callback for approval decisions. Live EasyEDA relay
dogfood and hosted deployment remain Beta gates.

The relay protocol carries authenticated gateway requests to an opted-in EasyEDA bridge extension session. The extension uses an outbound connection and does not expose a local listener to the public internet.

## Goals

- Route tool requests to the correct active EasyEDA session.
- Keep the extension connection user-visible and opt-in.
- Support protocol versioning and safe rejection of unsupported messages.
- Carry approval requests and tool responses with consistent envelopes.

## Connection lifecycle

```text
extension starts Remote Relay Mode
  ↓
register_session
  ↓
gateway validates pairing/auth state
  ↓
heartbeat loop
  ↓
tool_request / approval_request / tool_response
  ↓
session expires, disconnects, or user disables remote mode
```

## Envelope shape

Every relay message should include:

```json
{
  "protocolVersion": "2026-07-remote-relay-v1",
  "messageId": "msg_...",
  "type": "tool_request",
  "sessionId": "sess_...",
  "timestamp": "2026-07-03T00:00:00.000Z"
}
```

## Message types

| Type                 | Direction                   | Purpose                                                       |
| -------------------- | --------------------------- | ------------------------------------------------------------- |
| `register_session`   | Extension → Gateway         | Register extension version, mode, and active EasyEDA context. |
| `session_registered` | Gateway → Extension         | Confirm pairing and advertise an optional bounded frame cap.  |
| `heartbeat`          | Both                        | Keep connection alive and measure liveness.                   |
| `tool_request`       | Gateway → Extension         | Request a tool action after auth, routing, and policy checks. |
| `tool_response`      | Extension → Gateway         | Return success, structured output, or safe error.             |
| `approval_request`   | Gateway/Extension → User UI | Present a risky action for explicit approval.                 |
| `approval_result`    | Extension → Gateway         | Return approve/reject/timeout.                                |
| `session_closed`     | Both                        | Close a session intentionally.                                |
| `error`              | Both                        | Return protocol, routing, or execution errors.                |

The gateway may advertise `maxPayloadSize` in `session_registered` (an integer
between 1 KiB and 10 MiB). The native extension accepts this bound **only**
after the session is paired; it uses its local default if the field is absent,
invalid, or the session disconnects. This enables approved binary exports to
observe the remote transport budget without relaxing OAuth, device pairing,
project focus, or action-specific approval. Larger payloads still fail closed.

A successful owner-initiated **Remove access** revocation sends the active
extension an error envelope with SESSION_REVOKED code and the exact
session ID before closing the relay socket. The extension must immediately
clear its in-memory resume credential, show a new-pairing-code instruction
and stop retrying. Revocation remains authoritative even when the old
socket cannot receive the notification; subsequent resume is rejected.
Messages for another session ID must not change the current connection.

For Hosted Cloud, the signed-in owner dashboard uses the existing stable
device association ID for **Remove access** when available. A reconnect
can rotate the relay session ID while the confirmation is open; revocation
must atomically target the same owner-bound association and invalidate its
current session, including when the device is offline. The stable ID is
not an authentication credential or a routing target. Project selection,
OAuth scopes and native approvals remain bound to their existing session
and identity checks. Older session-based removal requests remain supported.

## Approval handshake

Risky operations are approved at the complete MCP tool-invocation boundary, not separately
for each internal bridge call:

1. The first MCP call omits `remoteApprovalId`.
2. The gateway binds a pending approval to the authenticated user, paired session, MCP tool,
   and hash of the effective parsed input.
3. The gateway sends `approval_request`; the extension displays an EasyEDA confirmation
   dialog and replies with `approval_result` (`approved`, `rejected`, or `timeout`).
4. The MCP response remains fail-closed and includes the approval ID.
5. The client retries the same MCP call with `remoteApprovalId`.
6. An approved retry receives a private server-side grant for that handler invocation. The
   grant is never accepted from public HTTP input and is revoked when the handler finishes.

Changed input, wrong user/session, pending/rejected/timed-out decisions, replay, disconnect,
or a missing approval UI must fail before any risky bridge dispatch.

## Tool request fields

A `tool_request` should include:

- `toolName`
- `riskLevel`
- `requiresApproval`
- `input`
- `inputHash`
- `activeProjectHint`
- `deadlineMs`

## Live project identity and heartbeat compatibility

The current extension sends a heartbeat every 15 seconds with `source: "extension"`
and its currently visible `activeProject`. It sends `activeProject: null` when
no editor project is visible. The gateway updates the registered session's
project context and acknowledges once with `source: "server"`. The extension
must **not echo this acknowledgement**. The gateway ignores source-less
heartbeat echoes to avoid an uncontrolled feedback loop. Older clients that
omit project context do not implicitly clear it.

For official Hosted Cloud, `activeProject` and `activeProjectHint` carry
the native `projectId` **and** `documentId` returned by the read-only
EasyEDA Pro focus APIs (`dmt_Project.getCurrentProjectInfo` and
`dmt_SelectControl.getCurrentDocumentInfo`). These APIs are version-sensitive
and the latter is documented as beta. A missing API, mismatched parent-project
UUID, unrecognized document type, or unresolved focus gives no hosted
selection authority. The gateway refuses project selection unless both
UUIDs exist. Changing to another document inside the same project requires
re-selection: the document UUID is part of the selected-project identity.
Custom Remote retains its legacy title/URL fallback when native APIs are
unavailable; Local mode needs no Cloud identity.

Before executing a tool, the extension separately checks the gateway's
`activeProjectHint` against its _current_ editor project, rather than trusting
a potentially stale registration or heartbeat. Write/export approvals also
fail without a matching current project. A mismatch returns
`PROJECT_INACTIVE`; the user must select the correct project again in Cloud.

The EasyEDA main extension sandbox uses the platform's own
`sys_Dialog.showInputDialog` (beta, capability-checked) and
`sys_WebSocket.register/send/close` to create authenticated outbound WSS
sessions; it does not require browser `prompt()` or constructible
`WebSocket`. Native register may invoke its open callback before return,
so registration is delivered only after the client installs handlers.
Distinct native socket IDs are allocated per retry; a 12-second open
deadline and the normal heartbeat watchdog close stalled sockets.
A missing/denied native transport is an actionable setup error that does
not repeatedly reconnect or silently downgrade to cleartext.

Proactive session renewal gives an in-flight native tool response time to
finish within the existing session lifetime. The extension rechecks at bounded
intervals and closes no later than the scheduled expiry; this does not extend
a credential, restore document selection, or retry a possibly applied write.
An interrupted mutation still requires independent read-back before retry.

Pairing codes are single-use. A dropped connection cannot reuse the same
code to regain owner access; the extension reports a clear re-pair action
rather than continually retrying an unpaired session. Cloud is still
Experimental: these are protocol and simulated-extension guarantees, not
live **Hosted Cloud** EasyEDA acceptance.

## Failure handling

The extension and gateway must reject:

- unsupported protocol versions,
- messages for unknown sessions,
- Explicitly remembered Hosted devices in the candidate use a P-256 signing key stored in the EasyEDA profile (not an OS keychain). Before registration the extension requests a `device_challenge_request`; the server returns a random, one-use socket-bound `device_challenge` with a 60-second internal deadline. Registration carries `deviceProof` (raw uncompressed public key and P1363 ECDSA-SHA256 signature, hex encoded) over the domain-separated challenge and public key. Initial key enrollment also requires an unused owner pairing code; subsequent key authentication requires the same unrevoked device association. No persistent bearer is returned for key-bound devices. Each socket session remains bounded and is renewed transparently. Old/session-only clients continue bounded, rotating SHA-256-hashed bearer credentials; prior limited trust is never silently upgraded. Owners can revoke online or offline devices. Verified reconnect, including gateway restart, can recover only the exact previously selected native design and routine consent for the current OAuth consent generation. Pending/one-use approval, changed design, replayed proof, revoked device and ambiguous dispatch do not inherit authorization. Private keys never leave the extension profile.
- tool requests before pairing,
- approval-required actions without a matching invocation grant or legacy direct approval,
- rejected, timed-out, mismatched, or replayed approval IDs,
- risky sessions whose extension exposes no approval UI,
- messages with malformed envelopes,
- requests after user disables Remote Relay Mode.

## Compatibility

Protocol changes must be versioned. The gateway should keep a small compatibility window when practical, but unsupported versions must fail safely with an actionable error.
