import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("installer", ROOT / "tools/install-mac.py")
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class SettingsTest(unittest.TestCase):
    def test_the_installer_follows_the_viewer_layout_of_the_selected_release(self):
        with tempfile.TemporaryDirectory() as temp:
            earlier, current = Path(temp) / "earlier", Path(temp) / "current"
            (earlier / "visualizations/atlas").mkdir(parents=True)
            (earlier / "clients/obsidian").mkdir(parents=True)
            (current / "clients/atlas").mkdir(parents=True)
            self.assertEqual(installer.viewers_root(earlier), "visualizations")
            self.assertEqual(installer.viewers_root(current), "clients")
            self.assertIn("'./visualizations/atlas/server.mjs'", installer.load_probe(earlier))
        self.assertEqual(installer.viewers_root(ROOT), "clients")

    def test_installed_clients_keep_independent_selections_and_original_signins(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            node = shutil.which("node")
            legacy = root / "connections.json"
            accounts = [{"name": name, "endpoint": "http://localhost:4001/v1/commands",
                         "token": "fictional-" + name, "startup": name == "north"} for name in ("north", "south")]
            installer.record(legacy, {"connections": accounts})
            manifest = root / "menu.json"
            for account in accounts:
                installer.record(root / (account["name"] + ".json"), account)
            installer.record(manifest, {"connections": {a["name"]: a["name"] + ".json" for a in accounts}})
            menu = root / "settings.json"
            installer.record(menu, {"atlas": {"source": str(ROOT / "clients/atlas"), "connection": str(manifest)},
                                    "obsidianFolder": str(root / "vault"), "obsidianMemoirs": []})
            paths, signins = installer.independent_settings(root, ROOT, node, legacy, menu)
            self.assertEqual(len(set(paths.values())), 4)
            self.assertEqual(installer.read(paths["mcp"])["startup"], ["north"])
            self.assertEqual(installer.read(paths["obsidian"])["memoirs"], [])
            for path in paths.values():
                self.assertEqual(installer.read(path)["accountsFile"], str(legacy))
                self.assertNotIn("fictional-", path.read_text())

            installer.record(paths["atlas"], {"accountsFile": str(legacy), "accounts": ["south"]})
            installer.independent_settings(root, ROOT, node, legacy, menu)
            self.assertEqual(installer.read(paths["orb"])["accounts"], ["north", "south"])
            generation = installer.private(root / "generation", True, True)
            view, _ = installer.prepare_menu(generation, legacy, paths["atlas"], menu, ROOT, node, signins)
            query = """import {loadConnection} from './clients/atlas/server.mjs';
console.log(JSON.stringify([...loadConnection(process.argv[1]).routes.keys()]));"""
            result = subprocess.check_output([node, "--input-type=module", "-e", query, view], cwd=ROOT)
            self.assertEqual(json.loads(result), ["south"])
            self.assertEqual(installer.read(legacy), {"connections": accounts})
