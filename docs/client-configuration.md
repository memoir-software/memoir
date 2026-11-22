# Install or retire a Memoir MCP client configuration

Use the private administrator command to install, replace or retire the existing
[canonical client configuration](client.md#configure-and-run), hosted or stdio.
This works on a host without a server and needs no memoir database. It changes the named file only.
Backend grants and secrets still use [credential administration](credentials.md).

```sh
node src/local-admin.ts client-config PRIVATE_CONFIG OPERATION_KEY PRIVATE_REQUEST --dry-run
node src/local-admin.ts client-config PRIVATE_CONFIG OPERATION_KEY PRIVATE_REQUEST
```

The request is a private JSON file, mode 0600. Its three fields are:

| Field | Meaning |
|---|---|
| `mode` | `hosted` for hosted bundles, or `stdio` for one local connection list. |
| `expectedHash` | SHA-256 of the exact existing configuration bytes, or `null` when the file must be absent. |
| `configuration` | The complete desired canonical configuration, or `null` to retire the file. |

Keep the target in a dedicated mode-0700 client directory, outside a backend
instance or native unit, its credential deliveries and its `.state` directories. Neither path
may traverse a symbolic link. OAuth storage, when configured, uses an absolute
path in an existing private directory. It cannot overlap this configuration,
its administrative directory or its context-state directory.

An operation key contains a lowercase initial letter followed by at most 63
lowercase letters, digits, `_` or `-`. Use a new key for a new intended change.
Use the original key and exact request when recovering an interrupted change.

## Prepare one intended change

Read the current private file locally. Preserve unrelated bundles, connection
tokens, endpoints, identity pins and startup selections. Compute its exact byte
hash before modifying the desired copy. A coding assistant can prepare this
request without printing secrets or placing them in command-line arguments.

For example, adding an already-issued credential to one stdio client can prepare
the request with this local script. The delivered entry comes from `local-admin
unit-create` or `local-admin unit-access --unit`; the script leaves that delivery file unchanged.

```js
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const [target,entryFile,requestFile]=process.argv.slice(2);
const before=readFileSync(target);
const configuration=JSON.parse(before.toString('utf8'));
configuration.connections.push(JSON.parse(readFileSync(entryFile,'utf8')));
writeFileSync(requestFile,JSON.stringify({
  mode:'stdio',expectedHash:createHash('sha256').update(before).digest('hex'),configuration
},null,2)+'\n',{flag:'wx',mode:0o600});
```

For a hosted MCP client, edit the selected bundle's `connections` instead. Adding a login
adds one bundle with a newly generated private random token. Rotating that login
replaces only its token; revoking it removes only that bundle. Keep all other
bundles unchanged. Use the token format and limits in the client guide. Do not
confuse an MCP client login token with a backend participant credential.

The dry run validates the entire desired configuration and exact current file.
It writes nothing, creates no context store, reserves no operation key and
contacts no backend. It cannot prove that a remote credential works. Correct a
preflight failure before applying; an unexpected file change needs a fresh
inspection, not a guessed hash.

An empty connection list or empty bundle list is not a runnable configuration.
To retire the last login or stdio connection, use `configuration:null` and the
current file hash, then stop its launcher under the applicable authority.
This preserves OAuth and context records; it does not revoke backend credentials.

## Recover and activate

The command keeps a private directory beside the target, `PRIVATE_CONFIG.admin`.
One operation binds its key to the request and before/after hashes. It stages
replacement bytes privately, then publishes them with rename and directory
sync. Retirement unlinks only the exact expected file. A target-specific lock
serializes these commands; operators must not hand-edit the file during one.
This is a trusted local administrator boundary, not protection against another
privileged process changing paths concurrently.

On interruption, preserve the target, request and administrative directory.
Retry the same key and request. The command resumes if the target matches the
bound before or after state; any other change refuses. A pending operation
blocks another operation for that file. A dead same-host command's ownership
can be recovered; a live or unrecognized owner is never taken over.

Completion removes staged secret copies and leaves only digest receipts.
Keep those receipts, even after retiring the target: they keep old keys spent.
A completed retry reports `installed`, `retired` or `superseded` and never
reapplies the old change. For example, retrying an old login removal after a new
configuration was installed cannot delete that replacement.

The request itself contains secrets. Its author controls its private retention;
the command neither copies nor deletes it. The administrative directory belongs
to this client host, separately from any backend memoir's database or transfer.
Completed receipts contain no credentials or memoir content. Pending staged
configuration remains secret-bearing and must be resolved before retiring this
client's administrative state. Unknown files and changed finalized staging
refuse. Incomplete `.new` writes are disposable and regenerated from the bound
request; they never establish a committed result.

File completion does **not** mean runtime activation. A running process continues
using its loaded configuration. Restart that MCP client process under the
applicable operational authority, or stop it after file retirement. Then verify
expected access, rejected old logins, and surviving logins and contexts. Other
bundles preserve their existing namespace; changed routing or credentials require
fresh contexts for the affected bundle, as described in the client guide.

This command does not discover host connectors, restart services, convert old
direct-client packages, or perform memoir erasure. Legacy conversion and the
[owner-authenticated removal procedure](memoir-transfer.md#remove-the-old-local-copy-deliberately)
remain separate. Synthetic publication, process-death and MCP client OAuth checks
do not establish installed-host acceptance.
