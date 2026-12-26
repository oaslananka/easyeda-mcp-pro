# Privacy policy and support

**Last updated: 26 December 2026**

EasyEDA MCP Pro is an independently maintained, open-source integration.
[Local MCP](getting-started.md) is the default and requires no account. This
policy covers the optional Hosted Cloud at
<https://easyeda-mcp-pro.oaslananka.dev>, which is run by the maintainer of the
[easyeda-mcp-pro repository](https://github.com/oaslananka/easyeda-mcp-pro)
(the "operator"). The Hosted Cloud is open to anyone who signs in with GitHub
or Google and is **Experimental**. [Free and paid use](hosted-plans.md) explains
what can cost money.

Local MCP communicates with EasyEDA through a bridge on your own computer and
sends nothing to the Hosted Cloud. Your AI client, optional supplier searches
and any other services you configure have their own data handling.

## What the Hosted Cloud processes

| Data                                                                                                                                   | Purpose                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Name, email address, profile picture link, and the sign-in records and tokens issued by GitHub or Google                               | Sign you in and maintain the account.                       |
| Sign-in sessions, with browser details and IP address when recorded                                                                    | Keep you signed in and protect the account.                 |
| AI app registrations, tokens, permissions and consent records                                                                          | Connect your AI apps, enforce permissions and revoke them.  |
| Editor association, public key or credential hash, extension version, last connection, selected project and document IDs and approvals | Pair your editor, send requests to it and check approvals.  |
| Tool requests and their results, including the design data you ask for                                                                 | Carry out the request and return the result to your AI app. |
| Whether you use the sample board, and since when                                                                                       | Answer your AI app from the demo design you chose.          |
| Call counts (total and monthly) and the time of the last call                                                                          | Show your usage and operate the service.                    |
| Service logs: tool name or request type, the calling app's name, outcome, duration and errors                                          | Troubleshoot and secure the service.                        |

The Hosted Cloud does not copy your whole design when you pair an editor. Tool
requests and results pass through the server to your AI app; the service does
not write design content or exported files to its database or disk. Do not
treat this as a secrecy guarantee for sensitive designs: the server and the
network providers in front of it handle that content while relaying it.

The site uses cookies to sign you in. It does not show advertising or load
third-party analytics scripts. The operator does not sell account or design
data, use it for advertising, or use it to train AI models.

## Payments

If paid plans are active, the service sends your internal account identifier to the
operator's separate billing service, which runs on Cloudflare. That service keeps a hashed
form of the identifier with your plan, its end date, and customer and order references from
the payment provider. The Hosted Cloud also keeps a hashed reference for each project that
AI apps used in the current month, to count it against the plan. The billing service
receives no designs, project names, requests or results.

Payments are handled by Polar Software, Inc., the merchant of record. Polar collects your
name, email address, billing address and payment details under its own
[privacy policy](https://polar.sh/legal/privacy-policy). Card numbers never reach EasyEDA
MCP Pro. The operator can see your name, email address, country and purchase history in
Polar in order to provide support, refunds and accounting.

## Who receives data

- **Your AI app** (for example Claude or ChatGPT) receives the results of the
  tools you authorize, under that provider's privacy policy.
- **GitHub or Google** handle sign-in.
- **Cloudflare** carries the traffic to the service, and the **hosting
  provider** runs the server.
- **Polar** receives payment details, only if you buy a plan. See [Payments](#payments).
- **Supplier search:** turned off in the Hosted Cloud, which sends no part
  numbers or search terms to suppliers. Sourcing tools report no supplier data
  there. Local MCP sends them to `jlcsearch.tscircuit.com` and LCSC unless you
  turn the lookup off.

## What the service owner can see and do

The person who operates the Hosted service has an Admin view. For each account
it shows the name, email address, sign-in providers, active sessions (time,
browser and IP address when recorded), AI apps and their permissions, linked
editors (bridge version and last connection), call counts and suspension state.
It does not show design content, tool names or arguments, tokens, secrets,
cookies or device keys. The view reads nothing that the service did not already
store to run; this release additionally records which provider created each
sign-in session and the time of the last sign-in.

The operator can:

- suspend and restore an account. Suspension ends its sign-in sessions and AI
  app access and disconnects its editors. Editor associations and usage records
  are kept. After restoration you sign in and authorize your AI apps again.
- sign an account out everywhere, remove one AI app's access or remove one
  editor association;
- permanently delete an account, with the same erasure as self-service deletion.

Each of these actions is logged with the time, the acting administrator, an
optional reason and a keyed hash of the affected account ID. The log entry
remains after the account is deleted.

## Control or end access

Open your authenticated [Cloud workspace](https://easyeda-mcp-pro.oaslananka.dev/cloud).

- In **Connected AI apps**, select **Remove app** and confirm to end the access of an
  app. When you connect it again you choose its permissions again.
- On **Home**, choose **Remove access** next to an editor and confirm to revoke the particular
  editor association. This does not delete your EasyEDA designs.
- In EasyEDA, choose **MCP Bridge → Disconnect Cloud** to disconnect the editor.
  A remembered association may reconnect until you revoke it in Cloud.
- Select **Sign out** to end the current browser session. Signing out is not a
  substitute for revoking clients or editor access.

Grant only the access you intend: what you grant works on the selected design
without another prompt in EasyEDA, except deletions and other sensitive actions.

## Retention and deletion

| Data                                                                                     | Kept                                                                           |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Account, sign-in, AI app, editor, design selection, consent and usage records            | Until you delete the account or remove that app or editor.                     |
| Sign-in sessions                                                                         | Expire after 7 days without renewal.                                           |
| Service logs                                                                             | Rotated by size; the provided deployment keeps at most three 10 MB files.      |
| Database backups taken before an upgrade                                                 | Deleted automatically 30 days after they are taken.                            |
| Billing and purchase records, if you bought a plan                                       | As long as tax and accounting law requires, also after you delete the account. |
| Administrator action log (action, time, optional reason and a keyed hash of the account) | Kept after the account is deleted.                                             |

Revocation removes effective access; it is not account deletion. To delete your
account, open **Account → Delete Cloud account**. It requires the exact phrase
`DELETE MY CLOUD ACCOUNT` and a recently created sign-in session
(within 10 minutes). With an older session, use **Sign in again** and return to Account.
Deletion is permanent and cannot be undone.

When confirmed, the service disconnects your editors, invalidates your sessions
and AI app access, and deletes your account, social sign-in, OAuth permissions,
paired-editor, design-selection, consent and usage records from the active
database. Other owners' accounts and shared OAuth clients are not deleted. Your
local EasyEDA designs remain in your editor.

**Deletion from the active database is not an immediate complete erasure.**
Retained operational logs and recovery backups, copies held by your AI app, and
records at GitHub or Google are not removed by this action.

## Your requests

You can see your connected AI apps, editors and usage in your Cloud workspace,
and delete your account there. The project does not yet have a dedicated
private channel for other privacy requests. Public issues and discussions are
not private data-request channels: never put personal information in them.

Read the [Hosted Cloud terms](hosted-terms.md) and the
[dedicated support guide](hosted-support.md). Changes to this policy are shown
by the last-updated date above.

## Get help

- For connection or installation problems, start with [Troubleshooting](troubleshooting.md).
- For non-sensitive usage questions, use [GitHub Discussions](https://github.com/oaslananka/easyeda-mcp-pro/discussions).
- For reproducible defects, use [GitHub Issues](https://github.com/oaslananka/easyeda-mcp-pro/issues).
- For security vulnerabilities, follow the [private security reporting policy](https://github.com/oaslananka/easyeda-mcp-pro/security/policy).

Public issues and discussions are not private data-request channels. Never post
tokens, pairing codes, account identifiers, personal information, private
schematics, or unredacted logs. Use a minimal disposable reproduction instead.

For the current support and deployment boundaries, see
[Remote Relay status](../REMOTE_RELAY_STATUS.md) and
[official directory readiness](official-directory-readiness.md).
