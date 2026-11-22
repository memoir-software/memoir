"""Linux service checks for native release commands."""

from contextlib import ExitStack, contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile
import time

from native_release import ReleaseRefused, require
from native_release_profiles import read_profile


DEPLOY_LOCK = Path("/run/lock/memoir-deploy.lock")
PROPERTIES = (
    "LoadState", "ActiveState", "SubState", "MainPID", "ControlPID", "WorkingDirectory",
    "FragmentPath", "DropInPaths", "UnitFileState", "NeedDaemonReload", "InvocationID",
    "User", "Group", "Result", "NRestarts", "NextElapseUSecRealtime",
    "NextElapseUSecMonotonic", "LastTriggerUSec", "ExecStart", "Triggers", "Job",
)


@contextmanager
def release_locks(holder: str | None, path=DEPLOY_LOCK, *, owner=0):
    """Read-only probe with no holder; exclusive lock pair for a live job."""
    with ExitStack() as stack:
        locks = []
        for selected in (path, path.with_name(path.name + ".step")):
            flags = os.O_RDWR if holder is not None else os.O_RDONLY
            fd = os.open(selected, flags | os.O_NOFOLLOW)
            stream = stack.enter_context(os.fdopen(fd, "r+b" if holder is not None else "rb"))
            info = os.fstat(fd)
            require(stat.S_ISREG(info.st_mode) and info.st_uid == owner and not info.st_mode & 0o022,
                    f"Unexpected deploy lock identity: {selected.name}")
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as error:
                raise ReleaseRefused(f"Another job holds {selected.name}.") from error
            locks.append(stream)
        if holder is not None:
            for stream in locks:
                stream.seek(0)
                stream.truncate()
                stream.write((holder + "\n").encode())
                stream.flush()
        yield tuple(stream.fileno() for stream in locks)


def service_name(name: str, suffix="service"):
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*\." + suffix, name) is not None,
            f"Expected a literal systemd {suffix} name.")
    return name


def has_job(state):
    return state.get("Job") not in (None, "", "0")


