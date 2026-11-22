"""Exact source-path switches for the native absolute systemd profile."""

from dataclasses import dataclass
from hashlib import sha256
import os
from pathlib import Path
import re
import stat

from native_release import require, write_atomic


def literal_path(path: str) -> bytes:
    require(re.fullmatch(r"/[A-Za-z0-9_./-]+", path) and str(Path(path)) == path
            and os.path.normpath(path) == path and not path.startswith("//"),
            "Expected a normalized absolute path without systemd substitutions.")
    return path.encode("ascii")


def fingerprint(data: bytes) -> str:
    return sha256(data).hexdigest()


def read_profile(path: Path, owner: int) -> tuple[bytes, os.stat_result]:
    require(path.resolve(strict=True) == path, f"Profile path is not canonical: {path.name}")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_uid == owner
                and not info.st_mode & 0o7022 and info.st_nlink == 1
                and info.st_size <= 256 * 1024,
                f"Profile has unsupported ownership, permissions or size: {path.name}")
        return stream.read(), info


@dataclass(frozen=True)
class ProfileEdit:
    path: str
    before: str
    after: str
    uid: int
    gid: int
    mode: int

    def read(self) -> bytes:
        data, info = read_profile(Path(self.path), self.uid)
        require((info.st_uid, info.st_gid, stat.S_IMODE(info.st_mode)) == (self.uid, self.gid, self.mode),
                f"Profile ownership or mode changed: {Path(self.path).name}")
        return data


@dataclass(frozen=True)
class SourceSwitch:
    previous: str
    candidate: str
    edits: tuple[ProfileEdit, ...]

    def pattern(self):
        # Match the package root as one absolute path prefix, not a longer
        # filename or a substring of another absolute path.
        return re.compile(rb"(?<![A-Za-z0-9_./-])" + re.escape(literal_path(self.previous))
                          + rb"(?=/|[ \t\r]|$)", re.MULTILINE)

    def selected_contents(self, edit: ProfileEdit, *, recovering=False) -> tuple[bytes, bool]:
        data = edit.read()
        actual = fingerprint(data)
        if recovering and actual == edit.after:
            return data, False
        require(actual == edit.before, f"Profile changed after review: {Path(edit.path).name}")
        replacement = self.pattern().sub(literal_path(self.candidate), data)
        require(fingerprint(replacement) == edit.after, f"Planned rewrite differs: {Path(edit.path).name}")
        return replacement, True


def plan_switch(paths: tuple[Path, ...], previous: str, candidate: str,
                node: str, script: str, *, owner=0) -> SourceSwitch:
    old, new = literal_path(previous), literal_path(candidate)
    require(old != new, "The previous and candidate releases must differ.")
    require(paths and len(set(paths)) == len(paths), "Expected distinct systemd profile files.")
    command = literal_path(node) + b" " + old + b"/src/" + script.encode("ascii")
    exec_start = re.compile(rb"ExecStart=" + re.escape(command) + rb"(?:[ \t].*)?")
    pattern = SourceSwitch(previous, candidate, ()).pattern()
    edits = []
    working = starts = 0
    for path in paths:
        data, info = read_profile(path, owner)
        for line in data.splitlines():
            occurrences = pattern.findall(line)
            if not occurrences:
                continue
            require(len(occurrences) == 1, f"Repeated predecessor path: {path.name}")
            if line == b"WorkingDirectory=" + old:
                working += 1
            elif exec_start.fullmatch(line) and not line.endswith(b"\\"):
                starts += 1
            else:
                require(False, f"Unexpected predecessor directive: {path.name}")
        replacement = pattern.sub(new, data)
        if replacement != data:
            edits.append(ProfileEdit(str(path), fingerprint(data), fingerprint(replacement),
                                     info.st_uid, info.st_gid, stat.S_IMODE(info.st_mode)))
    require((working, starts) == (1, 1), "Expected one exact WorkingDirectory and one exact ExecStart.")
    return SourceSwitch(previous, candidate, tuple(edits))


def install_switches(switches: tuple[SourceSwitch, ...]):
    files = [edit.path for switch in switches for edit in switch.edits]
    require(len(set(files)) == len(files), "A profile file belongs to multiple source switches.")
    # Validate every original before touching any file. During forward
    # recovery we can also recognize a file this same plan already installed.
    for switch in switches:
        for edit in switch.edits:
            switch.selected_contents(edit, recovering=True)
    for switch in switches:
        for edit in switch.edits:
            replacement, changed = switch.selected_contents(edit, recovering=True)
            if changed:
                write_atomic(Path(edit.path), replacement, mode=edit.mode, owner=(edit.uid, edit.gid))
