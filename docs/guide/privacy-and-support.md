# Privacy and support

EasyEDA MCP Pro is an independently maintained, open-source integration.
[Local MCP](getting-started.md) is the default and requires no Hosted Cloud account.
The official Hosted Cloud is an optional, owner-restricted Experimental pilot.
It is not a general-availability service.

## Choose what to share

Local MCP communicates with EasyEDA through the local bridge. Local operation
does not require signing in to the official Hosted Cloud. Your chosen AI client,
optional supplier searches, and any separately configured external services
have their own data-handling behavior.

Hosted Cloud relays authorized tool requests and results between the paired
editor and the MCP client. It does not automatically upload your complete
design when you pair an editor. Design content returned by an authorized read
or export can leave the editor and be received by your chosen client. Review
that client's privacy settings before sharing sensitive designs.

## What the Hosted pilot processes

| Data                                                                                                                     | Purpose                                                                           |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Account identity, email, profile and social sign-in records                                                              | Authenticate with GitHub or Google and maintain the account.                      |
| OAuth client, session, token, scope and consent records                                                                  | Authenticate assistants, enforce their permissions and support revocation.        |
| Editor association, public key or credential hash, connection metadata, selected project/document IDs and approval state | Pair the intended editor, route requests and enforce native approval boundaries.  |
| Requested tool arguments and results, including authorized design data                                                   | Carry out the requested operation and return its result to the authorized client. |
| Owner-scoped usage counts, timestamps, bounded audit history, service logs and database backups                          | Operate, troubleshoot, secure and recover the service.                            |

Usage accounting is informational in the pilot. It stores aggregate call
counts, not a separate history of design payloads. There is no enforced
monthly allowance or active Cloud billing.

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

- In **Connected AI apps**, select **Revoke access** for a client and confirm to end its
  authorization. Reconnect only with the scopes you actually need.
- In **Editors**, choose **Remove access** and confirm to revoke the particular
  editor association. This does not delete your EasyEDA designs.
- In EasyEDA, choose **MCP Bridge → Disconnect Cloud** to disconnect the editor.
  A remembered association may reconnect until you revoke it in Cloud.
- Select **Sign out** to end the current browser session. Signing out is not a
  substitute for revoking clients or editor access.

Following the active design does not transfer native write/export approvals to
another document. Grant only the access you intend; destructive actions still
require separate approval.

## Retention and deletion

Revocation removes effective access; it is not account deletion. On a Hosted
Cloud server running version **1.30.0 or later**, signed-in owners can open
**Account → Delete Cloud account**. It
requires the exact phrase `DELETE MY CLOUD ACCOUNT` and accepts only a
recently created sign-in session (within 10 minutes). With an older session,
use **Sign in again** and return to Account. Deletion is permanent and cannot be undone.

When confirmed, the service disconnects the owner's associated editors,
invalidates previous account sessions and MCP access, and deletes that
owner's active account, social sign-in, OAuth permissions, paired-editor,
design-selection, consent and usage records from the active database.
Other owners' accounts and shared OAuth clients are not deleted. Your local
EasyEDA designs remain in your editor.

**Deletion from the active database is not an immediate complete erasure
guarantee.** Retained operational logs and recovery backups, third-party AI
client copies, and separate identity provider records are not automatically
removed by this action. Versions earlier than 1.30.0 have per-client and
per-editor revocation but not this account deletion control.

The project has not published a verified service-wide retention schedule or a
dedicated private privacy-request channel. These outstanding issues and
independent reviewer verification remain prerequisites for broader Hosted
Cloud availability and official directory submission.

Read the [Hosted Cloud terms](hosted-terms.md) for the currently restricted
service and the [dedicated support guide](hosted-support.md) for public help routes.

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

This is a technical explanation of current product behavior, not a claim that
a complete legal privacy policy or directory-review process has been completed.
