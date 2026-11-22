#!/bin/bash
# Apply a published patch to one already adopted Linux/systemd installation.
# Usage: MEMOIR_NODE=/absolute/node bash deploy/memoir-update.sh CONFIG TAG COMMIT
# CONFIG is documented in docs/server-update.md. Never publishes or uses SSH.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
[ "$#" -eq 3 ] || { echo "Usage: memoir-update.sh CONFIG.json vMAJOR.MINOR.PATCH FULL_COMMIT (Linux/systemd)" >&2; exit 2; }
config=$1 tag=$2 commit=$3 runtime=${MEMOIR_NODE:-$(command -v node)}
[[ "$runtime" =~ ^/[A-Za-z0-9_./-]+$ ]] || { echo "MEMOIR_NODE must be an absolute executable path without spaces or substitutions" >&2; exit 2; }
[ "$(uname -s)" = Linux ] && [ "$(id -u)" = 0 ] || { echo "This updater requires a Linux/systemd administrator. macOS uses docs/macos-service.md; nothing was changed" >&2; exit 2; }
"$runtime" -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a!==24||b<4)process.exit(1)' || { echo "Node 24.4+ in series 24 is required" >&2; exit 2; }
# One value per line, with no eval or shell-sourced configuration. Restrict paths
# to the subset the existing systemd backup renderer represents literally.
values=$(python3 - "$config" "$tag" "$commit" <<'PY'
import json,os,re,stat,sys
path,tag,commit=sys.argv[1:]
def fail(s): sys.exit('update configuration: '+s+'; nothing was stopped')
if not re.fullmatch(r'v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)',tag): fail('select a stable vMAJOR.MINOR.PATCH tag')
if not re.fullmatch(r'[0-9a-f]{40}',commit): fail('select the reviewed full commit')
s=os.lstat(path)
if not stat.S_ISREG(s.st_mode) or s.st_uid!=os.getuid() or s.st_mode&0o077: fail('CONFIG must be a root-owned 0600 regular file')
c=json.load(open(path))
keys=['repository','sourceUser','releases','dependencies','instance','user','reader','processor','backupUnit','backupAt','backupCopies','port','accounts','mcpClient']
if not isinstance(c,dict) or set(c)-set(keys) or set(keys[:-1])-set(c): fail('unknown or missing fields (docs/server-update.md)')
def absolute(v):
  if not isinstance(v,str) or not re.fullmatch(r'/[A-Za-z0-9_./-]+',v) or os.path.normpath(v)!=v or os.path.realpath(v)!=v: fail('paths must be absolute, normalized, without symlinks, spaces or shell/systemd substitutions')
  return v
for k in ['repository','releases','dependencies','instance','backupCopies']:
  absolute(c[k])
  if not os.path.isdir(c[k]): fail(k+' must already be a directory')
if len({c[k] for k in ['repository','releases','dependencies','instance','backupCopies']})!=5: fail('code, dependencies, instance and backup copies need separate directories')
for a in ['repository','releases','dependencies','instance','backupCopies']:
  for b in ['repository','releases','dependencies','instance','backupCopies']:
    if a!=b and c[a].startswith(c[b]+'/'): fail('installation directories must not contain one another')
for k in ['sourceUser','user']:
  if not isinstance(c[k],str) or not re.fullmatch(r'[a-z_][a-z0-9_-]*',c[k]): fail('invalid '+k)
for k in ['reader','processor']:
  if not isinstance(c[k],str) or not re.fullmatch(r'[A-Za-z0-9_-]+\.service',c[k]): fail('invalid '+k+' unit')
if c['reader']==c['processor']: fail('reader and processor must differ')
if not isinstance(c['backupUnit'],str) or not re.fullmatch(r'[A-Za-z0-9_-]+',c['backupUnit']): fail('backupUnit must have no suffix')
if c['backupUnit']+'.service' in [c['reader'],c['processor']]: fail('backup unit conflicts with a server unit')
if not isinstance(c['backupAt'],str) or not re.fullmatch(r'([01][0-9]|2[0-3]):[0-5][0-9]',c['backupAt']): fail('backupAt must be HH:MM UTC')
if type(c['port']) is not int or not 0<c['port']<65536: fail('invalid reader port')
if not isinstance(c['accounts'],list) or not c['accounts']: fail('supply at least one account connection for verification')
for p in c['accounts']:
  absolute(p);s=os.lstat(p)
  if not stat.S_ISREG(s.st_mode) or s.st_mode&0o077: fail('account connections must be private regular files')
g=c.get('mcpClient')
if g is not None:
  if not isinstance(g,dict) or set(g)!={'unit','port'} or not isinstance(g['unit'],str) or not re.fullmatch(r'[A-Za-z0-9_-]+\.service',g['unit']): fail('mcpClient needs exactly unit and port')
  if g['unit'] in [c['reader'],c['processor'],c['backupUnit']+'.service'] or type(g['port']) is not int or not 0<g['port']<65536 or g['port']==c['port']: fail('mcpClient unit/port conflict')
print('\n'.join(str(c[k]) for k in keys[:12]))
print(g['unit'] if g else '-')
print(g['port'] if g else 0)
print('\n'.join(c['accounts']))
PY
)
v=(); while IFS= read -r value; do v+=("$value"); done <<< "$values"
repo=${v[0]} source_user=${v[1]} releases=${v[2]} deps=${v[3]} instance=${v[4]} user=${v[5]}
reader=${v[6]} processor=${v[7]} backup=${v[8]} backup_at=${v[9]} copies=${v[10]} port=${v[11]}
mcp_client=${v[12]} mcp_client_port=${v[13]} accounts=("${v[@]:14}")
step() { printf '%s\n' "$*" >&2; }
refuse() { step "$*; nothing was stopped"; exit 1; }
for cmd in git tar runuser systemctl journalctl flock ss sha256sum timeout npm; do command -v "$cmd" >/dev/null || refuse "missing $cmd"; done
getent passwd "$source_user" >/dev/null && getent passwd "$user" >/dev/null || refuse 'unknown configured user'
# Shared with the publisher's deploy and the scheduled backup. Children keep
# both descriptors, including when this wrapper is interrupted.
lock=${MEMOIR_SERVER_LOCK:-/run/lock/memoir-deploy.lock}
exec 9>>"$lock"; flock -n 9 || refuse 'another update or backup holds the server lock'
exec 7>>"$lock.step"; flock -n 7 || refuse 'an earlier server step is still running'
printf 'pid %s, independent update %s since %s\n' "$$" "$tag" "$(date -u +%FT%TZ)" > "$lock"

