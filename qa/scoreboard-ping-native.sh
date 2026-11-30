#!/usr/bin/env bash
set -euo pipefail
export SCOREBOARD_HOST_NETNS=$(readlink /proc/self/ns/net)
exec unshare --user --map-root-user --net node "$(dirname -- "$0")/scoreboard-ping-native.mjs" "$@"
