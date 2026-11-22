"""Exercise native release orchestration without services or private data."""

import json
from io import BytesIO
import os
from pathlib import Path
import stat
import subprocess
import tarfile
import tempfile
import time
import unittest

from native_release import AccountCheck, Journal, ReleaseRefused, UnitRelease, deploy, write_atomic
from native_release_profiles import install_switches, plan_switch
from native_release_receipts import inspect_unit, verify_routine_backup, verify_teaching_update
from native_release_source import digest, inventory_from_archive, stage_release, verify_source, verify_test_gate
from native_release_systemd import Systemd, release_locks


class SimulatedCrash(BaseException):
    pass


class FictionalHost:
    def __init__(self, units):
        self.calls = []
        self.interrupt = None
        self.running = {unit.name: "old" for unit in units}
        self.teaching = dict(self.running)
        self.receipts = set()

    def action(self, unit, step):
        name = unit.name
        self.calls.append((name, step))
        if self.interrupt == (name, step):
            raise SimulatedCrash(step)

    def check_predecessor(self, unit):
        self.action(unit, "check")
        if self.running[unit.name] != "old":
            raise ReleaseRefused("Unexpected predecessor.")

    def backup(self, unit):
        self.action(unit, "backup")

    def stop(self, unit):
        self.running[unit.name] = None
        self.action(unit, "stop")

    def update(self, unit):
        self.action(unit, "update")
        self.teaching[unit.name] = "new"
        self.receipts.add(unit.name)
        self.action(unit, "committed")

    def validate_update(self, unit):
        self.action(unit, "validate")
        if self.teaching[unit.name] != "new" or unit.name not in self.receipts:
            raise ReleaseRefused("The teaching update has no verified receipt.")

    def restart_predecessor(self, unit):
        self.action(unit, "restart old")
        if self.teaching[unit.name] != "old":
            raise ReleaseRefused("Teaching no longer matches the predecessor.")
        self.running[unit.name] = "old"

    def switch(self, unit):
        self.action(unit, "switch")
        self.running[unit.name] = "new"
        self.action(unit, "switched")

    def accept(self, unit):
        if self.running[unit.name] != "new":
            raise ReleaseRefused("Candidate must be serving before account acceptance.")
        self.action(unit, "accept")

    def finish_client(self):
        self.calls.append(("client", "finish"))


class DeployTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.path = Path(scratch.name) / "state.json"
        self.units = (UnitRelease("personal", True), UnitRelease("shared", False))
        self.host = FictionalHost(self.units)
        self.journal = Journal(self.path, "plan", self.units)

    def recover(self):
        self.host.interrupt = None
        deploy(self.units, self.host, Journal(self.path, "plan", self.units, resume=True))

    def test_backs_up_and_accepts_each_unit_in_order(self):
        deploy(self.units, self.host, self.journal)
        self.assertEqual(self.host.calls, [
            ("personal", step) for step in
            ("check", "backup", "stop", "update", "committed", "validate", "switch", "switched", "accept")
        ] + [
            ("shared", step) for step in ("check", "backup", "stop", "switch", "switched", "accept")
        ] + [("client", "finish")])
        self.assertEqual(json.loads(self.path.read_text())["client"], "accepted")

    def test_approval_interruption_leaves_candidate_serving(self):
        self.host.interrupt = ("personal", "accept")
        with self.assertRaises(SimulatedCrash):
            deploy(self.units, self.host, self.journal)
        self.assertEqual(self.host.running, {"personal": "new", "shared": "old"})
        self.recover()
        self.assertEqual(self.host.calls.count(("personal", "switch")), 1)
        self.assertEqual(self.host.calls.count(("personal", "update")), 1)

    def test_recovery_uses_retained_receipt_after_commit(self):
        self.host.interrupt = ("personal", "committed")
        with self.assertRaises(SimulatedCrash):
            deploy(self.units, self.host, self.journal)
        self.recover()
        self.assertEqual(self.host.calls.count(("personal", "update")), 1)
        self.assertEqual(self.host.running["personal"], "new")

    def test_unknown_update_outcome_refuses_replay_and_old_start(self):
        self.host.interrupt = ("personal", "committed")
        with self.assertRaises(SimulatedCrash):
            deploy(self.units, self.host, self.journal)
        self.host.receipts.clear()
        with self.assertRaisesRegex(ReleaseRefused, "no verified receipt"):
            self.recover()
        self.assertEqual(self.host.calls.count(("personal", "update")), 1)
        self.assertNotIn(("personal", "restart old"), self.host.calls)
        self.assertEqual(self.host.running["shared"], "old")

    def test_recovery_restores_only_service_before_update_intent(self):
        self.host.interrupt = ("personal", "stop")
        with self.assertRaises(SimulatedCrash):
            deploy(self.units, self.host, self.journal)
        with self.assertRaisesRegex(ReleaseRefused, "before its teaching update"):
            self.recover()
        self.assertEqual(self.host.running["personal"], "old")
        self.assertEqual(self.host.calls[-1], ("personal", "restart old"))
        self.assertEqual(json.loads(self.path.read_text())["units"]["personal"], "predecessor-restored")

    def test_recovery_requires_the_original_plan(self):
        with self.assertRaisesRegex(ReleaseRefused, "original exact plan"):
            Journal(self.path, "different", self.units, resume=True)
        with self.assertRaisesRegex(ReleaseRefused, "already exists"):
            Journal(self.path, "plan", self.units)

    def test_out_of_order_journal_cannot_skip_account_acceptance(self):
        self.journal.record(self.units[1], "accepted")
        with self.assertRaisesRegex(ReleaseRefused, "out-of-order progress"):
            Journal(self.path, "plan", self.units, resume=True)

    def test_wrong_account_answer_preserves_pending_check(self):
        stage = self.path.parent
        check = AccountCheck(stage, "plan", "candidate", "fictional.service",
                             {"invocation": "current", "pid": 42}, ("personal", "shared"))
        check.announce()
        with self.assertRaisesRegex(ReleaseRefused, "does not match the pending"):
            AccountCheck.answer(stage, check.request, "candidate", "previous",
                                {"personal": "c-abc", "shared": "c-abc"})
        self.assertIsNone(check.verified())
        with self.assertRaisesRegex(ReleaseRefused, "does not match the pending"):
            AccountCheck.answer(stage, check.request, "candidate", "current", {"personal": "c-abc"})
        (stage / f"account-{check.request}.json").write_text("[]")
        self.assertIsNone(check.verified())
        (stage / f"account-{check.request}.json").unlink()
        AccountCheck.answer(stage, check.request, "candidate", "current", {"personal": "c-abc", "shared": "c-def"})
        self.assertEqual(check.verified()["contexts"], {"personal": "c-abc", "shared": "c-def"})
        resumed = AccountCheck(stage, "plan", "candidate", "fictional.service",
                               {"invocation": "next", "pid": 42}, ("personal", "shared"))
        self.assertIsNone(resumed.verified())

    def test_client_answer_requires_its_old_outside_context(self):
        existing = {"personal": "c-existing", "shared": "c-existing"}
        stage = self.path.parent
        check = AccountCheck(stage, "plan", "candidate", "fictional-client.service",
                             {"invocation": "current", "pid": 42}, ("personal", "shared"), continuity=existing)
        check.announce()
        with self.assertRaisesRegex(ReleaseRefused, "does not match the pending"):
            AccountCheck.answer(stage, check.request, "candidate", "current", {**existing, "shared": "c-new"})
        AccountCheck.answer(stage, check.request, "candidate", "current", existing)
        self.assertEqual(check.verified()["contexts"], existing)


