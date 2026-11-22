"""Native host command journeys with private fictional files and a stub manager."""

from copy import deepcopy
from http.server import BaseHTTPRequestHandler, HTTPServer
import importlib.util
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
from threading import Thread
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from native_release import AccountCheck, ReleaseRefused
from native_release_host import NativeHost, plan_digest
from native_release_plan import Identity, ReleaseInput, build_plan, json_bytes
from native_release_source import digest
from native_release_systemd import Systemd, release_locks


ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "deploy" / "memoir-native-release.py"
spec = importlib.util.spec_from_file_location("memoir_native_release_cli", CLI)
cli = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cli)
OLD, NEW = "a" * 40, "b" * 40
TEACHING = {OLD: "c" * 64, NEW: "d" * 64}


class LostAcknowledgement(BaseException):
    pass


def write(path, value, mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    data = value if isinstance(value, bytes) else json_bytes(value)
    path.write_bytes(data)
    path.chmod(mode)
    return path


def checksum(path):
    return {"sha256": digest(path), "bytes": path.stat().st_size}


class StubManager(Systemd):
    def __init__(self, fixture):
        super().__init__(profiles=fixture.base / "profiles")
        self.fixture = fixture
        self.events = []
        self.services = {}
        self.teaching = {}
        self.fingerprints = TEACHING.copy()
        self.latest = {}
        self.timers = {}
        self.next_pid = 200
        self.interrupt_update = False
        self.interrupt_before_update = False
        self.restart_shared_processor = False
        self.refuse_update = False
        self.interrupt_reload = False
        self.launch_command = None

    def add(self, name, commit, script, *args, static=False, dropin=False):
        root = self.fixture.source(commit)
        argv = [str(self.fixture.node), str(root / "src" / script), *args]
        fragment = self.profiles / name
        data = ("[Service]\nWorkingDirectory=" + str(root) + "\nExecStart=" + " ".join(argv) + "\n").encode()
        if dropin:
            write(fragment, b"[Service]\nUser=fictional\n")
            write(fragment.parent / (name + ".d") / "source.conf", data)
        else:
            write(fragment, data, 0o644 if name == "client.service" else 0o600)
        unit = {"argv": argv, "root": root, "profile": fragment, "enabled": "static" if static else "enabled",
                "pid": 0, "invocation": "", "dropin": dropin}
        self.services[name] = unit
        if not static:
            self.boot(name)

    def boot(self, name):
        unit = self.services[name]
        self.next_pid += 1
        unit.update(pid=self.next_pid, invocation=f"{self.next_pid:032x}")
        if name.endswith("-processor.service"):
            directory = Path(unit["argv"][unit["argv"].index("--unit") + 1])
            write(directory / "processing-owner.json",
                  {"pid": unit["pid"], "host": socket.gethostname(), "operation": "processing", "token": "fictional"})

    def state(self, name, *, allow_reload=False):
        if name in self.timers:
            return {"FragmentPath": str(self.profiles / name), "DropInPaths": "",
                    "Triggers": self.timers[name], "ActiveState": "active", "SubState": "waiting"}
        unit = self.services[name]
        fragment = unit["profile"]
        paths = [fragment.parent / (name + ".d") / "source.conf"] if unit["dropin"] else []
        changed = self.disk_argv(unit) != unit["argv"]
        if changed and not allow_reload:
            raise ReleaseRefused("Service profiles have not been reloaded.")
        return {"MainPID": str(unit["pid"]), "ControlPID": "0", "UnitFileState": unit["enabled"],
                "ActiveState": "active" if unit["pid"] else "inactive", "SubState": "running" if unit["pid"] else "dead",
                "User": str(self.fixture.uid), "Group": str(self.fixture.identity.gid),
                "WorkingDirectory": str(unit["root"]), "Job": "0",
                "ExecStart": "{ path=" + unit["argv"][0] + " ; argv[]=" + " ".join(unit["argv"])
                             + " ; ignore_errors=no ; start_time=[n/a] ; status=0 }",
                "FragmentPath": str(fragment), "DropInPaths": " ".join(map(str, paths)),
                "InvocationID": unit["invocation"]}

    def disk_argv(self, unit):
        fragment = unit["profile"]
        file = fragment.parent / (fragment.name + ".d") / "source.conf" if unit["dropin"] else fragment
        return next(line.removeprefix("ExecStart=").split() for line in file.read_text().splitlines()
                    if line.startswith("ExecStart="))

    def process(self, name, root, node, state=None):
        unit = self.services[name]
        if not unit["pid"] or unit["root"] != root or unit["enabled"] != "enabled":
            raise ReleaseRefused("Stub service is not running the selected release.")
        return {"pid": unit["pid"], "invocation": unit["invocation"],
                "release": root.parent.name, "argv": unit["argv"]}

    def current_ready(self, name, run, role, port=None):
        return {"release": run["release"]}

    def ensure_timer_clear(self, timer, backup):
        assert self.timers[timer] == backup
        assert not self.services[backup]["pid"]
        return {"next": int(time.time()) + 11000}

    def verify(self, fragments, replacements):
        assert fragments
        self.events.append(("verify", tuple(path.name for path in fragments)))
        if replacements:
            assert all(b"ExecStart=" in body for body in replacements.values())

    def ensure_no_unit_processes(self, directory):
        assert all(not unit["pid"] or str(directory) not in unit["argv"] for unit in self.services.values())

    def change(self, *args):
        self.events.append(args)
        if args == ("daemon-reload",):
            if self.interrupt_reload:
                raise LostAcknowledgement("reloading after profile writes")
            for unit in self.services.values():
                unit["argv"] = self.disk_argv(unit)
                unit["root"] = Path(unit["argv"][1]).parent.parent
            return
        name = args[-1]
        unit = self.services[name]
        if args[0] in ("disable", "stop"):
            if args[0] == "disable":
                unit["enabled"] = "disabled"
            unit["pid"] = 0
            if name.endswith("-processor.service"):
                directory = Path(unit["argv"][unit["argv"].index("--unit") + 1])
                (directory / "processing-owner.json").unlink()
        else:
            unit["enabled"] = "enabled"
            if "--now" in args:
                self.boot(name)

    def command(self, args, **options):
        if args[0] == "systemd-run":
            self.launch_command = (args, options)
            return ""
        return self.run(args, **options).stdout

    def run(self, args, **options):
        assert args[:4] == ["runuser", "-u", "fictional", "--"]
        args = [str(arg) for arg in args]
        if "--eval" in args:
            root, directory = Path(args[-2]), Path(args[-1])
            commit = root.parent.name
            return SimpleNamespace(stdout=json.dumps({
                "memoir": "m-" + directory.name, "generation": 1, "embeddedLifecycle": "active",
                "localPlacement": {"headMatchesSelected": True, "hold": None, "retired": False, "deleted": False},
                "holds": {"restore": False, "integrity": False, "development": False}, "activeIncident": False,
                "teachingMatchesCheckout": self.fingerprints[self.teaching[directory.name]] == self.fingerprints[commit],
                "expectedTeaching": self.fingerprints[commit], "latestUpdate": self.latest.get(directory.name),
            }), returncode=0, stderr="")
        script = Path(args[6])
        if script.name == "mcp-client-code.ts":
            return subprocess.run([os.environ["MEMOIR_TEST_NODE"], "--no-warnings", script, args[-1]],
                                  capture_output=True, text=True, timeout=5)
        directory = Path(args[8] if script.name == "unit-routine-backup.ts" else args[-1])
        unit = directory.name
        self.events.append((script.name, unit))
        if script.name == "unit-routine-backup.ts":
            snapshot = Path(args[-1]) / "backup-000000000001"
            database = write(snapshot / "database.sqlite", b"closed fictional routine backup")
            evidence = checksum(database)
            result = {"state": "backed_up", "sequence": 1, "database": evidence}
            write(snapshot / "manifest.json", {"manifest": {
                **result, "state": "complete", "dataCheck": {"executableSchema": "matches-checkout",
                    "activeIncidents": 0, "holds": [],
                    "embedded": {"memoir": "m-" + unit, "generation": 1, "lifecycle": "active"}}}})
        else:
            assert script.name == "local-update.ts"
            self.ensure_no_unit_processes(directory)
            if self.interrupt_before_update:
                raise LostAcknowledgement("updater interrupted before mutating teaching")
            if self.refuse_update:
                return SimpleNamespace(stdout="", returncode=1, stderr="fictional refusal")
            if self.restart_shared_processor and unit == "personal":
                self.boot("shared-processor.service")
            database = write(directory / "backups" / "2026-01-01T12-00-00-000Z.sqlite",
                             b"closed fictional update backup")
            evidence = checksum(database)
            write(database.with_suffix(".sqlite.sha256"), (evidence["sha256"] + "\n").encode())
            self.teaching[unit] = NEW
            self.latest[unit] = {"row": 15, "id": "update-fictional", "mode": "routine", "release": NEW,
                                 "oldRelease": TEACHING[OLD], "newRelease": TEACHING[NEW],
                                 "backupSha256": evidence["sha256"]}
            if self.interrupt_update:
                raise LostAcknowledgement("teaching committed before stdout was saved")
            result = {**self.latest[unit], "state": "updated", "faultedTasks": [], "heldForReview": [],
                      "staleOwnerCleared": False, "backup": {"file": str(database), **evidence}}
        return SimpleNamespace(stdout=json.dumps(result), returncode=0, stderr="")


class Challenge(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/v1/mcp" or self.headers.get("Content-Type") != "application/json":
            self.send_error(400)
            return
        self.send_response(401)
        self.send_header("WWW-Authenticate", 'Bearer realm="fictional"')
        self.end_headers()

    def log_message(self, *_):
        pass


class HostTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.stage = self.base / "staging"
        self.stage.mkdir(mode=0o700)
        self.uid = os.geteuid()
        self.identity = Identity("fictional", self.uid, "fictional", os.getegid())
        self.node = write(self.base / "node", b'#!/bin/sh\nprintf "v24.21.0\\n"\n', 0o755)
        self.lock = write(self.base / "release.lock", b"")
        write(self.base / "release.lock.step", b"")
        self.manager = StubManager(self)
        self.selection_data = self.make_selection()
        self.answers = []
        self.patch_identity = patch.object(Identity, "resolve", side_effect=lambda user: self.identity)
        self.patch_identity.start()
        self.addCleanup(self.patch_identity.stop)

    def source(self, commit):
        return self.base / "releases" / commit / "next"

    def make_source(self, commit, *, client_value):
        root = self.source(commit)
        write(root / "package.json", {"memoirRuntime": "unit", "engines": {"node": ">=24.4.0 <25"}})
        lock = write(root / "package-lock.json", {"fictional": True})
        pool = self.base / "deps" / digest(lock)[:16]
        write(pool / "package-lock.json", lock.read_bytes())
        (pool / "node_modules").mkdir(exist_ok=True)
        (root / "node_modules").symlink_to(pool / "node_modules")
        write(root / "RELEASE", commit.encode())
        write(root / "deploy" / "mcp-client-code.ts", (ROOT / "deploy" / "mcp-client-code.ts").read_bytes())
        write(root / "src" / "client-main.ts", b"import './client-dependency.ts';\n")
        write(root / "src" / "client-dependency.ts", (f"export default {client_value};\n").encode())
        for script in ("memory-service.ts", "local-process.ts", "unit-routine-backup.ts"):
            write(root / "src" / script, b"// Fictional service\n")
        write(root / "instructions" / "fictional.md", commit.encode())
        return {path.relative_to(root).as_posix(): digest(path) for path in root.rglob("*")
                if path.is_file() and path.name != "RELEASE"}

    def make_selection(self):
        sources = {OLD: self.make_source(OLD, client_value=0), NEW: self.make_source(NEW, client_value=1)}
        units = []
        for index, label in enumerate(("personal", "shared")):
            directory = self.base / "units" / label
            directory.mkdir(mode=0o700, parents=True)
            rotation = self.base / "routine" / label
            rotation.mkdir(mode=0o700, parents=True)
            write(directory / "unit.json", {"fictional": label})
            write(directory / "unit.sqlite", b"fictional active database")
            self.manager.teaching[label] = OLD
            port = 8111 + index
            reader = label + "-reader.service"
            processor = label + "-processor.service"
            backup = label + "-backup.service"
            timer = label + "-backup.timer"
            settings = write(self.base / "configuration" / (label + "-processing.json"), {"fictional": True})
            host_state = self.base / "host" / "state.sqlite"
            self.manager.add(reader, OLD, "memory-service.ts", "--unit", str(directory), str(port),
                             "--host-state", str(host_state), "--test-mode", dropin=True)
            self.manager.add(processor, OLD, "local-process.ts", "watch", "--unit", str(directory), str(settings),
                             "--host-state", str(host_state), "--test-mode", dropin=True)
            self.manager.add(backup, OLD, "unit-routine-backup.ts", "run", str(directory), str(rotation), static=True)
            self.manager.timers[timer] = backup
            write(self.manager.profiles / timer, b"[Timer]\nOnCalendar=daily\n")
            units.append({"name": label, "directory": str(directory), "rotation": str(rotation), "timer": timer,
                          "port": port, "reader": {"service": reader, "release": OLD},
                          "processor": {"service": processor, "release": OLD},
                          "backup": {"service": backup, "release": OLD}})
        self.http = HTTPServer(("127.0.0.1", 0), Challenge)
        self.http.timeout = 0.05
        self.addCleanup(self.http.server_close)
        port = self.http.server_port
        config = write(self.base / "configuration" / "client.json", {"fictional": True})
        state = config.with_name(config.name + ".state")
        state.mkdir(mode=0o700)
        write(state / "contexts.sqlite", b"fictional retained contexts inode")
        self.manager.add("client.service", OLD, "client-main.ts", str(config), "--listen", str(port))
        return {
            "candidate": NEW, "sources": sources,
            "testGate": {"commit": NEW, "lockSha256": sources[NEW]["package-lock.json"], "typecheckExitCode": 0,
                         "fullCoverageComplete": True, "fullLogSha256": "e" * 64, "comparisonSha256": "f" * 64,
                         "failed": 0, "addedFailureOccurrences": 0},
            "releaseDirectory": str(self.base / "releases"), "dependencyDirectory": str(self.base / "deps"),
            "node": str(self.node), "nodeSha256": digest(self.node), "serviceUser": "fictional", "units": units,
            "protectedFiles": [], "configDirectory": str(config.parent),
            "client": {"service": "client.service", "release": OLD, "port": port, "config": str(config),
                       "stateFiles": [], "contexts": {"personal": "c-existing", "shared": "c-existing"}},
        }

    def prepare(self):
        selection = ReleaseInput(self.selection_data, identify=lambda user: self.identity)
        plan = build_plan(selection, self.manager, self.uid)
        plan["tool"] = cli.tool_inventory()
        content = json_bytes(plan)
        write(self.stage / "plan.json", content)
        self.plan = plan
        self.plan_hash = plan_digest(content)
        return plan

    def perform(self, *, resume=False, answer="accept"):
        stop = False
        receipt_path = self.stage / "awaiting-account.json"

        def respond():
            seen = set()
            while not stop:
                self.http.handle_request()
                if not receipt_path.exists():
                    continue
                try:
                    pending = json.loads(receipt_path.read_bytes())
                except FileNotFoundError:
                    continue
                request = pending["request"]
                if request in seen or answer == "timeout":
                    continue
                seen.add(request)
                contexts = pending["continuity"] or {label: "c-signedin" for label in pending["memoirs"]}
                if answer == "reject":
                    contexts = {}
                self.answers.append((pending["service"], pending["invocation"], request))
                AccountCheck.answer(self.stage, request, pending["release"], pending["invocation"],
                                    contexts, reject=answer == "reject")

        def create_host(*args, **kwargs):
            return NativeHost(*args, **kwargs, account_seconds=0.4, ready_seconds=1, recheck_seconds=0.005)

        def stub(descriptors):
            self.assertEqual(len(descriptors), 2)
            with self.assertRaisesRegex(ReleaseRefused, "Another job holds"):
                with release_locks(None, self.lock, owner=self.uid):
                    self.fail("Persistent job must hold both locks.")
            return self.manager

        worker = Thread(target=respond)
        worker.start()
        try:
            cli.operation(self.stage, self.plan_hash, "fictional-release.service", resume, self.uid, lock=self.lock,
                          systemd=stub, host_type=create_host)
        finally:
            stop = True
            worker.join(2)
            self.assertFalse(worker.is_alive())

    def test_exact_plan_released_personal_shared_then_client_preserving_state(self):
        plan = self.prepare()
        self.assertEqual(plan["client"]["decision"], "closure-changed")
        self.assertEqual(len(plan["clientState"]), 3)
        self.perform()
        expected = ["personal-reader.service", "shared-reader.service", "client.service"]
        self.assertEqual([service for service, _, _ in self.answers], expected)
        self.assertEqual(self.manager.state("client.service")["WorkingDirectory"], str(self.source(NEW)))
        self.assertEqual((self.manager.profiles / "client.service").stat().st_mode & 0o777, 0o644)
        self.assertEqual((self.manager.profiles / "personal-reader.service.d" / "source.conf").stat().st_mode & 0o777, 0o600)
        self.assertEqual(json.loads((self.stage / "job.json").read_bytes())["state"], "complete")
        self.assertFalse((self.stage / "awaiting-account.json").exists())

    def test_refusal_to_accept_personal_leaves_it_available_and_shared_untouched(self):
        self.prepare()
        with self.assertRaisesRegex(ReleaseRefused, "rejected account acceptance"):
            self.perform(answer="reject")
        self.assertEqual(self.manager.teaching, {"personal": NEW, "shared": OLD})
        self.assertTrue(self.manager.services["personal-reader.service"]["pid"])
        old_challenge = self.answers[0]
        self.perform(resume=True)
        self.assertEqual(self.answers[1][:2], old_challenge[:2])
        self.assertNotEqual(self.answers[1][2], old_challenge[2])
        self.assertEqual(self.manager.events.count(("local-update.ts", "personal")), 1)

    def test_timeout_does_not_start_shared(self):
        self.prepare()
        with self.assertRaisesRegex(ReleaseRefused, "expired while the candidate was serving"):
            self.perform(answer="timeout")
        self.assertEqual(self.manager.teaching, {"personal": NEW, "shared": OLD})
        self.assertEqual(self.manager.services["personal-reader.service"]["root"], self.source(NEW))

    def test_forward_after_missing_updater_receipt_requires_review_and_no_replay(self):
        plan = self.prepare()
        self.manager.interrupt_update = True
        with self.assertRaises(LostAcknowledgement):
            self.perform()
        self.assertFalse(self.manager.services["personal-reader.service"]["pid"])
        self.manager.interrupt_update = False
        with self.assertRaisesRegex(ReleaseRefused, "Review forward recovery"):
            self.perform(resume=True)
        selection = ReleaseInput(self.selection_data, identify=lambda user: self.identity)
        recovery = NativeHost(selection, plan, self.stage, self.plan_hash, self.manager, owner=self.uid)
        proposal = recovery.recovery_evidence(recovery.units()[0])
        write(self.stage / "personal-reviewed-forward.json", proposal)
        self.perform(resume=True)
        self.assertEqual(self.manager.events.count(("local-update.ts", "personal")), 1)
        self.assertEqual(self.manager.teaching, {"personal": NEW, "shared": NEW})

    def test_failed_uncommitted_update_brings_back_known_compatible_predecessor(self):
        self.prepare()
        self.manager.refuse_update = True
        with self.assertRaisesRegex(ReleaseRefused, "local-update.ts refused"):
            self.perform()
        self.assertEqual(self.manager.teaching, {"personal": OLD, "shared": OLD})
        self.assertTrue(self.manager.services["personal-reader.service"]["pid"])
        progress = json.loads((self.stage / "progress.json").read_bytes())
        self.assertEqual(progress["units"]["personal"], "predecessor-restored")

    def test_interrupted_uncommitted_update_recovers_old_code_without_replay(self):
        self.prepare()
        self.manager.interrupt_before_update = True
        with self.assertRaises(LostAcknowledgement):
            self.perform()
        self.assertFalse(self.manager.services["personal-reader.service"]["pid"])
        self.manager.interrupt_before_update = False
        with self.assertRaisesRegex(ReleaseRefused, "kept its previous teaching"):
            self.perform(resume=True)
        self.assertTrue(self.manager.services["personal-reader.service"]["pid"])
        self.assertEqual(self.manager.events.count(("local-update.ts", "personal")), 1)

    def test_other_processor_can_restart_while_the_current_unit_is_offline(self):
        self.prepare()
        self.manager.restart_shared_processor = True
        self.perform()
        self.assertEqual(self.manager.teaching, {"personal": NEW, "shared": NEW})

    def test_code_only_switch_does_not_run_teaching_updater(self):
        self.manager.fingerprints[NEW] = self.manager.fingerprints[OLD]
        self.prepare()
        self.perform()
        self.assertFalse(any(event[0] == "local-update.ts" for event in self.manager.events))
        self.assertEqual(self.manager.services["shared-reader.service"]["root"], self.source(NEW))

    def test_resume_after_profiles_written_finishes_forward_without_second_update(self):
        self.prepare()
        self.manager.interrupt_reload = True
        with self.assertRaises(LostAcknowledgement):
            self.perform()
        self.manager.interrupt_reload = False
        self.perform(resume=True)
        self.assertEqual(self.manager.events.count(("local-update.ts", "personal")), 1)
        self.assertEqual(self.manager.services["personal-reader.service"]["root"], self.source(NEW))

    def test_protected_drift_refuses_before_journal_or_service_mutation(self):
        self.prepare()
        write(self.base / "configuration" / "extra.json", {"fictional": True})
        with self.assertRaisesRegex(ReleaseRefused, "Preflight drifted"):
            self.perform()
        self.assertFalse((self.stage / "progress.json").exists())
        self.assertEqual(self.manager.teaching, {"personal": OLD, "shared": OLD})

    def test_unrelated_change_does_not_bounce_unchanged_client(self):
        dependency = self.source(NEW) / "src" / "client-dependency.ts"
        dependency.write_bytes((self.source(OLD) / dependency.relative_to(self.source(NEW))).read_bytes())
        self.selection_data["sources"][NEW]["src/client-dependency.ts"] = digest(dependency)
        plan = self.prepare()
        self.assertEqual(plan["client"]["decision"], "closure-unchanged")
        self.perform()
        self.assertEqual(len(self.answers), 2)
        self.assertEqual(self.manager.services["client.service"]["root"], self.source(OLD))

    def test_adverse_selection_and_exact_review_digest(self):
        selection = deepcopy(self.selection_data)
        selection["units"].reverse()
        with self.assertRaisesRegex(ReleaseRefused, "personal before shared"):
            ReleaseInput(selection, identify=lambda user: self.identity)
        selection = deepcopy(self.selection_data)
        selection["units"][0]["directory"] = str(self.base) + "/units/../units/personal"
        with self.assertRaisesRegex(ReleaseRefused, "normalized absolute path"):
            ReleaseInput(selection, identify=lambda user: self.identity)
        self.prepare()
        with self.assertRaisesRegex(ReleaseRefused, "reviewed plan digest differs"):
            cli.open_plan(self.stage, "0" * 64, self.uid)

    def test_launcher_starts_independent_transient_service(self):
        self.prepare()
        result = cli.launch(self.stage, self.plan_hash, True, self.manager)
        args, options = self.manager.launch_command
        self.assertRegex(result["job"], r"^memoir-native-release-[a-f0-9]{12}-[a-f0-9]{8}\.service$")
        self.assertIn("--unit=" + result["job"], args)
        self.assertNotIn("--wait", args)
        self.assertEqual(args[-6:], ["run-job", str(self.stage), self.plan_hash, "--unit", result["job"], "--resume"])
        self.assertIsNone(options["timeout"])

    def test_real_cli_offers_host_and_recovery_commands(self):
        result = subprocess.run([os.sys.executable, "-B", CLI, "--help"], capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("approve-forward", result.stdout)


if __name__ == "__main__":
    unittest.main()
