#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
    echo '需要 Node.js 22.18 或更新版本。请参考 README.md。'
    read -r close
    exit 1
fi
node scripts/run-full.mjs --auto || read -r close
