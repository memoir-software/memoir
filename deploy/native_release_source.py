"""Bind staged native runtime files to exact tested Git releases."""

from hashlib import file_digest
import json
import os
from pathlib import Path
import re
from shutil import copyfileobj
import stat
import subprocess
import tarfile
import tempfile

from native_release import require, write_atomic


DIRECTORIES = ("src", "instructions", "deploy", "public")
PACKAGE_FILES = ("package.json", "package-lock.json")


def is_sha(value, length=64):
    return isinstance(value, str) and re.fullmatch(rf"[0-9a-f]{{{length}}}", value) is not None


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def runtime_file(name: str) -> bool:
    return (name == "LICENSE.md" or name in PACKAGE_FILES or name.split("/")[0] in DIRECTORIES
            and "/" in name and str(Path(name)) == name and ".." not in Path(name).parts)


def archive_inventory(archive: tarfile.TarFile):
    """Select runtime files without accepting links, collisions or traversal."""
    selected = {}
    for item in archive:
        root, separator, name = item.name.partition("/")
        if root != "next" or not separator or not runtime_file(name) or item.isdir():
            continue
        require(item.isfile() and name not in selected, f"Unsupported runtime archive member: {name}")
        selected[name] = item
    require(all(name in selected for name in PACKAGE_FILES) and
            all(any(name.startswith(section + "/") for name in selected)
                for section in ("src", "instructions", "deploy")),
            "Archive does not contain the native runtime.")
    return selected


def inventory_from_archive(path: Path) -> dict[str, str]:
    with tarfile.open(path, "r:") as archive:
        return {
            name: file_digest(archive.extractfile(item), "sha256").hexdigest()
            for name, item in sorted(archive_inventory(archive).items())
        }


def stage_release(archive_path: Path, release_root: Path, commit: str, files: dict[str, str],
                  dependency_root: Path, group: int, *, owner=0, release_owner=None) -> Path:
    """Publish an exact new package without overwriting a retained release."""
    require(is_sha(commit, 40), "Expected an exact commit to stage.")
    parent_owner = owner if release_owner is None else release_owner
    release_parent = checked_path(release_root, parent_owner, directory=True)
    require(parent_owner == owner or not release_parent.st_mode & 0o077,
            "A service-owned release directory must be private to that service.")
    target = release_root / commit / "next"
    if os.path.lexists(target.parent):
        verify_source(target, commit, files, dependency_root, owner=owner)
        return target

    with tempfile.TemporaryDirectory(prefix=".native-release-", dir=release_root) as scratch:
        package = Path(scratch) / commit / "next"
        package.mkdir(parents=True)
        with tarfile.open(archive_path, "r:") as archive:
            members = archive_inventory(archive)
            require(members.keys() == files.keys(), "Archive inventory differs from the source manifest.")
            for name, item in members.items():
                path = package / name
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open("xb") as output, archive.extractfile(item) as source:
                    copyfileobj(source, output)
                    os.fchown(output.fileno(), owner, group)
                    os.fchmod(output.fileno(), 0o750 if item.mode & 0o111 else 0o640)
        write_atomic(package / "RELEASE", (commit + "\n").encode(), mode=0o640, owner=(owner, group))
        pool = dependency_root / files["package-lock.json"][:16] / "node_modules"
        (package / "node_modules").symlink_to(pool)
        directories = (path for path in package.rglob("*") if not path.is_symlink() and path.is_dir())
        for directory in (package.parent, package, *directories):
            os.chown(directory, owner, group)
            directory.chmod(0o750)
        verify_source(package, commit, files, dependency_root, owner=owner)
        require(not os.path.lexists(target.parent), "The candidate release appeared during staging.")
        package.parent.rename(target.parent)
    return target


def checked_path(path: Path, owner: int, *, directory=False, predecessor_group=None):
    info = path.lstat()
    require((stat.S_ISDIR if directory else stat.S_ISREG)(info.st_mode)
            and path.resolve(strict=True) == path and info.st_uid == owner
            and not info.st_mode & 0o002
            and (not info.st_mode & 0o020 or info.st_gid == predecessor_group),
            f"Unexpected runtime file identity: {path.name}")
    return info


