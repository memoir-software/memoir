#!/usr/bin/env python3
"""Plan, launch, observe and recover a reviewed native systemd release."""

import argparse
from dataclasses import asdict
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

from native_release import AccountCheck, Journal, ReleaseRefused, deploy, require
from native_release_host import NativeHost, plan_digest
from native_release_plan import (
    PLAN_VERSION, ReleaseInput, absolute, build_plan, json_bytes, label, private_file,
    private_json, private_stage, save_new, sha,
)
from native_release_source import checked_path, digest as file_digest, inventory_from_archive, stage_release, verify_test_gate
from native_release_systemd import Systemd, release_locks, service_name


TOOL = Path(__file__).absolute()
PYTHON = "/usr/bin/python3"
PATH = "/usr/sbin:/usr/bin:/sbin:/bin"
MODULES = ("memoir-native-release.py", "native_release.py", "native_release_host.py",
           "native_release_plan.py", "native_release_profiles.py", "native_release_receipts.py",
           "native_release_source.py", "native_release_systemd.py")


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    contents = commands.add_parser("inventory", help="print the runtime inventory of an exact Git archive")
    contents.add_argument("archive", type=Path)
    for command, purpose in {
        "stage": "stage exact candidate files from candidate.tar without starting services",
        "preflight": "inspect the selected host and write the private review plan",
        "status": "show the private plan, job progress and any open account challenge",
        "launch": "start the reviewed plan as an SSH-independent systemd job",
        "answer": "respond to the current account challenge",
        "recovery-evidence": "inspect evidence after a committed update lost its success receipt",
        "approve-forward": "bind reviewed durable evidence for forward recovery",
        "run-job": "entry point reserved for the transient systemd job",
    }.items():
        sub = commands.add_parser(command, help=purpose)
        sub.add_argument("stage")
        if command in ("launch", "run-job", "recovery-evidence", "approve-forward"):
            sub.add_argument("plan")
        if command in ("launch", "run-job"):
            sub.add_argument("--resume", action="store_true")
        if command == "run-job":
            sub.add_argument("--unit", required=True)
        if command in ("recovery-evidence", "approve-forward"):
            sub.add_argument("unit")
        if command == "approve-forward":
            sub.add_argument("evidence")
        if command == "answer":
            sub.add_argument("request")
            sub.add_argument("release")
            sub.add_argument("invocation")
            sub.add_argument("--context", action="append", default=[], metavar="MEMOIR=CONTEXT")
            sub.add_argument("--reject", action="store_true")
    return parser


def open_plan(stage, digest, owner):
    sha(digest)
    raw = private_file(stage / "plan.json", owner).read_bytes()
    require(plan_digest(raw) == digest, "The reviewed plan digest differs from the private plan.")
    plan = json.loads(raw)
    require(plan["version"] == PLAN_VERSION, "The reviewed plan uses a different command version.")
    return plan


def stage_source(stage, selection, owner):
    inventory = selection.data["sources"][selection.commit]
    verify_test_gate(selection.data["testGate"], selection.commit, inventory["package-lock.json"])
    archive = private_file(stage / "candidate.tar", owner, maximum=512 * 1024 * 1024)
    release_owner = selection.releases.lstat().st_uid
    require(release_owner in (owner, selection.identity.uid), "Unexpected owner of installed candidate directories.")
    return stage_release(archive, selection.releases, selection.commit, inventory,
                         selection.dependencies, selection.identity.gid, owner=owner,
                         release_owner=release_owner)


def job_status(stage, owner, manager):
    result = {}
    for key in ("job", "progress", "awaiting-account"):
        path = stage / (key + ".json")
        try:
            result[key] = private_json(path, owner)
        except FileNotFoundError:
            continue
    job = result.get("job")
    if job is not None:
        try:
            state = manager.state(job["unit"])
            job["active"] = state["ActiveState"] == "active" and int(state["MainPID"]) > 0
        except ReleaseRefused:
            job["active"] = None
    return result


def tool_inventory():
    return {name: file_digest(TOOL.with_name(name)) for name in MODULES}


def safe_tool(owner):
    require(TOOL.resolve(strict=True) == TOOL, "Run the native release tool from its reviewed absolute installation.")
    for directory in TOOL.parents:
        checked_path(directory, owner, directory=True)
    for name in MODULES:
        checked_path(TOOL.with_name(name), owner)


def launch(stage, digest, resume, manager):
    job = service_name("memoir-native-release-" + digest[:12] + "-" + secrets.token_hex(4) + ".service")
    command = ["systemd-run", "--unit=" + job, "--property=Type=exec", "--property=Restart=no",
               "--property=UMask=0077", "--setenv=PATH=" + PATH, "--",
               PYTHON, "-sEB", str(TOOL), "run-job", str(stage), digest, "--unit", job]
    if resume:
        command.append("--resume")
    manager.command(command, timeout=None)
    return {"job": job, "plan": digest, "stage": str(stage)}


