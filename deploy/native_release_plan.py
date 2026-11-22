"""Private inputs and repeatable preflight for a native systemd release."""

from dataclasses import asdict, dataclass
from grp import getgrgid
import json
import os
from pathlib import Path
from pwd import getpwnam
import re
from shutil import disk_usage
import socket
import stat

from native_release import AccountCheck, ReleaseRefused, require, write_atomic
from native_release_profiles import ProfileEdit, SourceSwitch, fingerprint, literal_path, plan_switch, read_profile
from native_release_receipts import inspect_unit
from native_release_source import checked_path, digest, is_sha, verify_node, verify_source, verify_test_gate
from native_release_systemd import service_name


ROLES = ("reader", "processor", "backup")
SCRIPTS = {"reader": "memory-service.ts", "processor": "local-process.ts",
           "backup": "unit-routine-backup.ts", "client": "client-main.ts"}
PLAN_VERSION = 1


def json_bytes(value):
    return (json.dumps(value, ensure_ascii=True, indent=2) + "\n").encode()


def fields(value, required, optional=()):
    require(isinstance(value, dict) and set(required) <= value.keys() <= set(required) | set(optional),
            "Unexpected or missing fields in the private release input.")


def absolute(value):
    require(isinstance(value, str), "Expected an absolute path string.")
    literal_path(value)
    return Path(value)


def sha(value, length=64):
    require(is_sha(value, length), "Expected an exact hexadecimal source identity.")
    return value


def label(value):
    require(isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9-]{0,47}", value),
            "Expected a literal release label.")
    return value


def name(value, suffix="service"):
    require(isinstance(value, str), "Expected a systemd unit name.")
    return service_name(value, suffix)


def entries(value, what):
    require(isinstance(value, list) and len(value) <= 64, f"Expected a bounded list of {what}.")
    return value


def port(value):
    require(type(value) is int and 0 < value < 65536, "Expected a loopback port number.")
    return value


def private_file(path, uid, maximum=8 * 1024 * 1024):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid == uid and stat.S_IMODE(info.st_mode) == 0o600
            and info.st_nlink == 1 and info.st_size <= maximum and path.resolve(strict=True) == path,
            f"Expected a private regular file: {path.name}")
    return path


def private_json(path, uid):
    return json.loads(private_file(path, uid).read_bytes())


def private_stage(stage, owner):
    info = checked_path(stage, owner, directory=True)
    parent = checked_path(stage.parent, owner, directory=True)
    require(stat.S_IMODE(info.st_mode) == 0o700, "The release stage must be a private directory.")
    require(not parent.st_mode & 0o022, "The stage parent must be under the release administrator's control.")
    return stage


def save_new(path, value):
    try:
        write_atomic(path, json_bytes(value), exclusive=True)
    except FileExistsError as error:
        raise ReleaseRefused(f"Retain existing {path.name}; use a fresh private stage.") from error


def path_identity(path, uid, *, directory=False):
    info = checked_path(path, uid, directory=directory)
    require(not info.st_mode & 0o077 and (directory or info.st_nlink == 1),
            f"Expected private service state: {path.name}")
    return [info.st_dev, info.st_ino, info.st_uid, info.st_gid, stat.S_IMODE(info.st_mode)]


@dataclass(frozen=True)
class Identity:
    user: str
    uid: int
    group: str
    gid: int

    @classmethod
    def resolve(cls, user):
        require(isinstance(user, str) and re.fullmatch(r"[a-z_][a-z0-9_-]*", user),
                "Expected one existing dedicated service account.")
        account = getpwnam(user)
        require(account.pw_uid != 0 and account.pw_gid != 0, "Use a non-root service account and group.")
        return cls(user, account.pw_uid, getgrgid(account.pw_gid).gr_name, account.pw_gid)


