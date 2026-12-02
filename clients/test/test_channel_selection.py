import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("selector", ROOT / "tools/prepare-channel.py")
selector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(selector)

COMMIT = "0123456789abcdef0123456789abcdef01234567"


class ChannelSelectionTest(unittest.TestCase):
    """The channel helper asks GitHub with fictional `curl` and `gh` programs: no network."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.bin = Path(temp.name).resolve()
        self.calls = self.bin / "calls"
        # Only these programs exist for the helper: an absent one is really absent.
        path = mock.patch.dict(os.environ, {"PATH": str(self.bin)})
        path.start()
        self.addCleanup(path.stop)

    def program(self, name, body):
        script = self.bin / name
        script.write_text(f"#!/bin/sh\nprintf '%s\\n' \"{name} $*\" >> '{self.calls}'\n{body}\n")
        script.chmod(0o700)

    def called(self):
        return self.calls.read_text().splitlines() if self.calls.exists() else []

    def test_a_public_repository_is_selected_without_the_github_cli(self):
        self.program("curl", f"printf '%s' '{{\"sha\":\"{COMMIT}\"}}'")
        self.assertEqual(selector.selection("development"), ("main", COMMIT))
        (call,) = self.called()
        self.assertTrue(call.startswith("curl ") and call.endswith(
            "https://api.github.com/repos/memoir-software/memoir/commits/main"), call)
        self.assertNotIn("uthorization", call)

    def test_a_signed_in_github_cli_is_not_asked_when_github_answers_without_it(self):
        self.program("curl", "printf '%s' '{\"total_count\":0,\"workflow_runs\":[]}'")
        self.program("gh", "printf '%s' '{\"workflow_runs\":[\"from gh\"]}'")
        self.assertEqual(selector.api("actions/workflows/scripted-pr-checks.yml/runs?per_page=1")["workflow_runs"], [])
        self.assertEqual([call.split()[0] for call in self.called()], ["curl"])

    def test_a_private_repository_is_asked_again_through_the_github_cli(self):
        self.program("curl", "echo 'curl: (22) The requested URL returned error: 404' >&2\nexit 22")
        self.program("gh", f"printf '%s' '{{\"sha\":\"{COMMIT}\"}}'")
        self.assertEqual(selector.api("commits/main"), {"sha": COMMIT})
        self.assertEqual(self.called()[1], "gh api --hostname github.com repos/memoir-software/memoir/commits/main")

    def test_the_github_cli_alone_still_serves_a_machine_without_curl(self):
        self.program("gh", f"printf '%s' '{{\"sha\":\"{COMMIT}\"}}'")
        self.assertEqual(selector.api("commits/main"), {"sha": COMMIT})

    def test_no_answer_says_what_each_route_reported_and_what_to_do(self):
        self.program("curl", "echo 'curl: (22) The requested URL returned error: 403' >&2\nexit 22")
        with self.assertRaises(ValueError) as refused:
            selector.selection("stable")
        message = str(refused.exception)
        for part in ("releases/latest", "curl answered: curl: (22) The requested URL returned error: 403",
                     "The GitHub CLI is not installed", "needs no account", "gh auth login"):
            self.assertIn(part, message)
        self.program("gh", "echo 'To get started with GitHub CLI, please run:  gh auth login' >&2\nexit 4")
        with self.assertRaises(ValueError) as refused:
            selector.api("commits/main?ignored=1")
        self.assertIn("The GitHub CLI answered: To get started with GitHub CLI, please run:  gh auth login",
                      str(refused.exception))
        self.assertNotIn("ignored", str(refused.exception))


if __name__ == "__main__":
    unittest.main()
