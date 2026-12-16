# Remote tool approval policy

Remote tool approval protects the user from unintended project changes when a cloud MCP client or self-hosted remote endpoint controls an active EasyEDA session.

## Risk levels

| Risk level  | Examples                                                                                                                                                               | Default behavior                                                         |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Read        | list project, inspect netlist, read BOM, read DRC/ERC report, capture canvas image, run an offline SPICE simulation                                                    | Allowed after auth and pairing.                                          |
| Write       | add component, create net, edit wire, update PCB primitive, verify/cache a catalog device, run a compound schematic/layout workflow (place+wire, floorplan, autoroute) | Requires explicit approval.                                              |
| Export      | write Gerber, pick-and-place, PDF, netlist, manufacturing package, or route-context artifacts to the configured artifact directory                                     | Requires explicit approval; this is independent of local `confirmWrite`. |
| Destructive | delete, overwrite, bulk replace, publish/share, place order                                                                                                            | Requires stronger confirmation or is disabled by default.                |

## Classification boundary

The tool's documentation group is not an authorization decision. The runtime resolves the explicit
`sideEffect` metadata first:

- `artifact-write` maps to Remote Relay `export` risk;
- `design-mutation`, `local-state-write`, and `external-action` map to write/destructive policy based
  on the declared risk;
- `read-only` remains read-only even when a report is displayed in the export section.

Local `confirmWrite` protects EasyEDA design mutations. Remote export approval protects artifact
creation across a network trust boundary. They are deliberately separate controls.

## Scoped routine authorization (Hosted Cloud)

For explicitly allowlisted **routine design edits** and **local artifact exports**, one EasyEDA
native approval may authorize further eligible calls from the **same authenticated OAuth client**
to the **same paired device and selected native design**, while that authorization remains valid.
Writes and exports are independent grants. On the current source implementation, verified
Hosted Cloud consent has no fixed 30-minute prompt interval. Legacy/custom transport retains
its bounded grant behavior.

The initial MCP invocation still gets `APPROVAL_REQUIRED`. The native confirmation explicitly
describes the selected project and reusable scope. The MCP client retries the original
unchanged invocation once with `remoteApprovalId`; later eligible routine calls can proceed
without new native prompts. Ordinary transport rotation, including gateway restart, preserves
only an already authorized, exactly matching device and native document. Explicit removal,
changed selection, or a different OAuth consent generation does not inherit that grant.
An explicitly reused/stale `remoteApprovalId` never bypasses replay protection.
Pending approvals and one-use invocation grants remain expiring and session-bound.

This is **not** a bearer credential. The gateway rechecks the current OAuth identity, consent
generation and scopes, paired device, selected native document, and trusted tool metadata on
every invocation. A refreshed valid OAuth token with the same verified consent generation may
reuse native consent; an expired or revoked token cannot authorize a call. Different clients,
changed scope/consent, unknown native UUIDs, and high-risk tools do not inherit approval. Each
call still requires the normal tool-side `confirmWrite=true` when applicable. The source implementation stores exact selection and scoped consent in Hosted SQLite. A native mutation with no terminal response invalidates selection on reconnect; inspect its result before retrying.
Refer to the [canonical Remote Relay status](./REMOTE_RELAY_STATUS.md) for deployed behavior.

The reviewable allowlist includes routine schematic edits and project save, normal PCB trace
creation and snapshot-backed component transforms, and local artifact exports. Unverified
via dimensions, copper rebuilding, bulk deletion operations, raw API execution, external side
effects and unknown future tools retain per-action approval or remain blocked. These are
operation categories, not exemptions from validation, DRC/ERC or manufacturing-readiness checks.

MCP host annotations are explicit user-facing effect descriptions, not native grant
credentials. A reviewed routine field update or project save may overwrite data
and therefore advertises `destructiveHint: true`. Only the existing exact
allowlist of reviewed routine overwrites remains eligible for the same-design
native grant. High-risk tools, deletion, external actions and unreviewed
overwrites never inherit it. Host-side confirmations remain under the host's
control; native grant reuse does not bypass them.

Gerber, pick-and-place, PDF, netlist, 3D, ODB++ and DSN exports deliver bounded
inline bytes (up to 1 MiB) over Remote Relay, never shared server file paths.
Local delivery creates new files without overwriting: an explicit existing
destination is refused; default-name collisions receive a unique filename.
The export scope and independent native approval still apply. BOM local
native file delivery and fabrication-package folder replacement have distinct
overwrite-capable contracts and are advertised accordingly. The latter is
local-only. Neither a valid export nor a successful checksum is fabrication
approval.

## Approval prompt requirements

The extension approval prompt should show:

- requesting client or account,
- active EasyEDA project name or identifier,
- tool name and risk level,
- human-readable action summary,
- expected change list when available,
- approve, reject, and timeout outcomes.

## Gateway enforcement

The gateway must enforce approval policy before dispatching the final action to the extension. Approval state must be tied to:

- user identity,
- extension session,
- tool name,
- input hash,
- expiration time.

A previous approval must not authorize a materially different input payload.

## Default policy

- Read tools: no prompt after auth and pairing.
- Beginning a document transaction reserves an exclusive write lock. It requires
  project-write capability and the remote write approval boundary, even though
  creating an empty transaction does not edit a native primitive. Transaction
  status and validation remain read-only; actual rollback retains its native
  approval requirements.
- Allowlisted routine writes: one native approval per authenticated client and native project session (subject to the verified client, device, and selected design).
- Local artifact exports: a separate first native approval per authenticated client and native project session (subject to the verified client, device, and selected design).
- Other writes/exports: require a fresh native approval per action.
- Destructive/external actions: require stronger per-action approval or remain disabled.

## Audit events

Approval events should record:

- approval request id,
- user id or local operator id,
- session id,
- tool name,
- risk level,
- input hash,
- approve/reject/timeout,
- duration.

Secrets and raw project payloads must not be logged by default.
