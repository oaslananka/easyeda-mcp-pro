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

## Correct OpenAI publishing route

**Submit as “With MCP”**, using the Universal endpoint above. OpenAI's
current public submission instructions require the live MCP address, a fresh
Scan Tools snapshot, verified publisher and server domain, OAuth, test cases,
and review materials directly in the portal. A ZIP containing `plugin.json`
and `mcp.json` can be useful for private portability checks but **does not
replace** the remote MCP submission, and existing private ChatGPT plugin
records are not a public listing.

The public listing can use the project-owned square 512×512
[PNG logo](../logo-512.png), using the supplied blue cloud-and-circuit
brand mark. The [SVG logo](../logo.svg) is its vector-traced site version;
the submission icon package preserves the uploaded transparent artwork. The name **EasyEDA MCP Pro** is an independently
maintained open-source integration, not a vendor endorsement. Keep the
directory-facing short description within the current **30-character**
limit, with at most three distinct starter prompts (each at most 128
characters). Provide all four HTTPS listing URLs, including
[Hosted terms](hosted-terms.md) and [support](hosted-support.md).

Each discovered tool must expose truthful read-only, open-world and
destructive hints, **and a specific justification** for each hint in the
portal. The repository registers **144 tools across all profiles**, but
the deployed Hosted Cloud leaves `TOOL_PROFILE` unset, selecting the default
**Core profile (84 registry tools)**. When the separate `MCP_APPS_ENABLED`
switch is enabled, the server also advertises a read-only MCP App review
tool/resource outside this registry count. The exact externally discovered
tool inventory must be measured by the **authenticated production Scan
Tools** action, not inferred solely from source metadata. Explicit hint
tests across the registered source tools are **not** evidence of an
approved scan or all actual live tool justifications passing review.

**Domain verification implementation:** Hosted Cloud supports a single
optional, deployment-private `CLOUD_OPENAI_APPS_CHALLENGE_TOKEN` setting.
Without a token, `GET /.well-known/openai-apps-challenge` returns
**404 with no-store** (rather than an OAuth-protected 401); it has no
fabricated value. When the OpenAI portal provides its exact challenge,
configure that unmodified token via the existing authorized deployment
secret flow and restart the same container after a protected release.
The endpoint responds `text/plain` with precisely that value and
`Cache-Control: no-store`; other MCP and Cloud account paths still
require OAuth. **Until the portal token is issued and verified from
the public URL, domain ownership is NOT verified.** Never put an actual
challenge into source, fixtures, a public PR or logging.

OpenAI public review additionally requires a real reviewer login without
unavailable MFA/email/SMS steps, a current domain challenge served using
the **exact provider-issued token**, five positive and three negative
scenarios with expected result shapes, a genuine demo recording,
appropriate country availability, and verified publisher identity. Do not
invent a challenge token, an independent review account, or a completed
privacy retention policy.

**Provider-policy caveat:** OpenAI's published guidelines generally do not
approve plugins that primarily act as unauthorized unofficial third-party
connectors. An open-source EasyEDA extension SDK, a local project owner
connecting their own editor, or the absence of vendor branding does **not**
alone establish directory authorization. Determine the actual integration
rights before making the required publication attestation. The [vendor terms and
SDK evidence](../vendor-terms.md) distinguish documented third-party EEXT
development from separate OpenAI listing and trademark authority. Do not send a
vendor support request without separate owner approval.

## Before submitting

