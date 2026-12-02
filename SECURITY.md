# Security

Memoir stores private memory and handles account credentials, OAuth logins and provider keys. Please report a vulnerability privately, before any public discussion.

## Report a vulnerability

Use GitHub's private vulnerability reporting for this repository: open the **Security** tab, choose **Report a vulnerability**, and describe the problem there. Direct link: <https://github.com/memoir-software/memoir/security/advisories/new>. The report is visible only to you and the maintainers.

If that form is not available to you, open an ordinary issue that says only that you have a security report and asks for a private channel. Do not put the details in the issue.

A useful report says:

- which release tag or commit you used, and how Memoir was running (local stdio client, hosted client over HTTPS, which viewer);
- what an attacker needs to start with (no account, an ordinary account, a credential limited to some memoirs, shell access) and what they gain;
- steps to reproduce on **fictional** data. Never include a real memoir's content, a connection file, a token, a provider key or private logs.

## What to expect

Memoir is beta software. Maintainers reply in the private advisory and work on a fix there with you. There is no bug bounty and no guaranteed response time.

## Supported versions

Only the latest release of the current series (0.4) receives fixes. Update to it to receive one.

## Not a vulnerability

- The administrator of a server can read every memoir it hosts. Server administration is separate from memoir ownership, and Memoir does not promise privacy from the person who runs the machine.
- Enabling the internal AI workers sends the material they need to the provider you configured. That is how saving works.
- Anything that needs shell access as the account that owns the private files.

For other bugs and questions, use [issues](https://github.com/memoir-software/memoir/issues) as [Contributing](CONTRIBUTING.md) describes.
