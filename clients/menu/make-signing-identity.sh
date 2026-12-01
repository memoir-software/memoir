#!/bin/zsh
# Create a self-signed code-signing identity for Memoir Menu, once per Mac.
#
# Why: an app signed ad hoc gets a new identity at every build, so macOS treats
# each rebuild as a different app and asks again before it reads the Keychain
# credentials. build.sh signs with this identity when it finds it, so the
# Keychain keeps trusting the app across rebuilds.
#
# It adds one certificate and its private key, named below, to the login
# keychain, usable by codesign only. It does not mark the certificate as
# trusted and changes no other setting. Remove it in Keychain Access.
# MEMOIR_MENU_SIGN_NAME overrides the name (build.sh reads the same variable).
set -euo pipefail
name=${MEMOIR_MENU_SIGN_NAME:-Memoir Menu Local Signing}
keychain="$HOME/Library/Keychains/login.keychain-db"

if security find-certificate -c "$name" "$keychain" >/dev/null 2>&1; then
  echo "\"$name\" is already in the login keychain; nothing to do."; exit 0
fi
command -v openssl >/dev/null || { echo "openssl is needed"; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
chmod 700 "$tmp"
pass=$(openssl rand -hex 16)
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$name" \
  -keyout "$tmp/key.pem" -out "$tmp/cert.pem" \
  -addext "basicConstraints=critical,CA:false" \
  -addext "keyUsage=critical,digitalSignature" \
  -addext "extendedKeyUsage=critical,codeSigning" 2>/dev/null
# -legacy: macOS's `security import` cannot read OpenSSL 3's default PKCS#12
# encryption. LibreSSL (macOS's own openssl) has no such flag and needs none.
legacy=(); openssl pkcs12 -help 2>&1 | grep -q -- -legacy && legacy=(-legacy)
openssl pkcs12 -export "${legacy[@]}" -name "$name" -inkey "$tmp/key.pem" -in "$tmp/cert.pem" \
  -out "$tmp/id.p12" -passout "pass:$pass"
security import "$tmp/id.p12" -k "$keychain" -f pkcs12 -P "$pass" -T /usr/bin/codesign >/dev/null
echo "Added \"$name\" to the login keychain. Run ./build.sh to sign with it."
