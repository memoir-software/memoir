"""Execute one reviewed native release against the selected Linux host."""

from hashlib import sha256
from http.client import HTTPConnection, HTTPException
import json
import os
from pathlib import Path
import time

from native_release import AccountCheck, ReleaseRefused, UnitRelease, UpdateUnapplied, require, write_atomic
from native_release_plan import (
    ROLES, SCRIPTS, absolute, argv_for_root, capacity, client_state, inspect_selected, json_bytes,
    loaded_identity, path_identity, private_json, processing_owner, profile_guard, protected_files, switches,
)
from native_release_profiles import install_switches
from native_release_receipts import (
    verify_recovered_update, verify_routine_backup, verify_teaching_update,
)
from native_release_systemd import has_job


def no_process(state):
    return (not has_job(state) and state.get("ActiveState") == "inactive"
            and state.get("MainPID") == state.get("ControlPID") == "0")


class NativeHost:
    def __init__(self, selection, plan, stage, plan_digest, manager, *, owner=0,
                 account_seconds=900, ready_seconds=120, recheck_seconds=1):
        self.selection = selection
        self.plan = plan
        self.stage = stage
        self.digest = plan_digest
        self.manager = manager
        self.owner = owner
        self.uid = selection.identity.uid
        self.account_seconds = account_seconds
        self.ready_seconds = ready_seconds
        self.recheck_seconds = recheck_seconds

    def units(self):
        return tuple(UnitRelease(label, unit["previousTeaching"] != unit["candidateTeaching"])
                     for label, unit in self.plan["units"].items())

    def location(self, unit):
        return absolute(self.selection.units[unit.name]["directory"])

    def receipt(self, name, value):
        write_atomic(self.stage / (name + ".json"), json_bytes(value))

    def record(self, name):
        return private_json(self.stage / (name + ".json"), self.owner)

    def protect(self):
        require(protected_files(self.selection, self.owner) == self.plan["protected"]
                and client_state(self.selection) == self.plan["clientState"],
                "Protected host configuration or retained client identity changed.")

    def service(self, target, role, plan, *, profile="old", allow_reload=False):
        selected = target if role == "client" else target[role]
        service = selected["service"]
        state = self.manager.state(service, allow_reload=allow_reload)
        loaded_identity(self.selection, state, role)
        current_paths = self.manager.profile_paths(service, state)
        require([str(path) for path in current_paths] == list(plan["paths"]),
                f"The loaded fragment or drop-ins changed for {service}.")
        edit_hashes = {edit.path: edit.after for switch in switches((plan,)) for edit in switch.edits}
        for path in current_paths:
            current = profile_guard(path, self.owner)
            before = plan["paths"][str(path)]
            after = [edit_hashes.get(str(path), before[0]), *before[1:]]
            valid = {"old": [before], "new": [after], "either": [before, after]}[profile]
            require(current in valid, f"An unreviewed service profile changed for {service}.")
        previous = self.selection.root(selected["release"])
        desired = self.selection.candidate if plan["edit"] is not None else previous
        allowed = {"old": (previous,), "new": (desired,), "either": (previous, desired)}[profile]
        root = Path(state["WorkingDirectory"])
        require(root in allowed and self.manager.argv(state) == argv_for_root(plan["argv"], self.selection, role, root),
                f"Unexpected effective source or argv for {service}.")
        return service, root, state

    def process(self, target, role, plan, *, profile):
        service, root, state = self.service(target, role, plan, profile=profile)
        run = self.manager.process(service, root, self.selection.node, state)
        require(run["argv"] == argv_for_root(plan["argv"], self.selection, role, root),
                f"Unexpected process argv for {service}.")
        return run

    def timers(self, *, check_window=True):
        # All selected timers are protected and must leave enough time to stop
        # a unit. The routine timer does not take the deploy lock.
        for label, target in self.selection.units.items():
            current = self.manager.state(target["timer"])
            snapshot = self.plan["units"][label]["timerPaths"]
            paths = self.manager.profile_paths(target["timer"], current)
            require(current["Triggers"].split() == [target["backup"]["service"]]
                    and {str(path): profile_guard(path, self.owner) for path in paths} == snapshot,
                    "The selected routine timer changed.")
            if check_window:
                self.manager.ensure_timer_clear(target["timer"], target["backup"]["service"])

    def observed_teaching(self, unit, *, candidate):
        target = self.selection.units[unit.name]
        plan = self.plan["units"][unit.name]
        commit = self.selection.commit if candidate else target["reader"]["release"]
        require(path_identity(self.location(unit) / "unit.sqlite", self.uid) == plan["database"],
                f"Selected database identity changed for {unit.name}.")
        actual = inspect_selected(self.selection, self.manager, target, self.selection.root(commit),
                                  teaching_matches=True)
        require(actual["expectedTeaching"] == plan["candidateTeaching" if candidate else "previousTeaching"]
                and all(actual[k] == value for k, value in plan["identity"].items()),
                f"Teaching or native placement changed for {unit.name}.")
        return actual

    def check_predecessor(self, unit):
        self.protect()
        self.timers()
        for previous in self.units():
            if previous == unit:
                break
            self.serving_unit(previous)
        target = self.selection.units[unit.name]
        plan = self.plan["units"][unit.name]
        capacity(target, self.uid)
        self.observed_teaching(unit, candidate=False)
        for role in ("reader", "processor"):
            run = self.process(target, role, plan["services"][role], profile="old")
            if role == "processor":
                processing_owner(self.location(unit), run, self.uid)
        _, _, state = self.service(target, "backup", plan["services"]["backup"])
        require(state["UnitFileState"] == "static" and no_process(state), "Expected a stopped static backup.")

    def native(self, root, script, *args, receipt, timeout):
        result = self.manager.run(["runuser", "-u", self.selection.identity.user, "--",
                                   self.selection.node, "--no-warnings", root / "src" / script, *args],
                                  timeout=timeout, cwd=root)
        self.receipt(receipt, {"exitCode": result.returncode, "stdout": result.stdout, "stderr": result.stderr})
        require(result.returncode == 0, f"{script} refused. Inspect its private receipt.")
        return json.loads(result.stdout.strip())

    def backup(self, unit):
        target = self.selection.units[unit.name]
        plan = self.plan["units"][unit.name]
        _, root, _ = self.service(target, "backup", plan["services"]["backup"])
        rotation = absolute(target["rotation"])
        result = self.native(root, SCRIPTS["backup"], *plan["services"]["backup"]["argv"][2:],
                             receipt=unit.name + "-routine-backup", timeout=None)
        verified = verify_routine_backup(rotation, result, plan["identity"])
        self.receipt(unit.name + "-routine-backup-verified", verified)

    def stop(self, unit):
        # The preceding backup can take time. Validate again before stopping,
        # with fresh PIDs rather than freezing ordinary supervision.
        self.selection.verify_sources(self.owner)
        self.check_predecessor(unit)
        target = self.selection.units[unit.name]
        for role in ("processor", "reader"):
            self.manager.change("disable", "--now", target[role]["service"])
        self.ensure_stopped(unit, profile="old")
        self.receipt(unit.name + "-stopped", {"releasedOwner": True, "services": [
            target[role]["service"] for role in ("processor", "reader")]})

    def ensure_stopped(self, unit, *, profile):
        target = self.selection.units[unit.name]
        selection = self.plan["units"][unit.name]["services"]
        for role in ("processor", "reader"):
            _, _, state = self.service(target, role, selection[role], profile=profile)
            require(no_process(state) and state["UnitFileState"] == "disabled",
                    f"The selected {role} has not fully stopped.")
        require(not os.path.lexists(self.location(unit) / "processing-owner.json"),
                "Retain and investigate the stopped unit's processing ownership file.")
        self.manager.ensure_no_unit_processes(self.location(unit))

    def update(self, unit):
        self.protect()
        self.ensure_stopped(unit, profile="old")
        actual = self.observed_teaching(unit, candidate=False)
        self.receipt(unit.name + "-update-before", {"lastUpdate": actual["latestUpdate"]})
        self.native(self.selection.candidate, "local-update.ts", "update", "--unit", self.location(unit),
                    receipt=unit.name + "-update", timeout=None)

    def validate_update(self, unit):
        self.protect()
        self.ensure_stopped(unit, profile="old")
        try:
            actual = self.observed_teaching(unit, candidate=True)
        except ReleaseRefused as error:
            unchanged = self.observed_teaching(unit, candidate=False)
            intent = self.record_if_present(unit.name + "-update-before")
            require(intent is None or intent["lastUpdate"] == unchanged["latestUpdate"],
                    "Installed teaching is old but the update history changed. Preserve the stopped unit.")
            raise UpdateUnapplied(f"{unit.name} kept its previous teaching after the interruption.") from error
        plan = self.plan["units"][unit.name]
        normal = self.update_result(unit)
        if normal is not None:
            evidence = verify_teaching_update(self.location(unit), normal, self.selection.commit,
                                              plan["previousTeaching"], plan["candidateTeaching"])
        else:
            proposal = self.recovery_evidence(unit, actual)
            require(self.record_if_present(unit.name + "-reviewed-forward") == proposal,
                    f"{unit.name} has a committed update with a missing success receipt. Review forward recovery.")
            evidence = proposal["backup"]
        self.receipt(unit.name + "-update-verified", evidence)

    def update_result(self, unit):
        recorded = self.record_if_present(unit.name + "-update")
        if recorded is None or recorded["exitCode"] != 0:
            return None
        try:
            return json.loads(recorded["stdout"])
        except json.JSONDecodeError:
            # Preserve raw output. The durable record provides the recovery
            # route when a usable success receipt could not be retained.
            return None

    def record_if_present(self, name):
        return self.record(name) if (self.stage / (name + ".json")).exists() else None

    def recovery_evidence(self, unit, actual=None):
        self.protect()
        self.ensure_stopped(unit, profile="old")
        actual = actual if actual is not None else self.observed_teaching(unit, candidate=True)
        intent = self.record(unit.name + "-update-before")
        require(self.update_result(unit) is None,
                "Review the available successful updater receipt instead of a lost-receipt recovery.")
        last = actual["latestUpdate"]
        planned = self.plan["units"][unit.name]
        old = intent["lastUpdate"]
        require(last is not None and (old is None or last["row"] > old["row"])
                and last["release"] == self.selection.commit and last["mode"] == "routine"
                and last["oldRelease"] == planned["previousTeaching"]
                and last["newRelease"] == planned["candidateTeaching"],
                "There is no matching new durable teaching-update record.")
        backup = verify_recovered_update(self.location(unit), last["backupSha256"])
        return {"plan": self.digest, "unit": unit.name, "record": last, "backup": backup}

    def restart_predecessor(self, unit):
        self.protect()
        target = self.selection.units[unit.name]
        services = self.plan["units"][unit.name]["services"]
        self.observed_teaching(unit, candidate=False)
        running = {}
        # Never start from the predecessor if a profile or compatible teaching
        # is uncertain, a process still owns the unit, or a stop is still active.
        for role in ("backup", "reader", "processor"):
            service, _, state = self.service(target, role, services[role])
            if role == "backup":
                require(no_process(state), "Routine backup is active during safe recovery.")
                continue
            if state["ActiveState"] == "active":
                running[role] = self.process(target, role, services[role], profile="old")
            else:
                require(no_process(state), f"The selected {service} still has a process or manager job.")
        if "processor" in running:
            processing_owner(self.location(unit), running["processor"], self.uid)
        else:
            require(not os.path.lexists(self.location(unit) / "processing-owner.json"),
                    "Cannot restart the predecessor with uncertain processing ownership.")
        if not running:
            self.manager.ensure_no_unit_processes(self.location(unit))
        for role in ("reader", "processor"):
            self.start(target, role, services[role], profile="old")
        self.receipt(unit.name + "-predecessor-ready", {"teaching": "previous", "ready": True})

    def start(self, target, role, plan, *, profile="new"):
        service, _, state = self.service(target, role, plan, profile=profile)
        if state["ActiveState"] != "active":
            require(no_process(state), f"Inspect the outstanding job or failed service for {service}.")
            self.manager.change("enable", "--now", service)
        elif state["UnitFileState"] == "disabled":
            self.manager.change("enable", service)
        end = time.monotonic() + self.ready_seconds
        while time.monotonic() < end:
            fields = self.manager.state(service)
            require(fields["ActiveState"] != "failed", f"Startup failed for {service}.")
            if fields["ActiveState"] == "active" and fields["SubState"] == "running":
                process = self.process(target, role, plan, profile=profile)
                if role == "client":
                    ready = self.client_ready(target["port"])
                else:
                    ready = self.manager.current_ready(service, process, role, target["port"])
                if ready:
                    return process
            time.sleep(self.recheck_seconds)
        raise ReleaseRefused(f"No current-invocation ready evidence for {service}.")

    def overlay(self, target, profiles, roles):
        selected = tuple(profiles[role] for role in roles)
        changes = tuple(switches(selected))
        # Unchanged fragments and already-installed exact replacements are
        # checked before touching any file, including on resume.
        for role in roles:
            self.service(target, role, profiles[role], profile="either", allow_reload=True)
        if changes:
            install_switches(changes)
            fragments = tuple(self.manager.profiles / (target if role == "client" else target[role])["service"]
                              for role in roles)
            self.manager.verify(fragments, {})
            self.manager.change("daemon-reload")
        for role in roles:
            self.service(target, role, profiles[role], profile="new")

    def switch(self, unit):
        self.protect()
        self.timers(check_window=False)
        self.observed_teaching(unit, candidate=True)
        target = self.selection.units[unit.name]
        services = self.plan["units"][unit.name]["services"]
        running = []
        for role in ROLES:
            service, root, state = self.service(target, role, services[role], profile="either", allow_reload=True)
            if no_process(state):
                continue
            require(role != "backup" and root == self.selection.candidate
                    and not has_job(state) and state["ActiveState"] == "active",
                    f"A predecessor process or outstanding manager job remains for {service}.")
            running.append(role)
        if not running:
            require(not os.path.lexists(self.location(unit) / "processing-owner.json"),
                    "The stopped native unit has a retained processing owner.")
            self.manager.ensure_no_unit_processes(self.location(unit))
        self.overlay(target, services, ROLES)
        for role in ("reader", "processor"):
            run = self.start(target, role, services[role])
            if role == "processor":
                processing_owner(self.location(unit), run, self.uid)
            self.receipt(unit.name + "-" + role + "-ready", process_witness(run))

    def serving_unit(self, unit):
        target = self.selection.units[unit.name]
        services = self.plan["units"][unit.name]["services"]
        for role in ("reader", "processor"):
            run = self.process(target, role, services[role], profile="new")
            require(self.manager.current_ready(target[role]["service"], run, role, target["port"]),
                    f"No current readiness evidence for previously started {unit.name} {role}.")
            if role == "processor":
                processing_owner(self.location(unit), run, self.uid)
        _, _, backup = self.service(target, "backup", services["backup"], profile="new")
        require(backup["UnitFileState"] == "static", "Expected the reviewed timer-selected backup service.")
        self.observed_teaching(unit, candidate=True)

    def verify_serving_units(self):
        self.protect()
        self.timers(check_window=False)
        for unit in self.units():
            self.serving_unit(unit)
        if self.plan["client"] is not None:
            target, service = self.selection.client, self.plan["client"]["service"]
            self.process(target, "client", service, profile="new")
            require(self.client_ready(target["port"]), "The selected client stopped serving before completion.")

    def accept(self, unit):
        target = self.selection.units[unit.name]
        services = self.plan["units"][unit.name]["services"]
        reader = self.start(target, "reader", services["reader"])
        self.await_account(target["reader"]["service"], reader, (unit.name,),
                           lambda: self.process(target, "reader", services["reader"], profile="new"))
        self.serving_unit(unit)
        self.protect()

    def client_ready(self, port):
        http = HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            http.request("POST", "/v1/mcp", body=b"{}", headers={"Content-Type": "application/json"})
            with http.getresponse() as response:
                return response.status == 401 and bool(response.getheader("WWW-Authenticate"))
        except (OSError, HTTPException):
            return False
        finally:
            http.close()

    def finish_client(self):
        self.protect()
        if self.plan["client"] is None:
            return
        target, plan = self.selection.client, self.plan["client"]["service"]
        if plan["edit"] is None:
            self.process(target, "client", plan, profile="old")
            return
        service, root, state = self.service(target, "client", plan, profile="either", allow_reload=True)
        if root != self.selection.candidate and not no_process(state):
            self.process(target, "client", plan, profile="old")
            self.manager.change("stop", service)
        self.overlay(target, {"client": plan}, ("client",))
        client = self.start(target, "client", plan)
        self.receipt("client-ready", process_witness(client))
        self.protect()
        self.await_account(service, client, tuple(self.selection.units),
                           lambda: self.process(target, "client", plan, profile="new"),
                           continuity=target["contexts"])
        require(self.client_ready(target["port"]), "The reviewed client challenge stopped responding.")
        self.protect()

    def await_account(self, service, process, memoirs, observe, *, continuity=None):
        check = AccountCheck(self.stage, self.digest, process["release"], service, process, memoirs,
                             continuity=continuity)
        end = time.monotonic() + self.account_seconds
        check.announce()
        try:
            while time.monotonic() < end:
                answered = check.verified()
                if answered:
                    actual = observe()
                    require(process_witness(actual) == process_witness(process),
                            "Account response is for a previous serving invocation. Resume on current service.")
                    require(answered["decision"] == "accept", "Operator rejected account acceptance.")
                    return
                time.sleep(self.recheck_seconds)
            raise ReleaseRefused("Account acceptance expired while the candidate was serving.")
        finally:
            (self.stage / "awaiting-account.json").unlink(missing_ok=True)


def process_witness(process):
    return {key: process[key] for key in ("pid", "invocation", "release")}


def plan_digest(raw):
    return sha256(raw).hexdigest()
