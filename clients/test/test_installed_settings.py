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

    def test_a_new_memoirs_connection_is_accepted_and_a_bad_account_refused_before_activation(self):
        # unit-create returns exactly these fields for a new memoir: an identity and,
        # since a new memoir has no placement signing key, no placement.
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            node = shutil.which("node")
            connection = root / "client.json"
            account = {"name": "my-memoir", "endpoint": "http://127.0.0.1:4319/v1/commands",
                       "token": "fictional-owner-token", "identity": "m_" + "0" * 32, "startup": True}
            installer.record(connection, {"connections": [account]})
            paths, signins = installer.independent_settings(root, ROOT, node, connection, None)
            self.assertEqual(signins, [account])
            query = """import {selectedAccounts} from './src/client-accounts.ts';
import {readPrivateConfiguration} from './src/private-configuration.ts';
import {loadConnection} from './clients/common/accounts.mjs';
const [menu, atlas] = process.argv.slice(1);
console.log(JSON.stringify([selectedAccounts(readPrivateConfiguration(menu), menu), [...loadConnection(atlas).routes]]));"""
            selected, routes = json.loads(subprocess.check_output(
                [node, "--input-type=module", "-e", query, paths["menu"], paths["atlas"]], cwd=ROOT))
            pinned = {k: account[k] for k in ("endpoint", "token", "identity")}
            self.assertEqual(selected, [{"name": "my-memoir", **pinned}])
            self.assertEqual(routes, [["my-memoir", pinned]])

            # What only the shared format refuses stops the installer, with words about the file.
            installer.record(connection, {"connections": [{**account, "endpoint": "http://127.0.0.1:4319/mcp"}]})
            with self.assertRaisesRegex(ValueError, "cannot use the accounts in " + str(connection)):
                installer.independent_settings(root, ROOT, node, connection, None)

    def test_a_refused_check_leaves_no_settings_behind_and_names_a_stale_selection(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            node = shutil.which("node")
            connection = root / "client.json"
            good = {"name": "workshop", "endpoint": "http://127.0.0.1:4319/v1/commands", "token": "fictional-one"}
            proxied = {"name": "studio", "endpoint": "http://127.0.0.1:4319/mcp", "token": "fictional-two"}
            installer.record(connection, {"connections": [good, proxied]})
            with self.assertRaisesRegex(ValueError, "cannot use the accounts in " + str(connection)) as refusal:
                installer.independent_settings(root, ROOT, node, connection, None)
            self.assertNotIn("already there", str(refusal.exception))
            self.assertEqual(list((root / "client-settings").iterdir()), [])
            # The corrected file meets fresh settings: nothing of the refused attempt still names the account.
            installer.record(connection, {"connections": [good]})
            paths, _ = installer.independent_settings(root, ROOT, node, connection, None)
            self.assertEqual({installer.read(path)["accounts"][0] for path in paths.values()}, {"workshop"})

            # Settings kept from an installation whose accounts file has since lost an account are named.
            installer.record(connection, {"connections": [good, {**proxied, "endpoint": good["endpoint"]}]})
            installer.record(paths["orb"], {"accountsFile": str(connection), "accounts": ["workshop", "studio"]})
            installer.independent_settings(root, ROOT, node, connection, None)
            installer.record(connection, {"connections": [good]})
            with self.assertRaisesRegex(ValueError, str(paths["orb"]) + ", a settings file that was already there. It selects studio,"):
                installer.independent_settings(root, ROOT, node, connection, None)
            self.assertEqual(len(list((root / "client-settings").iterdir())), 5)   # kept files are not removed

    def test_the_check_refuses_what_the_viewers_own_loader_refuses(self):
        # The shared format compares a placement's address as written; Atlas and Orb compare the normalised address.
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            node = shutil.which("node")
            key = json.loads(subprocess.check_output([node, "-e", "console.log(JSON.stringify(require('node:crypto')"
                             ".generateKeyPairSync('ec',{namedCurve:'P-256'}).publicKey.export({format:'jwk'})))"]))
            memoir, connection = "m_" + "a" * 32, root / "client.json"
            for endpoint, accepted in (("https://memoir.example/v1/commands", True), ("https://Memoir.Example/v1/commands", False)):
                placement = {"memoir": memoir, "generation": 1, "placement": "c" * 64,
                             "publicKey": {k: key[k] for k in ("kty", "crv", "x", "y")}, "address": {"endpoint": endpoint, "sequence": 0}}
                installer.record(connection, {"connections": [{"name": "workshop", "endpoint": endpoint, "token": "fictional-one",
                                                               "identity": memoir, "placement": placement}]})
                if accepted:
                    installer.independent_settings(root, ROOT, node, connection, None)
                else:
                    with self.assertRaisesRegex(ValueError, "cannot use the accounts in " + str(connection)):
                        installer.independent_settings(root, ROOT, node, connection, None)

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
