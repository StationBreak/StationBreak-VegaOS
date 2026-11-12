#!/bin/bash
# Rebuild the module, pack it, and rebuild the app that installs the packed module. Then: vega run-app on the app's vpkg.
S="$(cd "$(dirname "$0")" && pwd)"
source ~/vega/env
cd $S/module && npm run build:debug 2>&1 | grep -E "error:|exited with code [1-9]"
npm run build:native:release 2>&1 | grep -E "error:"
npm pack --ignore-scripts --pack-destination $S >/dev/null 2>&1
cd $S/app && rm -rf node_modules/@amazon-devices/keystorespike package-lock.json && npm install --no-audit >/dev/null 2>&1
npm run build:debug 2>&1 | tail -1
