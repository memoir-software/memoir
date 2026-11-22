# Publish Memoir over HTTPS

A Memoir server has one command and authentication surface, `/v1/commands`
(#1212). AI hosts never reach it directly: they connect to the
[Memoir MCP client](client.md#configure-and-run), which serves MCP, its OAuth
login and the brand icons, and calls each server's `/v1/commands` as a client.
The personal menu and custom UIs call `/v1/commands` too. One public host can
publish both, without a subdomain per memoir: the MCP client at its own paths
and each server under a path prefix, `https://HOST/m/NAME/v1/commands`. Adding a
memoir then needs no DNS change. For example, an installation can publish its MCP client at
`https://memoir.example/v1/mcp` and its servers at
`https://memoir.example/m/NAME/v1/commands`. Choose the DNS name that you administer.

Local use can connect directly to a loopback HTTP endpoint. Remote use needs TLS
because the bearer token grants account access.

The checked-in [Caddyfile](../deploy/Caddyfile) is a template for one host,
`memoir.example`. It proxies only the MCP client's `/v1/mcp`, its
[OAuth login paths](#oauth-for-connector-hosts) and [brand icons](#public-brand-icons)
to the client's loopback port (`127.0.0.1:41003`, its `--listen` port), and
`/m/workshop/v1/commands`, rewritten to `/v1/commands`, to that server's
reader (`127.0.0.1:4339`). Add one `@server_NAME` block per server. A server's
proxy allows 600 seconds for response headers because a complete
`readable_export` is captured before it starts streaming. Every other path,
including a bare `/v1/commands`, gets 404. Caddy obtains
and renews the domain certificate automatically. Port 80 serves ACME validation
and HTTPS redirects; clients must start with the HTTPS URL and never send a token
to HTTP. The readers, the MCP client and their administrative interfaces remain private.

## Install once, then deploy the services normally

These commands target a server with Caddy dedicated to Memoir.
They are not an installation recipe for a server already hosting other Caddy
sites. A source checkout or a passing test does not publish the endpoint.
Before installing Caddy, check `sudo ufw status verbose`: inbound 80/443 must
still be blocked, because installing the package can start its default site.
Preserve the existing SSH allowance.

1. Replace `memoir.example`, the ports and the `/m/NAME/` blocks in a copy of the
   template. Check `dig +short HOST A` returns this server's address, and check any
   AAAA record points to this server too. Each reader unit's and the MCP client
   unit's `ExecStart` and `ss -ltnp` must agree on the loopback ports in the
   Caddyfile.
2. Deploy the merged release with `deploy/memoir-deploy.sh COMMIT` on the
   administrator's Mac. This installs the failed-token backoff responses
   described below before exposure.
3. Install Caddy from its [official stable Ubuntu package repository](https://caddyserver.com/docs/install#debian-ubuntu-raspbian),
   following that page's signing-key and apt-source commands, then
   `sudo apt-get update` and `sudo apt-get install caddy`. Run `caddy version`
   and require `v2.11.7` before continuing. If apt selects another version, stop
   and run the [fictional restart drill](#requests-during-a-reader-restart) with
   that version before accepting it. Ubuntu 24.04's distribution package, 2.6.2,
   failed the POST-body restart drill and is unsuitable. The official package
   creates the service, its restricted account and certificate storage.
4. Copy `deploy/Caddyfile` to a temporary server file, then run
   `caddy validate --config /tmp/memoir-Caddyfile --adapter caddyfile`.
   First preserve the package configuration with
   `sudo cp -an /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-memoir`
   (`-n` preserves an existing backup on repeat setup).
   Install it with `sudo install -o root -g root -m 644 /tmp/memoir-Caddyfile /etc/caddy/Caddyfile`.
   Run `sudo systemctl enable --now caddy` and `sudo systemctl reload caddy`.
5. Inspect `sudo ufw status verbose`. On this development host it already
   denies incoming traffic and allows SSH. Preserve SSH and add only
   `sudo ufw allow 80/tcp` and `sudo ufw allow 443/tcp`. If a provider firewall
   also applies, its rules need the same ports. Do not expose the loopback ports.
6. From outside the server, require normal certificate verification:
   `curl -i https://HOST/v1/mcp` must return 405;
   `/`, `/v1/commands`, `/m/NAME/` and `/v1/mcp/` must return 404. Check an
   unauthenticated MCP POST:
   `curl -i https://HOST/v1/mcp -H 'Content-Type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"ping"}'`.
   It must return 401 (429 after repeated failures). A wrong token at
   `curl -i https://HOST/m/NAME/v1/commands -H 'Authorization: Bearer wrong' -H 'Content-Type: application/json' --data '{"operation":"contract"}'`
   must also be refused. Never use `curl -k` as
   acceptance. Then run the protected authenticated check below.

Watch certificate acquisition with `sudo journalctl -u caddy -n 50`. Do not
turn on debug or request-body logging. No access log is enabled by this config.
For rollback, `sudo systemctl stop caddy` withdraws the public endpoints; the
loopback services keep working. Remove the added UFW rules
only if no other approved service needs them. To restore the saved configuration,
first close the added 80/443 allowances, then copy
`/etc/caddy/Caddyfile.before-memoir` over `/etc/caddy/Caddyfile` and start Caddy
again. This avoids publicly exposing the restored package default site.

## Public brand icons

The Memoir MCP client serves these fixed images without authentication on GET and HEAD:
`/icon.svg`, `/icon.png` (192×192), `/favicon.png` (32×32),
`/apple-touch-icon.png` (180×180) and `/favicon.ico` (16, 32 and 48 pixels).
They reuse the [existing website artwork](../public/README.md). Responses have
the image MIME type, byte length, `nosniff` and a one-hour public cache lifetime.
Other methods receive 405. This is an exact path allowlist, not a public file
server; `/`, `/public/`, trailing-slash variants and private files remain 404.
A memoir server serves no icons.

The Caddyfile must forward all five paths to the MCP client. **Routine
deployment does not update Caddy.** Validate a candidate with
`caddy validate --config CANDIDATE --adapter caddyfile`,
install it and reload Caddy under the existing operator authority. Do not add a
wildcard or expose the release directory. Roll back by restoring the saved
configuration and reloading.

From outside the server, use GET and HEAD with normal TLS verification and no
token for every path; require 200 and the matching MIME type/length, and inspect
the images. Recheck 404 for `/`, `/public/README.md` and `/icon.svg/`.
A local service check alone does not establish public-origin availability.

MCP [2025-11-25's icons field](https://modelcontextprotocol.io/specification/2025-11-25/basic/index#icons)
allows `serverInfo.icons`. The MCP client's initialization advertises PNG and
SVG URLs from its configured HTTPS `publicUrl` only for that negotiated revision. The
earlier supported revisions omit the field, as does a client without a
configured HTTPS origin. Request Host/forwarding headers never select the URL.
No extra logo field is added to OAuth metadata. Host icon selection and display
still need a native ChatGPT/Claude.ai check after deployment; #400 remains open
for that acceptance evidence.

## Check authenticated access without printing a token or memory

On the administrator's Mac, from this checkout's root directory, use an
existing private account connection file, `{"endpoint":"https://HOST/m/NAME/v1/commands","credential":"…"}`
with mode 600. Replace `PRIVATE_CONNECTION` below with its path. This check
prints only operation status, never the credential or returned memory. It asks
for the contract and runs the context-free `monitor` account command, so it
creates no reading session.

```sh
node --input-type=module - PRIVATE_CONNECTION <<'JS'
import assert from 'node:assert/strict';
import {loadAccountConnection} from './src/account-connection.ts';
const {endpoint,credential}=loadAccountConnection(process.argv[2]);
const post=async body=>{
  const response=await fetch(endpoint,{method:'POST',redirect:'error',
    headers:{'content-type':'application/json',authorization:`Bearer ${credential}`},
    body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,200,`${body.operation}: HTTP ${response.status}`);
  return (await response.json()).result;
};
const {api,teaching,version,identity}=await post({operation:'contract'});
assert.ok(identity?.startsWith('m_'),'contract: no memoir identity');console.log('contract: passed');
const packet=await post({operation:'command',contract:{api,teaching,version},alias:'memoir',
  input:{command:'monitor',arguments:{view:'open'}}});
assert.ok(!packet.result.isError,'monitor: refused');console.log('monitor: passed');
JS
```

Check the MCP client through an AI host connected to `https://HOST/v1/mcp`
([client guide](client.md#configure-and-run)).

## Requests during a reader restart

Caddy buffers each body before dialing so the same bytes remain available if
the first connection fails. Body size is capped at 4 MiB, header reads at ten
seconds and body reads at thirty seconds. Buffering has a per-request memory
cost, including requests that will fail authentication; it is bounded per call,
not across all simultaneous callers.

Caddy retries failed upstream connections for 45 seconds at 250 ms intervals,
with each dial bounded to one second. A request arriving while its service is
stopped therefore waits for its return. This does not retry a POST once Caddy
has connected: a dropped response may conceal a completed contribution, so the
caller must inspect the unsent items and sent batches before repeating it. In the connected
host, call `memoir` with `command:"unsent"` and then `command:"sent"`, the same `context` and
`arguments:{memoir:"NAME"}`; inspect a matching batch with
`command:"wait"` and `arguments:{batch:"ID"}`. An accepted
matching batch must not be resent. If the results do not establish what
happened, preserve the call and batch IDs for administrator investigation
rather than assuming that absence proves failure. A restart during an already
sent call can produce a visible error. Memoir cannot promise exactly-once for
host retries.

The config explicitly limits post-connection retries to GET, disables upstream
keepalive to avoid stale pooled connections, and allows 120 seconds for response
headers (a held `wait` lasts at most 50 seconds). An outage
beyond the retry window returns 502. The dial and scheduling intervals can add
roughly one second to the 45-second bound. No background health polling runs.
Caddy's [retry documentation](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#load-balancing)
and the [2.11.7 implementation](https://github.com/caddyserver/caddy/blob/v2.11.7/modules/caddyhttp/reverseproxy/reverseproxy.go#L1300)
distinguish failed dialing from uncertain effects after connection.

Run the fictional drill on the server, using the installed Caddy binary and
the release deployed in step 2:
from the deployed release directory, for example
`/opt/memoir/d459-runtime/node tools/caddy-restart-drill.ts /usr/bin/caddy`. The drill takes about 47
seconds, uses temporary loopback listeners and an isolated Caddy home, and never
opens live memory. It checks path isolation, the rewrite of `/m/workshop/v1/commands`
to the reader's `/v1/commands`, sanitizing the peer header, exact
POST-body delivery after failed dialing, the exact 4 MiB boundary and rejection
of a larger upload, no replay after a simulated mutation
loses its reply, no retry of an upstream 503, and the actual 45-second outage
bound. It tests HTTP proxy behavior; live certificate acquisition and an actual
reader deploy still require separate checks.

For the live restart check, use an already connected MCP host conversation and
its context ID from the earlier startup result. While the administrator's routine deploy
has the MCP client stopped, issue
`{"command":"read","context":"YOUR_CONTEXT_ID","arguments":{"memoir":"system","page":"external"}}`
to the `memoir` tool. Confirm that this call completes after the client starts,
then repeat the read with the same ID. This uses a read, so it cannot duplicate
a contribution. Record elapsed time, installed version and result. If the host
has not yet been configured, this live check remains outstanding.

## Failed authentication

The MCP client and each server's `/v1/commands` return 401 for the first ten
rejected tokens from a peer within a fixed minute, then 429 until that minute
ends (the MCP client adds `Retry-After`). Valid tokens
still work from the same peer. Credential checks still run: these responses ask clients to back off; they do
not reduce authentication work or stop a client that ignores them. This is not
DDoS protection or an account lockout. At most 4,096 peer entries
are kept, without timers; oldest entries can be evicted under distributed load.
Each endpoint counts separately. A service restart clears these counters.

Caddy overwrites `X-Memoir-Peer` with its TCP peer address. Each service trusts that
header only from loopback and only if it is one IP literal; it ignores
`X-Forwarded-For`. A local process can impersonate a peer, which is within this
loopback trust boundary. Adding another proxy requires revisiting this boundary.
Each service emits at most one `mcp_auth_failure` audit event per ten seconds
across all peers, containing only the peer and whether the failure was throttled.
It records no token, request body or account name; this is a sampled signal,
not a complete authentication audit.

## OAuth for connector hosts

ChatGPT and Claude.ai connectors need OAuth; the [user guide](connect-chatgpt-claude.md)
covers connecting. Only the Memoir MCP client serves this login, when its
configuration sets `publicUrl` to the public origin without a path, such as
`https://memoir.example`, and `oauthDatabase` to its private state file
([client guide](client.md#configure-and-run)). Without them, the OAuth paths
return 404 and the 401 challenge names no metadata. The issuer, metadata and
resource are derived from `publicUrl`, so it must match the URL hosts are given
exactly. A memoir server has no OAuth state or login.

The OAuth state holds a signing key, token hashes, and each connection token
encrypted under the OAuth secrets only the host holds; it is not part of
backups, and losing it only makes hosts ask the person to connect again.

Caddy must forward the eight OAuth paths listed in the Caddyfile, with
`X-Memoir-Peer` as for `/v1/mcp`: the token-paste page and token endpoint
use the same per-peer failure limits. Host backends share egress addresses, so
one host's failures can briefly throttle others behind the same address.

The MCP endpoint accepts requests without an `Origin` header, as host backends send
them, and requests whose origin is exactly `https://chatgpt.com`,
`https://claude.ai` or `https://claude.com`. Any other origin gets 403, which
keeps the DNS-rebinding protection: a rebinding page sends its own origin.
A server's `/v1/commands` refuses every request with an `Origin` header.

## Verification record

On October 16, 2026, the fictional drill passed on the development server using
Caddy 2.11.7's official Linux binary, checked against the release's SHA-512
checksum file, and Node 24.21.0. A 60,070-byte body arrived unchanged after the
upstream started; an exact 4 MiB body also passed, and a larger body got 413
without a completed upstream request. Lost replies and upstream 503 responses
caused no replay. The final outage returned 502 after 45,045 ms. The same initial
restart test on Ubuntu's Caddy 2.6.2 failed with `invalid Read on closed Body`.

On October 17, 2026, the drill with the `/v1/memory` handle (#381) passed on
macOS arm64 with Caddy 2.11.7's official binary, checked against its SHA-512
checksum, and `caddy validate` accepted the Caddyfile; the outage hold was
45,018 ms. The Linux server and the installed proxy were not rechecked.

Later that day, the #400 fictional drill passed on Linux with the installed
Caddy 2.11.7 and Node 24.21.0: all five icon paths reached the fixture on GET
and HEAD, extra paths stayed 404, the 60,070-byte request and 4 MiB boundary
passed, and the outage hold was 45,190 ms. Four counted MCP effects confirmed
no sent-POST or upstream-503 replay. This used isolated ports and a fixture
upstream, not the installed public proxy or a native connector host.

These records predate the one-surface template (#1212), whose `/m/NAME/` rewrite
has not yet been drilled with Caddy. These were isolated HTTP fixtures, not the running Memoir instance. At this
source checkpoint, public TLS issuance, authenticated public-host use and a live
Memoir deploy with a held call remain unverified. After installation, record
those checks and their installed version in the deployment's pull request. Unit and endpoint tests cover auth failure
responses, fixed-window expiry, bounded peer state and audit output, spoofed
forwarding headers and valid-token access after failures.