def operation(stage, digest, job, resume, owner, *, lock=None, systemd=Systemd, host_type=NativeHost):
    """Only the persistent job holds the deployment locks across mutations."""
    options = {"path": lock} if lock is not None else {}
    with release_locks(job, owner=owner, **options) as descriptors:
        manager = systemd(descriptors)
        plan = open_plan(stage, digest, owner)
        require(plan["tool"] == tool_inventory(), "The release tool changed after review.")
        selection = ReleaseInput(plan["selection"])
        require(asdict(selection.identity) == plan["serviceIdentity"], "The service account identity changed.")
        host = host_type(selection, plan, stage, digest, manager, owner=owner)
        try:
            path = stage / "progress.json"
            require(os.path.lexists(path) is resume, "An existing release journal requires an explicit resume.")
            host.receipt("job", {"state": "running", "unit": job, "plan": digest, "resume": resume})
            if resume:
                require(selection.verify_sources(owner) == plan["nodeVersion"], "The reviewed Node runtime differs.")
                host.protect()
            else:
                fresh = {**build_plan(selection, manager, owner), "tool": tool_inventory()}
                require(plan_digest(json_bytes(fresh)) == digest,
                        "Preflight drifted after plan review.")
            journal = Journal(path, digest, host.units(), resume=resume)
            deploy(host.units(), host, journal)
            host.verify_serving_units()
            host.receipt("job", {"state": "complete", "unit": job, "plan": digest})
        except Exception as error:
            reason = str(error) if isinstance(error, ReleaseRefused) else type(error).__name__
            host.receipt("job", {"state": "refused", "unit": job, "plan": digest, "reason": reason})
            raise


def handle(args, owner):
    if args.command == "inventory":
        return inventory_from_archive(args.archive)
    require(owner == 0 and sys.platform.startswith("linux"),
            "The native release host command requires a Linux release administrator.")
    stage = private_stage(absolute(args.stage), owner)
    manager = Systemd()
    if args.command == "stage":
        selection = ReleaseInput(private_json(stage / "selection.json", owner))
        with release_locks("staging native release", owner=owner):
            staged = stage_source(stage, selection, owner)
        return {"source": str(staged), "commit": selection.commit}
    if args.command == "preflight":
        selection = ReleaseInput(private_json(stage / "selection.json", owner))
        with release_locks(None, owner=owner):
            plan = build_plan(selection, manager, owner)
            plan["tool"] = tool_inventory()
            save_new(stage / "plan.json", plan)
        choice = plan["client"]
        return {"plan": plan_digest(json_bytes(plan)), "candidate": selection.commit, "units": list(plan["units"]),
                "client": choice["decision"] if choice is not None else None}
    if args.command == "status":
        return job_status(stage, owner, manager)
    if args.command == "answer":
        contexts = {}
        for answer in args.context:
            memoir, separator, context = answer.partition("=")
            require(separator and memoir not in contexts, "Supply each context as MEMOIR=CONTEXT.")
            contexts[memoir] = context
        job = private_json(stage / "job.json", owner)
        state = manager.state(job["unit"])
        require(job["state"] == "running" and state["ActiveState"] == "active" and int(state["MainPID"]) > 0,
                "There is no running account check.")
        AccountCheck.answer(stage, args.request, args.release, args.invocation, contexts, reject=args.reject)
        return {"answer": "recorded", "request": args.request}

    plan = open_plan(stage, args.plan, owner)
    if args.command == "launch":
        safe_tool(owner)
        require(plan["tool"] == tool_inventory(), "The release tool changed after review.")
        with release_locks(None, owner=owner):
            require((stage / "progress.json").exists() is args.resume,
                    "Inspect the retained progress before choosing whether to resume.")
        return launch(stage, args.plan, args.resume, manager)
    if args.command == "run-job":
        safe_tool(owner)
        job = service_name(args.unit)
        state = manager.state(job)
        require(re.fullmatch(r"[a-f0-9]{32}", os.environ.get("INVOCATION_ID", ""))
                and state["InvocationID"] == os.environ["INVOCATION_ID"] and state["MainPID"] == str(os.getpid()),
                "Start this operation with the release command's systemd job.")
        operation(stage, args.plan, job, args.resume, owner)
        return {"job": job, "result": "complete"}

    selection = ReleaseInput(plan["selection"])
    with release_locks(None, owner=owner):
        require(plan["tool"] == tool_inventory() and asdict(selection.identity) == plan["serviceIdentity"],
                "The release tool or service account changed after review.")
        require(selection.verify_sources(owner) == plan["nodeVersion"], "The reviewed Node runtime differs.")
        host = NativeHost(selection, plan, stage, args.plan, manager, owner=owner)
        journal = Journal(stage / "progress.json", args.plan, host.units(), resume=True)
        name = label(args.unit)
        require(journal.progress.get(name) == "updating", "Select the exact interrupted teaching update.")
        unit = next(unit for unit in host.units() if unit.name == name)
        evidence = host.recovery_evidence(unit)
        digest = plan_digest(json_bytes(evidence))
        if args.command == "approve-forward":
            require(sha(args.evidence) == digest, "Durable evidence changed after review.")
            save_new(stage / (name + "-reviewed-forward.json"), evidence)
        return {"evidenceSha256": digest, **evidence}


def main():
    args = arguments().parse_args()
    try:
        print(json.dumps(handle(args, os.geteuid()), indent=2))
    except ReleaseRefused as error:
        print(f"Native release refused: {error}", file=sys.stderr)
        return 1
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as error:
        print(f"Native release could not complete ({type(error).__name__}). Inspect the private stage and job.",
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
