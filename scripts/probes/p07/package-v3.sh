#!/usr/bin/env bash
# Phase 07 V3 (V2 closure, M5–M6): same procedure as package.sh (M0, Codex), package named for the V3 delivery.
# Run from the repository root with Node 24, esbuild and Playwright installed.
set -euo pipefail
out=$(realpath -m "${1:?output directory required}")
mkdir -p "$out"
tmp=$(mktemp -d)
baseline=${P05_VERSION:-7205af6ef77606890bc981420cfe67f6df9a3938}
git worktree add --detach "$tmp/p05" "$baseline"
trap 'unlink "$tmp/p05/node_modules"; git worktree remove "$tmp/p05"' EXIT
ln -s "$PWD/node_modules" "$tmp/p05/node_modules"
node "$tmp/p05/app/qa-package.mjs" "$tmp/p05.zip" --phase05 --release
zip="$out/Wealth-OS-Phase07-V3-QA.zip"
node app/qa-package.mjs "$zip" --phase06 --release
node app/verify-qa-package.mjs "$zip"
unzip -q "$tmp/p05.zip" -d "$tmp/base"
unzip -q "$zip" -d "$tmp/v3"
P05_VERSION=$(git rev-parse --short=7 "$baseline") node scripts/probes/p07/qa-isolation.mjs . "$tmp/base" "$tmp/v3" "$(git rev-parse --short=7 HEAD)" | tee "$out/isolation.log"
