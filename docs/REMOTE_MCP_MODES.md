# Remote MCP modes

> **Status authority:** [Canonical Remote Relay status](./REMOTE_RELAY_STATUS.md) is the
> authoritative source for current maturity and outstanding release gates. This document
> describes architecture, operation, or evidence requirements and must not be read as an
> independent readiness claim.

EasyEDA MCP Pro has **two supported user-facing modes**: account-free
**Local** (default) and optional **official Hosted Cloud**. The retained
Custom WSS relay is a legacy compatibility interface, not another
customer-facing product mode or required installation step.

## Mode matrix

| Mode                  | Primary use                      | Cloud account | Public endpoint                     |
| --------------------- | -------------------------------- | ------------- | ----------------------------------- |
| Local (default)       | Desktop MCP and private workflow | Not required  | None; loopback on the user's device |
| Official Hosted Cloud | Remote MCP clients and teamwork  | Required      | Maintainer-operated Cloud           |

## Local Mode

Local Mode keeps the current workflow:

```text
MCP client
  ↓
localhost MCP server
  ↓
EasyEDA bridge extension
  ↓
Open EasyEDA Web project
```

This mode keeps safe local defaults and binds the EasyEDA bridge listener to loopback unless
the operator explicitly configures otherwise. It is the default fallback and is not started
when `MCP_BRIDGE_BACKEND=remote_relay` is selected.

## Hosted Remote Mode

Hosted Remote Mode is the product-grade remote path:

```text
Claude Web / ChatGPT / remote MCP client
  ↓
https://easyeda-mcp-pro.oaslananka.dev/mcp
  ↓
Remote MCP Gateway
  ↓
Session Router
  ↓
Relay
  ↓
EasyEDA bridge extension
  ↓
Open EasyEDA Web project
```

The extension opens an outbound relay connection. The hosted gateway never connects directly to a user's local network.

### Cloud workspace connection and permission checks

The Cloud account page verifies the connected EasyEDA extension, explicitly
selected document and authorized MCP clients separately. If either the device
list or OAuth permission list becomes unavailable after a previously successful
read, the guide shows **Connection unavailable** or **Authorization
unavailable** rather than reusing a stale ready indication. Its sample
question is disabled until the respective **Refresh** succeeds. This is
conservative browser guidance, **not** a server-side revocation or proof the
underlying device disconnected. The Cloud gateway still independently
enforces the selected native project and current grants for every tool call.

When you return to an already open Cloud workspace tab after changing the
active EasyEDA document, Cloud rechecks the device/selected document **and**
MCP client Read permission immediately rather than showing the earlier
selected design until the next 30-second foreground poll. During the new
check, the prior "ready" guidance and Copy action are disabled until the
focused document is reverified. Background tabs do not poll. If concurrent checks complete out of order, only the newest
check may update the verified device state; an older answer cannot restore
a stale ready indication. Manual Refresh remains available after an error.

The suggested read-only first question follows the **currently verified**
selected document type: PCB and schematic use different examples, and an
unsupported or unknown document type uses a neutral one. The displayed
question and the Copy action share the same text. Changing the focused
document invalidates the old selection and disables Copy until the new
selection and MCP client Read access have been verified.

When the portal and installed extension both support connection references,
each linked connection card shows a short **Connection ref**. If two windows
have the same project name, compare that reference with **Cloud Connection
Status...** in the intended EasyEDA window before selecting or removing
access. It identifies the current connection, not a permanent device name:
after reconnecting, check the current reference. The source implementation
can restore an already selected exact native design on verified same-device
rotation, including a gateway restart. A changed design or unverified association
requires explicit selection. The reference is for display only, not a pairing
code, credential, or authorization input. Older extensions may not show it.

### Cloud BOM export delivery

In Hosted Remote mode, call `easyeda_bom_export` with `format: "csv"` or
`format: "json"` and **omit `filePath`**. After the separate `easyeda.export`
scope and native project-session approval, the MCP response carries BOM
content, MIME type and a suggested filename directly to the authorized client.
The MCP client must save that content as a local file; this response does
**not** automatically download onto the editor's machine. CSV formula-like
part fields are neutralized. Inline payloads are limited to 256 KiB; larger
BOMs and `.xlsx` require an explicit local export workflow.

Local MCP keeps its existing artifact-directory path behavior. Hosted Cloud
does not accept a client Windows path or silently write private BOM artifacts
to the Oracle server's filesystem as a fallback.

## Legacy custom-relay compatibility (not a product mode)

A pre-existing advanced Custom WSS relay may connect an operator-controlled
server. This is retained for backward compatibility, but is not offered as
a separately supported self-hosted product or a normal-user setup step.

```text
Remote MCP client
  ↓
https://mcp.user-domain.example/mcp
  ↓
User-managed tunnel, reverse proxy, or VPS
  ↓
EasyEDA MCP server
  ↓
EasyEDA bridge extension
  ↓
Open EasyEDA Web project
```

