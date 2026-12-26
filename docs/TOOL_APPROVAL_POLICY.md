# Remote tool approval policy

Remote tool approval protects the user from unintended project changes when a cloud MCP client or self-hosted remote endpoint controls an active EasyEDA session.

The risk level decides which OAuth scope a call needs. Whether EasyEDA also prompts depends on the
deployment: see [Hosted Cloud](#hosted-cloud-permissions-instead-of-prompts). The "Default behavior"
column below describes self-hosted and custom relay deployments.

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

A tool with `risk: 'medium'` needs `easyeda.read` only if it declares that it changes nothing: no
`confirmWrite`, no mutating side effect, and an explicit `sideEffect: 'read-only'` or
`readOnlyHint: true`. This covers DRC, ERC, BOM validation and similar analysis. The native checks may
refresh the DRC panel that EasyEDA shows, but they do not change design data. A medium-risk tool
that declares nothing, or contradicts itself, still needs `easyeda.write`. Opening, activating or
capturing a document can switch the visible page, so those tools keep their UI effect hint.

Local `confirmWrite` protects EasyEDA design mutations. Remote export approval protects artifact
creation across a network trust boundary. They are deliberately separate controls.

## Hosted Cloud: permissions instead of prompts

In the official Hosted Cloud the owner grants `easyeda.read`, `easyeda.write`, `easyeda.export` and
`easyeda.project_admin` separately on the OAuth consent screen, and the AI app applies its own
per-tool permissions on top. For reviewed operations covered by those scopes **EasyEDA does not ask
again**:

- analysis and checks that change nothing (DRC, ERC, BOM validation and similar);
- local exports (Gerber, BOM, PDF, netlist, pick-and-place, 3D);
- opening, activating and creating projects and documents, and document transactions;
- schematic placement, wiring, properties and layout;
- PCB placement, routing, outline, copper and updating the PCB from the schematic.

EasyEDA still asks, once per call, before:

- deleting components or primitives, including a batch that contains a deletion;
- closing a project;
- changing library metadata;
- raw API or code execution;
- external actions, and any tool that has not been reviewed.

### What the consent page preselects

The page offers two choices. **Check and edit** is preselected and grants every permission the app
requested and the page can explain. **Only check** leaves out changes, exports and advanced edits.
Every single permission stays visible and can be switched under **See or change each permission**. A
scope the service does not know is shown by its code and is never preselected. Nothing is granted
until the signed-in owner presses **Allow**, and an app never receives a scope it did not request.

The owner is told on the page that the AI app has its own per-tool settings, and that EasyEDA asks
again before deletions.

The exact list is `CLIENT_CONSENT_OPERATIONS` in `src/tools/registry.ts`, taken from trusted tool
metadata, never from an MCP argument. A new mutating tool keeps the EasyEDA prompt until it is added
there. This skips only the prompt: the gateway still checks the OAuth identity, consent generation
and scopes, the paired device, the selected native document and `confirmWrite=true` on every call,
and it issues the same one-use invocation grant. The trade-off is that an AI app holding Write can
change the open design without a second confirmation inside EasyEDA.

A prompt that is shown stays valid for five minutes. It is bound to the exact call, and the MCP
client retries that call once with `remoteApprovalId`.

## Scoped routine authorization (self-hosted and custom relays)

For explicitly allowlisted **routine design edits** and **local artifact exports**, one EasyEDA
native approval may authorize further eligible calls from the **same authenticated OAuth client**
to the **same paired device and selected native design**, while that authorization remains valid.
Writes and exports are independent grants with a bounded duration.

This is **not** a bearer credential. The gateway rechecks identity, scopes, paired device, selected
native document and trusted tool metadata on every invocation. Different clients, changed scope,
unknown native UUIDs and high-risk tools do not inherit approval. A native mutation with no terminal
response invalidates selection on reconnect; inspect its result before retrying.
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
The export scope still applies. BOM local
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
- Official Hosted Cloud: reviewed operations covered by the granted scopes run without a prompt;
  the sensitive operations listed above prompt once per call.
- Self-hosted and custom relays:
  - Beginning a document transaction reserves an exclusive write lock. It requires project-write
    capability and the remote write approval boundary, even though creating an empty transaction
    does not edit a native primitive. Transaction status and validation remain read-only.
  - Allowlisted routine writes and, separately, local artifact exports: one native approval per
    authenticated client and native project session.
  - Other writes and exports: a fresh native approval per action.
  - Destructive and external actions: stronger per-action approval, or disabled.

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