def verify_source(root: Path, commit: str, files: dict[str, str], dependency_root: Path, *,
                  owner=0, predecessor_group=None) -> str:
    require(is_sha(commit, 40) and root.name == "next" and root.parent.name == commit,
            "Expected a full commit and its immutable release directory.")
    checked_path(root, owner, directory=True, predecessor_group=predecessor_group)
    checked_path(root.parent, owner, directory=True)
    require(isinstance(files, dict) and all(name in files for name in PACKAGE_FILES)
            and all(runtime_file(name) and is_sha(sha) for name, sha in files.items()),
            "Source manifest must enumerate runtime files and checksums.")
    release = root / "RELEASE"
    checked_path(release, owner, predecessor_group=predecessor_group)
    require(release.read_bytes() in (commit.encode(), (commit + "\n").encode()),
            "Release marker differs from the tested commit.")
    actual = set(PACKAGE_FILES)
    if os.path.lexists(root / "LICENSE.md"):
        actual.add("LICENSE.md")
    for section in DIRECTORIES:
        directory = root / section
        if not os.path.lexists(directory):
            continue
        checked_path(directory, owner, directory=True, predecessor_group=predecessor_group)
        for path in directory.rglob("*"):
            if stat.S_ISDIR(path.lstat().st_mode):
                checked_path(path, owner, directory=True, predecessor_group=predecessor_group)
            else:
                actual.add(path.relative_to(root).as_posix())
    require(actual == files.keys(), "Runtime inventory differs from the tested source manifest.")
    for name, sha in files.items():
        path = root / name
        checked_path(path, owner, predecessor_group=predecessor_group)
        require(digest(path) == sha, f"Runtime content differs from the manifest: {name}")

    lock = files["package-lock.json"]
    pool = dependency_root / lock[:16]
    checked_path(pool, owner, directory=True)
    checked_path(pool / "package-lock.json", owner)
    checked_path(pool / "node_modules", owner, directory=True)
    link = root / "node_modules"
    link_info = link.lstat()
    require(stat.S_ISLNK(link_info.st_mode) and link_info.st_uid == owner
            and link.resolve(strict=True) == pool / "node_modules"
            and digest(pool / "package-lock.json") == lock,
            "Runtime dependencies do not use the pinned dependency pool.")
    return lock


def verify_node(node: Path, package: Path) -> str:
    data = json.loads(package.read_bytes())
    require(data.get("memoirRuntime") == "unit", "The candidate must declare the native runtime.")
    supported = re.fullmatch(r">=(\d+)\.(\d+)\.(\d+) <(\d+)", data.get("engines", {}).get("node", ""))
    result = subprocess.run([node, "--version"], check=True, capture_output=True, text=True, timeout=10)
    version = result.stdout.strip()
    installed = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", version)
    require(supported is not None and installed is not None, "Unsupported Node version declaration or runtime.")
    actual = tuple(map(int, installed.groups()))
    lower = tuple(map(int, supported.groups()[:3]))
    upper = int(supported[4])
    require(lower <= actual and actual[0] < upper, "Node is outside the candidate's supported version range.")
    return version


def verify_test_gate(gate: dict, commit: str, lock: str):
    require(gate.get("commit") == commit and gate.get("lockSha256") == lock
            and type(gate.get("typecheckExitCode")) is int and gate["typecheckExitCode"] == 0
            and gate.get("fullCoverageComplete") is True
            and all(is_sha(gate.get(field)) for field in ("fullLogSha256", "comparisonSha256")),
            "The selected commit and dependency lock need exact typecheck and full-suite receipts.")
    failed = gate.get("failed")
    require(type(failed) is int and failed == 0
            and type(gate.get("addedFailureOccurrences")) is int and gate["addedFailureOccurrences"] == 0,
            "The complete required scripted suite must have zero failures.")