Tunnels provide reachability only. They do not replace authentication, pairing, origin validation, rate limiting, or approval controls.

## Common user journey

1. The user opens EasyEDA Web in a browser window.
2. The user activates the EasyEDA bridge extension.
3. Choose account-free Local (default) or explicitly opt into official Hosted Cloud.
4. Only Hosted Cloud needs sign-in, one-time device pairing and client consent; Local uses the existing loopback bridge.
5. Remote tool calls route to the paired EasyEDA project.
6. Read operations can run after auth and pairing.
7. In official Hosted Cloud, the first eligible routine project edit and
   the first local-artifact export each request separate native confirmation
   scoped to the authorized OAuth client/consent, paired device, exact native
   design and risk class. Routine work continues across verified same-client,
   same-device and same-design reconnects **without recurring time-only
   user prompts**. Destructive, high-risk, unrecognized and external actions
   still need individual native approval.
8. The first operation is retried with its one-use approval ID. Further
   eligible Hosted routine operations reuse their respective scoped native
   consents. Revocation, changed client/consent/design/risk, uncertain writes
   or replay fail closed. Custom/legacy transports may retain bounded grants;
   those legacy time limits are **not** the official Hosted user experience.
   Every design mutation still requires confirmWrite=true; internal temporary
   credentials rotate securely without forcing the user to pair again.

## Security responsibilities

| Responsibility              | Local                  | Official Hosted Cloud |
| --------------------------- | ---------------------- | --------------------- |
| Keep local binding safe     | Project                | Project               |
| Operate public TLS endpoint | N/A                    | Maintainer            |
| Enforce auth                | Optional local profile | Maintainer gateway    |
| Enforce pairing             | Optional local profile | Required              |
| Approve risky actions       | User                   | User + gateway        |
| Audit remote calls          | Optional               | Required              |

Legacy Custom WSS operators remain responsible for their own relay transport,
authentication, pairing, audit and high-risk approval policies; that
compatibility path is not an official hosted product.

## Related documents

- [Remote security model](./REMOTE_SECURITY_MODEL.md)
- [Relay protocol](./EXTENSION_RELAY_PROTOCOL.md)
- [Tool approval policy](./TOOL_APPROVAL_POLICY.md)
- [Legacy Custom WSS setup](./SELF_HOSTED_REMOTE_MCP.md)
- [Claude Web connector setup](./CLAUDE_WEB_CONNECTOR.md)
- [ChatGPT app integration plan](./CHATGPT_APP_INTEGRATION.md)
- [Observability model](./REMOTE_OBSERVABILITY.md)

## Official and Custom Cloud in the EasyEDA extension

The **MCP Bridge** menu is available in the Start Page, schematic and PCB editors:

- **Connect Local MCP** uses the local loopback MCP bridge (the default), including in EasyEDA Pro Web. A locally running MCP server is still required. No domain or Tunnel is needed when both run on the same computer.
- **Connect EasyEDA MCP Pro Cloud** requests a one-time pairing code from the signed-in Cloud portal at https://easyeda-mcp-pro.oaslananka.dev/cloud. Choose **Generate pairing code**, then **Copy code** (or manually select it if clipboard access is unavailable); paste it into the EasyEDA MCP Bridge input. The dashboard shows a countdown and hides expired codes; generate a new one if it expires. While the pairing code is valid, Cloud automatically refreshes the device list every few seconds. Cloud stops code polling and hides the code only when the server confirms that this specific code was consumed, or that it is expired or unavailable. **Code used** describes consumption, not live device connectivity. Device renewal and unrelated pairing do not consume the displayed code. Check the live device list, then choose **Use this PCB** or **Use this schematic** for the intended focused document; **Refresh connections** remains available if the automatic refresh fails. Switching documents within the same project requires selecting the new document again. The official relay endpoint is wss://easyeda-mcp-pro.oaslananka.dev/remote/relay **and is preconfigured**; users never enter this WSS URL for the official Cloud. ChatGPT, MCPJam and other MCP clients instead use https://easyeda-mcp-pro.oaslananka.dev/mcp. **Connect Custom Cloud (WSS)…** accepts a user-supplied secure wss:// endpoint (for example wss://my-cloud.example/remote/relay) plus that server's one-time pairing code; Custom never silently overwrites the official Cloud endpoint. Cloud access is always opt-in and **Local MCP remains the default**. After entering a one-time Hosted Cloud pairing code, EasyEDA asks separately whether to **Remember device** or **This session only** (the default on decline or if native confirmation or Web Crypto is unavailable). The released 1.26.4 implementation stores a revocable P-256 signing key only after explicit Remember consent and successful pairing. Each reconnect signs a fresh, short-lived socket challenge; the server keeps the public key, not a reusable remembered bearer. The device association remains until revoked, with no daily pairing prompt. A previously selected exact native design and its scoped routine consent can survive editor and gateway restart when the same device, design and current OAuth consent are verified. This is not an OS keychain: access to EasyEDA profile data can expose the private key, so shared/untrusted profiles should stay session-only. Local MCP remains available. The prior 23-hour opt-in and 24-hour rotating bearer remain supported only as legacy bounded trust; they are not silently upgraded to indefinite trust. A user may enroll a remembered signing key at their next explicit pairing. Device revocation, changed design, changed OAuth consent, and ambiguous mutation results do not restore previous permissions. An explicit Disconnect/Connect Local erases remembered trust when native storage allows it; if clearing fails, revoke device access in Cloud. Before a new Hosted or Custom connection, clear and read back previous trust, including pending saves. Custom Cloud stays session-only. A real owner-only 2026-11-14 pilot passed native code pairing, Google login,
  PKCE `easyeda.read`, owner-selected PCB and a remotely routed MCP read of an
  **empty** disposable PCB (0 components); consent revocation also passed.
  A separate populated PCB passed 33/33 reads in **Local mode**, and
  a subsequent real Hosted WSS / OAuth `easyeda.read` pilot using the
  same disposable design returned **33/33 actual components with IDs
  and coordinates**. Wrong-project and missing-authentication calls
  were rejected; grant revocation also invalidated the old bearer token.
  Cross-owner/multi-client isolation, document switching/reconnect and
  GitHub login remain unverified; the public rollout is on HOLD.
