#!/usr/bin/env python3
"""Prepare a fixed Memoir code directory from the chosen distribution channel."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

REPOSITORY = "memoir-software/memoir"
ORIGIN = f"https://github.com/{REPOSITORY}.git"
WORKFLOW = "scripted-pr-checks.yml"


def output(*command, cwd=None):
    return subprocess.check_output(command, cwd=cwd, text=True).strip()


def attempt(*command):
    try:
        done = subprocess.run(command, capture_output=True, text=True)
    except OSError:
        return None, "is not installed"
    if done.returncode:
        return None, "answered: " + (done.stderr.strip().splitlines() or [f"exit {done.returncode}"])[-1]
    return done.stdout, None


def api(route):
    # A public repository answers without credentials, so the installation needs no GitHub
    # account. A private one, or an address that has used up GitHub's hourly allowance for
    # anonymous requests, is asked again through a signed-in GitHub CLI when there is one.
    answer, anonymous = attempt(
        "curl", "--silent", "--show-error", "--fail", "--location", "--proto", "=https", "--max-time", "30",
        "--header", "Accept: application/vnd.github+json", f"https://api.github.com/repos/{REPOSITORY}/{route}")
    if answer is None:
        answer, signed = attempt("gh", "api", "--hostname", "github.com", f"repos/{REPOSITORY}/{route}")
    if answer is None:
        raise ValueError(
            f"GitHub gave no answer about {REPOSITORY} ({route.split('?')[0]}). Without credentials, curl {anonymous}. "
            f"The GitHub CLI {signed}. A public repository needs no account: check the network, or wait an hour "
            "if this address has used up GitHub's anonymous allowance. A private repository needs `gh auth login`")
    return json.loads(answer)


def selection(channel):
    if channel == "development":
        return "main", api("commits/main")["sha"]
    release = api("releases/latest")
    tag = release["tag_name"]
    if release["draft"] or release["prerelease"] or not re.fullmatch(r"v(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}", tag):
        raise ValueError("Latest published release has no stable version tag.")
    ref = "refs/tags/" + tag
    refs = dict(line.split()[::-1] for line in output(
        "git", "ls-remote", "--exit-code", ORIGIN, ref, ref + "^{}"
    ).splitlines())
    return tag, refs.get(ref + "^{}", refs[ref])


def successful_check(source, commit):
    tree = output("git", "rev-parse", "HEAD^{tree}", cwd=source)
    # The PR workflow checks out the contributor's head. A merge can reuse
    # that result only when its committed tree is byte-identical.
    for candidate in output("git", "rev-list", "--parents", "-n", "1", commit, cwd=source).split():
        if output("git", "rev-parse", candidate + "^{tree}", cwd=source) != tree:
            continue
        runs = api(f"actions/workflows/{WORKFLOW}/runs?head_sha={candidate}&per_page=1")["workflow_runs"]
        if runs:
            run = runs[0]
            if run["head_sha"] == candidate and run["status"] == "completed" and run["conclusion"] == "success":
                return run["html_url"]
    raise ValueError("Current main has no successful scripted check for this tree.")


def prepare(channel, destination, expected):
    destination = destination.absolute()
    ref, commit = selection(channel)
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or (expected and expected != commit):
        raise ValueError("Selected commit differs from the expected revision.")
    version = output("node", "-p", "process.versions.node").split(".")
    if version[0] != "24" or int(version[1]) < 4:
        raise ValueError("Use Node 24.4 or later in series 24.")
    destination.mkdir(mode=0o700)  # Exclusive, including for concurrent runs.
    with tempfile.TemporaryDirectory() as scratch:
        source = destination if channel == "development" else Path(scratch) / "source"
        subprocess.run(["git", "clone", "--depth=2", "--single-branch", "--branch", ref, ORIGIN, str(source)], check=True)
        if output("git", "rev-parse", "HEAD", cwd=source) != commit:
            raise ValueError("The selected ref changed during the clone.")
        if channel == "development":
            check = successful_check(source, commit)
            subprocess.run(["git", "checkout", "--detach", commit], cwd=source, check=True)
            code = source
        else:
            check = None
            stamp = f"{ref} {commit}"
            with tempfile.TemporaryFile() as archive:
                subprocess.run(["bash", str(source / "deploy/release-archive.sh"), str(source), commit, stamp],
                               stdout=archive, check=True)
                archive.seek(0)
                subprocess.run(["tar", "-xf", "-", "-C", str(destination)], stdin=archive, check=True)
            code = destination / "next"
            if (code / "RELEASE").read_text().strip() != stamp:
                raise ValueError("The extracted release stamp differs from the selected tag and commit.")
        subprocess.run(["npm", "ci", "--no-audit", "--no-fund"], cwd=code, stdout=sys.stderr, check=True)
        if selection(channel) != (ref, commit):
            raise ValueError("The channel changed during preparation. Select it again in a new directory.")
    return {"channel": channel, "ref": ref, "commit": commit, "code": str(code), "scriptedCheck": check}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("channel", choices=["stable", "development"])
    parser.add_argument("destination", type=Path, help="new directory under an existing parent")
    parser.add_argument("--expect", metavar="FULL_COMMIT", help="require this exact reviewed commit")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        print(json.dumps(prepare(args.channel, args.destination, args.expect), indent=2))
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Preparation failed: {error}. Preserve any partial destination for inspection.")
