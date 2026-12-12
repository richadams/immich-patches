#!/bin/bash

docker run --rm \
  --network none \
  -v "$PWD/immich-partner-memories-patch.mjs:/patches/partner-memories.mjs:ro" \
  -v "$PWD/immich-partner-memories-patch.tests.mjs:/patches/partner-memories.tests.mjs:ro" \
  --entrypoint sh \
  ghcr.io/immich-app/immich-server:v3.4.2 \
  -c '
    set -eu
    node /patches/partner-memories.mjs
    NODE_NO_WARNINGS=1 node /patches/partner-memories.tests.mjs
  '