class Systemd:
    def __init__(self, descriptors=(), *, proc=Path("/proc"), profiles=Path("/etc/systemd/system")):
        self.descriptors = descriptors
        self.proc = proc
        self.profiles = profiles

    def run(self, args, *, timeout=30, env=None, cwd=None):
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout,
                              cwd=cwd, pass_fds=self.descriptors,
                              env={**os.environ, "LC_ALL": "C", **(env or {})})

    def command(self, args, **options):
        result = self.run(args, **options)
        # Raw output from systemd or private commands may contain protected
        # profile selectors. Callers decide what fixed metadata can be kept.
        require(result.returncode == 0, f"{Path(args[0]).name} exited {result.returncode}.")
        return result.stdout

    def state(self, name: str, *, allow_reload=False) -> dict[str, str]:
        service_name(name, "timer" if name.endswith(".timer") else "service")
        result = self.command(["systemctl", "show", "--property=" + ",".join(PROPERTIES), name])
        fields = dict(line.split("=", 1) for line in result.splitlines() if "=" in line)
        require(fields.get("LoadState") == "loaded", f"Systemd has not loaded {name}.")
        require(allow_reload or fields.get("NeedDaemonReload") == "no", f"Systemd needs a daemon reload for {name}.")
        return fields

    def argv(self, state: dict) -> list[str]:
        entry = re.fullmatch(r"\{ path=([^ ;]+) ; argv\[\]=([^;{}]+) ; ignore_errors=no ; [^{}]*\}",
                             state.get("ExecStart", ""))
        require(entry is not None, "Expected a single literal ExecStart on the native service.")
        args = entry[2].strip().split(" ")
        require(args[0] == entry[1] and all(re.fullmatch(r"[A-Za-z0-9_./:=@+,-]+", arg) for arg in args),
                "Unsupported arguments in the effective native ExecStart.")
        return args

    def profile_paths(self, name: str, state: dict) -> tuple[Path, ...]:
        fragment = Path(state["FragmentPath"])
        require(fragment == self.profiles / name, f"Unsupported fragment path for {name}.")
        dropins = tuple(Path(path) for path in state["DropInPaths"].split())
        require(all(path.parent == self.profiles / (name + ".d") and path.suffix == ".conf"
                    for path in dropins), f"Unsupported drop-in location for {name}.")
        return (fragment, *dropins)

    def verify(self, fragments: tuple[Path, ...], replacements: dict[Path, bytes]):
        require(fragments, "Select a systemd fragment to verify.")
        self.command(["systemd-analyze", "verify", *fragments])
        if not replacements:
            return
        with tempfile.TemporaryDirectory(prefix="memoir-release-systemd-") as directory:
            temporary = Path(directory)
            staged = []
            for fragment in fragments:
                copy = temporary / fragment.name
                copy.write_bytes(replacements[fragment] if fragment in replacements else read_profile(fragment, 0)[0])
                staged.append(copy)
            for path, contents in replacements.items():
                if path in fragments:
                    continue
                dropin = temporary / path.parent.name
                dropin.mkdir(exist_ok=True)
                (dropin / path.name).write_bytes(contents)
            self.command(["systemd-analyze", "verify", *staged], env={"SYSTEMD_UNIT_PATH": directory + ":"})

    def ensure_timer_clear(self, timer: str, backup: str, *, minimum_seconds=10_800):
        current = self.state(timer)
        service = self.state(backup)
        require(current.get("ActiveState") == "active" and current.get("SubState") == "waiting"
                and service.get("ActiveState") == "inactive"
                and service.get("MainPID") == service.get("ControlPID") == "0" and not has_job(service),
                f"The expected routine timer is not waiting or backup work is active: {timer}.")
        require(current.get("NextElapseUSecMonotonic") in (None, "0", "n/a")
                and current.get("NextElapseUSecRealtime") not in (None, "", "n/a"),
                f"Cannot verify the next backup timer window: {timer}.")
        next_time = self.command(["date", "--date", current["NextElapseUSecRealtime"], "+%s"])
        require(int(next_time) - time.time() > minimum_seconds, f"A routine backup is due soon: {timer}.")
        return {"next": int(next_time), "lastTrigger": current.get("LastTriggerUSec"),
                "lastResult": service.get("Result")}

    def process(self, name: str, root: Path, node: Path, state: dict | None = None):
        fields = state if state is not None else self.state(name)
        require(fields.get("ActiveState") == "active" and fields.get("SubState") == "running"
                and fields.get("UnitFileState") == "enabled" and fields["WorkingDirectory"] == str(root),
                f"Expected an enabled, running service on the selected release: {name}.")
        pid = int(fields["MainPID"])
        invocation = fields.get("InvocationID", "")
        require(pid > 0 and re.fullmatch("[a-f0-9]{32}", invocation) and invocation != "0" * 32,
                f"No current process identity for {name}.")
        directory = self.proc / str(pid)
        argv = (directory / "cmdline").read_bytes().rstrip(b"\0").decode().split("\0")
        require(Path(os.readlink(directory / "cwd")) == root
                and (directory / "exe").resolve(strict=True) == node.resolve(strict=True)
                and (root / "RELEASE").read_text().strip() == root.parent.name,
                f"Actual working directory, runtime or release differs: {name}.")
        return {"pid": pid, "invocation": invocation, "argv": argv, "release": root.parent.name}

    def ensure_no_unit_processes(self, directory: Path):
        selected = os.fsencode(directory)
        for process in self.proc.iterdir():
            if not process.name.isdigit():
                continue
            try:
                args = (process / "cmdline").read_bytes().split(b"\0")
            except (FileNotFoundError, ProcessLookupError):
                continue
            require(not any(arg == selected or arg.startswith(selected + b"/") for arg in args),
                    "A process still selects the stopped native unit.")

    def current_ready(self, service: str, process: dict, role: str, port: int | None = None):
        output = self.command([
            "journalctl", "--unit", service, "--no-pager", "--output=json",
            "--output-fields=MESSAGE,_PID", "--lines=100",
            "_SYSTEMD_INVOCATION_ID=" + process["invocation"],
        ])
        prefix = f"Memoir ordinary service listening on 127.0.0.1:{port}. "
        for line in output.splitlines():
            entry = json.loads(line)
            message = entry.get("MESSAGE")
            if str(entry.get("_PID")) != str(process["pid"]) or not isinstance(message, str):
                continue
            if role == "reader" and message.startswith(prefix):
                receipt = json.loads(message[len(prefix):])
            elif role == "processor" and message.startswith('{"processing":"ready",'):
                receipt = json.loads(message)
            else:
                continue
            feedback = ("local_intake" if "--test-mode" in process["argv"] else
                        "disabled" if role == "reader" else "new_enrollment_disabled")
            require(receipt.get("release") == process["release"]
                    and receipt.get("version") == process["release"][:7]
                    and receipt.get("feedback") == feedback and "staleOwnerCleared" not in receipt,
                    f"Unexpected current-invocation ready record for {service}.")
            return {key: receipt[key] for key in ("release", "version", "feedback") if key in receipt}
        return None

    def change(self, *arguments):
        # systemd owns these job deadlines. A timeout in this process could
        # otherwise drop locks over a manager job still in progress.
        self.command(["systemctl", "--job-mode=fail", *arguments], timeout=None)
