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

## Control or end access

Open your authenticated [Cloud workspace](https://easyeda-mcp-pro.oaslananka.dev/cloud).

- In **AI clients**, select **Revoke access** for a client and confirm to end its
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

Revocation removes effective access; it is not account deletion. The current
pilot does not expose a complete self-service account-deletion workflow.
A complete deletion workflow must address account and OAuth records, paired
devices, consent/revocation metadata, usage counters and any remaining
operational records or backups.

The project has not published a verified service-wide retention schedule or a
dedicated private privacy-request channel. Do not infer an immediate erasure
guarantee from a session expiry, disconnected editor, or revoked credential.
These are outstanding prerequisites for broader Hosted Cloud availability
and official directory submission.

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
