#!/usr/bin/env python3
"""Exercise the fixed private-source operator as a separate Unix identity on the disposable Linux CI runner."""
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile


def run(args, *, body=None, expect=True):
    result = subprocess.run(list(map(str, args)), input=body, capture_output=True, timeout=60)
    if (result.returncode == 0) != expect:
        raise RuntimeError(f"Unexpected exit {result.returncode} from {args[0]}.")
    return result.stdout


def write(path, value):
    with path.open("x") as file:
        json.dump(value, file)
    return path


def main():
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_OS") != "Linux":
        raise SystemExit("This check uses two existing identities on a disposable Linux Actions runner.")
    os.umask(0o077)
    node = Path(shutil.which("node")).resolve()
    repo = Path(__file__).resolve().parents[1]
    sudo = ["/usr/bin/sudo", "-n"]
    service = [*sudo, "-u", "nobody", "--"]
    with tempfile.TemporaryDirectory(prefix="memoir-fictional-identities-") as temporary:
        root = Path(temporary)
        root.chmod(0o711)
        # Only the public runtime and a fictional fixture cross this identity boundary.
        code = root / "code"
        code.mkdir(mode=0o755)
        code.chmod(0o755)
        for name in ["src", "instructions", "package.json", "node_modules"]:
            source = repo / name
            if source.is_dir():
                shutil.copytree(source, code / name, symlinks=True)
            else:
                shutil.copy2(source, code / name)
        run(["chmod", "-R", "a+rX", code])
        host, mac = root / "source", root / "other"
        for folder in [host, mac]:
            folder.mkdir()
        outside = write(mac / "sibling.json", {"fictional": True})
        run([*sudo, "chown", "nobody", host])
        unit, dest = host / "unit", mac / "unit"
        admin = [node, code / "src/local-admin.ts"]
        def service_write(name, value):
            path = host / name
            run([*service, "tee", path], body=json.dumps(value).encode())
            run([*service, "chmod", "600", path])
            return path
        def key():
            return json.loads(run([node, "-p", "JSON.stringify(require('node:crypto').generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'jwk'}))"]))
        try:
            endpoint = "http://127.0.0.1:4379/v1/commands"
            creation = service_write("new.json", {"name":"Fictional unit","account":"Fixture owner","endpoint":endpoint})
            created = json.loads(run([*service,*admin,"unit-create",unit,"fictional-creation",creation]))
            memoir = created["memoir"]
            old = json.loads(run([*service,*admin,"unit-bind",unit,service_write("bind.json",{"memoir":memoir,"generation":1,"privateKey":key()})]))
            new = key()
            selection = {"memoir":memoir,"operation":"identity-check","predecessor":old,"privateKey":new,
                         "successor":{"generation":2,"endpoint":endpoint,"publicKey":{k:v for k,v in new.items() if k != "d"}}}
            reservation = json.loads(run([*admin,"unit-private-reserve",dest,write(mac/"reserve.json",selection)]))
            request = {"memoir":memoir,"generation":1,"operation":"identity-check","successor":reservation["successor"],"processesStopped":True}
            profile = service_write("profile.json", {"source":str(unit),"request":request})
            launcher = code / "workshop-move"
            launcher.write_text("#!/bin/sh\nexec " + shlex.join(map(str,[node, code/"src/unit-private-source.ts",profile])) + ' "$@"\n')
            launcher.chmod(0o755)
            run(["cat",unit/"unit.sqlite"], expect=False)
            run([*service,"cat",outside],expect=False)
            def call(action, message, expect=True):
                return run([*service,launcher,action],body=json.dumps(message).encode(),expect=expect)
            call("challenge",{"phase":"reserved","source":str(mac)},False)
            ticket = json.loads(call("challenge",{"phase":"reserved"}))
            reply = json.loads(run([*admin,"unit-private-answer",dest,write(mac/"ticket.json",ticket)]))
            package = json.loads(call("prepare",reply))
            signed = package["signed"]["document"]
            incoming = mac / "incoming"
            incoming.mkdir()
            call("file",{"commitment":signed["commitment"],"index":-1},False)
            for index, entry in enumerate(signed["files"]):
                assert entry["path"] in {"unit.sqlite","creation"}
                (incoming / entry["path"]).write_bytes(call("file",{"commitment":signed["commitment"],"index":index}))
            run([*admin,"unit-stage",dest,write(mac/"pkg.json",package),incoming])
            ticket = json.loads(call("challenge",{"phase":"staged"}))
            reply = json.loads(run([*admin,"unit-private-answer",dest,write(mac/"staged.json",ticket)]))
            permit = write(mac/"permit.json",json.loads(call("confirm",reply)))
            activation = json.loads(run([*admin,"unit-private-activate",dest,write(mac/"activate.json",{
                "memoir":memoir,"operation":"identity-check","commitment":signed["commitment"],"processesStopped":True}),permit]))
            assert json.loads(call("retire",activation["receipt"]))["state"]=="retired"
            print("Separate login and service identities passed the fixed-profile private pull on fictional data.")
        finally:
            # Return only this disposable test-owned directory for TemporaryDirectory cleanup.
            run([*sudo,"chown","-R",str(os.getuid()),host])


if __name__ == "__main__":
    main()