property() { systemctl show -p "$2" --value "$1"; }
previous=$(property "$reader" WorkingDirectory)
[ -f "$previous/RELEASE" ] && [ -f "$previous/src/backup.ts" ] && [ -d "$previous/node_modules" ] || refuse 'previous release or its backup checker/dependencies unavailable'
"$runtime" - "$previous/RELEASE" "$tag" "$commit" <<'JS'
const fs=require('node:fs');const [file,target,commit]=process.argv.slice(2);
const stable=/^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const [old,sha,...extra]=fs.readFileSync(file,'utf8').trim().split(/\s+/),a=old.match(stable),b=target.match(stable);
if(!a||!b||extra.length||!/^[0-9a-f]{40}$/.test(sha)||a[1]!==b[1]||a[2]!==b[2]||BigInt(b[3])<BigInt(a[3])||old===target&&sha!==commit){
 console.error('Only forward patches in the installed series, or the identical release, are supported. Use reviewed migration/rollback guidance; nothing was stopped');process.exit(1);
}
JS
for unit in "$reader" "$processor"; do
  [ "$(property "$unit" LoadState)" = loaded ] && systemctl is-active --quiet "$unit" || refuse "$unit must be loaded and active; updates do not repair or rearm services"
  [ "$(property "$unit" User)" = "$user" ] && [ "$(property "$unit" WorkingDirectory)" = "$previous" ] || refuse "$unit has a different user or release"
  [ "$(property "$unit" Restart)" = always ] || refuse "$unit is not an adopted service (docs/server-update.md)"
  if [ "$unit" = "$processor" ]; then
    [[ " $(property "$unit" RestartPreventExitStatus) " = *" 20 "* ]] || refuse 'processor supervision must preserve held exit 20'
  fi
  [ -z "$(property "$unit" ExecStartPre)$(property "$unit" ExecStartPost)" ] || refuse "$unit has custom pre/post commands"
  for dropin in $(property "$unit" DropInPaths); do
    case "$dropin" in "/etc/systemd/system/$unit.d/release.conf"|"/etc/systemd/system/$unit.d/supervise.conf") ;; *) refuse "$unit has custom drop-ins";; esac
  done
  effective=$(property "$unit" ExecStart)
  pid=$(property "$unit" MainPID)
  [ "${pid:-0}" -gt 0 ] && [ "$(readlink -f "/proc/$pid/cwd")" = "$(readlink -f "$previous")" ] && [ "$(readlink -f "/proc/$pid/exe")" = "$(readlink -f "$runtime")" ] || refuse "$unit loaded executable/release differs from its configuration"
  "$runtime" - "$pid" "$unit" "$reader" "$instance" "$port" "$previous" "$releases" "$effective" <<'JS'