class ReleaseInput:
    """Parse the operator selection before running any selected commands."""

    def __init__(self, data, *, identify=None):
        fields(data, ("candidate", "sources", "testGate", "releaseDirectory", "dependencyDirectory",
                      "node", "nodeSha256", "serviceUser", "units", "protectedFiles"),
               ("client", "groupWritablePredecessor", "configDirectory"))
        self.data = data
        self.commit = sha(data["candidate"], 40)
        self.releases = absolute(data["releaseDirectory"])
        self.dependencies = absolute(data["dependencyDirectory"])
        self.node = absolute(data["node"])
        sha(data["nodeSha256"])
        self.identity = (identify or Identity.resolve)(data["serviceUser"])
        self.units = {}
        used_paths, used_services, used_ports = [], [], []
        commits = {self.commit}
        for unit in entries(data["units"], "selected units"):
            fields(unit, ("name", "directory", "rotation", "port", "timer", *ROLES))
            selected = label(unit["name"])
            require(selected not in self.units, "Select each unit only once.")
            self.units[selected] = unit
            used_paths += [absolute(unit["directory"]), absolute(unit["rotation"])]
            used_ports.append(port(unit["port"]))
            used_services.append(name(unit["timer"], "timer"))
            for role in ROLES:
                fields(unit[role], ("service", "release"))
                used_services.append(name(unit[role]["service"]))
                commits.add(sha(unit[role]["release"], 40))
        require(self.units and ("shared" not in self.units or "personal" not in self.units
                                or list(self.units).index("personal") < list(self.units).index("shared")),
                "Select at least one unit and place personal before shared.")
        self.client = data.get("client")
        if self.client is not None:
            fields(self.client, ("service", "release", "port", "config", "stateFiles", "contexts"))
            used_services.append(name(self.client["service"]))
            commits.add(sha(self.client["release"], 40))
            used_ports.append(port(self.client["port"]))
            config = absolute(self.client["config"])
            extra_state = [absolute(path) for path in entries(self.client["stateFiles"], "client state files")]
            self.client_state = [config.with_name(config.name + ".state") / "contexts.sqlite", *extra_state]
            require(len(set(self.client_state)) == len(self.client_state) and config not in self.client_state,
                    "Select distinct client state files.")
            require(AccountCheck.valid_contexts(self.units, self.client["contexts"]),
                    "Supply the existing authenticated client context for each selected memoir.")
        self.protected = [absolute(path) for path in entries(data["protectedFiles"], "protected files")]
        require(len(set(self.protected)) == len(self.protected), "Select distinct protected files.")
        self.config = absolute(data["configDirectory"]) if "configDirectory" in data else None
        self.relaxed = data.get("groupWritablePredecessor")
        if self.relaxed is not None:
            require(sha(self.relaxed, 40) in commits - {self.commit},
                    "A permission exception is only for one exact existing predecessor.")
        require(len(set(used_services)) == len(used_services)
                and len(set(used_ports)) == len(used_ports)
                and all(parent != child and parent not in child.parents
                        for i, parent in enumerate(used_paths) for j, child in enumerate(used_paths) if i != j),
                "Service names, ports and private unit/rotation directories must be distinct.")
        require(isinstance(data["sources"], dict) and data["sources"].keys() == commits
                and isinstance(data["testGate"], dict),
                "Include source manifests for exactly the selected releases and one test gate.")

    def root(self, commit):
        return self.releases / commit / "next"

    @property
    def candidate(self):
        return self.root(self.commit)

    def verify_sources(self, owner):
        executable = self.node.resolve(strict=True)
        checked_path(executable, owner)
        require(digest(executable) == self.data["nodeSha256"], "The reviewed Node runtime changed.")
        for commit, inventory in self.data["sources"].items():
            lock = verify_source(self.root(commit), commit, inventory, self.dependencies, owner=owner,
                                 predecessor_group=self.identity.gid if commit == self.relaxed else None)
            if commit == self.commit:
                verify_test_gate(self.data["testGate"], commit, lock)
        return verify_node(self.node, self.candidate / "package.json")


def protected_files(selection, owner):
    paths = set(selection.protected)
    paths.update(absolute(unit["directory"]) / "unit.json" for unit in selection.units.values())
    if selection.client is not None:
        paths.add(absolute(selection.client["config"]))
    if selection.config is not None:
        info = selection.config.lstat()
        require(stat.S_ISDIR(info.st_mode) and selection.config.resolve(strict=True) == selection.config
                and info.st_uid in (owner, selection.identity.uid) and not info.st_mode & 0o022,
                "Unsafe configuration directory.")
        paths.update(selection.config.glob("*.json"))
    result = {}
    for path in sorted(paths):
        info = path.lstat()
        require(info.st_uid in (owner, selection.identity.uid),
                f"Unexpected configuration ownership: {path.name}")
        data, info = read_profile(path, info.st_uid)
        result[str(path)] = [fingerprint(data), info.st_uid, info.st_gid, stat.S_IMODE(info.st_mode)]
    return result