- **Connect Custom Remote... (Experimental)** requests a self-hosted WSS Relay URL and a short-lived EDA-XXXXXXXX pairing code previously obtained from an authenticated Relay gateway. This uses the existing remote session/approval protocol; it does **not** accept a public MCP /mcp URL as a WebSocket Relay endpoint.
- **Disconnect Cloud**, **Cloud Connection Status...** and **Connect Local MCP** let the user inspect or return from the experimental mode. Switching modes closes the previous transport. **The one-time pairing code is never persisted** in extension settings or placed in the relay URL. After explicit Disconnect, revoked device trust, or a session-only editor restart, generate a fresh code. An explicitly remembered signing key can authenticate automatically when the editor restarts; the same selected design and scoped routine permission may be restored. Cloud revocation invalidates the server-side association regardless of local storage clearing.

**After installing or updating MCP Pro Bridge:** save any unsaved EasyEDA edits and reload the editor tab before pairing. EasyEDA may keep the previous extension code running until the editor is reopened, even if Extension Manager displays the newly imported version. An extension previously used in session-only mode needs a fresh one-time Cloud pairing code; an explicitly remembered and still valid Hosted device can resume once its updated extension is activated. If the device or native design is different, explicitly select the intended PCB or schematic. Official deployed 1.26.4 can recover the verified exact previous design after authenticated reconnect. That behavior, including continuous routine consent across cold restart, passed real Linux EasyEDA Pro 4.1.128 owner tests. Other platforms and changed identities remain separate acceptance boundaries. Do not mistake a connected device for authorization to a specific design.

Only endpoints with the secure WSS scheme, a hostname, optional valid port and path are accepted; credential-bearing URLs, fragments and query parameters are rejected. The extension first uses EasyEDA's native `sys_Dialog.showInputDialog` for the one-time code, and `sys_WebSocket.register/send/close` for the outbound WSS connection; neither requires browser `prompt()` or a browser `WebSocket` constructor in the main extension process. `showInputDialog` is a version-sensitive **beta API** and is capability-checked; older browser-based test clients may use their native browser fallback. A cancelled code dialog or one whose answer arrives after switching to Local never connects. External Interactions permission must be enabled in the EasyEDA Extension Manager; if permission is rejected, the extension returns to Local selection instead of endlessly retrying.

EasyEDA Pro 3.2.209's native WebSocket uses the fixed desktop Origin https://client. The gateway accepts only this exact native Origin on the /remote/relay endpoint, not on the generic /session path. Other external origins still require an explicit allowlist and a valid Host. This is transport compatibility, not authentication: an unpaired session cannot read or mutate a project, and owner identity, single-use pairing, scopes, selected native document and approvals remain mandatory.

The official Cloud is an **owner-restricted Experimental pilot**, not a
general-availability service. See [Canonical Remote Relay status](./REMOTE_RELAY_STATUS.md)
for dated, version-specific live evidence and the remaining public-rollout
acceptance gates. The owner-pilot records include real provider sign-in,
selected-document reads, approved disposable schematic writes with cold
reopen, native-approved exports and bounded second-account READ denial.
These observations do not establish every client, editor release, independent
user journey, remembered-device recovery, or credential-rotation scenario.

If the OAuth client is connected but the editor is offline, reconnect the
device before issuing design commands. The source implementation can restore the previous exact document and
scoped routine consent on verified same-device rotation, including a gateway
restart. After a changed design or ambiguous native operation, explicitly select the
intended schematic or PCB; pending and one-use approvals are never restored. Check the current status before
retrying a potentially applied write. Local MCP remains account-free and the
default.
