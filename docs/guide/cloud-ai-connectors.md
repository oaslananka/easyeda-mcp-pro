# Connect EasyEDA MCP Pro Cloud to AI agents

> **Status:** The real-editor owner-pilot acceptance in
> [#850](https://github.com/oaslananka/easyeda-mcp-pro/issues/850) is **closed**.
> Hosted Cloud is open to anyone who signs in with GitHub or Google. It is
> **Experimental**, with no uptime commitment; read the
> [terms](hosted-terms.md) and [privacy policy](privacy-and-support.md). See
> [Canonical Remote Relay status](../REMOTE_RELAY_STATUS.md) for the exact
> deployed version and what has not been verified yet.
> Local MCP remains account-free.

## One MCP endpoint, multiple agent hosts

Sign in once at the Cloud site, then point a compatible MCP client at:

`https://easyeda-mcp-pro.oaslananka.dev/mcp`

Hosted Cloud requires HTTPS Streamable HTTP, OAuth 2.1 authorization
discovery, PKCE, resource-bound access tokens, and a paired EasyEDA Pro
extension with a real schematic or PCB selected through **Follow active design** or a fixed document selection. The local
MCP server stays account-free and offline by default.

### Which AI apps can sign in

The Cloud identifies AI apps by their published client metadata document
(CIMD). It does not offer Dynamic Client Registration, so an app that needs that
cannot sign in yet. "Sign-in starts" means that on 24 December 2026 the server
accepted the app's client identity and showed the sign-in page. It does not mean
that every tool was exercised from that app.

| App                                | State on 24 December 2026                                                                                                | How to add `https://easyeda-mcp-pro.oaslananka.dev/mcp`                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Claude (web, desktop, mobile)      | Sign-in starts                                                                                                           | **Settings → Connectors → Add custom connector** and paste the URL.                                     |
| Claude Code                        | Sign-in starts                                                                                                           | `claude mcp add --transport http easyeda <URL>`                                                         |
| ChatGPT                            | Sign-in starts                                                                                                           | At chatgpt.com/plugins choose **+ → Add custom MCP server**. Workspace policies apply.                  |
| Codex CLI                          | Not checked. Its documentation lists CIMD support.                                                                       | `codex mcp add easyeda --url <URL>`, then `codex mcp login easyeda`                                     |
| Antigravity (app, CLI, IDE 2.6.0+) | Sign-in starts                                                                                                           | `agy mcp add --type http easyeda <URL>`, or set `serverUrl` in `~/.gemini/config/mcp_config.json`.      |
| VS Code                            | Sign-in starts                                                                                                           | In `.vscode/mcp.json`: `{"servers":{"easyeda":{"type":"http","url":"<URL>"}}}`                          |
| Cursor                             | Unverified. The server accepts Cursor's metadata document, but Cursor had not announced CIMD support.                    | Use the one-click button in the Cloud workspace. If sign-in fails, use [Local MCP](getting-started.md). |
| Grok (grok.com, Grok Build)        | Unverified. No sign-in was attempted from Grok.                                                                          | Add the URL as a custom connector.                                                                      |
| Gemini app                         | Unverified. The server accepts Gemini's client document and Google's signing keys; no completed sign-in is recorded yet. | On gemini.google.com add a custom app under **Connected Apps** and enter the URL.                       |
| Gemini CLI                         | Not yet. It needs Dynamic Client Registration or a registered client.                                                    | Google has replaced it with Antigravity CLI for unpaid users.                                           |

### Public agent discovery (no design access)

The Cloud site also offers **public, read-only descriptions** for MCP clients,
search engines and agents. These do not authenticate a client or authorize any
EasyEDA design operation:

- [llms.txt](https://easyeda-mcp-pro.oaslananka.dev/llms.txt) and [llms-full.txt](https://easyeda-mcp-pro.oaslananka.dev/llms-full.txt) — human-readable product/connection references.
- [Public Markdown overview](https://easyeda-mcp-pro.oaslananka.dev/index.md), [sitemap](https://easyeda-mcp-pro.oaslananka.dev/sitemap.md) and [glossary](https://easyeda-mcp-pro.oaslananka.dev/glossary.md) — readable summaries and terminology.
- [agents.json](https://easyeda-mcp-pro.oaslananka.dev/agents.json), [agent-permissions.json](https://easyeda-mcp-pro.oaslananka.dev/agent-permissions.json) and [OpenAPI](https://easyeda-mcp-pro.oaslananka.dev/openapi.json) — discovery of the **existing** protected MCP transport and OAuth/resource boundaries. The OpenAPI document is a narrow public discovery description, not a REST replacement for MCP.

Only these documentation paths are intended for unauthenticated reading.
The Cloud workspace, device management and `/mcp` continue to enforce their
own OAuth/session, project and native-approval boundaries. Discovery does **not**
claim A2A, commerce/checkout or other unsupported protocols.

Set `MCP_APPS_ENABLED=true` on Hosted Cloud to expose the standard read-only
project-review MCP Apps widget. The underlying tools still work without a UI.

Set `MCP_V2_EXPERIMENTAL=true` on the Hosted runtime to serve both
`2025-11-25` (sessionful) and `2026-07-28` (stateless) protocol eras. This
does not grant access or remove any legacy capability. In 2026 requests the
client supplies `Mcp-Method`, per-request version metadata and no
`MCP-Session-Id`. Use the official SDK, not simulated JSON-RPC envelopes.

| Host                        | Where to connect                                                                                                              | Platform caveat                                                                                                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ChatGPT**                 | Plugins → Add custom MCP server; enter the HTTPS URL, authenticate, inspect tools, then perform a project-scoped read.        | Custom MCP tools can read and write when workspace permissions allow; EasyEDA native writes still require explicit approval and live persistence acceptance.                                       |
| **Claude web**              | Customize → Connectors → Add custom connector; enter the URL and use its OAuth client identity or the registered client flow. | Claude connects from Anthropic's public cloud over HTTPS port 443; private VPN or browser-only Access is insufficient. Claude Free allows one custom connector; live acceptance is still required. |
| **Gemini web**              | Settings → Connected Apps → Custom apps; enter the URL and authorize it. Inspect schemas in Gemini Developer Mode.            | Google decides which accounts and languages have custom apps; check its help page linked below.                                                                                                    |
| **Gemini API / Enterprise** | Configure the remote Streamable HTTP MCP tool or enterprise connector and its OAuth separately.                               | This is **not** the same integration path as consumer Gemini web.                                                                                                                                  |

### Try it without installing anything

An account without a linked editor can start with the **sample board**: a recorded
EasyEDA design with six faults planted on purpose. Choose it on the permission page
of your AI app, or with **Use the sample board** in the Cloud workspace. Then ask the
app to check the board.

- It is a recording, not a live editor, and not your design. Every tool result says so.
- Read access is enough for all checks on it. Changes and exports are refused with
  `SAMPLE_BOARD_READ_ONLY`, whatever the app was granted.
- Data that was not recorded is refused, not made up. Supplier lookups are not part of it.
- It is used only after you choose it. An editor that is missing or offline still
  returns an error, never sample data.
- It ends when you link a new editor, select a design of your own, or choose
  **Stop using the sample board**. Your calls on it do not count as usage.

### First real user journey

1. Sign in to Hosted Cloud, install the extension version reviewed for the hosted deployment
   in an isolated EasyEDA Pro profile, and pair it using a one-time code.
2. The first linked editor follows its active design automatically when paired
   using the Cloud setup flow. For existing or multiple editor connections, choose
   **Follow active design** once in Editors, or pin a particular document instead.
   Verify that the project and account identity match the intended native editor.
   Focus changes within a followed editor update the selected document after its
   verified heartbeat. Start a new tool call after switching; an in-flight call
   cannot silently continue on a different design. A pending approval does not
   transfer. An unknown focus or unresolved native mutation stops routing;
   after an ambiguous write, inspect the editor and explicitly select the design
   again. Existing fixed selections stay fixed until the owner changes them.
3. Link the agent using only `easyeda.read`; first call `easyeda_health_check`.
   **MCP OAuth connected does not mean EasyEDA is connected.** The diagnostic
   reports `bridge_connected: false` and `status: degraded` until the owner's
   paired, focused project is reachable. After that check passes, verify
   read-only schematic/PCB inventory on a **disposable** project.
4. Revoke client access and confirm the old token cannot read again. Cross-account
   tenant isolation is covered separately by synthetic automated regression tests,
   not a mandatory long-running manual prerequisite for a usable owner workflow.
5. For a separately authorized disposable write, require native
   `confirmWrite`, then cold-reopen the design
   to verify disk persistence. Do not treat an API response `true` or an
   in-memory change as proof.

**Current write limitation:** In EasyEDA Pro 3.2.209, beta
`SCH_PrimitiveText.delete` followed by native save acknowledged success
but did not persist the deletion across editor restart. The tool refuses
that path; it is tracked in #1060. Do not bypass with direct SQLite edits.

## Official directory publication

See [official directory readiness](official-directory-readiness.md) for the ChatGPT
and Claude requirements, review fixtures, and remaining independent acceptance gates.
See [privacy and support](privacy-and-support.md) for current data handling,
revocation controls and account-deletion limitations.

## Test with MCPJam

[MCPJam CLI](https://www.mcpjam.com/features/cli) can run free
transport, OAuth and schema checks without a paid LLM. Use a separate
test profile; do not paste access tokens, client secrets or real user
design data in logs or GitHub issues. Use a temporary loopback HTTP
server for early checks and **repeat on the actual HTTPS endpoint** for
real hosted acceptance.

```bash
npx --yes @mcpjam/cli@latest --no-telemetry server doctor --url http://127.0.0.1:PORT/mcp
npx --yes @mcpjam/cli@latest --no-telemetry compat --url http://127.0.0.1:PORT/mcp
```

**MCPJam web Inspector:** Add an HTTPS server using the official `/mcp`
URL, select **OAuth**, then open **Advanced Settings** and set
**Scope Override** to `easyeda.read` **before authorizing**. Its default
authorization request may include `easyeda.write`, `easyeda.export` and
`easyeda.project_admin` as well as read access. **Deny** any unexpectedly
broad consent request, correct the scope override, and verify the real
consent page lists **only** `easyeda.read` before selecting Allow.

The first owner-only MCPJam web pilot on 2026-11-15 completed CIMD/PKCE OAuth,
83-tool discovery, MCP Apps resource discovery and a health call. That
**earlier** pilot had no native editor paired. In a subsequent pilot on exact
PR #1057 commit `f1c9b70`, real MCPJam and the owner-paired **EasyEDA Pro
3.2.209** extension returned **33 populated PCB components** and **34
schematic component records** from a user-selected disposable design.
The same connected MCPJam client got `SESSION_UNPAIRED` after the owner
clicked **Remove access**; a revoked OAuth bearer was separately rejected
with **HTTP 403**. The preview was then stopped and its temporary settings
removed. These results **do not** prove a second independent user, any
actual ChatGPT/Claude/Gemini host account, or durable native Cloud WRITE.
See [the verified live run](https://github.com/oaslananka/easyeda-mcp-pro/issues/849#issuecomment-6888075039).

For Hosted Cloud, inspect OAuth protected-resource and authorization-server
discovery, then test 2025 and 2026-era connections with DCR and CIMD
where supported. Sign in with a specifically authorized test account.
An unauthenticated 401 is **correct** for protected MCP endpoints; an
anonymous local test is not a real OAuth acceptance.

Acceptance rows to record separately: `tools/list`, `tools/call`,
`resources/list`, `prompts/list`, optional MCP Apps UI resource with
headless fallback, 401 challenge and valid OAuth, user isolation, revoke,
selected-document bound real EasyEDA read, denied write without approval,
approved disposable write with persistence, disconnect/retry, and HTTPS
reachability from each intended agent provider. Label each
**PASS / FAIL / NOT VERIFIED**, never substitute a synthetic provider
for real account acceptance.

## Primary references — checked 2026-11-15

- [MCP specification 2026-07-28](https://blog.modelcontextprotocol.io/posts/2026-07-28/)
- [OpenAI custom MCP plugins](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
- [Claude remote custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
- [Gemini web custom connected apps](https://support.google.com/gemini/answer/17209137)
- [Gemini Developer Mode](https://developers.google.com/connected-apps/mcp/dev-mode)
- [MCPJam CLI](https://www.mcpjam.com/features/cli)

## Usage tracking preview

Local MCP remains free and open source, as does self-hosted use of the software. The optional
first-party Hosted Cloud service measures completed, SDK-dispatched MCP tool invocations per
authenticated owner and UTC calendar month. A single tool invocation counts once even if it
performs multiple native editor operations; opening the app review panel counts as one invocation.
Discovery, resource reads, unauthorized HTTP requests, invalid SDK requests that never reach a
tool handler, and local/self-hosted requests are excluded. Successful and failed invocations are
recorded separately. Historical lifetime editor-operation counters are retained separately and
are not guessed into monthly MCP usage.

The 10,000-call monthly reference is **not an enforced quota, a subscription, or a billing promise**.
Monthly tracking begins when deployed. Retried invocations are separate observations, not a
billing-grade deduplication guarantee, and tool calls are not limited or charged.

An operator can connect a hosted installation to a billing service. A plan then limits how many
different projects AI apps can work on per UTC month, and a request for one project too many fails
with `PLAN_LIMIT_REACHED`. The **Usage** page of the workspace shows the plan if one applies. The
sample board never counts.

An editor connection is a paired MCP Bridge instance, not a computer inventory record. Desktop and browser editors can have separate connections even on the same machine. Hosted setup uses the same pairing code and outbound WSS where supported; if the web editor cannot establish the connection, use the desktop editor. Do not infer a runtime type from a display name. Existing internal device IDs and authorization boundaries are unchanged.

## Downloading generated files

For Gerber, pick-and-place, PDF, netlist, 3D, ODB++ and DSN exports, omit
`filePath` in Cloud. A successful result contains `delivery: inline`, a
filename, base64-encoded file content, byte length and SHA-256. The client
must save the bytes; the server does not create a file on your computer.
The maximum inline payload is 1 MiB before encoding. For larger files, use
the Local server and a new destination within its artifact directory.
Local exports preserve existing files. An explicit existing path is refused;
an omitted path receives a unique filename if the default already exists.
Export authorization remains separate from design-edit authorization.
This contract does not guarantee any particular host's attachment UI.