const fs=require('node:fs'),path=require('node:path');const [pid,unit,reader,instance,port,previous,releases,effective]=process.argv.slice(2);
const a=fs.readFileSync(`/proc/${pid}/cmdline`,'utf8').split('\0').filter(Boolean);
if(!effective.includes('argv[]='+a.join(' ')+' ;')||effective.indexOf('argv[]=')!==effective.lastIndexOf('argv[]='))throw Error('configured and loaded service commands differ; nothing was stopped');
const entry=unit===reader?'src/memory-service.ts':'src/local-process.ts',i=a.indexOf(entry);
const expected=unit===reader?[instance+'/instance.sqlite',port]:['watch',instance];
if(i<1||a.slice(i+1,i+1+expected.length).join('\0')!==expected.join('\0')){console.error(`${unit} does not run the supported entry point for this instance; nothing was stopped`);process.exit(1);}
if(unit!==reader){
 const config=a[i+3];
 if(!config||!path.isAbsolute(config)||!fs.statSync(config).isFile()||!effective.includes(`src/local-process.ts watch ${instance} ${config} `))throw Error('processor must use the same absolute private configuration in its loaded and configured command; nothing was stopped');
}
for(const value of a.slice(i+1).filter(v=>path.isAbsolute(v))){
 const real=fs.realpathSync(value);
 if([previous,releases].some(base=>real===base||real.startsWith(base+'/')))throw Error('private instance/configuration must stay outside release directories; nothing was stopped');
}
JS
  environment=$(systemctl show -p Environment -p EnvironmentFiles --value "$unit")
  [[ "$environment" != *"$previous/"* ]] || refuse "$unit environment names files inside its old release"
done
verify_accounts() {
  # Self-contained, so the same check reads the old and the new release:
  # the reader's /v1/commands contract, then the context-free monitor command.
  local wanted_commit=$1 wanted_tag=$2 account
  for account in "${accounts[@]}"; do
    "$runtime" --no-warnings -e '
const [file,port,commit,tag]=process.argv.slice(1),a=JSON.parse(require("fs").readFileSync(file,"utf8")),u=new URL(a.endpoint);
if(u.protocol!=="http:"||u.hostname!=="127.0.0.1"||u.port!==port||u.pathname!=="/v1/commands"||u.username||u.password||u.search||u.hash||typeof a.credential!=="string")throw Error("account endpoint must name the configured local reader");
const post=async body=>{const r=await fetch(u,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),headers:{"content-type":"application/json",authorization:"Bearer "+a.credential},body:JSON.stringify(body)});const d=await r.json();if(!r.ok||!d.result)throw Error("account verification failed");return d.result;};
(async()=>{const {api,teaching,version}=await post({operation:"contract"});
const p=await post({operation:"command",contract:{api,teaching,version},alias:"memoir",input:{command:"monitor",arguments:{view:"open"}}});
const m=JSON.parse(p.result?.content?.[0]?.text??"null");if(p.result?.isError||m?.format!=="memoir-monitor-1")throw Error("account verification failed");
if(m.release!==commit||m.version!==tag)throw Error("account reports another release");})().catch(e=>{console.error(e.message);process.exit(1);});' "$account" "$port" "$wanted_commit" "$wanted_tag" || return
  done
}
read -r old_tag old_commit < "$previous/RELEASE" || true
verify_accounts "$old_commit" "$old_tag" || refuse 'existing account verification failed'
status=$(runuser -u "$user" -- "$runtime" --no-warnings "$previous/src/local-admin.ts" status "$instance")
"$runtime" -e 'const s=JSON.parse(process.argv[1]);if(s.restoreHeld||s.integrityHeld||s.paused||s.updating||!s.teachingMatchesCheckout){console.error("Existing hold/pause or teaching mismatch needs review; nothing was stopped");process.exit(1)}' "$status"
# Authentication uses the existing source user's Git identity. No publication,
# credential setup or provider call is part of consuming a tag.
step "fetching published $tag as $source_user"
runuser -u "$source_user" -- git -C "$repo" fetch --no-tags origin "refs/tags/$tag:refs/tags/$tag"
actual=$(runuser -u "$source_user" -- git -C "$repo" rev-parse --verify "refs/tags/$tag^{commit}")
[ "$actual" = "$commit" ] || refuse 'published tag does not match the reviewed commit'
next="$releases/$commit/next"
if [ -e "$releases/$commit" ]; then
  [ "$(cat "$next/RELEASE" 2>/dev/null)" = "$tag $commit" ] && [ -f "$releases/$commit/.independent-prepared" ] || refuse 'release directory already exists without this updater preparation receipt; preserve and inspect it'
