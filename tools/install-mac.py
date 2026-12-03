#!/usr/bin/env python3
"""Install a verified Memoir release for a local unit and its signed-in clients."""
import argparse
import fcntl
import importlib.util
import json
import os
from pathlib import Path
import plistlib
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

sys.dont_write_bytecode = True
selector_spec = importlib.util.spec_from_file_location("selector", Path(__file__).with_name("prepare-channel.py"))
selector = importlib.util.module_from_spec(selector_spec)
selector_spec.loader.exec_module(selector)

DOMAIN = f"gui/{os.getuid()}"
AGENTS = Path.home() / "Library/LaunchAgents"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def private(path, directory=False, create=False):
    path = Path(path).absolute()
    require(path.resolve() == path, f"Select a path without symlinks: {path}")
    if create:
        path.mkdir(mode=0o700, exist_ok=True)
    info = path.stat()
    require((path.is_dir() if directory else path.is_file()) and info.st_uid == os.getuid()
            and info.st_mode & 0o077 == 0, f"Select a private owned {'directory' if directory else 'file'}: {path}")
    return path


def save(path, data, mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
        os.fchmod(temp.fileno(), mode)
    os.replace(temp.name, path)


def record(path, value):
    save(path, json.dumps(value, indent=2).encode() + b"\n")


def read(path):
    return json.loads(private(path).read_bytes())


def result(*cmd, cwd=None):
    return json.loads(subprocess.check_output(cmd, cwd=cwd))


def viewers_root(code):
    # Releases through v0.4.7 keep Atlas and Orb under visualizations/; later ones under clients/.
    # A built client package has the same layout as the release it was built from.
    return "clients" if (Path(code) / "clients/atlas").is_dir() else "visualizations"


def load_probe(code):
    return f"import {{loadConnection}} from './{viewers_root(code)}/atlas/server.mjs'"


def prepare(root, channel, expected):
    ref, commit = selector.selection(channel)
    require(not expected or expected == commit, "The channel has changed since review.")
    releases = private(root / "releases", True, True)
    # Keep a failed build for inspection. Only a completed receipt permits reuse.
    slot = releases / f"{ref}-{commit}"
    stamp = slot / "installation.json"
    if not stamp.exists():
        require(not slot.exists(), f"Incomplete preparation at {slot}. Inspect it before retrying.")
        selected = selector.prepare(channel, slot, commit)
        code = Path(selected["code"])
        if channel == "development":
            with (code / "RELEASE").open("x") as stream:
                stream.write(commit + "\n")
        atlas = code / viewers_root(code) / "atlas"
        for command in (["npm", "ci", "--no-audit", "--no-fund"], ["npm", "run", "build"]):
            subprocess.run(command, cwd=atlas, check=True, stdout=sys.stderr)
        if (code / "clients/build.mjs").is_file():
            packages = private(slot / "client-packages", True, True)
            subprocess.run(["npm", "ci", "--no-audit", "--no-fund"], cwd=code / "clients", check=True, stdout=sys.stderr)
            names = ["mcp", "atlas", "orb", "obsidian"]
            if (code / "clients/menu/status.mjs").is_file():  # releases after v0.4.8
                names.append("menu")
            for name in names:
                subprocess.run(["node", "clients/build.mjs", name, packages / name], cwd=code, check=True, stdout=sys.stderr)
        record(stamp, selected)
    selected = read(stamp)
    code = slot if channel == "development" else slot / "next"
    require(selected["code"] == str(code) and selected["commit"] == commit and selected["channel"] == channel
            and (code / "RELEASE").read_text().split()[-1] == commit, "Prepared release identity differs.")
    if channel == "development":
        require(selector.output("git", "rev-parse", "HEAD", cwd=code) == commit
                and not selector.output("git", "status", "--porcelain", "--untracked-files=no", cwd=code),
                "Prepared checkout differs from the verified selection.")
    for name in ("src/macos-service.ts", "src/client-main.ts", "src/unit-routine-backup.ts",
                 viewers_root(code) + "/atlas/dist/index.html", viewers_root(code) + "/orb/macos-open.mjs"):
        require((code / name).is_file(), f"Missing installation component: {name}")
    require(selector.selection(channel) == (ref, commit), "The channel changed during installation preparation.")
    return selected


def loaded(label):
    job = subprocess.run(["/bin/launchctl", "print", f"{DOMAIN}/{label}"], capture_output=True, text=True)
    if job.returncode == 113:
        return None
    job.check_returncode()
    return job.stdout


def control(*args):
    subprocess.run(["/bin/launchctl", *args], check=True)


def check_jobs(directory, labels, first=False):
    for label in labels:
        path = AGENTS / (label + ".plist")
        job = loaded(label)
        if first:
            require(not path.exists() and not path.is_symlink() and job is None, f"Existing unowned registration: {label}")
        else:
            original = directory / path.name
            require(private(path).read_bytes() == original.read_bytes(), f"Registration has changed: {label}")
            if job is not None:
                config = plistlib.loads(original.read_bytes())
                require(all(line in job.splitlines() for line in ["\tpath = " + str(path)])
                        and all(str(arg) in job for arg in config["ProgramArguments"]),
                        f"Loaded job differs from the expected predecessor: {label}")


def lifecycle(generation):
    metadata = read(generation / "installation.json")
    service = generation / "service"
    return result(metadata["node"], Path(metadata["code"]) / "src/macos-service.ts", "status", service)["labels"]


def stop_previous(previous, labels):
    for label in reversed(labels):
        target = f"{DOMAIN}/{label}"
        control("disable", target)
        if loaded(label) is not None:
            control("bootout", target)
    deadline = time.monotonic() + 130
    while time.monotonic() < deadline:
        if all(loaded(label) is None for label in labels) and all(r["state"] == "ready" for r in lifecycle(previous)):
            return
        time.sleep(.3)
    raise ValueError("The predecessor did not stop cleanly. Inspect its service evidence.")


def viewers(code, node, connection, generation):
    # Let the selected client validate the exact file without opening state or making requests.
    js = """import {validateClientConfiguration} from './src/client-config.ts';
import {readPrivateConfiguration} from './src/private-configuration.ts';
validateClientConfiguration(readPrivateConfiguration(process.argv[1]),false);"""
    subprocess.run([node, "--input-type=module", "-e", js, connection], cwd=code, check=True)
    accounts = read(connection)["connections"]
    require(all("lifecycle" not in account for account in accounts),
            "Configure the current explicit signed placement for every lifecycle-routed viewer account.")
    # Probe parsing only. Older stable viewers use named single-account files.
    probe = load_probe(code) + """;
import {readFileSync} from 'node:fs';
const accounts = JSON.parse(readFileSync(process.argv[1])).connections;
const routes = loadConnection(process.argv[1]).routes;
if (routes?.size !== accounts.length || accounts.some(account => {
  const route = routes.get(account.name);
  return !route || route.token !== account.token || route.endpoint !== account.endpoint ||
    JSON.stringify(route.placement) !== JSON.stringify(account.placement);
})) process.exit(1);"""
    modern = subprocess.run([node, "--input-type=module", "-e", probe, connection], cwd=code,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    if modern:
        return connection
    require(not any("placement" in a for a in accounts),
            "This selected viewer release cannot verify a moved account. Keep the compatible release active.")
    files = private(generation / "viewer-accounts", True, True)
    names = {}
    for account in accounts:
        name = account["name"]
        path = files / (name + ".json")
        record(path, {k: account[k] for k in ("endpoint", "token")})
        names[name] = str(path)
    manifest = files / "accounts.json"
    record(manifest, {"connections": names})
    subprocess.run([node, "--input-type=module", "-e",
                    load_probe(code) + "; loadConnection(process.argv[1])",
                    manifest], cwd=code, check=True)
    return manifest


def executable(path, args, extra=' "$@"'):
    save(path, ("#!/bin/sh\numask 077\nexec " + shlex.join(list(map(str, args))) + extra + "\n").encode(), 0o700)


def independent_settings(root, code, node, connection, menu_path):
    # Keep credentials in their original private file, including for older
    # installations. Relative lifecycle paths continue to resolve beside it.
    original = read(connection)
    js = """import {resolveClientSettings} from './src/client-config.ts';
import {readPrivateConfiguration} from './src/private-configuration.ts';
const path=process.argv[1], config=resolveClientSettings(readPrivateConfiguration(path),false,path);
process.stdout.write(JSON.stringify(config.connections));"""
    accounts = result(node, "--input-type=module", "-e", js, connection, cwd=code)
    account_file = (connection.parent / original["accountsFile"]).absolute() if "accountsFile" in original else connection
    private(account_file)
    directory = private(root / "client-settings", True, True)
    base = {"accountsFile": str(account_file), "accounts": [a["name"] for a in accounts]}
    menu = read(menu_path) if menu_path else {}
    obsidian = dict(base)
    if menu.get("obsidianFolder"):
        obsidian["vault"] = menu["obsidianFolder"]
    if "obsidianMemoirs" in menu:
        obsidian["memoirs"] = menu["obsidianMemoirs"]
    mcp = {**base, "startup": [a["name"] for a in accounts if a.get("startup", True)]}
    if "startupPages" in original:
        mcp["startupPages"] = original["startupPages"]
    paths, created = {}, []
    try:
        for name, values in (("atlas", base), ("orb", base), ("menu", base), ("obsidian", obsidian), ("mcp", mcp)):
            path = directory / (name + ".json")
            if name == "mcp" and "accountsFile" in original:
                path = connection
            elif not path.exists() and not path.is_symlink():
                record(path, values)
                created.append(path)
            paths[name] = private(path)
    except Exception:
        for path in created:
            path.unlink(missing_ok=True)
        raise
    # The installed clients read these settings through the shared account format,
    # which is stricter than the original file's own, and Atlas and Orb through
    # their own loader on top of it. Refuse here, before anything is activated,
    # what they would refuse at their first start, and say which file it was.
    check = """import {readPrivateConfiguration} from './src/private-configuration.ts';
import {selectedAccounts} from './src/client-accounts.ts';
import {loadConnection} from './clients/common/accounts.mjs';
for(const [name,path] of Object.entries(JSON.parse(process.argv[1]))){
  try{selectedAccounts(readPrivateConfiguration(path),path);if(name==='atlas'||name==='orb')loadConnection(path);}
  catch{process.stdout.write(path);process.exit(1);}
}"""
    checked = subprocess.run([node, "--input-type=module", "-e", check, json.dumps({k: str(v) for k, v in paths.items()})],
                             cwd=code, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    if checked.returncode != 0:
        # Leave nothing of this attempt behind: a corrected accounts file must meet fresh settings.
        for path in created:
            path.unlink(missing_ok=True)
        refused = Path(checked.stdout) if checked.stdout else None
        note = ""
        if refused is not None and refused != connection and refused not in created:
            # A settings file that was already there: say so, and whether its selection is stale.
            try:
                known = {a["name"] for a in read(account_file)["connections"]}
                gone = [n for n in read(refused)["accounts"] if n not in known]
            except (OSError, ValueError, KeyError, TypeError):
                gone = []
            note = " The check stopped at " + str(refused) + ", a settings file that was already there." + (
                " It selects " + ", ".join(map(str, gone)) + ", which the accounts file no longer has: correct its "
                "selection, or delete that settings file and the installer writes it again." if gone else "")
        raise ValueError(
            "The clients of the selected release cannot use the accounts in " + str(account_file) + ". "
            "Each account needs a name, a token and an endpoint ending in /v1/commands (HTTPS, or HTTP on loopback), "
            "and a placement must name the same memoir and endpoint, written in its normalised form (scheme and host "
            "in lower case, no default port, no dot segments). Releases before v0.4.10 also refuse an account that "
            "names its memoir (identity) without a placement. Correct the file or select a newer release, then run "
            "the installer again." + note)
    return paths, read(account_file)["connections"]


def prepare_menu(generation, connection, viewer_config, settings_path, code, node, signed_accounts=None):
    if not settings_path:
        return viewer_config, None
    settings_path = private(settings_path)
    settings = read(settings_path)
    atlas = settings["atlas"]
    manifest = Path(atlas["connection"]).expanduser().resolve(strict=True)
    files = read(manifest)["connections"]
    accounts = {a["name"]: a for a in (signed_accounts if signed_accounts is not None else read(connection)["connections"])}
    require(isinstance(files, dict) and (files.keys() <= accounts.keys() if signed_accounts is not None
            else files.keys() == accounts.keys()), "Menu and client account selections differ.")
    resolved = {}
    for name, filename in files.items():
        path = (manifest.parent / filename).resolve(strict=True)
        old = read(path)
        require(old["token"] == accounts[name]["token"], "Menu and client sign-ins differ.")
        if signed_accounts is None and viewer_config != connection:
            require(old["endpoint"] == accounts[name]["endpoint"], "Older viewer cannot follow the selected route.")
        resolved[name] = str(path)
    view = generation / "menu-accounts.json"
    binding = {"connections": resolved}
    if signed_accounts is not None or viewer_config == connection:
        binding["stdioConfiguration"] = str(viewer_config)
    record(view, binding)
    subprocess.run([node, "--input-type=module", "-e",
                    load_probe(code) + "; loadConnection(process.argv[1])",
                    view], cwd=code, check=True)
    record(generation / "previous-menu-settings.json", settings)
    return view, {"path": str(settings_path), "port": atlas.get("port", 43129),
                  "source": str(Path(atlas["source"]).expanduser().resolve(strict=True)),
                  "connection": str(manifest)}


def swift_toolchain():
    # /usr/bin/swiftc exists on every Mac and opens an installation dialog when
    # the command line tools are absent, so ask xcode-select and xcrun instead.
    quiet = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    try:
        return (subprocess.run(["/usr/bin/xcode-select", "-p"], **quiet).returncode == 0
                and subprocess.run(["/usr/bin/xcrun", "--find", "swiftc"], **quiet).returncode == 0)
    except OSError:
        return False


def menu_app(generation, code, node, settings, obsidian):
    """Build Memoir Menu into the generation: a window on the installed status package's report."""
    env = {**os.environ, "MEMOIR_NODE": str(node)}
    subprocess.run(["/bin/zsh", str(code / "clients/menu/build.sh"), "--output", str(generation),
                    "--settings", str(settings), "--obsidian", str(obsidian)],
                   cwd=code, env=env, check=True, stdout=sys.stderr)
    app = generation / "Memoir Menu.app"
    require((app / "Contents/MacOS/MemoirMenu").is_file(), "Memoir Menu was not built.")
    return app


def app_bundle(generation, name, body):
    contents = generation / ("Memoir " + name + ".app") / "Contents"
    binary = contents / "MacOS"
    binary.mkdir(parents=True)
    save(contents / "Info.plist", plistlib.dumps({
        "CFBundleName": "Memoir " + name, "CFBundleIdentifier": "org.memoir.local." + name.lower(),
        "CFBundleExecutable": name, "CFBundlePackageType": "APPL", "LSUIElement": True,
    }))
    save(binary / name, body.encode(), 0o700)


def listener_pids(port):
    proc = subprocess.run(["/usr/sbin/lsof", "-nP", "-t", f"-iTCP:{port}", "-sTCP:LISTEN"], capture_output=True)
    require(proc.returncode in (0, 1) and not proc.stderr, "Could not inspect the selected loopback port.")
    return set(proc.stdout.decode().split())


def atlas_predecessor(menu):
    pids = listener_pids(menu["port"])
    if not pids:
        return
    require(len(pids) == 1, "The Atlas port has multiple owners.")
    pid = pids.pop()
    status = subprocess.check_output(["/bin/ps", "-p", pid, "-o", "uid=", "-o", "command="], text=True).strip()
    uid, command = status.split(None, 1)
    cwd = subprocess.check_output(["/usr/sbin/lsof", "-a", "-p", pid, "-d", "cwd", "-Fn"], text=True)
    paths = [Path(line[1:]) for line in cwd.splitlines() if line.startswith("n")]
    require(len(paths) == 1, "Could not identify the previous Atlas directory.")
    script = paths[0] / "server.mjs"
    expected = Path(menu["source"]) / "server.mjs"
    suffix = " " + str(script) + " --connection " + menu["connection"] + " --port " + str(menu["port"])
    require(uid == str(os.getuid()) and command.endswith(suffix) and script.read_bytes() == expected.read_bytes(),
            "Atlas's port belongs to a different process or release.")
    return int(pid)


def stop_atlas(menu):
    pid = atlas_predecessor(menu)
    if pid is None:
        return
    import signal
    os.kill(pid, signal.SIGTERM)
    deadline = time.monotonic() + 10
    while listener_pids(menu["port"]):
        require(time.monotonic() < deadline, "The selected Atlas listener did not stop.")
        time.sleep(.15)


def application_links(root, generation, previous, menu, install=False):
    applications = Path.home() / "Applications"
    applications.mkdir(exist_ok=True)
    for name in ("Atlas", "Orb", "Menu"):
        app_name = "Memoir " + name + ".app"
        destination = applications / app_name
        stable = root / "current" / app_name
        ours = destination.is_symlink() and Path(os.readlink(destination)) == stable
        if name == "Menu" and not (generation / app_name).exists():
            # Memoir Menu is built only where Swift is available. Withdraw our own
            # entry when this generation has none; leave anything else alone.
            if ours and install:
                destination.unlink()
            continue
        if ours:
            continue
        if destination.exists() or destination.is_symlink():
            # An explicitly selected companion menu already opens this local
            # Orb bundle. Preserve the bundle before adopting its Finder entry.
            recognized = (menu and not previous and name == "Orb" and not destination.is_symlink()
                          and plistlib.loads((destination / "Contents/Info.plist").read_bytes()).get("CFBundleIdentifier")
                          == "local.memoir.orb")
            require(recognized, f"Unrelated application already occupies {destination}")
            if install:
                destination.rename(generation / "previous-orb.app")
        if install:
            destination.symlink_to(stable, target_is_directory=True)


def prepare_generation(root, selected, args):
    code = Path(selected["code"])
    node = Path(shutil.which("node")).resolve()
    connection = private(args.connection)
    service_spec = private(args.service_spec)
    spec = read(service_spec)
    routine = args.backup_directory.absolute()
    private(routine.parent, True)
    require(routine.resolve() == routine, "The backup path traverses a link.")
    unit = Path(spec["unit"])
    require(unit != routine and unit not in routine.parents and routine not in unit.parents,
            "Keep the routine backup and live unit separate.")
    generations = private(root / "generations", True, True)
    generation = private(generations / uuid.uuid4().hex, True, True)
    independent = (code / "clients/build.mjs").is_file()
    settings, accounts = {}, None
    if independent:
        packages = (code if selected["channel"] == "development" else code.parent) / "client-packages"
        settings, accounts = independent_settings(root, code, node, connection, args.menu_settings)
        (generation / "clients").symlink_to(packages, target_is_directory=True)
    viewer_config = settings["atlas"] if independent else viewers(code, node, connection, generation)
    viewer_config, menu = prepare_menu(generation, connection, viewer_config, args.menu_settings, code, node, accounts)
    atlas_dir = (packages / "atlas" if independent else code) / viewers_root(code) / "atlas"
    orb_dir = (packages / "orb" if independent else code) / viewers_root(code) / "orb"
    port = menu["port"] if menu else args.atlas_port
    require(type(port) is int and 1024 <= port <= 65535, "Select a nonprivileged Atlas port.")
    service = generation / "service"
    prepared = result(node, code / "src/macos-service.ts", "prepare", service_spec, service)
    labels = prepared["labels"]
    backup_label = labels[0].rsplit(".", 1)[0] + ".backup"
    backup = [str(node), str(code / "src/unit-routine-backup.ts"), "run", str(unit), str(routine)]
    plist = {"Label": backup_label, "ProgramArguments": backup, "WorkingDirectory": str(code), "Umask": 63,
             "StartCalendarInterval": {"Hour": 3, "Minute": 15},
             "StandardOutPath": str(service / "backup.out.log"), "StandardErrorPath": str(service / "backup.err.log")}
    save(service / (backup_label + ".plist"), plistlib.dumps(plist))
    labels.append(backup_label)
    atlas_label = labels[0].rsplit(".", 1)[0] + ".atlas"
    atlas_args = [str(node), str(atlas_dir / "server.mjs"), "--connection", str(viewer_config),
                  "--port", str(port)]
    save(service / (atlas_label + ".plist"), plistlib.dumps({
        "Label": atlas_label, "ProgramArguments": atlas_args, "WorkingDirectory": str(atlas_dir),
        "Umask": 63, "StandardOutPath": str(service / "atlas.out.log"), "StandardErrorPath": str(service / "atlas.err.log"),
    }))
    labels.append(atlas_label)
    if independent:
        executable(generation / "client", [node, packages / "mcp/bin/memoir-mcp.mjs", settings["mcp"],
                                           "--state-for", connection])
        executable(generation / "obsidian", [node, packages / "obsidian/clients/obsidian/export.mjs",
                                             "--settings", settings["obsidian"]])
        status = packages / "menu/clients/menu/status.mjs"
        if status.is_file():
            # The status report Memoir Menu shows, also usable from a terminal.
            executable(generation / "menu", [node, status, "--settings", settings["menu"]], "")
            if args.menu_settings:
                print("Memoir Menu not built: an existing companion menu was selected.", file=sys.stderr)
            elif not swift_toolchain():
                print("Memoir Menu not built: no Swift toolchain. Install it with xcode-select --install, "
                      "then repeat this command.", file=sys.stderr)
            else:
                menu_app(generation, code, node, settings["menu"], root / "current/obsidian")
    else:
        executable(generation / "client", [node, code / "src/client-main.ts", connection])
    executable(generation / "atlas", [node, atlas_dir / "server.mjs", "--connection", viewer_config])
    cache = private(root / "orb-cache", True, True)
    executable(generation / "orb", [node, orb_dir / "macos-open.mjs",
                                   "--connection", settings.get("orb", viewer_config), "--directory", cache])
    app_bundle(generation, "Orb", "#!/bin/sh\numask 077\nexec " + shlex.quote(str(generation / "orb")) + ' "$@"\n')
    opener = generation / "open-atlas.py"
    shutil.copyfile(Path(__file__).with_name("open-mac-atlas.py"), opener)
    app_bundle(generation, "Atlas", "#!/bin/sh\nexec " + shlex.join([
        sys.executable, str(opener), atlas_label, str(port), *atlas_args]) + "\n")
    (generation / "code").symlink_to(code, target_is_directory=True)
    metadata = {**selected, "node": str(node), "unit": str(unit), "backup": str(routine), "labels": labels,
                "connection": str(connection), "viewerConnection": str(viewer_config), "atlasPort": port,
                "menuSettings": menu["path"] if menu else None,
                "menuApp": (generation / "Memoir Menu.app").exists()}
    record(generation / "installation.json", metadata)
    return generation, metadata, backup, menu


def activate(root, selected, args):
    marker = root / "pending.json"
    require(not marker.exists(), f"An unfinished activation is recorded in {marker}. Inspect it before retrying.")
    current = root / "current"
    previous = None
    if current.is_symlink():
        previous = current.resolve(strict=True)
        require(previous.parent == root / "generations", "Unknown current installation.")
    else:
        require(not current.exists(), "Unexpected current installation path.")
    generation, metadata, backup, menu = prepare_generation(root, selected, args)
    application_links(root, generation, previous, menu)
    labels = metadata["labels"]
    AGENTS.mkdir(mode=0o700, parents=True, exist_ok=True)
    if previous:
        old = read(previous / "installation.json")
        require(all(old[k] == metadata[k] for k in ("unit", "labels", "backup", "connection", "atlasPort", "menuSettings")),
                "An update must preserve its unit, backup binding and signed-in client configuration.")
    check_jobs(previous / "service" if previous else None, labels, first=previous is None)
    receipt = {"previous": str(previous) if previous else None, "candidate": str(generation)}
    if previous:
        old_roles = lifecycle(previous)
        require(all(r["state"] != "held" and (r["state"] != "running" or loaded(r["label"])) for r in old_roles),
                "Review the prior service hold or interrupted admission before updating.")
    if menu:
        atlas_predecessor(menu)
    elif not previous:
        require(not listener_pids(metadata["atlasPort"]), "The selected Atlas port is already in use.")
    if not previous:
        require(not listener_pids(read(generation / "service/service.json")["port"]),
                "A reader already occupies the selected port. Stop it cleanly before installing.")
    record(marker, {**receipt, "step": "stop"})
    if previous:
        stop_previous(previous, labels)
    if menu:
        stop_atlas(menu)
    require(not listener_pids(metadata["atlasPort"]), "Another listener occupies the selected Atlas port.")
    port = read(generation / "service/service.json")["port"]
    require(not listener_pids(port), "The selected reader port is still occupied. Inspect the stopped processes.")
    code = Path(metadata["code"])
    record(marker, {**receipt, "step": "unit-update"})
    update = result(metadata["node"], code / "src/local-update.ts", "update", "--unit", metadata["unit"])
    record(generation / "unit-update.json", update)
    require(update["state"] == "updated" and not update["heldForReview"] and not update["faultedTasks"],
            "The native update requires review. Services remain stopped.")
    record(marker, {**receipt, "step": "backup"})
    record(generation / "backup.json", result(*backup))
    record(marker, {**receipt, "step": "register"})
    for label in labels:
        target = AGENTS / (label + ".plist")
        save(target, (generation / "service" / target.name).read_bytes())
        control("enable", f"{DOMAIN}/{label}")
        control("bootstrap", DOMAIN, str(target))
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        roles = lifecycle(generation)
        require(all(r["state"] != "held" for r in roles), "A new service is held. Inspect the private service records.")
        service = generation / "service"
        if (all(r["state"] == "running" for r in roles)
                and "Memoir ordinary service listening on 127.0.0.1:" in (service / "reader.err.log").read_text()
                and '"processing":"ready"' in (service / "processor.out.log").read_text()):
            break
        time.sleep(.3)
    else:
        raise ValueError("Selected roles did not report ready. Inspect the private service records.")
    check_jobs(generation / "service", labels)
    require(all(loaded(label) is not None for label in labels), "A selected job is no longer loaded.")
    record(marker, {**receipt, "step": "menu"})
    if menu:
        settings_file = Path(menu["path"])
        settings = read(generation / "previous-menu-settings.json")
        require(read(settings_file) == settings, "Menu settings changed during activation.")
        # Use the stable paths also when the menu keeps settings in memory.
        atlas_root = "clients/atlas" if (generation / "clients").exists() else "code"
        settings["atlas"].update(source=str(root / "current" / atlas_root / viewers_root(code) / "atlas"),
                                 connection=str(root / "current/menu-accounts.json"), node=metadata["node"])
        record(settings_file, settings)
    application_links(root, generation, previous, menu, install=True)
    link = root / (".current-" + generation.name)
    link.symlink_to(generation, target_is_directory=True)
    os.replace(link, current)
    marker.unlink()
    return {**selected, "current": str(current), "service": str(generation / "service"), "labels": labels,
            "menuApp": metadata["menuApp"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("channel", choices=["development", "stable"])
    parser.add_argument("--root", type=Path, default=Path.home() / ".memoir-mac")
    parser.add_argument("--expect")
    parser.add_argument("--prepare-only", action="store_true")
    parser.add_argument("--menu-settings", type=Path, help="adopt the Atlas and Orb actions of an existing Memoir menu")
    parser.add_argument("--atlas-port", type=int, default=43129)
    parser.add_argument("--connection", type=Path)
    parser.add_argument("--service-spec", type=Path)
    parser.add_argument("--backup-directory", type=Path)
    args = parser.parse_args()
    require(sys.platform == "darwin", "macOS is required.")
    if not args.prepare_only:
        require(all((args.connection, args.service_spec, args.backup_directory)),
                "Supply --connection, --service-spec and --backup-directory for activation.")
    os.umask(0o077)
    root = private(args.root, True, True)
    with (root / "install.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        selected = prepare(root, args.channel, args.expect)
        print(json.dumps(selected if args.prepare_only else activate(root, selected, args), indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Mac installation stopped: {error}. Keep release, service and operation evidence.")

