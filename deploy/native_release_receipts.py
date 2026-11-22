"""Bounded native metadata and validation of closed release backup receipts."""

import json
import os
from pathlib import Path
import re
import stat

from native_release import require
from native_release_source import digest, is_sha


# Use the checked-out release's private metadata interfaces. Filter the private
# incident result before it crosses the service account boundary.
UNIT_INSPECTION = """
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
const [root, unit] = process.argv.slice(1);
const from = name => import(pathToFileURL(join(root, 'src', name)));
const {inspectUnit} = await from('unit-inspection.ts');
const {RecoveryInspection} = await from('recovery-inspection.ts');
const {loadSystem} = await from('system.ts');
const {digest} = await from('store.ts');
const {resolveJson} = await from('content.ts');
const observation = inspectUnit(unit);
const database = join(unit, 'unit.sqlite');
const recovery = new RecoveryInspection(database);
try {
  const activeIncident = recovery.list('incidents', 0, 1).items.length !== 0;
  const expectedTeaching = digest(JSON.stringify(loadSystem()));
  const db = new DatabaseSync(database, {readOnly:true});
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000');
    const row = db.prepare("SELECT rowid AS ordinal, id, data, refs FROM records WHERE kind='unit-teaching-update' AND memoir='system' AND state='finished' ORDER BY rowid DESC LIMIT 1").get();
    const update = row && resolveJson(db, row);
    const latestUpdate = update ? {row:row.ordinal, id:row.id, release:update.release, mode:update.mode,
      oldRelease:update.oldRelease, newRelease:update.newRelease, backupSha256:update.backup?.sha256} : null;
    console.log(JSON.stringify({...observation, activeIncident, expectedTeaching, latestUpdate}));
  } finally {
    db.close();
  }
} finally {
  recovery.close();
}
"""


def inspect_unit(manager, user: str, node: Path, source: Path, directory: Path):
    output = manager.command(["runuser", "-u", user, "--", node, "--no-warnings", "--input-type=module",
                              "--eval", UNIT_INSPECTION, "--", source, directory])
    result = json.loads(output)
    placement = result["localPlacement"]
    require(result["embeddedLifecycle"] == "active" and placement["headMatchesSelected"] is True
            and placement["hold"] is None and placement["retired"] is False and placement["deleted"] is False
            and result["holds"] == {"restore": False, "integrity": False, "development": False}
            and result["activeIncident"] is False and is_sha(result["expectedTeaching"])
            and isinstance(result["teachingMatchesCheckout"], bool),
            "Native placement, teaching metadata, incident or hold requires investigation.")
    return result


def verify_backup_bytes(database: Path, evidence: dict):
    info = database.lstat()
    require(stat.S_ISREG(info.st_mode) and not info.st_mode & 0o077 and info.st_nlink == 1
            and database.resolve(strict=True) == database
            and not any(os.path.lexists(str(database) + suffix) for suffix in ("-wal", "-shm", "-journal")),
            "Verified backup must be a closed private database file.")
    require(is_sha(evidence.get("sha256")) and type(evidence.get("bytes")) is int
            and info.st_size == evidence["bytes"] and digest(database) == evidence["sha256"],
            "Backup bytes differ from its validated receipt.")
    return {"sha256": evidence["sha256"], "bytes": info.st_size}


def verify_routine_backup(rotation: Path, receipt: dict, expected: dict):
    sequence = receipt.get("sequence")
    require(receipt.get("state") in ("backed_up", "unchanged") and type(sequence) is int
            and 0 < sequence < 10**12, "Routine backup did not return a supported result.")
    snapshot = rotation / f"backup-{sequence:012d}"
    summary = snapshot / "manifest.json"
    require(summary.resolve(strict=True) == summary and stat.S_ISREG(summary.lstat().st_mode)
            and summary.stat().st_size <= 256 * 1024, "Missing exact routine backup manifest.")
    manifest = json.loads(summary.read_bytes())["manifest"]
    check = manifest["dataCheck"]
    require(manifest["state"] == "complete" and manifest["sequence"] == sequence
            and manifest["database"] == receipt["database"]
            and check["executableSchema"] == "matches-checkout"
            and check["activeIncidents"] == 0 and check["holds"] == []
            and check["embedded"] == {"memoir": expected["memoir"], "generation": expected["generation"],
                                       "lifecycle": "active"},
            "Routine backup lacks matching schema, placement or clean-incident evidence.")
    return {"state": receipt["state"], "sequence": sequence,
            **verify_backup_bytes(snapshot / "database.sqlite", manifest["database"])}


def verify_teaching_update(directory: Path, receipt: dict, commit: str, previous: str, candidate: str):
    require(receipt["state"] == "updated" and receipt["mode"] == "routine" and receipt["release"] == commit
            and receipt["oldRelease"] == previous and receipt["newRelease"] == candidate
            and previous != candidate and receipt["faultedTasks"] == [] and receipt["heldForReview"] == []
            and receipt["staleOwnerCleared"] is False,
            "The offline teaching update needs operator investigation before processing resumes.")
    backup = receipt["backup"]
    file = Path(backup["file"])
    require(file.parent == directory / "backups", "Update backup is outside the selected unit.")
    verified = verify_backup_bytes(file, backup)
    check_update_checksum(file, verified["sha256"])
    return verified


def check_update_checksum(file, sha):
    checksum = file.with_suffix(file.suffix + ".sha256")
    require(checksum.resolve(strict=True) == checksum and stat.S_ISREG(checksum.lstat().st_mode)
            and checksum.stat().st_size <= 1024
            and checksum.read_text().split()[:1] == [sha],
            "Update backup does not agree with its retained checksum.")


def verify_recovered_update(directory: Path, sha: str):
    """Find the one closed backup named by a new durable update record."""
    require(is_sha(sha), "No valid backup checksum in the retained update record.")
    sidecars = list((directory / "backups").glob("*.sqlite.sha256"))
    require(len(sidecars) <= 99, "Update backup inventory exceeds the routine retention bound.")
    matches = []
    for checksum in sidecars:
        require(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.sqlite\.sha256", checksum.name)
                and stat.S_ISREG(checksum.lstat().st_mode)
                and checksum.resolve(strict=True) == checksum
                and checksum.stat().st_size <= 1024, "Unexpected retained update backup checksum.")
        if checksum.read_text().split()[:1] == [sha]:
            matches.append(checksum.with_suffix(""))
    require(len(matches) == 1, "Retained update record does not identify one exact available backup.")
    file = matches[0]
    return verify_backup_bytes(file, {"sha256": sha, "bytes": file.lstat().st_size})