| Requirement                                | Evidence or outstanding work                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public HTTPS, transport, auth discovery    | Deployed 1.30.1; public OpenAPI/OAuth HTTP 200 and anonymous MCP 401 verified. Provider Scan Tools remains pending.                                                                                                                                                                                                                                                                                                                                     |
| Actual ChatGPT and Claude account journeys | Authenticated Claude and ChatGPT read-only MCP health calls verified on 1.30.1; no editor was paired. Project reads, approvals, attachment/UI rendering, revoke, native actions and supported mobile journeys remain unverified.                                                                                                                                                                                                                        |
| Publisher identity and domain              | Verify the intended OpenAI organization and **individual vs business identity**, Apps Management permission and exact provider-issued domain challenge. Do not manufacture a token. Anthropic's public developer directory accepts **paid personal accounts (including Pro)** as well as Team/Enterprise; organization-wide connector management is a different capability. Confirm the actual submitter and applicable Claude directory review access. |
| Rights to integration                      | Confirm the relevant EasyEDA extension/API usage, branding and third-party service authorization. OpenAI's unofficial-connector rule is material; an EEXT upload or open-source license alone is not approval of a directory listing.                                                                                                                                                                                                                   |
| Public listing                             | Provide consistent publisher name, logo, description, category, website, documentation, privacy, support and terms URLs. Confirm live HTTPS access. Do not describe this independently maintained integration as vendor-endorsed. Public technical [Hosted terms](hosted-terms.md) and [support](hosted-support.md) are documented; these do not alone prove legal/policy approval.                                                                     |
| Privacy and retention                      | Publish accurate, owner-approved policies reflecting social identity, OAuth grants, paired-editor metadata, usage timestamps/counts, retention and deletion, relay data and recipient/processor categories. No invented retention promises.                                                                                                                                                                                                             |
| Reviewer account                           | Missing. Prepare an isolated, populated, disposable review tenant and reachable editor fixture using a legitimate reviewer sign-in flow; no personal owner credentials, MFA bypass, shared production access, or cross-tenant access. Test externally and keep credentials out of Git.                                                                                                                                                                  |
| Tool metadata and examples                 | Run the platform scans for all exposed tools; verify effects and annotations. Execute and record each test case below against the review fixture.                                                                                                                                                                                                                                                                                                       |
| MCP Apps media                             | Capture actual widget output, not the Cloud landing page. Claude requires 3–5 PNG carousel images at least 1000px wide with corresponding prompts.                                                                                                                                                                                                                                                                                                      |
| External review                            | Not submitted or approved by these directories. Publish only after successful review and the separate public-rollout decision.                                                                                                                                                                                                                                                                                                                          |

## Privacy lifecycle acceptance

The [privacy and support guide](privacy-and-support.md) explains implemented
controls without claiming a completed legal policy. The actual migrated Hosted
SQLite schema (Better Auth and application stores) contains 20 tables at this
release. The deletion contract must cover these categories:

| Ownership                  | Tables / records                                                                                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account and OAuth          | User, social accounts, sessions, OAuth access/refresh tokens and consents; user-owned OAuth client registrations and dependent resources require careful cross-client ownership review.  |
| Application-owned metadata | Device resume, selected design, routine consent, pending mutation, client revocation and consent revision records. These are separate from the auth provider's user foreign-key cascade. |
| Usage                      | Lifetime and monthly owner-scoped counters.                                                                                                                                              |
| Shared or indirect records | OAuth resources, signing keys, assertion and verification records. Do not delete shared signing or resource state as if it belonged to one user.                                         |

Version 1.30.0 and later include a self-service Account control that verifies an actual
signed-in identity, a fresh session, same-origin confirmation and an exact
typed phrase before revoking that owner's paired editor sessions. Better Auth's
user deletion and an application-owned SQLite trigger remove active records in
one database transaction. Isolated tests use two synthetic owners and a shared
OAuth client to prove that deleted-session and previously issued MCP grants
cannot regain access while the other owner's records remain intact. No
production user account was deleted to prove this feature.

This does **not** implement service-wide erasure or a complete retention
policy. Backups, operational logs, identity-provider records and data previously
delivered to external AI clients require their own retention, deletion and
verification controls. Independent reviewer journeys and service-wide deletion
attestations remain unfinished; do not mark directory privacy approval complete
solely because the active database deletion test passes.

No production account should be deleted merely to test the feature. Use
isolated synthetic identities, an in-memory or disposable database, and
explicit retention/deletion assertions.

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

Claude's **public directory** submission portal is available to developers
on paid individual plans (including Pro), Team, or Enterprise: use
**Single MCP connector** for this stable remote server, or **Plugin
bundle** when intentionally shipping a repository containing MCP and
skills. This public developer portal is distinct from Team/Enterprise
organization-wide custom-connector administration. Provide documentation,
privacy and support, reviewer access, real MCP App screenshots, and
narrowly described tools. Verify the applicable directory policy and
terms before attestations.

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
- [Claude public developer portal announcement (25 September 2026)](https://claude.com/changelog/claude-directory-submission-portal)
- [Claude public plugin submission choices](https://claude.com/resources/articles/build-plugins-for-claude)
- [Claude connector submission reference](https://claude.com/docs/connectors/building/submission)
- [Anthropic Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy)
- [Anthropic Software Directory Terms](https://support.claude.com/en/articles/13145338-anthropic-software-directory-terms)
