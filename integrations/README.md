# Client packages

Packages for AI apps that list third-party MCP servers. Which apps can sign in
today is recorded in the
[connection guide](https://oaslananka.github.io/easyeda-mcp-pro/guide/cloud-ai-connectors.html), and the submission
state in the
[directory readiness page](https://oaslananka.github.io/easyeda-mcp-pro/guide/official-directory-readiness.html).

## Claude

Submit two entries from the same organization at <https://claude.ai/settings/plugins/submit>
and pair them: first the server as an **MCP connector**, then this repository as a
**Plugin bundle** with the plugin path `integrations/claude-plugin`. The plugin
name and the submitted repository and path cannot be changed afterwards.

In the form's **Repository** field paste the folder address, not the repository
address. The repository root is refused because it is not a plugin bundle:

```text
https://github.com/oaslananka/easyeda-mcp-pro/tree/main/integrations/claude-plugin
```

```bash
claude plugin validate integrations/claude-plugin
```

The plugin at the repository root is for local use with Claude Code; do not
submit it.

`skills/` at the repository root is the source of the plugin's skills. Copy a
changed skill into `claude-plugin/skills/` unchanged;
`tests/unit/repository/client-packages.test.ts` fails if they differ. The
plugin's own `README.md` is shown as its public directory description, so keep
notes for maintainers out of it.

## ChatGPT and Codex

Zip the **contents** of `chatgpt-plugin/` so that `plugin.json` is at the root of
the archive, then upload it at <https://platform.openai.com/plugins>.

```bash
(cd integrations/chatgpt-plugin && zip -r ../chatgpt-plugin.zip .)
(cd integrations/claude-plugin && zip -r ../chatgpt-plugin.zip skills)
```

The portal also asks for a demo video link, a reviewer account and a domain
verification token. None of these belong in this repository.

## Google Antigravity

See [antigravity-plugin/README.md](antigravity-plugin/README.md).

## MCP Registry

`server.json` at the repository root lists the Hosted server under `remotes`.
It is published with the next release.
