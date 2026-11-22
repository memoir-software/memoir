# Sourced by memoir-deploy.sh, memoir-backup.sh and memoir-server.sh once
# $config names the deploy configuration (docs/deploy.md#configuration):
#   setting KEY             one setting by dotted key; a list prints one item per line, ~ expanded
#   ssh_command             the admin ssh command ("ssh") with keepalives, one word per line
#   instance_names [NAME]   check the configured instances, then print the selected names in order
#   instance_setting NAME KEY   one setting of one instance, with its default
#   deployable              check every setting a deploy needs, for every instance,
#                           and refuse unknown top-level keys
# "instances" lists the server instances; a configuration from before it,
# with instance, reader and processor in "server", is one instance whose
# defaults are the names that single deploy always used. Every check reads
# the whole list, and the optional MCP client, so a selected instance never
# hides a conflict between two.
_instances() { /usr/bin/python3 - "$config" "$@" <<'EOF'
import json,os,re,sys
config,mode,*args=sys.argv[1:]
c=json.load(open(config))
def get(v,key):
  for k in key.split('.'): v=v.get(k) if isinstance(v,dict) else None
  return v
def out(v): print("\n".join(x if isinstance(x,str) else json.dumps(x) for x in v) if isinstance(v,list) else os.path.expanduser(v) if isinstance(v,str) else "" if v is None else str(v).lower() if isinstance(v,bool) else v)
if mode=='setting': out(get(c,args[0])); sys.exit()
# Keepalives end ssh within a minute of its connection going silently dead
# (this Mac asleep, a VPN reconnected) instead of leaving a deploy or backup
# waiting forever for output the server can no longer send (2026-10-28).
# Another command configured in its place is left as it is.
def ssh_command():
  s=c.get('ssh')
  if not isinstance(s,list) or not s or not isinstance(s[0],str) or os.path.basename(s[0])!='ssh': return s
  return [s[0],'-o','ServerAliveInterval=15','-o','ServerAliveCountMax=4',*s[1:]]
if mode=='ssh': out(ssh_command()); sys.exit()
def fail(m): print(f'deploy configuration {config}: {m}',file=sys.stderr); sys.exit(1)
# A deploy reads only these top-level settings; anything else would be
# silently ignored, so it refuses before anything changes.
known=('ssh','server','instances','mcpClient','local')
if mode=='deployable':
  if not isinstance(c,dict): fail('it must be a JSON object')
  unknown=sorted(set(c)-set(known))
  if unknown: fail(f'unknown top-level {"keys" if len(unknown)>1 else "key"} {", ".join(map(repr,unknown))}; the known keys are {", ".join(known)} (docs/deploy.md#configuration)')
server=c.get('server') if isinstance(c.get('server'),dict) else {}
local=c.get('local') if isinstance(c.get('local'),dict) else {}
support=os.path.dirname(os.path.expanduser(local.get('releases') or '~/Library/Application Support/Memoir/releases'))
default_backups=os.path.expanduser(local.get('backups') or os.path.join(support,'backups'))
listed=c.get('instances')
if listed is None:
  if 'instance' not in server: fail('it lists no "instances"')
  e=dict(server); e.setdefault('name',re.sub(r'^[^A-Za-z0-9]+|[^A-Za-z0-9._-]+','-',os.path.basename(str(server['instance']).rstrip('/'))).strip('-') or 'instance')
  e.setdefault('feedback',True); listed=[e]
elif not isinstance(listed,list) or not listed or not all(isinstance(e,dict) for e in listed): fail('"instances" must be a non-empty list of objects')
elif any(k in server for k in ('instance','reader','processor')): fail('"server" keeps only the shared releases, runtime and user once "instances" is used; move instance, reader and processor into the instance entries')
word=re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]*$')
resolved=[]
for e in listed:
  name=e.get('name')
  if not isinstance(name,str) or not word.match(name): fail(f'each instance needs a "name" of letters, digits, ".", "_" or "-" (got {name!r})')
  if not isinstance(e.get('instance'),str) or not e['instance'].startswith('/'): fail(f'instance {name}: "instance" must be the absolute path of its directory on the server')
  reader=e.get('reader') if isinstance(e.get('reader'),str) else ''
  unit=e.get('backupUnit',re.sub(r'\.service$','',reader)+'-backup' if reader else None)
  if unit is not None and (not isinstance(unit,str) or not re.match(r'^[A-Za-z0-9][A-Za-z0-9@_.:-]*$',unit) or unit.endswith(('.service','.timer'))): fail(f'instance {name}: "backupUnit" is a unit name without .service or .timer (got {unit!r})')
  at=e.get('backupAt','09:00')
  if not isinstance(at,str) or not re.match(r'^([01][0-9]|2[0-3]):[0-5][0-9]$',at): fail(f'instance {name}: "backupAt" is HH:MM, UTC (got {at!r})')
  if not isinstance(e.get('feedback',False),bool): fail(f'instance {name}: "feedback" is true or false')
  agent=e.get('agent','memoir.backup')
  if not isinstance(agent,str) or not word.match(agent): fail(f'instance {name}: "agent" is a launchd label such as memoir.NAME.backup (got {agent!r})')
  verify=e.get('verify') if isinstance(e.get('verify'),dict) else {}
  accounts=verify.get('accounts') if isinstance(verify.get('accounts'),list) else []
  resolved.append({'name':name,'instance':e['instance'],'reader':reader,'processor':e.get('processor'),'user':e.get('user',server.get('user')),
    'releases':server.get('releases'),'runtime':server.get('runtime'),'backupUnit':unit,'backupAt':at,'feedback':e.get('feedback',False),
    'backups':os.path.normpath(os.path.expanduser(e['backups'])) if isinstance(e.get('backups'),str) else default_backups,'agent':agent,
    'port':verify.get('port'),'accounts':[os.path.expanduser(a) if isinstance(a,str) else a for a in accounts]})
