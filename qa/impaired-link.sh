#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
export IMPAIRED_HOST_NETNS=$(readlink /proc/self/ns/net)
exec unshare --user --map-root-user --net node qa/impaired-link.mjs
