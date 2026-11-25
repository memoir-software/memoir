#!/usr/bin/env python3
"""Open the installed Atlas listener, starting its LaunchAgent on first use."""
import json
import os
import subprocess
import sys
import time
from urllib.request import ProxyHandler, build_opener


def listener(port, arguments):
    p = subprocess.run(["/usr/sbin/lsof", "-nP", "-t", f"-iTCP:{port}", "-sTCP:LISTEN"], capture_output=True)
    owners = set(p.stdout.decode().split())
    if p.returncode == 1 and not owners and not p.stderr:
        return False
    if p.returncode or len(owners) != 1:
        raise ValueError("Atlas port ownership is uncertain.")
    identity = subprocess.check_output(["/bin/ps", "-p", owners.pop(), "-o", "uid=", "-o", "command="], text=True)
    uid, command = identity.strip().split(None, 1)
    if uid != str(os.getuid()) or command != " ".join(arguments):
        raise ValueError("Another process occupies the installed Atlas port.")
    return True


def main(label, port, *arguments):
    url = f"http://127.0.0.1:{int(port)}"
    if not listener(port, arguments):
        subprocess.run(["/bin/launchctl", "kickstart", f"gui/{os.getuid()}/{label}"], check=True)
    fetch = build_opener(ProxyHandler({})).open
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if listener(port, arguments):
            with fetch(url + "/api/config", timeout=2) as response:
                config = json.loads(response.read(65536))
            if config.get("demo") is False and isinstance(config.get("memoirs"), list):
                subprocess.run(["/usr/bin/open", url], check=True)
                return
        time.sleep(.15)
    raise ValueError("Atlas did not become ready. Inspect its installed service log.")


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))

