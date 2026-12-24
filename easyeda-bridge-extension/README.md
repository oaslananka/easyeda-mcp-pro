# EasyEDA MCP Pro Bridge

Connect your open EasyEDA Pro schematic or PCB to a Model Context Protocol (MCP) assistant. The bridge provides the native editor connection for EasyEDA MCP Pro. Start locally without a Cloud account; optional Hosted Cloud is a separate, explicitly authorized connection.

## What you can do

- Inspect the currently open schematic, components, nets and pins.
- Review PCB placement, layers, design-rule and electrical-rule results, and generate a bill of materials (BOM) when the focused document supports the requested operation.
- Ask an MCP assistant to explain findings with available design evidence, or prepare a proposed change for your review.
- Request supported local file exports and permitted edits. Write/export operations require the applicable tool profile and confirmation; hosted access adds separate client scopes, editor selection and native approval.
- Check bridge connection status, switch between Local and Hosted Cloud, and disconnect from the editor menu.

Automated reviews help you investigate a design. They do not certify electrical correctness or manufacturing readiness.

## Connect locally (recommended)

1. Install EasyEDA Pro and Node.js 24.x or 26.x. You also need an MCP-compatible assistant.
2. In EasyEDA Pro, open **Advanced > Extensions Manager**, import this extension and allow external interaction when prompted. Fully quit and reopen EasyEDA Pro.
3. In a terminal, run the interactive setup:

   ```sh
   npx easyeda-mcp-pro init
   ```

   Choose a detected MCP client and the appropriate tool profile. Restart that client after its configuration changes.

4. Open your schematic or PCB. From **Advanced > MCP Bridge**, choose **Connect Local MCP**. Start the configured MCP client and ask it to check the connection before inspecting the design.

![Real EasyEDA Pro editor with the MCP Bridge connection and status menu](images/marketplace-native-menu.jpg)

_Actual EasyEDA Pro 4.1.128 editor screenshot using a disposable demonstration project; the menu provides Local/Cloud connection, status and disconnect commands._

### First read-only request

With a schematic focused, ask your connected assistant:

> Inspect the selected schematic and list its components and nets. Explain the evidence and any unavailable information. Do not change the design.

For a PCB, ask for a read-only placement or BOM review instead. Verify the results against the editor and applicable component documentation. The assistant uses the existing MCP tool permissions; merely installing the extension does not authorize design changes.

## Optional Hosted Cloud

Use Hosted Cloud only if you want a remote MCP connection. A connection represents the bridge running inside an EasyEDA Pro editor, not a physical device. The same pairing flow is intended for the desktop editor and the web editor when the installed extension supports External Interactions and outbound WSS. Desktop acceptance is verified; web behavior depends on browser/editor capabilities and must be checked in the actual session. If unavailable, use the desktop editor. Sign in at [EasyEDA MCP Pro Cloud](https://easyeda-mcp-pro.oaslananka.dev/), choose **Connect editor**, and follow the one-time pairing instructions. In the editor choose **Advanced > MCP Bridge > Connect EasyEDA MCP Pro Cloud** and enter the code from your signed-in workspace.

Select the focused design in **Editors**, then use **AI connections** to configure your assistant with the protected MCP endpoint. Approve only the required scopes. **AI clients** lists authorized clients and allows revocation.

![Hosted Cloud assistant setup with client choices and a copyable MCP server address](images/marketplace-ai-connections.jpg)

_Actual application interface captured in an isolated demonstration workspace. The example address and usage count are test data, not a public connection URL or a real customer's activity._

Local MCP remains account-free. Hosted Cloud is an optional preview; see the current [connection modes and limitations](https://oaslananka.github.io/easyeda-mcp-pro/REMOTE_MCP_MODES.html).

## Troubleshooting and privacy

- If the bridge remains offline, start or restart the configured MCP client and inspect **MCP Bridge > Status**. Match the server and installed bridge versions.
- Do not put the Hosted Cloud HTTPS MCP endpoint in the custom WebSocket connection field.
- Keep the desired project focused, and verify the paired editor and selected design before authorizing an operation.
- To stop access, use Disconnect in the editor; for Hosted Cloud, revoke the relevant device/client grant in your workspace.

Design data stays on your device by default in Local mode. Only the data required by an authorized operation is returned to the connected MCP client. Never share private projects, pairing codes, credentials, or confidential design data in public screenshots or Marketplace reviews.

[Getting started](https://oaslananka.github.io/easyeda-mcp-pro/guide/getting-started.html) · [Tool reference](https://oaslananka.github.io/easyeda-mcp-pro/reference/tools.html) · [Troubleshooting](https://oaslananka.github.io/easyeda-mcp-pro/guide/troubleshooting.html) · [Source code](https://github.com/oaslananka/easyeda-mcp-pro)
