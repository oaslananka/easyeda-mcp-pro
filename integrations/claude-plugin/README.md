# EasyEDA MCP Pro plugin for Claude

Adds skills for finding components, validating designs, laying out schematics and
working through an EasyEDA Pro project, together with the Hosted connector at
`https://easyeda-mcp-pro.oaslananka.dev/mcp`.

## What you need

EasyEDA Pro with the MCP bridge extension and a free Cloud account. Follow the
[connection guide](https://oaslananka.github.io/easyeda-mcp-pro/guide/cloud-ai-connectors.html).

## What it runs and sends

The plugin runs no local programs. Its only network destination is the Hosted
connector above, which you sign in to with GitHub or Google. See the
[privacy policy](https://oaslananka.github.io/easyeda-mcp-pro/guide/privacy-and-support.html)
and [terms](https://oaslananka.github.io/easyeda-mcp-pro/guide/hosted-terms.html).

The skills also describe tools that the Hosted service does not offer. Those
steps need [Local MCP](https://oaslananka.github.io/easyeda-mcp-pro/guide/getting-started.html).

This is an independent integration, not affiliated with or endorsed by EasyEDA.

## Maintaining the skills

`skills/` at the repository root is the source. Copy a changed skill here
unchanged; `tests/unit/repository/client-packages.test.ts` fails if they differ.