else
  incoming=$(mktemp -d "$releases/.update-$commit.XXXXXX")
  # A failed extraction remains for inspection; it never replaces a release.
  # Keep tar's interpretation and status, but consume the finite archive tail.
  runuser -u "$source_user" -- bash "$here/release-archive.sh" "$repo" "$commit" "$tag $commit" | (
    extract_status=0 drain_status=0
    tar -xf - -C "$incoming" || extract_status=$?
    cat >/dev/null || drain_status=$?
    [ "$extract_status" -eq 0 ] || exit "$extract_status"
    exit "$drain_status"
  )
  [ "$(cat "$incoming/next/RELEASE")" = "$tag $commit" ] || refuse 'archive release mismatch'
  dep_key=$(sha256sum "$incoming/next/package-lock.json" | cut -c1-16)
  if [ ! -d "$deps/$dep_key/node_modules" ]; then
    dep_incoming=$(mktemp -d "$deps/.update-$dep_key.XXXXXX")
    cp "$incoming/next/package.json" "$incoming/next/package-lock.json" "$dep_incoming/"
    (umask 022; cd "$dep_incoming" && PATH="$(dirname "$runtime"):$PATH" npm ci --omit=dev --no-audit --no-fund >&2)
    chmod 755 "$dep_incoming"
    "$runtime" -e 'require("fs").renameSync(process.argv[1],process.argv[2])' "$dep_incoming" "$deps/$dep_key"
  fi
  ln -s "$deps/$dep_key/node_modules" "$incoming/next/node_modules"
  touch "$incoming/.independent-prepared"
  chmod 755 "$incoming"
  "$runtime" -e 'require("fs").renameSync(process.argv[1],process.argv[2])' "$incoming" "$releases/$commit"
fi
[ -d "$next/node_modules" ] || refuse 'target dependencies unavailable'
runuser -u "$user" -- test -r "$next/src/local-update.ts" || refuse 'service user cannot read the prepared release'
runuser -u "$user" -- "$runtime" --no-warnings --input-type=module - "$next/src/local-update.ts" <<'JS'
import {pathToFileURL} from 'node:url';
await import(pathToFileURL(process.argv[2]).href);
JS
if [ "$mcp_client" != - ]; then
  bash "$here/mcp-client-deploy.sh" "$commit" "$releases" "$runtime" "$mcp_client" "$mcp_client_port" --check >/dev/null
fi
receipt=$(mktemp "$copies/update-$commit.json.XXXXXX")
export MEMOIR_UPDATE_RECEIPT=$receipt
step "updating $instance; receipt $receipt"
exec 2> >(tee "$receipt.stderr" >&2)
# Failure may follow a committed database update. Keep exact output and old
# release; never silently restore data or run old code on new storage.
if ! (umask 022; bash "$here/server-deploy.sh" "$commit" "$releases" "$runtime" "$instance" "$user" "$reader" "$processor" "$backup" "$backup_at" no-feedback "$deps" independent "$copies") > "$receipt.result"; then
  step "Update incomplete. Inspect $receipt and $receipt.result, systemd state and docs/server-update.md before retry or recovery. No automatic database restore."
  exit 1
fi
"$runtime" -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(!r.readerPorts?.includes(Number(process.argv[2])))throw Error("reader did not listen on the configured port")' "$receipt.result" "$port"
verify_accounts "$commit" "$tag" || { step "Account verification failed after update; receipt $receipt. Do not restore automatically"; exit 1; }
if [ "$mcp_client" != - ]; then
  bash "$here/mcp-client-deploy.sh" "$commit" "$releases" "$runtime" "$mcp_client" "$mcp_client_port" --independent > "$receipt.mcp-client"
fi
step "Updated and verified $reader and $processor on $tag ($commit). Old release: $previous. Backup and update receipt: $receipt"
cat "$receipt.result"