def client_state(selection):
    if selection.client is None:
        return {}
    config = absolute(selection.client["config"])
    paths = [config, *selection.client_state]
    directories = {path.parent for path in selection.client_state}
    uid = selection.identity.uid
    oauth = private_json(config, uid).get("oauthDatabase")
    require(oauth is None or absolute(oauth) in selection.client_state[1:],
            "Include the configured existing OAuth database in the protected client state files.")
    return {**{str(path): path_identity(path, uid) for path in paths},
            **{str(path): path_identity(path, uid, directory=True) for path in sorted(directories)}}


def processing_owner(directory, process, uid):
    owner_file = directory / "processing-owner.json"
    value = private_json(owner_file, uid)
    require(value.get("pid") == process["pid"] and value.get("host") == socket.gethostname()
            and value.get("operation", "processing") == "processing",
            "Selected processor does not own its expected unit.")
    # Never copy the private ownership token into release evidence.


def capacity(unit, uid):
    directory, rotation = absolute(unit["directory"]), absolute(unit["rotation"])
    path_identity(directory, uid, directory=True)
    path_identity(rotation, uid, directory=True)
    database = directory / "unit.sqlite"
    path_identity(database, uid)
    size = database.stat().st_size
    wal = database.with_name(database.name + "-wal")
    if os.path.lexists(wal):
        path_identity(wal, uid)
        size += wal.stat().st_size
    require(all(disk_usage(path).free > 3 * size for path in (directory, rotation)),
            "The selected unit needs free space for its routine and update backups.")
    require(not os.path.lexists(rotation / ".lock"), "Routine rotation has an outstanding owner.")


def argv_for_root(argv, selection, role, root):
    return [str(selection.node), str(root / "src" / SCRIPTS[role]), *argv[2:]]


def check_argv(argv, selection, role, root, target):
    require(len(argv) >= 3 and argv == argv_for_root(argv, selection, role, root),
            f"The effective {role} command differs from its exact release entry point.")
    args = argv[2:]
    if role == "client":
        require(args == [target["config"], "--listen", str(target["port"])],
                "The client must select its existing private config and loopback port.")
    elif role == "backup":
        require(args == ["run", target["directory"], target["rotation"]]
                or len(args) == 5 and args[:4] == ["run", target["directory"], target["rotation"], "--keep"]
                and re.fullmatch(r"[1-9][0-9]?", args[4]),
                "The backup service must run the selected unit and rotation.")
    elif role == "reader":
        test_mode = args[-1:] == ["--test-mode"]
        if test_mode:
            args = args[:-1]
        host_state = len(args) >= 2 and args[-2] == "--host-state"
        if host_state:
            absolute(args[-1])
            args = args[:-2]
        default_port = target["port"] == 4319 and args == ["--unit", target["directory"]]
        require((host_state or not test_mode) and
                (default_port or args == ["--unit", target["directory"], str(target["port"])]),
                "The reader must select the reviewed unit and positional loopback port.")
    else:
        args = args[:-1] if args[-1:] == ["--test-mode"] else args
        require(len(args) == 6 and args[:3] == ["watch", "--unit", target["directory"]]
                and args[4] == "--host-state", "The processor must select the reviewed native watch profile.")
        absolute(args[3])
        absolute(args[5])


def profile_guard(path, owner):
    raw, info = read_profile(path, owner)
    return [fingerprint(raw), info.st_uid, info.st_gid, stat.S_IMODE(info.st_mode)]


def loaded_identity(selection, state, role):
    identity = selection.identity
    require(state["User"] in (identity.user, str(identity.uid))
            and state["Group"] in ("", identity.group, str(identity.gid)),
            f"Unexpected systemd execution identity for {role}.")


def service_snapshot(selection, manager, role, target, owner, *, switch=True):
    item = target if role == "client" else target[role]
    service, root = item["service"], selection.root(item["release"])
    state = manager.state(service)
    loaded_identity(selection, state, role)
    require(state["WorkingDirectory"] == str(root), f"The loaded {role} source differs from the selection.")
    paths = manager.profile_paths(service, state)
    argv = manager.argv(state)
    check_argv(argv, selection, role, root, target)
    if role == "backup":
        require(state["UnitFileState"] == "static", "Expected a timer-selected static backup service.")
    else:
        run = manager.process(service, root, selection.node, state)
        require(run["argv"] == argv, f"The actual {role} argv differs from the loaded ExecStart.")
    edit = plan_switch(paths, str(root), str(selection.candidate), str(selection.node),
                       SCRIPTS[role], owner=owner) if switch and root != selection.candidate else None
    return {"argv": argv, "paths": {str(path): profile_guard(path, owner) for path in paths},
            "edit": asdict(edit) if edit else None}