class ProfileTests(unittest.TestCase):
    old = "/srv/releases/old/next"
    new = "/srv/releases/new/next"
    node = "/opt/node/bin/node"

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        directory = Path(scratch.name).resolve()
        self.fragment = directory / "fictional.service"
        self.dropin = directory / "sources.conf"
        self.fragment.write_text("[Service]\nUser=1000\n")
        self.source = (
            f"[Service]\nWorkingDirectory={self.old}\nExecStart=\n"
            f"ExecStart={self.node} {self.old}/src/memory-service.ts 5330 --unit /srv/workshop\n"
            f"EnvironmentFile={self.old}-config\n"
        )
        self.dropin.write_text(self.source)
        self.dropin.chmod(0o640)

    def plan(self):
        return plan_switch((self.fragment, self.dropin), self.old, self.new, self.node,
                           "memory-service.ts", owner=os.getuid())

    def test_moves_only_exact_directives_and_preserves_mode(self):
        switch = self.plan()
        self.assertEqual(len(switch.edits), 1)
        install_switches((switch,))
        self.assertEqual(self.fragment.read_text(), "[Service]\nUser=1000\n")
        self.assertEqual(self.dropin.read_text(), self.source.replace(self.old, self.new, 2))
        self.assertEqual(stat.S_IMODE(self.dropin.stat().st_mode), 0o640)
        inode = self.dropin.stat().st_ino
        install_switches((switch,))
        self.assertEqual(self.dropin.stat().st_ino, inode)

    def test_refuses_unexpected_reference_to_the_predecessor(self):
        self.fragment.write_text(self.fragment.read_text() + f"EnvironmentFile={self.old}/config\n")
        with self.assertRaisesRegex(ReleaseRefused, "Unexpected predecessor directive"):
            self.plan()

    def test_prechecks_all_files_and_resumes_a_partial_install(self):
        self.fragment.write_text(f"[Service]\nWorkingDirectory={self.old}\n")
        self.dropin.write_text(self.source.replace(f"WorkingDirectory={self.old}\n", ""))
        switch = self.plan()
        original = self.dropin.read_bytes()
        self.dropin.write_bytes(original + b"# concurrent edit\n")
        with self.assertRaisesRegex(ReleaseRefused, "changed after review"):
            install_switches((switch,))
        self.assertIn(self.old, self.fragment.read_text())
        self.dropin.write_bytes(original)
        edit = switch.edits[0]
        planned, changed = switch.selected_contents(edit)
        self.assertTrue(changed)
        write_atomic(self.fragment, planned, mode=edit.mode)
        install_switches((switch,))
        self.assertIn(self.new, self.fragment.read_text())
        self.assertIn(f"{self.new}/src/", self.dropin.read_text())


class SourceTests(unittest.TestCase):
    commit = "a" * 40

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.base = Path(scratch.name).resolve()
        self.releases = self.base / "releases"
        self.releases.mkdir()
        self.dependencies = self.base / "dependencies"
        self.archive = self.base / "release.tar"
        files = {
            "package.json": b'{"memoirRuntime":"unit"}',
            "package-lock.json": b"{}",
            "src/memory-service.ts": b"export {}",
            "instructions/purpose.md": b"Fictional directions",
            "deploy/a.sh": b"#!/bin/sh\n",
        }
        with tarfile.open(self.archive, "w") as archive:
            for name, data in files.items():
                member = tarfile.TarInfo("next/" + name)
                member.size = len(data)
                archive.addfile(member, BytesIO(data))
        self.manifest = inventory_from_archive(self.archive)
        self.lock = self.manifest["package-lock.json"]
        self.pool = self.dependencies / self.lock[:16]
        (self.pool / "node_modules").mkdir(parents=True)
        (self.pool / "package-lock.json").write_bytes(files["package-lock.json"])

    def stage(self):
        return stage_release(self.archive, self.releases, self.commit, self.manifest,
                             self.dependencies, os.getgid(), owner=os.getuid())

    def test_stages_exact_inventory_and_never_overwrites_existing_release(self):
        package = self.stage()
        self.assertEqual(self.stage(), package)
        self.assertEqual(verify_source(package, self.commit, self.manifest,
                                       self.dependencies, owner=os.getuid()), self.lock)
        (package / "src/memory-service.ts").write_text("unverified change")
        with self.assertRaisesRegex(ReleaseRefused, "differs from the manifest"):
            self.stage()
        self.assertEqual((package / "src/memory-service.ts").read_text(), "unverified change")

    def test_refuses_extra_module_and_wrong_dependency_lock(self):
        package = self.stage()
        module = package / "src/extra.ts"
        module.touch()
        with self.assertRaisesRegex(ReleaseRefused, "inventory differs"):
            self.stage()
        module.unlink()
        (self.pool / "package-lock.json").write_text("changed")
        with self.assertRaisesRegex(ReleaseRefused, "pinned dependency pool"):
            self.stage()

    def test_ships_the_license_when_the_release_contains_one(self):
        notice = b"Fictional license notice with attribution."
        with tarfile.open(self.archive, "a") as archive:
            member = tarfile.TarInfo("next/LICENSE.md")
            member.size = len(notice)
            archive.addfile(member, BytesIO(notice))
        self.manifest = inventory_from_archive(self.archive)
        self.assertIn("LICENSE.md", self.manifest)
        package = self.stage()
        self.assertEqual((package / "LICENSE.md").read_bytes(), notice)
        self.assertEqual(verify_source(package, self.commit, self.manifest,
                                       self.dependencies, owner=os.getuid()), self.lock)

    def test_existing_group_writable_source_needs_an_explicit_predecessor_group(self):
        package = self.stage()
        module = package / "src/memory-service.ts"
        module.chmod(0o660)
        with self.assertRaisesRegex(ReleaseRefused, "Unexpected runtime file identity"):
            self.stage()
        checked = verify_source(package, self.commit, self.manifest, self.dependencies,
                                owner=os.getuid(), predecessor_group=os.getgid())
        self.assertEqual(checked, self.lock)

    def test_refuses_archives_with_nonregular_runtime_members(self):
        with tarfile.open(self.archive, "a") as archive:
            member = tarfile.TarInfo("next/src/extra.ts")
            member.type = tarfile.SYMTYPE
            member.linkname = "../private-material"
            archive.addfile(member)
        with self.assertRaisesRegex(ReleaseRefused, "Unsupported runtime archive member"):
            self.stage()
        self.assertEqual(list(self.releases.iterdir()), [])

    def test_gate_requires_exact_source_and_zero_failures(self):
        gate = {
            "commit": self.commit,
            "lockSha256": self.lock,
            "typecheckExitCode": 0,
            "fullCoverageComplete": True,
            "failed": 4,
            "addedFailureOccurrences": 0,
            "fullLogSha256": "f" * 64,
            "comparisonSha256": "e" * 64,
        }
        with self.assertRaisesRegex(ReleaseRefused, "zero failures"):
            verify_test_gate(gate, self.commit, self.lock)
        gate["inheritedFailuresAcceptedWithinScope"] = True
        with self.assertRaisesRegex(ReleaseRefused, "zero failures"):
            verify_test_gate(gate, self.commit, self.lock)
        del gate["inheritedFailuresAcceptedWithinScope"]
        gate["failed"] = 0
        verify_test_gate(gate, self.commit, self.lock)
        with self.assertRaisesRegex(ReleaseRefused, "exact typecheck"):
            verify_test_gate(gate, self.commit, "1" * 64)


class SystemdTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.base = Path(scratch.name).resolve()

    def test_probe_acquires_both_existing_locks_without_modifying_them(self):
        lock = self.base / "release.lock"
        step = self.base / "release.lock.step"
        lock.write_text("old holder\n")
        step.write_text("old step\n")
        with release_locks(None, lock, owner=os.getuid()):
            self.assertEqual(lock.read_text(), "old holder\n")
            self.assertEqual(step.read_text(), "old step\n")
        with release_locks("job one", lock, owner=os.getuid()):
            self.assertEqual(lock.read_text(), "job one\n")
            self.assertEqual(step.read_text(), "job one\n")
            with self.assertRaisesRegex(ReleaseRefused, "Another job holds"):
                with release_locks("job two", lock, owner=os.getuid()):
                    self.fail("Second lock acquisition must refuse")
            self.assertEqual(lock.read_text(), "job one\n")

    def test_timer_refuses_imminent_or_active_backup(self):
        class TimerStub(Systemd):
            seconds = 60
            backup = "inactive"

            def state(self, name):
                if name.endswith(".timer"):
                    return {"ActiveState": "active", "SubState": "waiting", "NextElapseUSecRealtime": "fixture"}
                return {"ActiveState": self.backup, "MainPID": "0", "ControlPID": "0", "Result": "success"}

            def command(self, args, **options):
                if args != ["date", "--date", "fixture", "+%s"]:
                    raise AssertionError(args)
                return str(int(time.time()) + self.seconds)

        stub = TimerStub()
        with self.assertRaisesRegex(ReleaseRefused, "backup is due soon"):
            stub.ensure_timer_clear("fixture.timer", "fixture.service")
        stub.seconds = 12_000
        self.assertEqual(stub.ensure_timer_clear("fixture.timer", "fixture.service")["lastResult"], "success")
        stub.backup = "activating"
        with self.assertRaisesRegex(ReleaseRefused, "backup work is active"):
            stub.ensure_timer_clear("fixture.timer", "fixture.service")

    def test_ready_evidence_is_bound_to_invocation_pid_and_release(self):
        release = "a" * 40
        process = {"invocation": "b" * 32, "pid": 42, "release": release, "argv": ["--test-mode"]}
        expected = {"release": release, "version": release[:7], "feedback": "local_intake"}
        prefix = "Memoir ordinary service listening on 127.0.0.1:8020. "

        class JournalStub(Systemd):
            rows = [{"_PID": 41, "MESSAGE": prefix + json.dumps(expected)}]

            def command(self, args, **options):
                if args[-1] != "_SYSTEMD_INVOCATION_ID=" + process["invocation"]:
                    raise AssertionError(args)
                return "\n".join(json.dumps(row) for row in self.rows)

        stub = JournalStub()
        self.assertIsNone(stub.current_ready("fixture.service", process, "reader", 8020))
        different = {**expected, "release": "c" * 40}
        stub.rows.append({"_PID": 42, "MESSAGE": prefix + json.dumps(different)})
        with self.assertRaisesRegex(ReleaseRefused, "Unexpected current-invocation ready"):
            stub.current_ready("fixture.service", process, "reader", 8020)
        stub.rows[-1]["MESSAGE"] = prefix + json.dumps(expected)
        self.assertEqual(stub.current_ready("fixture.service", process, "reader", 8020), expected)


class ReceiptTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.base = Path(scratch.name).resolve()

    def fake_database(self, directory, name):
        directory.mkdir(parents=True, exist_ok=True)
        database = directory / name
        database.write_bytes(b"fictional closed SQLite bytes")
        database.chmod(0o600)
        return database, {"sha256": digest(database), "bytes": database.stat().st_size}

    def test_routine_backup_binds_validation_to_unit_and_closed_bytes(self):
        rotation = self.base / "routine"
        snapshot = rotation / "backup-000000000001"
        database, evidence = self.fake_database(snapshot, "database.sqlite")
        identity = {"memoir": "fictional", "generation": 12}
        manifest = {
            "state": "complete", "sequence": 1, "database": evidence,
            "dataCheck": {"executableSchema": "matches-checkout", "activeIncidents": 0,
                          "holds": [], "embedded": {**identity, "lifecycle": "active"}},
        }
        (snapshot / "manifest.json").write_text(json.dumps({"manifest": manifest}))
        result = {"state": "unchanged", "sequence": 1, "database": evidence}
        self.assertEqual(verify_routine_backup(rotation, result, identity)["sha256"], evidence["sha256"])
        with self.assertRaisesRegex(ReleaseRefused, "matching schema, placement"):
            verify_routine_backup(rotation, result, {**identity, "generation": 13})
        database.write_bytes(b"other closed database")
        with self.assertRaisesRegex(ReleaseRefused, "Backup bytes differ"):
            verify_routine_backup(rotation, result, identity)

    def test_offline_update_refuses_to_continue_after_fault_or_wrong_teaching(self):
        database, evidence = self.fake_database(self.base / "backups", "fictional.sqlite")
        database.with_suffix(".sqlite.sha256").write_text(evidence["sha256"] + "\n")
        result = {"state": "updated", "mode": "routine", "release": "a" * 40, "oldRelease": "b" * 64,
                  "newRelease": "c" * 64, "faultedTasks": [], "heldForReview": [], "staleOwnerCleared": False,
                  "backup": {"file": str(database), **evidence}}
        args = (result["release"], result["oldRelease"], result["newRelease"])
        self.assertEqual(verify_teaching_update(self.base, result, *args), evidence)
        with self.assertRaisesRegex(ReleaseRefused, "before processing resumes"):
            verify_teaching_update(self.base, {**result, "faultedTasks": ["fictional"]}, *args)
        with self.assertRaisesRegex(ReleaseRefused, "before processing resumes"):
            verify_teaching_update(self.base, result, args[0], args[1], "d" * 64)

    def test_metadata_observation_uses_current_native_interfaces(self):
        unit = self.base / "unit"
        root = Path(__file__).resolve().parents[1]
        node = os.environ.get("MEMOIR_TEST_NODE", "node")
        setup = """
import {createLocalUnit} from './src/unit-creation.ts';
createLocalUnit(process.argv[1], 'create-fixture', {
  name: 'Fictional', account: 'Fictional', endpoint: 'http://127.0.0.1:8100/v1/commands',
});
"""
        result = subprocess.run([node, "--no-warnings", "--input-type=module", "--eval", setup, "--", unit],
                                cwd=root, capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)

        class FixtureIdentity(Systemd):
            def command(self, args, **options):
                if args[:4] != ["runuser", "-u", "fictional", "--"]:
                    raise AssertionError(args[:4])
                return super().command(args[4:], **options)

        observation = inspect_unit(FixtureIdentity(), "fictional", Path(node), root, unit)
        self.assertIs(observation["teachingMatchesCheckout"], True)
        self.assertIs(observation["activeIncident"], False)
        self.assertNotIn("Fictional", json.dumps(observation))


if __name__ == "__main__":
    unittest.main(verbosity=2)
