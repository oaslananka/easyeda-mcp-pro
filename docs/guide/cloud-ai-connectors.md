# Connect ChatGPT, Claude or another AI app

Ask your AI app about the circuit you have open in EasyEDA Pro. The Cloud is the easiest way: there
is no server to install, and it takes about five minutes.

> **Good to know:** The Cloud is **Experimental** and has no uptime commitment. Read the
> [terms](hosted-terms.md), the [privacy policy](privacy-and-support.md) and
> [what is free and what is paid](hosted-plans.md). You can also run everything
> [on your own computer](getting-started.md), free and without an account.

## What you need

- **EasyEDA Pro**, as the desktop program or the web editor. EasyEDA Standard is not supported.
- A **GitHub or Google account** to sign in.
- An AI app that can add a remote MCP server. [See the list](#which-ai-apps-can-sign-in).

No EasyEDA at hand? You can [try it with a sample board](#try-it-without-installing-anything) first.

## 1. Connect EasyEDA

1. Sign in at the [Cloud workspace](https://easyeda-mcp-pro.oaslananka.dev/cloud).
2. Download the extension from the **Connect EasyEDA** steps and import it in the Extension Manager
   of EasyEDA Pro. Turn on **Allow interactive with external** for it. Save your work, then restart
   EasyEDA or reload the web page.
3. Open your schematic or PCB. In the top menu choose
   **MCP Bridge → Connect EasyEDA MCP Pro Cloud**.
4. Press **Show my code** in the workspace and type the code into EasyEDA.

5. EasyEDA asks whether to remember this device. Choose **Remember device** on your own computer;
   then EasyEDA reconnects by itself the next time you open it. With **This session only** you need
   a new code each time.

## 2. Add your AI app

The address is the same for every app:

`https://easyeda-mcp-pro.oaslananka.dev/mcp`

**Claude**

1. Open [Add to Claude](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=EasyEDA&connectorUrl=https%3A%2F%2Feasyeda-mcp-pro.oaslananka.dev%2Fmcp).
   The name and address are already filled in. By hand it is
   **Plugins → Add → Add custom connector**. Some versions still show
   **Customize → Connectors** instead of **Plugins**.
2. Press **Continue**, then **Add** and **Connect**.
3. In a chat, press **+** and turn on EasyEDA under **Plugins** (or **Connectors**).

The free Claude plan allows one custom connector. In a team, an owner adds it first.

**ChatGPT** (in a web browser)

1. Open [Plugins](https://chatgpt.com/plugins), press the plus button and choose
   **Add custom MCP server**.
2. Enter EasyEDA as the name and paste the address. Confirm and create it.
3. Start a new chat, type **@** and pick EasyEDA.

If **Add custom MCP server** is missing, your ChatGPT plan or workspace does not allow it.

**Other apps:** open **Add to AI app** in the workspace. It shows the steps for each app.

## 3. Choose what the app may do

The app sends you to a page of this service with two choices:

- **Check and edit** (already chosen): the app can read and check your design, change it when you
  ask, and create files such as Gerber and BOM.
- **Only check**: the app can read and check your design. It cannot change anything.

Press **Allow** and you are done. You can open **See or change each permission** to switch single
permissions on or off.

Your AI app has its own setting for every tool as well, for example always allow, ask first or
block. That is the best place to decide how often you want to be asked. EasyEDA itself asks again
only before deletions and a few other sensitive actions, such as closing a project.

## 4. Ask

- "Is my EasyEDA connected?"
- "Check my schematic for mistakes and explain them simply."
- "Which parts on this board are missing a part number?"
- "Create the Gerber files for this board."

The app works on the design you have open. When you open another design, it follows. To keep it on
one design, choose **Use only this schematic** or **Use only this PCB** in the workspace.

AI apps make mistakes. Check every change and every file before you order a board.

## If something does not work

| What you see                                    | What to do                                                                                                  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| The app is connected but cannot see your design | EasyEDA is a separate connection. Open EasyEDA Pro and your design, then look at **Home** in the workspace. |
| "EasyEDA is not connected yet"                  | Do step 1.                                                                                                  |
| "EasyEDA is not open"                           | Open EasyEDA Pro. A remembered device reconnects by itself; otherwise enter a new code.                     |
| "No design is selected"                         | Open a schematic or PCB and choose it in the workspace.                                                     |
| The app says it may not change the design       | You chose **Only check**. Remove the app under **Connected AI apps** and connect it again.                  |
| A deletion waits                                | Look at the EasyEDA window. It is asking you.                                                               |

More help: [Troubleshooting](troubleshooting.md) and [Help & support](hosted-support.md).

## Try it without installing anything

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

## Which AI apps can sign in

The Cloud identifies AI apps by their published client metadata document
(CIMD). It does not offer Dynamic Client Registration, so an app that needs that
cannot sign in yet. "Sign-in starts" means that on 24 December 2026 the server
accepted the app's client identity and showed the sign-in page. It does not mean
that every tool was exercised from that app.

| App                                | State on 24 December 2026                                                                                                                                                                                                                                                       | How to add `https://easyeda-mcp-pro.oaslananka.dev/mcp`                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude (web, desktop, mobile)      | Sign-in starts                                                                                                                                                                                                                                                                  | **Plugins → Add → Add custom connector** and paste the URL.                                                                                                                |
| Claude Code                        | Sign-in starts                                                                                                                                                                                                                                                                  | `claude mcp add --transport http easyeda <URL>`                                                                                                                            |
| ChatGPT                            | Sign-in starts                                                                                                                                                                                                                                                                  | At chatgpt.com/plugins choose **+ → Add custom MCP server**. Workspace policies apply.                                                                                     |
| Codex CLI                          | Not checked. Its documentation lists CIMD support.                                                                                                                                                                                                                              | `codex mcp add easyeda --url <URL>`, then `codex mcp login easyeda`                                                                                                        |
| Antigravity (app, CLI, IDE 2.6.0+) | Sign-in starts                                                                                                                                                                                                                                                                  | `agy mcp add --type http easyeda <URL>`, or set `serverUrl` in `~/.gemini/config/mcp_config.json`.                                                                         |
| VS Code                            | Sign-in starts                                                                                                                                                                                                                                                                  | In `.vscode/mcp.json`: `{"servers":{"easyeda":{"type":"http","url":"<URL>"}}}`                                                                                             |
| Cursor                             | Unverified. The server accepts Cursor's metadata document, but Cursor had not announced CIMD support.                                                                                                                                                                           | Use the one-click button in the Cloud workspace. If sign-in fails, use [Local MCP](getting-started.md).                                                                    |
| Grok (grok.com, Grok Build)        | Unverified. No sign-in was attempted from Grok.                                                                                                                                                                                                                                 | Add the URL as a custom connector.                                                                                                                                         |
| Gemini app                         | Limited trial. On 26 December 2026, questions about an open board were answered correctly in 7 of 8 new chats; the first one ended in a Gemini error of unknown cause. Gemini gets a short list of 18 design checks and cannot change a design; every other app gets all tools. | Choose Gemini in the Cloud workspace, or on gemini.google.com add a custom app under **Connected Apps** and enter the URL. If Gemini stops answering, disconnect it there. |
| Gemini CLI                         | Not yet. It needs Dynamic Client Registration or a registered client.                                                                                                                                                                                                           | Google has replaced it with Antigravity CLI for unpaid users.                                                                                                              |

## Technical details

The rest of this page is for developers, administrators and reviewers. See
[Canonical Remote Relay status](../REMOTE_RELAY_STATUS.md) for the exact deployed version and what
has not been verified yet. The Cloud serves HTTPS Streamable HTTP with OAuth 2.1 authorization
discovery, PKCE and resource-bound access tokens. It asks for a paired EasyEDA Pro extension and a
selected schematic or PCB. The local MCP server stays account-free and offline by default.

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

### Acceptance run on a real editor

1. Sign in to Hosted Cloud, install the extension version reviewed for the hosted deployment
   in an isolated EasyEDA Pro profile, and pair it using a one-time code.
2. The first linked editor follows its active design automatically when paired
   using the Cloud setup flow. For existing or multiple editor connections, choose
   **Use my schematic** or **Use my PCB** once on Home, or keep one particular document instead.
   Verify that the project and account identity match the intended native editor.
   Focus changes within a followed editor update the selected document after its
   verified heartbeat. Start a new tool call after switching; an in-flight call
   cannot silently continue on a different design. A pending approval does not
   transfer. An unknown focus or unresolved native mutation stops routing;
   after an ambiguous write, inspect the editor and explicitly select the design
   again. Existing fixed selections stay fixed until the owner changes them.
3. Link the agent with **Only check** (`easyeda.read`); first call `easyeda_health_check`.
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

## What is counted

The Hosted Cloud counts finished tool requests per account and UTC calendar month. One request counts
once, even if it performs several editor operations; opening the review panel counts as one. Listing
tools, reading resources, refused sign-ins and requests that never reach a tool are not counted, and
neither is the sample board. Successful and failed requests are recorded separately. These numbers
are information only: requests are not limited or charged.

An operator can connect a hosted installation to a billing service. A plan then limits how many
different projects AI apps can work on per UTC month, and a request for one project too many fails
with `PLAN_LIMIT_REACHED`. See [Free and paid use](hosted-plans.md).

Local and self-hosted use is never counted.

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
