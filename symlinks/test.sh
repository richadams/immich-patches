#!/bin/bash

docker run --rm \
  --network none \
  -v "$PWD/immich-symlinks-patch.mjs:/patches/symlinks.mjs:ro" \
  -v "$PWD/immich-symlinks-patch.tests.mjs:/patches/symlinks.tests.mjs:ro" \
  --entrypoint sh \
  ghcr.io/immich-app/immich-server:v3.4.2 \
  -c '
    set -eu
    node /patches/symlinks.mjs
    NODE_NO_WARNINGS=1 node /patches/symlinks.tests.mjs
  '
