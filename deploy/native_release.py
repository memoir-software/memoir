"""Durable orchestration for a same-schema native release.

The host adapter owns locks, current-state checks and private command receipts.
The journal records intent before an operation that can interrupt service or
commit teaching. Recovery may finish an exact profile switch; it never reruns
an updater whose intent was recorded.
"""

from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
from typing import Protocol


class ReleaseRefused(RuntimeError):
    """The selected release needs operator investigation."""


class UpdateUnapplied(ReleaseRefused):
    """The update is proven to have left the predecessor teaching installed."""


def require(condition, message):
    if not condition:
        raise ReleaseRefused(message)


def write_atomic(path: Path, data: bytes, *, mode=0o600, owner=None, exclusive=False):
    fd, name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as file:
            if owner is not None:
                os.fchown(file.fileno(), *owner)
            os.fchmod(file.fileno(), mode)
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
        if exclusive:
            os.link(name, path)
            Path(name).unlink()
        else:
            os.replace(name, path)
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        Path(name).unlink(missing_ok=True)


@dataclass(frozen=True)
class UnitRelease:
    name: str
    teaching_changed: bool


class DeploymentHost(Protocol):
    def check_predecessor(self, unit: UnitRelease) -> None: ...
    def backup(self, unit: UnitRelease) -> None: ...
    def stop(self, unit: UnitRelease) -> None: ...
    def update(self, unit: UnitRelease) -> None: ...
    def validate_update(self, unit: UnitRelease) -> None: ...
    def restart_predecessor(self, unit: UnitRelease) -> None: ...
    def switch(self, unit: UnitRelease) -> None: ...
    def accept(self, unit: UnitRelease) -> None: ...
    def finish_client(self) -> None: ...


class Journal:
    """One root-private journal per release. Its lock is held by the caller."""

    def __init__(self, path: Path, plan_digest: str, units: tuple[UnitRelease, ...], *, resume=False):
        self.path = path
        self.plan_digest = plan_digest
        self.names = tuple(unit.name for unit in units)
        require(len(set(self.names)) == len(self.names) > 0, "Select distinct native units.")
        self.progress = dict.fromkeys(self.names, "pending")
        self.client = "pending"
        if resume:
            state = json.loads(path.read_bytes())
            require(state["plan"] == plan_digest and tuple(state["units"]) == self.names,
                    "Recovery requires the original exact plan and unit order.")
            self.progress = state["units"]
            self.client = state["client"]
            phases = tuple(self.progress.values())
            active = {"stopping", "updating", "switching", "serving", "predecessor-restored", "pending"}
            remaining = tuple(phase for phase in phases if phase != "accepted")
            require(self.client in ("pending", "switching", "accepted")
                    and (not remaining or self.client == "pending")
                    and phases == ("accepted",) * (len(phases) - len(remaining)) + remaining
                    and (not remaining or remaining[0] in active)
                    and all(phase == "pending" for phase in remaining[1:]),
                    "Unexpected or out-of-order progress in the private release journal.")
        else:
            try:
                self.save(exclusive=True)
            except FileExistsError as error:
                raise ReleaseRefused("A release journal already exists. Inspect it before recovery.") from error

    def save(self, *, exclusive=False):
        write_atomic(self.path, (json.dumps({
            "plan": self.plan_digest,
            "units": self.progress,
            "client": self.client,
        }, indent=2) + "\n").encode(), exclusive=exclusive)

    def record(self, unit: UnitRelease, phase: str):
        self.progress[unit.name] = phase
        self.save()