def switches(services):
    for service in services:
        edit = service["edit"]
        if edit:
            yield SourceSwitch(edit["previous"], edit["candidate"],
                               tuple(ProfileEdit(**value) for value in edit["edits"]))


def compare_client(selection, manager):
    old = selection.root(selection.client["release"])
    if old == selection.candidate:
        return "identical-source"
    checker = selection.candidate / "deploy" / "mcp-client-code.ts"
    outputs = []
    for root in (old, selection.candidate):
        run = manager.run(["runuser", "-u", selection.identity.user, "--", selection.node,
                           "--no-warnings", checker, root])
        found = run.stdout.strip()
        if run.returncode or not is_sha(found):
            return "closure-unverified"
        outputs.append(found)
    return "closure-changed" if outputs[0] != outputs[1] else "closure-unchanged"


def inspect_selected(selection, manager, unit, root, *, teaching_matches):
    actual = inspect_unit(manager, selection.identity.user, selection.node, root, absolute(unit["directory"]))
    require(actual["teachingMatchesCheckout"] is teaching_matches and isinstance(actual["memoir"], str)
            and type(actual["generation"]) is int, f"Unexpected teaching or placement for {unit['name']}.")
    return actual


def build_plan(selection, manager, owner):
    """Inspect installed metadata and profiles without stopping services."""
    node = selection.verify_sources(owner)
    protected = protected_files(selection, owner)
    private_client = client_state(selection)
    units = {}
    for label, unit in selection.units.items():
        capacity(unit, selection.identity.uid)
        manager.ensure_timer_clear(unit["timer"], unit["backup"]["service"])
        timer = manager.state(unit["timer"])
        require(timer["Triggers"].split() == [unit["backup"]["service"]], "Timer selects a different backup service.")
        paths = manager.profile_paths(unit["timer"], timer)
        profiles = {role: service_snapshot(selection, manager, role, unit, owner) for role in ROLES}
        require(profiles["processor"]["argv"][5] in protected,
                "Include the selected processor configuration among the protected files.")
        previous = inspect_selected(selection, manager, unit, selection.root(unit["reader"]["release"]),
                                    teaching_matches=True)
        processor = inspect_selected(selection, manager, unit, selection.root(unit["processor"]["release"]),
                                     teaching_matches=True)
        require(processor["expectedTeaching"] == previous["expectedTeaching"],
                "Reader and processor teaching disagree.")
        proc = manager.process(unit["processor"]["service"], selection.root(unit["processor"]["release"]), selection.node)
        processing_owner(absolute(unit["directory"]), proc, selection.identity.uid)
        future = inspect_unit(manager, selection.identity.user, selection.node, selection.candidate, absolute(unit["directory"]))
        identity = {k: future[k] for k in ("memoir", "generation")}
        require(all(previous[k] == identity[k] for k in identity)
                and future["teachingMatchesCheckout"] == (future["expectedTeaching"] == previous["expectedTeaching"]),
                "Observed teaching or placement changed during preflight.")
        units[label] = {"services": profiles, "timerPaths": {str(path): profile_guard(path, owner) for path in paths},
                        "identity": identity,
                        "database": path_identity(absolute(unit["directory"]) / "unit.sqlite", selection.identity.uid),
                        "previousTeaching": previous["expectedTeaching"],
                        "candidateTeaching": future["expectedTeaching"]}
    client = None
    if selection.client is not None:
        decision = compare_client(selection, manager)
        client = {"decision": decision, "service": service_snapshot(
            selection, manager, "client", selection.client, owner,
            switch=decision in ("closure-changed", "closure-unverified"))}
    profiles = [service for unit in units.values() for service in unit["services"].values()]
    all_paths = [path for unit in units.values() for path in unit["timerPaths"]]
    if client:
        profiles.append(client["service"])
    all_paths += [path for service in profiles for path in service["paths"]]
    require(len(set(all_paths)) == len(all_paths), "Each selected profile must belong to exactly one unit.")
    base = tuple(Path(path) for path in all_paths if Path(path).suffix in (".service", ".timer"))
    overlays = {edit.path: switch.selected_contents(edit)[0] for switch in switches(profiles) for edit in switch.edits}
    dropins = {Path(path): overlays[path] if path in overlays else read_profile(Path(path), owner)[0]
               for path in all_paths if Path(path) not in base or path in overlays}
    manager.verify(base, dropins)
    return {"version": PLAN_VERSION, "selection": selection.data, "nodeVersion": node,
            "serviceIdentity": asdict(selection.identity),
            "protected": protected, "clientState": private_client, "units": units, "client": client}
