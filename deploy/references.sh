#!/bin/bash
# What still uses a path? Run it before deleting anything outside a rotation:
#   deploy/references.sh PATH...            on this Mac
#   deploy/references.sh --server PATH...   on the server, over deploy.json's ssh
# Prints "SOURCE<TAB>NAMED PATH" for each place that names PATH, anything under
# it or its physical path (absolute, ~ or $HOME form) and exits 1; otherwise
# prints "no references" and exits 0. It prints no file contents or command
# lines. This Mac: deploy.json and every file it names, followed transitively;
# Memoir Menu and Memoir Atlas settings; LaunchAgents; ~/.ssh/config;
# ~/.local/bin and its link targets; crontab; Claude's MCP servers and hooks;
# Codex configuration; process command lines and open files. The server:
# systemd unit files and each service's WorkingDirectory and ExecStart, process
# command lines and working directories, sshd configuration, every
# authorized_keys file, sudoers.d, cron and /usr/local/bin. A configuration
# file that itself lies under PATH counts as a reference.
set -euo pipefail
declare -F named >/dev/null || . "$(dirname "$0")/named.sh"
config=${MEMOIR_DEPLOY_CONFIG:-"$HOME/Library/Application Support/Memoir/deploy.json"}
where=mac; case "${1-}" in --server) where=server; shift;; --on-server) where=here; shift;; esac
[ "$#" -gt 0 ] || { sed -n 2,4p "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
if [ "$where" = server ]; then
  [ -f "$config" ] || { echo "missing $config" >&2; exit 2; }
  ssh_argv=(); while IFS= read -r a; do ssh_argv+=("$a"); done < <(/usr/bin/python3 -c 'import json,sys; print("\n".join(json.load(open(sys.argv[1]))["ssh"]))' "$config")
  quote() { local s=$1 q="'\\''"; printf "'%s' " "${s//\'/$q}"; }
  cat "$(dirname "$0")/named.sh" "$0" | "${ssh_argv[@]}" "sudo bash -s -- --on-server $(for p; do quote "$p"; done)"
  exit
fi
# Each path in its absolute, physical and home-relative forms.
forms=()
for p; do
  case $p in "~"/*) p=$HOME/${p#"~/"};; /*) ;; *) p=$PWD/$p;; esac
  p=${p%/}; [ -n "$p" ] || { echo "refusing /" >&2; exit 2; }
  forms+=("$p")
  if [ -d "$p" ]; then forms+=("$(cd "$p" && pwd -P)")
  elif d=$(cd "$(dirname "$p")" 2>/dev/null && pwd -P); then forms+=("$d/${p##*/}"); fi
