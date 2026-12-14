#!/bin/sh
# Run from this directory, linked to the bot project. No bot login or gateway connection.
set -eu
fn=.vercel/output/functions/api/avatar.func
mkdir -p "$fn"
printf '%s\n' '{"version":3}' > .vercel/output/config.json
printf '%s\n' '{"runtime":"nodejs24.x","handler":"index.cjs","launcherType":"Nodejs","maxDuration":10}' > "$fn/.vc-config.json"
cp index.cjs "$fn/index.cjs"