class AccountCheck:
    """An operator's signed-in witness bound to the exact serving process."""

    def __init__(self, stage: Path, plan: str, release: str, service: str, process: dict, memoirs: tuple[str, ...],
                 *, continuity=None):
        self.stage = stage
        self.expected = {"plan": plan, "release": release, "service": service,
                         "invocation": process["invocation"], "pid": process["pid"], "memoirs": list(memoirs),
                         "continuity": continuity, "challenge": secrets.token_hex(16)}
        self.request = sha256(json.dumps(self.expected, sort_keys=True).encode()).hexdigest()

    def announce(self):
        value = {**self.expected, "request": self.request}
        write_atomic(self.stage / "awaiting-account.json", json.dumps(value, indent=2).encode())

    @staticmethod
    def valid_contexts(memoirs, contexts):
        return isinstance(contexts, dict) and set(contexts) == set(memoirs) and all(
            isinstance(context, str) and re.fullmatch(r"c-[a-z0-9]+", context)
            for context in contexts.values()
        )

    @classmethod
    def answer(cls, stage: Path, request: str, release: str, invocation: str, contexts: dict[str, str],
               *, reject=False):
        pending = json.loads((stage / "awaiting-account.json").read_bytes())
        continuity = pending["continuity"]
        correct = (not contexts if reject else cls.valid_contexts(pending["memoirs"], contexts)
                   and (continuity is None or continuity == contexts))
        require(re.fullmatch(r"[a-f0-9]{64}", request) and pending["request"] == request
                and pending["release"] == release and pending["invocation"] == invocation
                and correct,
                "Account answer does not match the pending release, process and memoirs.")
        answer = {**pending, "contexts": contexts, "decision": "reject" if reject else "accept"}
        try:
            write_atomic(stage / f"account-{request}.json", json.dumps(answer, indent=2).encode(), exclusive=True)
        except FileExistsError as error:
            raise ReleaseRefused("The pending account challenge already has an answer.") from error

    def verified(self):
        file = self.stage / f"account-{self.request}.json"
        if not file.exists():
            return None
        try:
            result = json.loads(file.read_bytes())
            if (isinstance(result, dict) and result.get("request") == self.request
                    and all(result.get(key) == value for key, value in self.expected.items())):
                contexts, decision = result.get("contexts"), result.get("decision")
                continuity = self.expected["continuity"]
                if (decision == "reject" and contexts == {}
                        or decision == "accept" and self.valid_contexts(self.expected["memoirs"], contexts)
                        and (continuity is None or contexts == continuity)):
                    return result
        except (OSError, TypeError, ValueError):
            pass
        return None


def deploy(units: tuple[UnitRelease, ...], host: DeploymentHost, journal: Journal):
    """Run units in confirmed order, then move the client when needed.

    Both sides of a human acceptance pause are serving. A failure before
    teaching begins attempts to return service on the preserved predecessor.
    Once teaching might have committed, recovery needs the retained receipt
    and must go forward. No error handler restores a database.
    """
    for unit in units:
        phase = journal.progress[unit.name]
        if phase == "accepted":
            continue
        if phase == "predecessor-restored":
            raise ReleaseRefused(f"{unit.name} is serving its predecessor. Review the refusal and prepare a new release.")
        if phase == "pending":
            host.check_predecessor(unit)
            host.backup(unit)
            journal.record(unit, "stopping")
            try:
                host.stop(unit)
            except Exception:
                recover_predecessor(unit, host, journal)
                raise
            if unit.teaching_changed:
                journal.record(unit, "updating")
                try:
                    host.update(unit)
                except Exception:
                    # The host must distinguish a proven old teaching stamp
                    # from a lost acknowledgement after a committed update.
                    recover_predecessor(unit, host, journal)
                    raise
                phase = "updating"
            else:
                journal.record(unit, "switching")
                phase = "switching"
        if phase == "stopping":
            recover_predecessor(unit, host, journal)
            raise ReleaseRefused(f"{unit.name} was interrupted before its teaching update. Inspect the predecessor.")
        if phase == "updating":
            try:
                host.validate_update(unit)
            except UpdateUnapplied:
                recover_predecessor(unit, host, journal)
                raise
            journal.record(unit, "switching")
            phase = "switching"
        if phase == "switching":
            host.switch(unit)
            journal.record(unit, "serving")
            phase = "serving"
        require(phase == "serving", f"Unknown release phase for {unit.name}: {phase}")
        host.accept(unit)
        journal.record(unit, "accepted")
    if journal.client != "accepted":
        require(journal.client in ("pending", "switching"), "Unknown client release phase.")
        journal.client = "switching"
        journal.save()
        host.finish_client()
        journal.client = "accepted"
        journal.save()


def recover_predecessor(unit: UnitRelease, host: DeploymentHost, journal: Journal):
    # A failed recovery is a distinct result and preserves the original
    # exception as its cause. The current journal remains available.
    host.restart_predecessor(unit)
    journal.record(unit, "predecessor-restored")
