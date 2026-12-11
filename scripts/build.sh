#!/bin/sh
# Builds dist/InvidiousTV.wgt (an unsigned Tizen widget package = a zip with config.xml at its root).
set -e
cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/InvidiousTV.wgt
(cd app && zip -qr -X ../dist/InvidiousTV.wgt config.xml index.html icon.png css js)
echo "built dist/InvidiousTV.wgt"
unzip -l dist/InvidiousTV.wgt
