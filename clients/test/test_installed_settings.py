import importlib.util
import json
from pathlib import Path
import shutil
import plistlib
import subprocess
import sys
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
            self.assertEqual(len(set(paths.values())), 5)
            self.assertEqual(installer.read(paths["menu"]), {"accountsFile": str(legacy), "accounts": ["north", "south"]})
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

    def test_application_links_withdraw_only_the_installers_own_menu_entry(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp).resolve()
            root, generation = home / "root", home / "root/generations/one"
            generation.mkdir(parents=True)
            for name in ("Atlas", "Orb"):
                (generation / ("Memoir " + name + ".app")).mkdir()
            original, installer.Path.home = installer.Path.home, classmethod(lambda cls: home)
            try:
                entry = home / "Applications/Memoir Menu.app"
                installer.application_links(root, generation, None, None, install=True)
                self.assertFalse(entry.is_symlink())
                (generation / "Memoir Menu.app").mkdir()
                installer.application_links(root, generation, generation, None, install=True)
                self.assertEqual(Path(entry.readlink()), root / "current/Memoir Menu.app")
                (generation / "Memoir Menu.app").rmdir()
                installer.application_links(root, generation, generation, None, install=True)
                self.assertFalse(entry.is_symlink())
                entry.mkdir()   # someone's own app of that name is left alone
                installer.application_links(root, generation, generation, None, install=True)
                self.assertTrue(entry.is_dir())
                (generation / "Memoir Menu.app").mkdir()
                with self.assertRaisesRegex(ValueError, "Unrelated application"):
                    installer.application_links(root, generation, generation, None)
            finally:
                installer.Path.home = original

    @unittest.skipUnless(sys.platform == "darwin" and installer.swift_toolchain()
                         and (ROOT / "clients/node_modules/esbuild").is_dir() and (ROOT / "node_modules/yaml").is_dir(),
                         "needs a Mac with the Swift toolchain and the build dependencies")
    def test_the_installer_builds_memoir_menu_on_the_installed_settings(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            generation = installer.private(root / "generation", True, True)
            node = Path(shutil.which("node")).resolve()
            settings, obsidian = root / "client-settings/menu.json", root / "current/obsidian"
            app = installer.menu_app(generation, ROOT, node, settings, obsidian)
            info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
            self.assertEqual((info["CFBundleIdentifier"], info["MemoirNode"], info["MemoirMenuSettings"], info["MemoirObsidian"]),
                             ("org.memoir.menu", str(node), str(settings), str(obsidian)))
            self.assertTrue((app / "Contents/Resources/menu/clients/menu/status.mjs").is_file())
            subprocess.run(["/usr/bin/codesign", "--verify", "--strict", str(app)], check=True)
            self.assertEqual(sorted(p.name for p in generation.iterdir()), ["Memoir Menu.app"])
            binary = (app / "Contents/MacOS/MemoirMenu").read_bytes()
            self.assertNotIn(b"MEMOIR_MENU_", binary)   # the test aids are not in an installed app
