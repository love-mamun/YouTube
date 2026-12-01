#!/bin/sh
set -eu

export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"
export UV_THREADPOOL_SIZE="${UV_THREADPOOL_SIZE:-2}"

# Detect container RAM ceiling in MB from cgroups (Render Free = 512 MB).
CONTAINER_MEM_MB=0
if [ -r /sys/fs/cgroup/memory.max ]; then
  RAW_MEM="$(cat /sys/fs/cgroup/memory.max 2>/dev/null || true)"
  if [ -n "$RAW_MEM" ] && [ "$RAW_MEM" != "max" ]; then
    CONTAINER_MEM_MB="$((RAW_MEM / 1048576))"
  fi
elif [ -r /sys/fs/cgroup/memory/memory.limit_in_bytes ]; then
  RAW_MEM="$(cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null || true)"
  if [ -n "$RAW_MEM" ] && [ "${#RAW_MEM}" -le 11 ]; then
    CONTAINER_MEM_MB="$((RAW_MEM / 1048576))"
  fi
fi

# Create/update PostgreSQL tables non-interactively before serving requests (heap-capped).
node --max-old-space-size=96 lib/db/src/ensure-schema.mjs

IS_LOW_RAM="false"
if [ "${FFMPEG_LOW_RAM:-}" = "true" ]; then
  IS_LOW_RAM="true"
elif [ "$CONTAINER_MEM_MB" -gt 0 ] && [ "$CONTAINER_MEM_MB" -le 1024 ]; then
  IS_LOW_RAM="true"
fi

BGUTIL_MAIN="${BGUTIL_SERVER_HOME:-/opt/bgutil-ytdlp-pot-provider/server}/build/main.js"
if [ "$IS_LOW_RAM" = "true" ]; then
  NODE_HEAP_ARGS="--max-old-space-size=160 --max-semi-space-size=4 --optimize-for-size"
  if [ "${BGUTIL_HTTP_DAEMON:-false}" = "true" ] && [ -f "$BGUTIL_MAIN" ]; then
    echo "Low-RAM container (${CONTAINER_MEM_MB} MB): starting heap-capped bgutil server..."
    node --max-old-space-size=96 --optimize-for-size "$BGUTIL_MAIN" --port 4416 >/tmp/bgutil-pot.log 2>&1 &
  else
    echo "Low-RAM container (${CONTAINER_MEM_MB} MB): using on-demand bgutil script mode to preserve 512 MB RAM."
  fi
else
  NODE_HEAP_ARGS="--max-old-space-size=384"
  if [ -f "$BGUTIL_MAIN" ]; then
    echo "Starting bgutil PO Token HTTP server on 127.0.0.1:4416..."
    node --max-old-space-size=128 "$BGUTIL_MAIN" --port 4416 >/tmp/bgutil-pot.log 2>&1 &
  fi
fi

exec node $NODE_HEAP_ARGS artifacts/api-server/dist/index.mjs