done
for f in "${forms[@]}"; do case $f in "$HOME"/*) r=${f#"$HOME"/}; forms+=("~/$r" "\$HOME/$r" "\${HOME}/$r");; esac; done
pattern=(); for f in "${forms[@]}"; do pattern+=(-e "$f"); done
# This check, its commands and the commands that started it name the paths
# themselves: others drops them from "PID<TAB>PPID<TAB>SOURCE<TAB>TEXT" lines.
mine=" " p=$$
while [ "${p:-1}" -gt 1 ]; do mine+="$p "; p=$(ps -o ppid= -p "$p" | tr -d ' '); done
others() { awk -F'\t' -v self=$$ -v mine="$mine" '$2!=""{up[$1]=$2} {line[NR]=$0; pid[NR]=$1}
  END{for(i=1;i<=NR;i++){q=pid[i]; while(q>1&&q!=self&&(q in up)) q=up[q]
    if(q!=self&&!index(mine," " pid[i] " ")){l=line[i]; sub(/^[^\t]*\t[^\t]*\t/,"",l); print l}}}'; }

# Every source as "SOURCE<TAB>TEXT" lines. files: configuration files, which
# also count by their own path and link target; contents: only their lines.
contents() { local f e=(); for f; do if [ -f "$f" ]; then e+=("$f"); fi; done
  if [ "${#e[@]}" -gt 0 ]; then grep -IFHs --null "${pattern[@]}" -- "${e[@]}" | tr '\0' '\t' || true; fi; }
files() { local f; for f; do if [ -e "$f" ] || [ -L "$f" ]; then printf '%s\t%s\n' "$f" "$f"; fi
    if [ -L "$f" ]; then printf '%s\t%s\n' "$f" "$(realpath "$f" 2>/dev/null || readlink "$f")"; fi; done
  contents "$@"; }
label() { local l; while IFS= read -r l; do printf '%s\t%s\n' "$1" "$l"; done; }
processes() { ps axww -o pid=,ppid=,command= | awk '{p=$1; q=$2; sub(/^ *[0-9]+ +[0-9]+ /,""); print p "\t" q "\tprocess " p "\t" $0}'; }
mac() {
  local f list=()
  # deploy.json and every file it names, followed through the JSON ones.
  while IFS= read -r f; do list+=("$f"); done < <(/usr/bin/python3 -c 'import json,os,sys
seen,todo=[],[sys.argv[1]]
def walk(v):
  if isinstance(v,dict): [walk(x) for kv in v.items() for x in kv]
  elif isinstance(v,list): [walk(x) for x in v]
  elif isinstance(v,str): todo.extend(os.path.expanduser(s) for s in (v,v.split("=",1)[-1]) if s.startswith(("/","~")))
while todo:
  f=todo.pop()
  if f in seen or not os.path.isfile(f): continue
  seen.append(f)
  if f.endswith(".json"):
    try: walk(json.load(open(f)))
    except Exception: pass
print("\n".join(seen))' "$config")
  contents ${list[@]+"${list[@]}"}
  files "$HOME/Library/Application Support/Memoir Menu"/*.json "$HOME/Library/Application Support/Memoir Atlas"/*.json \
    "$HOME/.ssh/config" "$HOME/.local/bin"/* "$HOME/.claude/settings.json" "$HOME/.codex/config.toml"
  for f in "$HOME/Library/LaunchAgents"/*.plist; do
    if [ -f "$f" ]; then printf '%s\t%s\n' "$f" "$f"; plutil -convert xml1 -o - "$f" 2>/dev/null | label "$f" || true; fi; done
  # Only the MCP servers and hooks of ~/.claude.json; the rest is history.
  if [ -f "$HOME/.claude.json" ]; then /usr/bin/python3 -c 'import json,sys
c=json.load(open(sys.argv[1])); keys=("mcpServers","hooks")
print(json.dumps([{k:v.get(k) for k in keys} for v in [c,*(c.get("projects") or {}).values()]],indent=0,ensure_ascii=False))' "$HOME/.claude.json" |
    label "$HOME/.claude.json" || true; fi
  { crontab -l 2>/dev/null || true; } | label crontab
  processes | others
  lsof -nP -w -R -FpRn 2>/dev/null | awk '/^p/{p=substr($0,2)} /^R/{r=substr($0,2)}
    /^n/{print p "\t" r "\tprocess " p " (open file)\t" substr($0,2)}' | others || true
}
server() {
  local f h list=()
  while IFS= read -r f; do list+=("$f"); done < <(find /etc/systemd/system /run/systemd/system \( -type f -o -type l \) 2>/dev/null || true)
  while IFS= read -r h; do list+=("$h/.ssh/authorized_keys"); done < <(getent passwd 2>/dev/null | cut -d: -f6 | sort -u)
  files ${list[@]+"${list[@]}"} /etc/ssh/sshd_config /etc/ssh/sshd_config.d/* /etc/sudoers.d/* /usr/local/bin/* /etc/crontab /etc/cron.d/* /var/spool/cron/crontabs/*
  systemctl show --all -p Id -p WorkingDirectory -p ExecStart '*.service' 2>/dev/null |
    awk -v RS= '{n=split($0,a,"\n"); u=""; for(i=1;i<=n;i++) if(a[i]~/^Id=/) u=substr(a[i],4); for(i=1;i<=n;i++) print "unit " u "\t" a[i]}' || true
  { processes
    find /proc/[0-9]*/cwd -maxdepth 0 -printf '%h\t%l\n' 2>/dev/null | awk -F'\t' '{p=substr($1,7); print p "\t\tprocess " p " (working directory)\t" $2}' || true
  } | others
}
# "process PID ..." with the command's name: process PID (NAME) ...
who() { local pid=$2 name; name=$(readlink "/proc/$pid/exe" 2>/dev/null || ps -o comm= -p "$pid" 2>/dev/null) || name=ended; shift 2; printf 'process %s (%s)' "$pid" "${name##*/}"; [ "$#" -eq 0 ] || printf ' %s' "$*"; }
show() { case $1 in "$HOME"/*) printf '~/%s' "${1#"$HOME"/}";; *) printf %s "$1";; esac; }
# Every occurrence of the first form a line names, as SOURCE and the path it names.
hits=$({ if [ "$where" = here ]; then server; else mac; fi; } | { grep -aF "${pattern[@]}" || true; } |
  while IFS=$'\t' read -r source text; do
    if [ "${source#process }" != "$source" ]; then source=$(who $source); else source=$(show "$source"); fi
    for f in "${forms[@]}"; do
      named "$text" "$f" || continue
      t=$text; while named "$t" "$f"; do t=${t#*"$f"}; printf '%s\t%s\n' "$source" "$(show "$f${t%%[[:space:]\"\'\;\<\>,:\)\]\}]*}")"; done
      break
    done
  done | sort -u)
[ -n "$hits" ] || { echo "no references"; exit 0; }
printf '%s\n' "$hits"
exit 1
