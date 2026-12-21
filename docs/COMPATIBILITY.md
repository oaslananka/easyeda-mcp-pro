# Compatibility Matrix

This document lists the tested and supported versions, environments, and clients for `easyeda-mcp-pro`.

Version ranges in this overview are support-policy targets, not exact live-validation claims. The generated [EasyEDA exact-version evidence matrix](./reference/easyeda-compatibility.md) is the source of truth for live runtime claims, review dates, and known limitations.

---

## 1. Runtime & Environment

| Environment | Supported Versions                  | Tested Status           | Notes                                                                                                |
| :---------- | :---------------------------------- | :---------------------- | :--------------------------------------------------------------------------------------------------- |
| **Node.js** | `24.x` or `26.x` (pinned `26.15.1`) | **Enforced**            | Startup and automation preflights reject other major versions.                                       |
| **pnpm**    | `11.29.1`                           | **Enforced for source** | Required for a source checkout; pnpm is not required for an installed package or production runtime. |
| **npm**     | `*`                                 | **Verified**            | Supported via `npx` execution.                                                                       |
| **Docker**  | `v20.x` or newer                    | **Verified**            | Fully containerized execution using alpine/node.                                                     |

Restore the repository toolchain with:

```bash
nvm install 26.15.1
nvm use 26.15.1
npm install --global pnpm@11.29.1
node scripts/check-runtime.mjs --require-pnpm
```

---

## 2. EasyEDA Pro Versions

| EasyEDA Pro Version         | Tested Status                 | Notes                                                                                                                                                                                                                      |
| :-------------------------- | :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **v3.2.x** (Desktop / Web)  | **Supported**                 | Requires **Allow External Interaction**. Some v3.2 runtimes accept `SYS_WebSocket.register()` without reporting open; the bridge safely closes that handle and retries with `SYS_WebSocket.create()` or browser WebSocket. |
| **v2.2.x** (Desktop / Web)  | **Evidence refresh required** | Legacy development target; add a current exact-version live record before making a release claim.                                                                                                                          |
| **v2.1.x**                  | **Needs Validation**          | Mostly compatible, but some schematic APIs may be missing.                                                                                                                                                                 |
| **v2.0.x**                  | **Needs Validation**          | Underlying extension APIs might not expose required methods.                                                                                                                                                               |
| **v1.x** (Standard Edition) | **Unsupported**               | Standard edition does not support the Pro extension platform.                                                                                                                                                              |

### Project-scoped native reads

When a PCB or schematic list read returns `not_available` with a
`project identity mismatch`, the extension deliberately rejects the entire
read before returning data from another project or document. Diagnostic
suffixes distinguish `wrong-focused-document-type`,
`focused-document-uuid-unavailable`, `current-project-uuid-mismatch`, and
`document-parent-project-mismatch`. These labels do **not** include private
project/document UUIDs. Open the intended PCB or schematic page and check
the exact focused project before repeating a read. No suffix grants permission
to bypass the before/after identity guard; focus changes during a read also
discard the response.

When multiple EasyEDA Desktop/Web sessions share a local bridge listener,
the server now preserves a **currently connected matching-version** extension
rather than letting a stale extension replace it. New same-version reloads
still replace the previous connection; a stale extension can still establish
a diagnostic-only connection when no matching-version session is available.
Recheck `easyeda_bridge_status` and `system.loaderStatus` before a native
acceptance run. Connection priority is **not** proof of project focus or
electrical correctness.

Pad and component-pad native enumeration APIs are still beta in current
EasyEDA Pro documentation. Their availability in a particular editor build
alone does not establish a production-ready pad-to-net topology reader or
electrical power-loop approval.

The EasyEDA Pro **3.2.206** Windows desktop `URL is not a constructor` auto-connect failure was reported in [issue #704](https://github.com/oaslananka/easyeda-mcp-pro/issues/704). The fixed-loopback URL construction regression is covered by automated extension tests without a global `URL` constructor. The reporter confirmed an equivalent workaround in a custom diagnostic build, but an official release installed and independently exercised on that exact Windows/EasyEDA version is **not yet live-verified**. Install the matched extension build containing the fix and fully restart EasyEDA before checking bridge status.

---

## 3. MCP Clients

| Client                   | Configuration | Tested Status | Notes                                       |
| :----------------------- | :------------ | :------------ | :------------------------------------------ |
| **Claude Desktop**       | Stdio         | **Verified**  | Recommended for full layout prompts.        |
| **Cursor IDE**           | Stdio         | **Verified**  | Excellent for coding with live PCB context. |
| **VS Code Copilot**      | Stdio         | **Verified**  | Configured in users settings.               |
| **Windsurf**             | Stdio         | **Verified**  | Excellent transport support.                |
| **Cline**                | Stdio         | **Verified**  | Full auto-approve compatible.               |
| **Gemini / Antigravity** | Stdio         | **Verified**  | Full tool execution support.                |
| **Zed Editor**           | Stdio         | **Verified**  | Fully integrated.                           |

---

## 4. Operating Systems

| OS                                | Supported                                  | Notes                                                                                                                                                                                       |
| :-------------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Windows 10/11**                 | **Verified**                               | Tested with PowerShell and CMD.                                                                                                                                                             |
| **macOS** (Intel / Apple Silicon) | **Supported; release validation required** | Automated coverage models the EasyEDA Pro 3.2.149 silent-register behavior without an `eda` global. Packaged `.eext` validation on affected macOS hardware remains required before release. |
| **Linux** (Ubuntu / Fedora)       | **Verified**                               | Tested with bash.                                                                                                                                                                           |

---

## 5. Supplier API Integrations

| Supplier    | API Protocol   | Auth Type          | Sourcing Tested | Ordering Tested       |
| :---------- | :------------- | :----------------- | :-------------- | :-------------------- |
| **LCSC**    | HTTPS / Public | Public Search      | **Verified**    | N/A                   |
| **JLCPCB**  | HTTPS / REST   | Client ID & Secret | **Verified**    | **Approved API only** |
| **Mouser**  | HTTPS / REST   | API Key            | **Verified**    | N/A                   |
| **DigiKey** | HTTPS / OAuth2 | OAuth2 Credentials | **Verified**    | N/A                   |
