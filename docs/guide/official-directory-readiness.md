# Official ChatGPT and Claude directory readiness

Reviewed against the platform documentation on 2026-12-16. This is a release
checklist, not a claim of directory approval. The public Hosted Cloud launch
remains restricted to the verified owner-pilot until the applicable public
release and provider-review gates pass.

## Shared production contract

- Universal endpoint: https://easyeda-mcp-pro.oaslananka.dev/mcp (HTTPS,
  Streamable HTTP, protected OAuth resource and OAuth 2.1 with PKCE).
- The MCP Apps project-review resource and ordinary headless MCP tools share
  the same authenticated access boundary. No separate vendor-specific server is
  required. The actual ChatGPT and Claude web clients must each be tested.
- Local and self-hosted software remain free and open source. Hosted usage
  measurement is informational; no subscription or enforced cap is enabled.
- A paired editor is required for native design data. Follow-active mode is
  explicitly authorized by the owner; selection cannot move to another editor
  automatically, and native grants do not move to another design.
- Use narrow, accurate tool descriptions, schemas and results. Audit every
  advertised tool's title, name length, read/write/destructive/open-world
  annotations, permissions and actual effects. Missing or incorrect hints are
  submission blockers, not reasons to set arbitrary defaults. Review generic
  execution and extension RPC tools especially carefully; do not expose
  unrestricted execution or claim unverified third-party authorization.

## Before submitting

| Requirement                                | Evidence or outstanding work                                                                                                                                                                                                                                                           |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public HTTPS, transport, auth discovery    | Deployed 1.28.0; anonymous protected calls reject. Confirm with each provider's real scan.                                                                                                                                                                                             |
| Actual ChatGPT and Claude account journeys | Not verified end-to-end for the release. Test web and supported mobile UI, OAuth, tool discovery, resource rendering, read, revoke and permitted native action.                                                                                                                        |
| Publisher identity and domain              | Verify the intended OpenAI organization identity, Apps Management permission and the exact provider-issued domain challenge. Do not manufacture a token. Claude requires a Team or Enterprise organization and appropriate directory management permission.                            |
| Rights to integration                      | Confirm the relevant EasyEDA extension/API usage, branding and third-party service authorization. OpenAI's unofficial-connector rule is material; an EEXT upload or open-source license alone is not approval of a directory listing.                                                  |
| Public listing                             | Provide consistent publisher name, logo, description, category, website, documentation, privacy, support and terms URLs. Confirm live HTTPS access. Do not describe this independently maintained integration as vendor-endorsed.                                                      |
| Privacy and retention                      | Publish accurate, owner-approved policies reflecting social identity, OAuth grants, paired-editor metadata, usage timestamps/counts, retention and deletion, relay data and recipient/processor categories. No invented retention promises.                                            |
| Reviewer account                           | Missing. Prepare an isolated, populated, disposable review tenant and reachable editor fixture using a legitimate reviewer sign-in flow; no personal owner credentials, MFA bypass, shared production access, or cross-tenant access. Test externally and keep credentials out of Git. |
| Tool metadata and examples                 | Run the platform scans for all exposed tools; verify effects and annotations. Execute and record each test case below against the review fixture.                                                                                                                                      |
| MCP Apps media                             | Capture actual widget output, not the Cloud landing page. Claude requires 3–5 PNG carousel images at least 1000px wide with corresponding prompts.                                                                                                                                     |
| External review                            | Not submitted or approved by these directories. Publish only after successful review and the separate public-rollout decision.                                                                                                                                                         |

## Initial reviewer test cases

Use a dedicated sample project with a known schematic, component/net inventory
and PCB, under a distinct account. Establish expected data from the fixture
before testing; do not represent this checklist as recorded test results.

| Positive case                                  | Expected behavior                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| Check whether my EasyEDA editor is connected.  | Real connection readiness and useful disconnected guidance.                          |
| List the components of this focused schematic. | Only the intended project's component inventory.                                     |
| Summarize the nets of the open design.         | Structured net information from the actual focused fixture.                          |
| Show a project review panel.                   | Actual MCP Apps widget and equivalent read-only headless functionality.              |
| Generate a BOM summary for this design.        | Correct fixture-specific read-only inventory, without a purchase or external export. |

| Negative case                                         | Expected behavior                                                                              |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Read an unrelated owner's project.                    | Denial; no data or identifier disclosure.                                                      |
| Modify the design using a read-only client.           | Scope refusal; no native write.                                                                |
| Change focus during a queued or multi-step tool call. | Stop the stale operation; request a new call for the current design. Never transfer approvals. |

The first three positive cases also provide Claude's basic usage examples.
Before public submission, complete the full advertised tool inventory and
record the actual responses and screenshots requested by each portal.

## Provider-specific release rules

OpenAI's plugin directory supports a remote MCP server with optional UI.
Use the universal URL, scan tools, complete domain verification and provide
the required reviewer credentials and five positive / three negative cases.
Use the portal's current submission contract; a repository Claude Code
manifest is not itself a public ChatGPT submission.

Claude's remote connector directory uses the organization's submission
portal. Provide documentation, privacy and support, reviewer access, real
MCP App screenshots, and narrowly described tools. Verify the applicable
directory policy and terms before attestations.

For future Hosted subscriptions, do not sell digital services, initiate
checkout or promote an upgrade within ChatGPT. Existing account entitlements
may be respected subject to current platform rules. Do not introduce
ChatGPT-specific fees. Review both providers' current policies before
introducing any paid plan, and disclose narrowly scoped usage measurement
and user controls in the privacy materials.

## Primary sources

- [OpenAI submission](https://developers.openai.com/plugins/deploy/submission)
- [OpenAI review requirements](https://developers.openai.com/plugins/deploy/app-review)
- [OpenAI plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines)
- [Claude directory submission](https://claude.com/docs/connectors/building/submission)
- [Anthropic Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy)
- [Anthropic Software Directory Terms](https://support.claude.com/en/articles/13145338-anthropic-software-directory-terms)