# Settings that name one thing on the server or this Mac belong to one instance.
for key,what in (('name','name'),('instance','instance directory'),('reader','reader'),('processor','processor'),('backupUnit','backup unit'),('backups','Mac backups folder'),('agent','Mac backup agent')):
  seen={}
  for r in resolved:
    v=r[key]
    if v in (None,''): continue
    if v in seen: fail(f'instances {seen[v]} and {r["name"]} share the {what} {v}; each instance needs its own')
    seen[v]=r['name']
flagged=[r['name'] for r in resolved if r['feedback']]
if len(flagged)>1: fail(f'"feedback" is set on {", ".join(flagged)}: the developer feedback command reads exactly one instance, so set it on one')
# The optional Memoir MCP client (docs/deploy.md#the-memoir-mcp-client) is a service of its own.
client=c.get('mcpClient')
if client is not None:
  if not isinstance(client,dict) or not isinstance(client.get('unit'),str) or not re.match(r'^[A-Za-z0-9][A-Za-z0-9@_.:-]*\.service$',client['unit']):
    fail('"mcpClient" needs "unit", the name of its systemd service, such as memoir-mcp-client.service')
  port=client.get('port')
  if not isinstance(port,int) or isinstance(port,bool) or not 0<port<65536: fail('"mcpClient" needs "port", the port it listens on, on the server')
  for r in resolved:
    if client['unit'] in (r['reader'],r['processor']): fail(f'"mcpClient" names {client["unit"]}, a unit of instance {r["name"]}')
    if port==r['port']: fail(f'"mcpClient" listens on {port}, the verify.port of instance {r["name"]}: its check would reach that reader')
by={r['name']:r for r in resolved}
if mode=='names':
  if args and args[0] not in by: fail(f'no instance named {args[0]!r}; configured: {", ".join(by)}')
  print("\n".join([args[0]] if args else list(by)))
elif mode=='deployable':
  for k in ('releases','runtime'):
    if not isinstance(server.get(k),str): fail(f'"server" needs "{k}"')
  for r in resolved:
    for k in ('reader','processor','user'):
      if not isinstance(r[k],str) or not r[k]: fail(f'instance {r["name"]} needs "{k}"')
    if not r['accounts'] or not all(isinstance(a,str) and a for a in r['accounts']): fail(f'instance {r["name"]} lists no "verify": {{"accounts": [...]}}: the deploy checks each instance through account files of its own (docs/deploy.md#configuration)')
    if not isinstance(r['port'],int) or isinstance(r['port'],bool) or not 0<r['port']<65536: fail(f'instance {r["name"]} needs "verify": {{"port": READER_PORT, ...}}, the port its reader listens on, on the server')
elif mode=='setting-of':
  name,key=args
  if name not in by: fail(f'no instance named {name!r}; configured: {", ".join(by)}')
  r=by[name]
  # verify: what verify-accounts.ts needs, as one JSON argument.
  if key=='verify': print(json.dumps({'instance':name,'ssh':ssh_command(),'port':r['port'],'accounts':r['accounts']}))
  else: out(r[key])
EOF
}
setting() { _instances setting "$1"; }
ssh_command() { _instances ssh; }
instance_names() { _instances names "$@"; }
instance_setting() { _instances setting-of "$1" "$2"; }
deployable() { _instances deployable; }
